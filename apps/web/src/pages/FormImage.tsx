import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Alert, Button } from '@tailor/ui';
import { api, errorText, newIdempotencyKey, unwrap } from '../api/client';

export function LinkedImage({ id, label }: { id: string; label: string }) {
  const link = useQuery({
    queryKey: ['file-link', id],
    queryFn: async () => unwrap(await api.GET('/files/{id}/link', { params: { path: { id } } })),
    staleTime: 240000,
    refetchInterval: 240000,
  });
  if (link.error) return <Alert kind="error">{errorText(link.error)}</Alert>;
  return link.data ? <img className="fabric__photo" src={link.data.url} alt={label} /> : null;
}

export function FormImage({
  label,
  id,
  onChange,
  error,
}: {
  label: string;
  id?: string;
  onChange: (id?: string) => void;
  error?: string;
}) {
  const { t } = useTranslation();
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const data = new FormData();
      data.append('purpose', 'fabric');
      data.append('file', file);
      return unwrap(
        await api.POST('/files', {
          params: { header: { 'Idempotency-Key': newIdempotencyKey() } },
          body: data as never,
          bodySerializer: (b) => b as unknown as FormData,
        }),
      );
    },
    onSuccess: (file) => onChange(file.id),
  });
  return (
    <div>
      <label>
        {label}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={upload.isPending}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload.mutate(file);
            e.target.value = '';
          }}
        />
      </label>
      {id && (
        <>
          <LinkedImage id={id} label={label} />
          <Button variant="secondary" disabled={upload.isPending} onClick={() => onChange()}>
            {t('orders.fabric.remove')}
          </Button>
        </>
      )}
      {upload.error && <Alert kind="error">{errorText(upload.error)}</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
    </div>
  );
}
