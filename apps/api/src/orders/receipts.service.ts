import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { CustomerReceipt, ReceiptKind, TailorReceipt } from '@tailor/contract';
import {
  receiptDocument,
  renderCustomerReceipt,
  renderTailorReceipt,
  type ReceiptLabels,
} from '@tailor/receipts';
import {
  fieldLabel,
  readShopSettings,
  type ShopSettingsJson,
  formatMeasurement,
  formatMoney,
  type FieldValue,
  type Language,
  type MeasurementUnit,
} from '@tailor/rules';
import en from '@tailor/ui/i18n/en.json' with { type: 'json' };
import ur from '@tailor/ui/i18n/ur.json' with { type: 'json' };
import { currentValues, openAlteration, pendingReturn } from './work-view.js';
import { AuditService } from '../audit/audit.service.js';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { AppError } from '../common/errors.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { StorageService } from '../settings/storage.service.js';
import {
  dateText,
  lineValues,
  orderTotals,
  paisa,
  totalsView,
  versionDefinition,
  type OrderRow,
} from './order-view.js';
import { OrdersService } from './orders.service.js';

const LABELS: Record<Language, ReceiptLabels> = { en: en.receipt, ur: ur.receipt };

/** How long a request waits for the worker before answering RECEIPT_NOT_READY. */
const PDF_WAIT_MS = 10_000;

interface Shop {
  name: string;
  logoFileId: string | null;
  settings: ShopSettingsJson;
  unit: MeasurementUnit;
  currency: string;
}

/**
 * The customer receipt and the tailor slip (RCP-1 to RCP-6).
 *
 * The JSON answers feed the browser's print page; the same templates
 * (packages/receipts) are turned into PDFs by the worker. The tailor slip is
 * built only from fields that have no amount, so no amount can reach it.
 */
