import { sentenceCase } from '../tasks/format';
import type { ArtifactView } from '../../types/artifacts';
import type { DocumentFilter } from './documentCommands';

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

// ------------------------------------------------------------------ step 1b

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const baseType = (mediaType: string | null | undefined) => (mediaType ?? '').split(';')[0].trim().toLowerCase();

/** What a stored file is, for choosing its document tools. */
export type DocumentFamily = 'pdf' | 'docx' | 'image' | 'other';
export function documentFamily(mediaType: string | null | undefined): DocumentFamily {
  const base = baseType(mediaType);
  if (base === 'application/pdf') return 'pdf';
  if (base === DOCX_TYPE) return 'docx';
  if (['image/png', 'image/jpeg', 'image/tiff', 'image/webp'].includes(base)) return 'image';
  return 'other';
}
export const isHtmlType = (mediaType: string | null | undefined) => baseType(mediaType) === 'text/html';
export const isMarkdownType = (mediaType: string | null | undefined) => baseType(mediaType) === 'text/markdown';

const KIND_LABELS: Record<string, string> = {
  upload: 'Upload',
  derived: 'Converted',
  ocr_text: 'OCR text',
  generated: 'Generated',
  export: 'Export',
  page_image: 'Page image',
};
/** A document's kind in words: an upload, or a job's output (Converted, OCR text, Generated, Export). */
export const kindLabel = (kind: string | null | undefined) => KIND_LABELS[kind ?? ''] ?? (sentenceCase(kind) || 'Unknown');

/**
 * Integrator decision C4: the stored sources of a generation (inline Markdown, the host-built brief
 * HTML) are the server's working inputs, not documents anyone added, so the list leaves them out.
 */
export const isGenerationSource = (item: Pick<ArtifactView, 'tool'>) => item.tool === 'inline_source' || item.tool === 'task_brief';

function typeMatches(filter: DocumentFilter, mediaType: string | null | undefined): boolean {
  const family = documentFamily(mediaType);
  switch (filter) {
    case 'all':
      return true;
    case 'pdf':
      return family === 'pdf';
    case 'docx':
      return family === 'docx';
    case 'images':
      return family === 'image';
    case 'images_pdfs':
      return family === 'image' || family === 'pdf';
    case 'html':
      return isHtmlType(mediaType);
  }
}

/**
 * Whether a listed document shows under a filter: by its own type, or by the type of the listed
 * document it was made from (so /docx shows a DOCX with its converted Markdown, and /ocr the OCR
 * texts of images and PDFs). HTML is any text/html document.
 */
export function matchesFilter(item: ArtifactView, filter: DocumentFilter, parent?: ArtifactView | null): boolean {
  return typeMatches(filter, item.media_type) || (!!parent && typeMatches(filter, parent.media_type));
}

/** The pages from the stored manifest, or a dash when there is none yet. */
export const pagesText = (pages: number | null | undefined) => (typeof pages === 'number' && pages >= 0 ? String(pages) : '—');
