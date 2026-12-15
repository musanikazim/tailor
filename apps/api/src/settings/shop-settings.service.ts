import { Injectable } from '@nestjs/common';
import type { ShopSettings, ShopSettingsUpdate } from '@tailor/contract';
import { readShopSettings, type ShopSettingsJson } from '@tailor/rules';
import type { Prisma } from '@tailor/database';
import { AuditService } from '../audit/audit.service.js';
import { AppError } from '../common/errors.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';

/**
 * Shop-wide settings (SHP-1, SHP-4 to SHP-6, ACC-2, ACC-4). These are business
 * settings: they live in the database and are changed on screen.
 */
@Injectable()
export class ShopSettingsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async get(): Promise<ShopSettings> {
    const shop = await this.db.tx.shop.findUniqueOrThrow({ where: { id: this.db.shopId } });
    return toSettings(shop);
  }

  async update(
    input: ShopSettingsUpdate,
    actor: { principal: ShopPrincipal; requestId?: string },
  ): Promise<ShopSettings> {
    const shop = await this.db.tx.shop.findUniqueOrThrow({ where: { id: this.db.shopId } });
    if (shop.version !== input.version) throw new AppError('VERSION_CONFLICT');

    if (input.timezone !== undefined && !isTimeZone(input.timezone)) {
      throw AppError.validation([{ field: 'timezone', message: 'UNKNOWN_TIME_ZONE' }]);
    }
    if (input.logoFileId) {
      const logo = await this.db.tx.file.findUnique({ where: { id: input.logoFileId } });
      if (!logo || logo.purpose !== 'logo')
        throw AppError.validation([{ field: 'logoFileId', message: 'UNKNOWN_FILE' }]);
    }

    const current = readShopSettings(shop.settings);
    const settings: ShopSettingsJson = {
      dateFormat: input.dateFormat ?? current.dateFormat,
      receiptFooter: input.receiptFooter ?? current.receiptFooter,
      customerReceiptLanguage: input.customerReceiptLanguage ?? current.customerReceiptLanguage,
      tailorReceiptLanguage: input.tailorReceiptLanguage ?? current.tailorReceiptLanguage,
      twoStepRequired: input.twoStepRequired ?? current.twoStepRequired,
      lockout: input.lockout ?? current.lockout,
      customerFields: input.customerFields ?? current.customerFields,
    };
    const keys = settings.customerFields.map((f) => f.key);
    if (new Set(keys).size !== keys.length)
      throw AppError.validation([{ field: 'customerFields', message: 'REPEATED_KEY' }]);

    const updated = await this.db.tx.shop.update({
      where: { id: shop.id },
      data: {
        name: input.name,
        logoFileId: input.logoFileId,
        currency: input.currency,
        timezone: input.timezone,
        unit: input.unit,
        defaultLanguage: input.defaultLanguage,
        settings: settings as unknown as Prisma.InputJsonObject,
        version: { increment: 1 },
      },
    });

    const before = toSettings(shop);
    const after = toSettings(updated);
    await this.audit.record({
      userId: actor.principal.userId,
      action: 'shop.settings_updated',
      record: 'shop',
      recordId: shop.id,
      oldValue: changedFields(before, after, 'old'),
      newValue: changedFields(before, after, 'new'),
      requestId: actor.requestId,
    });
    return after;
  }
}

type ShopRow = Prisma.ShopGetPayload<object>;

function toSettings(shop: ShopRow): ShopSettings {
  const settings = readShopSettings(shop.settings);
  return {
    code: shop.code,
    name: shop.name,
    logoFileId: shop.logoFileId,
    currency: shop.currency,
    timezone: shop.timezone,
    unit: shop.unit,
    defaultLanguage: shop.defaultLanguage,
    ...settings,
    version: shop.version,
  };
}

/** Only the fields that changed, to keep audit entries readable. */
function changedFields(
  before: ShopSettings,
  after: ShopSettings,
  side: 'old' | 'new',
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof ShopSettings)[]) {
    if (key === 'version') continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key]))
      result[key] = side === 'old' ? before[key] : after[key];
  }
  return result;
}

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
