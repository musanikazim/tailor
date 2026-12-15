import { useEffect, useRef, type ReactNode } from 'react';

export function Card({
  title,
  children,
  actions,
}: {
  title?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="tl-card">
      {(title || actions) && (
        <div
          className="tl-row"
          style={{ justifyContent: 'space-between', marginBlockEnd: '0.75rem' }}
        >
          {title && <h2 className="tl-card__title">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Alert({
  kind = 'info',
  children,
}: {
  kind?: 'error' | 'success' | 'info';
  children: ReactNode;
}) {
  return (
    <div className={`tl-alert tl-alert--${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

export type BadgeTone = 'beige' | 'peach' | 'plum' | 'gold' | 'red';

/** A status label. Always shows its text, so colour is never the only signal. */
export function Badge({ tone = 'beige', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span className={`tl-badge ${tone === 'beige' ? '' : `tl-badge--${tone}`}`}>{children}</span>
  );
}

/** A modal dialog using the browser's own <dialog> element. */
export function Dialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} className="tl-dialog" onClose={onClose} aria-label={title}>
      <h2 className="tl-card__title">{title}</h2>
      {children}
    </dialog>
  );
}

/** Text that must stay left to right in Urdu, such as numbers, codes and phone numbers. */
export function Ltr({ children }: { children: ReactNode }) {
  return <bdi className="tl-ltr">{children}</bdi>;
}
