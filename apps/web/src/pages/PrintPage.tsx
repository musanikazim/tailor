import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import type { CustomerReceipt, ReceiptKind, TailorReceipt } from '@tailor/contract';
import { RECEIPT_CSS, renderCustomerReceipt, renderTailorReceipt } from '@tailor/receipts';
import type { Language } from '@tailor/rules';
import { Alert, Button, SelectField } from '@tailor/ui';
import en from '@tailor/ui/i18n/en.json';
import ur from '@tailor/ui/i18n/ur.json';
import { api, errorText, unwrap } from '../api/client';
import { shareFile } from '../api/files';

const LABELS = { en: en.receipt, ur: ur.receipt };

/**
 * A receipt ready to print on A5 (RCP-1 to RCP-5). The same template is used
 * by the worker for PDFs, so paper and PDF always match. The toolbar is not
 * printed. Printing is recorded first: a reprint is marked Copy.
 */
export function PrintPage() {
  const { t } = useTranslation();
  const { id, kind } = useParams() as { id: string; kind: ReceiptKind };
  const [params, setParams] = useSearchParams();
  const requested = (params.get('lang') ?? undefined) as Language | undefined;
  const [copy, setCopy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const receipt = useQuery({
    queryKey: ['receipts', id, kind, requested],
    queryFn: async (): Promise<CustomerReceipt | TailorReceipt> => {
      // The receipt routes can also answer with a PDF; here the JSON is asked for.
      const options = { params: { path: { id }, query: { lang: requested } } };
      return kind === 'customer'
        ? (unwrap(await api.GET('/orders/{id}/receipts/customer', options)) as CustomerReceipt)
        : (unwrap(await api.GET('/orders/{id}/receipts/tailor', options)) as TailorReceipt);
    },
  });
  const language = receipt.data?.language ?? 'en';
  const imageIds =
    kind === 'tailor' && receipt.data
      ? [
          ...new Set(
            (receipt.data as TailorReceipt).garments.flatMap((g) =>
              g.groups.flatMap((group) =>
                group.items.flatMap((item) => (item.imageFileId ? [item.imageFileId] : [])),
              ),
            ),
          ),
        ]
      : [];
  const photos = useQuery({
    queryKey: ['receipt-images', id, imageIds],
    enabled: imageIds.length > 0,
    refetchInterval: 240000,
    queryFn: async () =>
      Object.fromEntries(
        await Promise.all(
          imageIds.map(async (fileId) => {
            const link = unwrap(
              await api.GET('/files/{id}/link', { params: { path: { id: fileId } } }),
            );
            return [fileId, link.url];
          }),
        ),
      ),
  });
  const logo = useQuery({
    queryKey: ['files', receipt.data?.shop.logoFileId, 'link'],
    enabled: !!receipt.data?.shop.logoFileId,
    queryFn: async () =>
      unwrap(
        await api.GET('/files/{id}/link', {
          params: { path: { id: receipt.data!.shop.logoFileId! } },
        }),
      ),
  });

  async function print() {
    setError(null);
    try {
      await Promise.all(
        Array.from(document.querySelectorAll<HTMLImageElement>('.print-sheet img'), (img) =>
          img.decode(),
        ),
      );
      await document.fonts.ready;
      const result = unwrap(
        await api.POST('/orders/{id}/receipts/{kind}/prints', { params: { path: { id, kind } } }),
      );
      setCopy(result.copy);
      // Let React draw the Copy mark before the print dialog opens.
      requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
    } catch (e) {
      setError(e);
    }
  }

  /** Shares the stored A5 PDF by hand, for example over WhatsApp (MSG-6). */
  async function sharePdf() {
    setError(null);
    try {
      const options = {
        params: { path: { id }, query: { lang: language } },
        headers: { Accept: 'application/pdf' },
        parseAs: 'blob' as const,
      };
      const result =
        kind === 'customer'
          ? await api.GET('/orders/{id}/receipts/customer', options)
          : await api.GET('/orders/{id}/receipts/tailor', options);
      const blob = unwrap(result) as unknown as Blob;
      const name = `${receipt.data!.receiptNo.replace(/[^\w-]+/g, '-')}-${kind}.pdf`;
      await shareFile(blob, name);
    } catch (e) {
      setError(e);
    }
  }

  if (receipt.error) return <Alert kind="error">{errorText(receipt.error)}</Alert>;
  if (photos.error || logo.error)
    return <Alert kind="error">{errorText(photos.error ?? logo.error)}</Alert>;
  if (!receipt.data || photos.isLoading || logo.isLoading) return null;
  const options = {
    images: photos.data,
    labels: LABELS[language],
    copy,
    logoSrc: logo.data?.url ?? null,
  };
  const html =
    kind === 'customer'
      ? renderCustomerReceipt(receipt.data as CustomerReceipt, options)
      : renderTailorReceipt(receipt.data as TailorReceipt, options);

  return (
    <div className="print-page">
      <style>{RECEIPT_CSS}</style>
      <div className="print-toolbar tl-row no-print">
        <Link to={`/orders/${id}`}>{t('common.back')}</Link>
        <SelectField
          label={t('orders.receiptLanguage')}
          value={language}
          onChange={(e) => setParams({ lang: e.target.value })}
          options={[
            { value: 'en', label: 'English' },
            { value: 'ur', label: 'اردو' },
          ]}
        />
        <Button onClick={() => void print()}>{t('orders.print')}</Button>
        <Button variant="secondary" onClick={() => void sharePdf()}>
          {t('receipt.sharePdf')}
        </Button>
        {error ? <Alert kind="error">{errorText(error)}</Alert> : null}
      </div>
      {/* The template escapes every value it prints. */}
      <div className="print-sheet" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
