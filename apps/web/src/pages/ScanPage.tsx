import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Alert, Button, Card, TextField } from '@tailor/ui';

/** The browser's built-in QR reader, where there is one (Chrome, Edge, Android). */
interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: new (options: { formats: string[] }) => BarcodeDetectorLike;
  }
}

/** The order ID inside a receipt's QR code, which holds only the order's address. */
export function orderIdFromQr(text: string): string | null {
  const match = /\/orders\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(
    text,
  );
  return match ? match[1]!.toLowerCase() : null;
}

/**
 * Find an order by scanning the QR code on its receipt, or by typing the
 * receipt number (CUS-5). Scanning uses the camera through the browser's own
 * QR reader; where the browser has none, the phone's camera app opens the
 * QR address directly, and the typed search always works.
 */
export function ScanPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const video = useRef<HTMLVideoElement>(null);
  const [scanning, setScanning] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [receipt, setReceipt] = useState('');
  const supported = typeof window !== 'undefined' && !!window.BarcodeDetector;

  useEffect(() => {
    if (!scanning) return;
    let stream: MediaStream | null = null;
    let stopped = false;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        const element = video.current!;
        element.srcObject = stream;
        await element.play();
        const detector = new window.BarcodeDetector!({ formats: ['qr_code'] });
        while (!stopped) {
          const codes = await detector.detect(element);
          const id = codes.map((c) => orderIdFromQr(c.rawValue)).find(Boolean);
          if (id) {
            void navigate(`/orders/${id}`);
            return;
          }
          await new Promise((r) => setTimeout(r, 300));
        }
      } catch {
        setProblem(t('scan.noCamera'));
        setScanning(false);
      }
    })();
    return () => {
      stopped = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [scanning, navigate, t]);

  return (
    <>
      <h1 className="page-title">{t('menu.scan')}</h1>
      <Card title={t('scan.camera')}>
        {problem && <Alert kind="error">{problem}</Alert>}
        {supported ? (
          <>
            <video ref={video} className="scan-video" muted playsInline hidden={!scanning} />
            <Button onClick={() => setScanning((s) => !s)}>
              {scanning ? t('scan.stop') : t('scan.start')}
            </Button>
          </>
        ) : (
          <p className="tl-muted">{t('scan.notSupported')}</p>
        )}
      </Card>
      <Card title={t('scan.type')}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (receipt.trim()) void navigate(`/orders?q=${encodeURIComponent(receipt.trim())}`);
          }}
        >
          <TextField
            label={t('orders.receiptNo')}
            value={receipt}
            onChange={(e) => setReceipt(e.target.value)}
            dir="ltr"
          />
          <Button type="submit">{t('scan.find')}</Button>
        </form>
      </Card>
    </>
  );
}
