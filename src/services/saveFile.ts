/**
 * Saves bytes the server returned as a local file: a temporary object URL and an anchor with
 * `download`, so the browser writes the file to the viewer's downloads. Nothing is opened or
 * rendered (the `download` attribute keeps an HTML file from being shown in Builder's origin) and
 * nothing is sent anywhere.
 */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.click();
  // Long enough for a 25 MB file to start saving; the URL is then released.
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * A name to save a file under: its last path part, without control or reserved characters, at
 * most 255 characters, never empty. The server sanitises stored names already; this is a second
 * guard on what the browser is asked to write.
 */
export function safeDownloadName(name: string, fallback = 'document'): string {
  const last = name.split(/[\\/]/).pop() ?? '';
  const cleaned = Array.from(last, (char) => (char < ' ' || char === '\u007f' || '<>:"|?*'.includes(char) ? '_' : char))
    .join('')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 255);
  return cleaned || fallback;
}