@Injectable()
export class ReceiptsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly orders: OrdersService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly jobs: JobsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async customer(principal: ShopPrincipal, id: string, lang?: Language): Promise<CustomerReceipt> {
    // The route needs payments.view; reading the order needs orders.view as well.
    if (!principal.permissions.has('orders.view')) throw new AppError('PERMISSION_DENIED');
    const order = await this.submitted(principal, id);
    const shop = await this.shop();
    const language = lang ?? shop.settings.customerReceiptLanguage;
    return {
      ...(await this.header(order, shop, language)),
      customerName: order.customer.name,
      customerPhone: order.customer.phone,
      currency: shop.currency,
      garments: order.lines.map((line) => {
        const charge = paisa(line.chargePerPiece);
        return {
          name: garmentName(line.formVersion, language),
          quantity: line.quantity,
          chargePerPiece: formatMoney(charge),
          amount: formatMoney(charge * BigInt(line.quantity)),
        };
      }),
      discount: formatMoney(paisa(order.discount)),
      totals: totalsView(orderTotals(order)),
    };
  }

  async assigned(principal: ShopPrincipal, pieceId: string, lang?: Language) {
    const match = await this.db.tx.piece.findFirst({
      where: { id: pieceId, assigneeId: principal.userId },
      select: { orderId: true },
    });
    if (!match) throw new AppError('NOT_FOUND');
    const order = await this.submitted(principal, match.orderId);
    const line = order.lines.find((l) => l.pieces.some((p) => p.id === pieceId));
    const piece = line?.pieces.find((p) => p.id === pieceId);
    if (
      !line ||
      !piece ||
      piece.assigneeId !== principal.userId ||
      pendingReturn(piece) ||
      !['in_stitching', 'stitched', 'finalized', 'in_stage'].includes(piece.status)
    )
      throw new AppError('NOT_FOUND');
    const receipt = await this.tailorView(
      { ...order, lines: [{ ...line, pieces: [piece] }] },
      lang,
    );
    const garment = receipt.garments.at(-1)!;
    return {
      ...receipt,
      shop: { ...receipt.shop, bankDetails: null },
      garments: [{ ...garment, quantity: 1 }],
      fabricFileId: piece.fabricFileId,
      fabricNote: piece.fabricNote,
    };
  }

  async tailor(principal: ShopPrincipal, id: string, lang?: Language): Promise<TailorReceipt> {
    return this.tailorView(await this.submitted(principal, id), lang);
  }

  private async tailorView(order: OrderRow, lang?: Language): Promise<TailorReceipt> {
    const shop = await this.shop();
    const language = lang ?? shop.settings.tailorReceiptLanguage;
    const labels = LABELS[language];
    return {
      ...(await this.header(order, shop, language)),
      garments: order.lines.flatMap((line) => {
        const groupsOf = (values: Record<string, FieldValue>, changed: Set<string>) =>
          versionDefinition(line)
            .groups.map((group) => ({
              title: (language === 'ur' && group.titleUr) || group.titleEn,
              items: group.fields
                .filter((field) => values[field.key] !== undefined)
                .map((field) => ({
                  label: fieldLabel(field, language),
                  ...(field.type === 'image'
                    ? { imageFileId: String(values[field.key]), value: '' }
                    : { value: showValue(field, values[field.key]!, shop.unit, labels, language) }),
                  changed: changed.has(field.key),
                })),
            }))
            .filter((group) => group.items.length > 0);
        const label = (pieceNo: number) =>
          labels.pieceOf
            .replace('{{n}}', String(pieceNo))
            .replace('{{count}}', String(line.quantity));
        const entry = {
          name: garmentName(line.formVersion, language),
          quantity: line.quantity,
          pieces: line.pieces.map((p) => label(p.pieceNo)),
          trialDate: dateText(line.trialDate),
          deliveryDate: dateText(line.deliveryDate),
          groups: groupsOf(lineValues(line) as Record<string, FieldValue>, new Set()),
          instructions: line.instructions,
          alteration: null,
        };
        // Each piece with an open alteration gets its own entry with its current
        // values, the changes marked (Proposal "Alterations", step 5).
        const altered = line.pieces.flatMap((piece) => {
          const open = openAlteration(piece);
          if (!open) return [];
          return [
            {
              ...entry,
              quantity: 1,
              pieces: [label(piece.pieceNo)],
              trialDate: dateText(open.trialDate),
              deliveryDate: dateText(open.dueDate),
              groups: groupsOf(
                currentValues(piece, line) as Record<string, FieldValue>,
                new Set(Object.keys(open.changes as object)),
              ),
              alteration: {
                requestText: open.requestText,
                dueDate: dateText(open.dueDate)!,
                trialDate: dateText(open.trialDate),
              },
            },
          ];
        });
        return [entry, ...altered];
      }),
    };
  }

  /**
   * Records a print (RCP-5). The first print of a receipt is the original;
   * every later one is a copy and goes into the audit log.
   */
  async recordPrint(principal: ShopPrincipal, id: string, kind: ReceiptKind) {
    if (kind === 'customer' && !principal.permissions.has('payments.view')) {
      throw new AppError('PERMISSION_DENIED');
    }
    const order = await this.submitted(principal, id);
    const before = await this.db.tx.receiptPrint.count({ where: { orderId: id, kind } });
    await this.db.tx.receiptPrint.create({
      data: {
        shopId: this.db.shopId,
        orderId: id,
        kind,
        revision: order.revision,
        userId: principal.userId,
      },
    });
    const copy = before > 0;
    if (copy) {
      await this.audit.record({
        userId: principal.userId,
        action: 'receipt.reprinted',
        record: 'order',
        recordId: id,
        newValue: { kind, receiptNo: order.receiptNo, printCount: before + 1 },
      });
    }
    return { copy, printCount: before + 1 };
  }

  /**
   * The stored A5 PDF. A PDF is kept for each receipt type, revision and
   * language, so a later change never alters an earlier PDF. When it does
   * not exist yet, the worker is asked to make it.
   */
  async pdf(
    principal: ShopPrincipal,
    id: string,
    kind: ReceiptKind,
    lang?: Language,
  ): Promise<Buffer> {
    const receipt =
      kind === 'customer'
        ? await this.customer(principal, id, lang)
        : await this.tailor(principal, id, lang);
    const fingerprint = createHash('sha256').update(JSON.stringify(receipt)).digest('hex');
    const key = `shops/${this.db.shopId}/receipts/${id}/r${receipt.revision}/${kind}-${receipt.language}-${fingerprint}.pdf`;
    if (await this.storage.exists(key)) return this.storage.read(key);

    const images: Record<string, string> = {};
    if (kind === 'tailor') {
      for (const garment of (receipt as TailorReceipt).garments) {
        for (const item of garment.groups.flatMap((group) => group.items)) {
          if (!item.imageFileId || images[item.imageFileId]) continue;
          const src = await this.imageData(item.imageFileId, 'fabric');
          if (!src) throw new AppError('NOT_FOUND');
          images[item.imageFileId] = src;
        }
      }
    }
    const options = {
      images,
      labels: LABELS[receipt.language],
      logoSrc: await this.imageData(receipt.shop.logoFileId, 'logo'),
    };
    const fragment =
      kind === 'customer'
        ? renderCustomerReceipt(receipt as CustomerReceipt, options)
        : renderTailorReceipt(receipt as TailorReceipt, options);
    const ready = await this.jobs.renderPdf(
      { storageKey: key, html: receiptDocument(fragment) },
      PDF_WAIT_MS,
    );
    if (!ready) throw new AppError('RECEIPT_NOT_READY');
    return this.storage.read(key);
  }

  private async submitted(principal: ShopPrincipal, id: string): Promise<OrderRow> {
    const order = await this.orders.find(principal, id);
    if (order.status === 'draft') throw new AppError('NOT_FOUND', 'A draft has no receipt yet');
    return order;
  }

  private async header(order: OrderRow, shop: Shop, language: Language) {
    const branch = await this.db.tx.branch.findUniqueOrThrow({ where: { id: order.branchId } });
    return {
      orderId: order.id,
      receiptNo: order.receiptNo!,
      revision: order.revision,
      // Only the order's address: staff must sign in to open it (RCP-6).
      qrUrl: `${this.config.publicUrl}/orders/${order.id}`,
      bookedAt: order.bookedAt!.toISOString(),
      trialDate: dateText(order.trialDate),
      deliveryDate: dateText(order.deliveryDate),
      language,
      shop: {
        name: shop.name,
        dateFormat: shop.settings.dateFormat,
        receiptFooter: shop.settings.receiptFooter,
        logoFileId: shop.logoFileId,
        branchName: branch.name,
        address: branch.address,
        phones: branch.phones,
        // Bank details print only when the branch has switched them on (SHP-3).
        bankDetails: branch.printBankDetails ? branch.bankDetails : null,
      },
    };
  }

  private async shop(): Promise<Shop> {
    const row = await this.db.tx.shop.findUniqueOrThrow({
      where: { id: this.db.shopId },
      select: { name: true, logoFileId: true, settings: true, unit: true, currency: true },
    });
    return { ...row, settings: readShopSettings(row.settings) };
  }

  /** The logo inside the PDF page, so the worker needs no access to storage links. */
  private async imageData(
    fileId: string | null,
    purpose: 'fabric' | 'logo',
  ): Promise<string | null> {
    if (!fileId) return null;
    const file = await this.db.tx.file.findUnique({ where: { id: fileId } });
    if (!file || file.purpose !== purpose) return null;
    const bytes = await this.storage.read(file.storageKey);
    return `data:${file.contentType};base64,${bytes.toString('base64')}`;
  }
}

function garmentName(
  version: { nameEn: string; nameUr: string | null },
  language: Language,
): string {
  return (language === 'ur' && version.nameUr) || version.nameEn;
}

/** A saved value as the tailor reads it: fractions, option names, yes or no. */
function showValue(
  field: { type: string; options: { key: string; labelEn: string; labelUr: string | null }[] },
  value: FieldValue,
  unit: MeasurementUnit,
  labels: ReceiptLabels,
  language: Language,
): string {
  const option = (key: string) => {
    const found = field.options.find((o) => o.key === key);
    return found ? (language === 'ur' && found.labelUr) || found.labelEn : key;
  };
  if (typeof value === 'boolean') return value ? labels.yes : labels.no;
  if (Array.isArray(value)) return value.map(option).join(', ');
  if (typeof value === 'object') {
    const shown = formatMeasurement(value.value, value.unit, unit);
    return unit === 'cm' ? `${shown} cm` : `${shown}"`;
  }
  return field.type === 'single_choice' ? option(value) : value;
}
