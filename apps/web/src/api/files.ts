/**
 * Saving and sharing files the API returns, such as report spreadsheets and
 * receipt PDFs.
 */

export function saveFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Opens the phone's share sheet (WhatsApp, email ...) where the browser can
 * share files, and saves the file otherwise. Works with every message channel
 * switched off (MSG-6).
 */
export async function shareFile(blob: Blob, fileName: string): Promise<void> {
  const file = new File([blob], fileName, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      // The user closed the share sheet: nothing to do.
      if ((error as Error).name === 'AbortError') return;
    }
  }
  saveFile(blob, fileName);
}
