import { sentenceCase } from '../tasks/format';

/** The tones a document's status may take. Never success: storing a file verifies nothing in it. */
export type DocumentTone = 'neutral' | 'error';

const TYPE_LABELS: Record<string, string> = {
  'application/pdf': 'PDF',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/tiff': 'TIFF',
  'image/webp': 'WebP',
  'text/markdown': 'Markdown',
  'text/html': 'HTML',
  'text/plain': 'Text',
};

/** "PDF" for application/pdf: the type the server sniffed from the bytes, never the browser's guess. */
export function documentTypeLabel(mediaType: string | null | undefined): string {
  const base = (mediaType ?? '').split(';')[0].trim().toLowerCase();
  return TYPE_LABELS[base] ?? (base || 'Unknown type');
}

/** "980 bytes", "12.4 KB", "3.1 MB" (1 KB = 1,024 bytes, as the 25 MB limit counts). */
export function sizeText(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return 'Unknown size';
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/**
 * A stored document's status in words. `ready` reads "Stored": the file is kept and can be
 * downloaded, and nothing has read or converted it. A failed or quarantined file stopped.
 */
export function documentStatus(status: string | null | undefined): { text: string; tone: DocumentTone } {
  switch (status) {
    case 'ready':
      return { text: 'Stored', tone: 'neutral' };
    case 'pending':
      return { text: 'Pending', tone: 'neutral' };
    case 'failed':
      return { text: 'Failed', tone: 'error' };
    case 'quarantined':
      return { text: 'Quarantined', tone: 'error' };
    default:
      return { text: sentenceCase(status) || 'Unknown', tone: 'neutral' };
  }
}
