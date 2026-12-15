import QRCode from 'qrcode';

/**
 * A QR code as an inline SVG. The code holds only the order's web address
 * (RCP-6), so it carries no customer data. Drawn as one path of dark squares,
 * which prints sharply on any printer.
 */
export function qrSvg(text: string, sizeMm = 24): string {
  const code = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const count = code.modules.size;
  const quiet = 2;
  const total = count + quiet * 2;
  let path = '';
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (code.modules.get(row, col)) path += `M${col + quiet} ${row + quiet}h1v1h-1z`;
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" ` +
    `width="${sizeMm}mm" height="${sizeMm}mm" shape-rendering="crispEdges" role="img" aria-label="QR">` +
    `<path d="${path}" fill="currentColor"/></svg>`
  );
}
