/**
 * National identity numbers (CNIC in Pakistan). Optional on a customer, unique
 * in the shop, stored encrypted and shown masked (CUS-4).
 */

/**
 * The saved form: a 13-digit Pakistani CNIC as 12345-1234567-1, any other
 * national ID as capital letters and digits only. Null when not valid.
 */
export function normalizeCnic(input: string): string | null {
  const trimmed = input.trim();
  if (!/^[A-Za-z0-9\s-]+$/.test(trimmed)) return null;
  const compact = trimmed.replace(/[\s-]/g, '').toUpperCase();
  if (compact.length < 5 || compact.length > 20) return null;
  if (/^\d{13}$/.test(compact))
    return `${compact.slice(0, 5)}-${compact.slice(5, 12)}-${compact.slice(12)}`;
  return compact;
}

/** Hides all but the last four characters, keeping the dashes. */
export function maskCnic(cnic: string): string {
  let toShow = 4;
  const out: string[] = [];
  for (let i = cnic.length - 1; i >= 0; i--) {
    const char = cnic[i]!;
    if (char === '-') out.push(char);
    else if (toShow > 0) {
      out.push(char);
      toShow--;
    } else out.push('•');
  }
  return out.reverse().join('');
}
