import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { Button } from '../common/Button';
import { FIELD_CLASS, FIELD_HINT_CLASS, FIELD_LABEL_CLASS } from '../common/fieldStyles';
import { getManifest, readArtifact } from '../../services/artifacts';
import { DOCUMENTS_HEADING_ID } from './documentCommands';
import { DOUBLE_LABEL, DOUBLE_TOOL_PREFIX, OCR_LABEL, outputLabel } from './jobs';
import { documentFamily } from './format';
import type { ArtifactView } from '../../types/artifacts';
import type { ArtifactRead, DocumentManifest } from '../../types/documents';

export const READER_CLOSE = 'Close reader';
export const NEXT_PART = 'Next part';
export const WHOLE_DOCUMENT = 'Whole document';
export const NO_TEXT = 'This part has no text.';
/** An image has no text of its own: its OCR text is a new document in the list. */
export const IMAGE_NOTE = 'An image has no text layer here. Use OCR: its text is added to the list as a new document you can read.';
export const readerIds = (id: string) => ({
  region: `document-reader-${id}`,
  title: `document-reader-title-${id}`,
  text: `document-reader-text-${id}`,
  page: `document-reader-page-${id}`,
});

const sheet = 'mt-3 space-y-4 rounded-lg border border-surface-700 bg-surface-950 p-4';
const alertClass = 'rounded-md border border-rose-800 bg-rose-950/30 px-3 py-2 text-sm text-rose-200';

type ManifestState = { status: 'none' } | { status: 'loading' } | { status: 'ready'; manifest: DocumentManifest } | { status: 'error'; message: string };
type PartState =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'ready'; read: ArtifactRead; anchor: string | null; index: number }
  | { status: 'error'; message: string };

const TYPE_NAMES: Record<string, string> = { pdf: 'PDF', docx: 'DOCX', image: 'Image' };
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? String(value) : null);

/**
 * A page-range string as the container wrote it ("none" when empty). A long one is cut by the
 * container ("1,3,5 and 458 more ranges"); the page count it then adds is shown beside it.
 */
function rangeFact(ranges: string, total: unknown): string {
  const pages = typeof total === 'number' && Number.isInteger(total) && total >= 0 ? total : null;
  const shown = ranges || 'none';
  return pages === null ? shown : `${shown} (${pages} ${pages === 1 ? 'page' : 'pages'})`;
}

/** The manifest as label and value pairs, plain text only (its values come from the container). */
export function manifestFacts(manifest: DocumentManifest): [string, string][] {
  const facts: [string, string][] = [];
  if (typeof manifest.type === 'string' && manifest.type) facts.push(['Type', TYPE_NAMES[manifest.type] ?? manifest.type]);
  if (typeof manifest.title === 'string' && manifest.title.trim()) facts.push(['Title', manifest.title.trim()]);
  const pages = count(manifest.pages);
  if (pages) facts.push(['Pages', pages]);
  const sections = count(manifest.sections);
  if (sections) facts.push(['Sections', sections]);
  const words = count(manifest.words);
  if (words) facts.push(['Words', words]);
  const images = count(manifest.images);
  if (images) facts.push(['Images', images]);
  const tables = Array.isArray(manifest.tables) ? manifest.tables : [];
  facts.push(['Tables', count(manifest.tables_total) ?? String(tables.length)]);
  if (typeof manifest.text_pages === 'string') facts.push(['Pages with text', rangeFact(manifest.text_pages, manifest.text_pages_total)]);
  if (typeof manifest.no_text_pages === 'string')
    facts.push(['Pages without text', rangeFact(manifest.no_text_pages, manifest.no_text_pages_total)]);
  const warnings = Array.isArray(manifest.warnings) ? manifest.warnings.filter((item) => typeof item === 'string') : [];
  facts.push(['Warnings', warnings.length ? warnings.join(', ') : 'none']);
  return facts;
}

/** Outline entries and tables that name a part to jump to (`?anchor=`). */
export function manifestParts(manifest: DocumentManifest | null): { anchor: string; label: string; level: number }[] {
  if (!manifest) return [];
  const parts: { anchor: string; label: string; level: number }[] = [];
  const seen = new Set<string>();
  for (const entry of Array.isArray(manifest.outline) ? manifest.outline : []) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !entry[0]) continue;
    const [anchor, level, title] = entry;
    parts.push({ anchor, label: (typeof title === 'string' && title.trim()) || anchor, level: level === 2 ? 2 : 1 });
    seen.add(anchor);
  }
  for (const table of Array.isArray(manifest.tables) ? manifest.tables : []) {
    if (!Array.isArray(table) || typeof table[0] !== 'string' || !table[0]) continue;
    const [anchor, rows, columns] = table;
    // A PDF names a table by its page: one jump per page is enough.
    if (seen.has(anchor)) continue;
    seen.add(anchor);
    parts.push({ anchor, label: `Table ${anchor} (${rows} rows, ${columns} columns)`, level: 1 });
  }
  return parts;
}

/**
 * One part of a document's stored text, in a keyboard-scrollable region. It is plain text: React
 * escapes it, so markup in a document (a `<script>` included) is shown as text and never runs.
 */
export function ReaderText({ id, name, text }: { id: string; name: string; text: string }) {
  return (
    <div
      id={id}
      role="region"
      aria-label={`Text of ${name}`}
      tabIndex={0}
      className="max-h-96 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-surface-800 bg-surface-900 p-3 text-sm text-surface-100"
    >
      {text || NO_TEXT}
    </div>
  );
}

/**
 * The reader of one stored document (WS7 step 1b): the manifest summary, then the stored text by
 * parts (GET /artifacts/{id}/read; Next part follows the server's cursor with the same anchor;
 * outline entries, tables and pages jump with ?anchor=). Text is shown as text, never as HTML.
 * Reads never start a document job. Focus moves to its heading when it opens for the person who
 * asked for it; Close reader gives focus back to the document's Read button.
 */
export function DocumentReader({ item, onClose }: { item: ArtifactView; onClose: () => void }) {
  const ids = readerIds(item.id);
  const family = documentFamily(item.media_type);
  const ocrText = item.kind === 'ocr_text';
  const image = family === 'image';
  const [manifest, setManifest] = useState<ManifestState>(ocrText ? { status: 'none' } : { status: 'loading' });
  const [part, setPart] = useState<PartState>(image ? { status: 'none' } : { status: 'loading' });
  const [page, setPage] = useState('');
  const live = useRef(true);
  const sequence = useRef(0);
  const nextPressed = useRef(false);

  const load = async (anchor: string | null, cursor: string | null, index: number) => {
    const seq = ++sequence.current;
    setPart({ status: 'loading' });
    try {
      const read = await readArtifact(item.id, { anchor, cursor });
      if (!live.current || seq !== sequence.current) return;
      setPart({ status: 'ready', read, anchor, index });
    } catch (error) {
      if (!live.current || seq !== sequence.current) return;
      setPart({ status: 'error', message: (error as Error).message });
    }
  };

  useEffect(() => {
    live.current = true;
    const heading = document.getElementById(ids.title);
    const active = document.activeElement;
    if (!active || active === document.body || active.id === `document-read-${item.id}`) heading?.focus();
    if (!ocrText)
      getManifest(item.id).then(
        (value) => live.current && setManifest({ status: 'ready', manifest: value }),
        (error: unknown) => live.current && setManifest({ status: 'error', message: (error as Error).message }),
      );
    if (!image) void load(null, null, 1);
    return () => {
      live.current = false;
    };
    // One reader per document; the panel remounts it for another.
  }, [item.id]);

  // "Next part" is disabled while the part loads; keyboard focus goes to the new text, not the page.
  useEffect(() => {
    if (part.status === 'loading' || !nextPressed.current) return;
    nextPressed.current = false;
    if (!document.activeElement || document.activeElement === document.body) document.getElementById(ids.text)?.focus();
  }, [part.status]);

  const close = () => {
    onClose();
    window.setTimeout(() => {
      const target = document.getElementById(`document-read-${item.id}`) as HTMLButtonElement | null;
      (target && !target.disabled ? target : document.getElementById(DOCUMENTS_HEADING_ID))?.focus();
    }, 0);
  };

  const ready = manifest.status === 'ready' ? manifest.manifest : null;
  const double =
    (typeof item.tool_version === 'string' && item.tool_version.startsWith(DOUBLE_TOOL_PREFIX)) ||
    (typeof ready?.tool_version === 'string' && ready.tool_version.startsWith(DOUBLE_TOOL_PREFIX)) ||
    ready?.type === 'offline_test_double';
  const label = double ? DOUBLE_LABEL : ocrText ? (outputLabel(item) === OCR_LABEL ? OCR_LABEL : null) : null;
  const parts = manifestParts(ready);
  const pages = typeof ready?.pages === 'number' && ready.pages > 1 && family === 'pdf' ? ready.pages : 0;
  const current = part.status === 'ready' ? part : null;

  const jump = (event: FormEvent) => {
    event.preventDefault();
    const number = Number(page);
    if (Number.isInteger(number) && number >= 1 && number <= pages) void load(`p${number}`, null, 1);
  };

  return (
    <section id={ids.region} aria-labelledby={ids.title} className={sheet}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h4 id={ids.title} tabIndex={-1} className="min-w-0 break-all text-base font-semibold text-white">
          Reading {item.original_name}
        </h4>
        <Button type="button" size="sm" variant="outline" icon={<X aria-hidden="true" className="h-4 w-4" />} onClick={close}>
          {READER_CLOSE}
        </Button>
      </div>
      {label && <p className="max-w-prose text-sm font-medium text-amber-300">{label}</p>}

      {manifest.status === 'loading' && (
        <p role="status" className={FIELD_HINT_CLASS}>
          Loading the manifest…
        </p>
      )}
      {manifest.status === 'error' && (
        <p role="alert" className={alertClass}>
          The manifest could not be loaded: {manifest.message}
        </p>
      )}
      {ready && (
        <div>
          <h5 className="text-sm font-semibold text-surface-200">Manifest</h5>
          <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2" data-testid="document-manifest">
            {manifestFacts(ready).map(([name, value]) => (
              <div key={name} className="flex min-w-0 gap-x-1.5">
                <dt className="shrink-0 text-surface-400">{name}</dt>
                <dd className="min-w-0 break-words text-surface-100">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {image ? (
        <p className="max-w-prose text-sm text-surface-300">{IMAGE_NOTE}</p>
      ) : (
        <div className="space-y-3">
          {(parts.length > 0 || pages > 0) && (
            <div className="space-y-2">
              <h5 className="text-sm font-semibold text-surface-200">Parts</h5>
              <ul aria-label={`Parts of ${item.original_name}`} className="flex flex-wrap gap-2">
                <li>
                  <Button type="button" size="sm" variant="ghost" onClick={() => void load(null, null, 1)}>
                    {WHOLE_DOCUMENT}
                  </Button>
                </li>
                {parts.map((entry) => (
                  <li key={entry.anchor} className={entry.level === 2 ? 'pl-3' : undefined}>
                    <Button type="button" size="sm" variant="ghost" onClick={() => void load(entry.anchor, null, 1)}>
                      <span className="break-all">{entry.label}</span>
                      <span className="font-mono text-[13px] text-surface-400">{entry.anchor}</span>
                    </Button>
                  </li>
                ))}
              </ul>
              {pages > 0 && (
                <form onSubmit={jump} className="flex flex-wrap items-end gap-2">
                  <div>
                    <label htmlFor={ids.page} className={FIELD_LABEL_CLASS}>
                      Page (1 to {pages})
                    </label>
                    <input
                      id={ids.page}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={pages}
                      value={page}
                      onChange={(event) => setPage(event.target.value)}
                      className={`${FIELD_CLASS} mt-1 w-28 py-1.5`}
                    />
                  </div>
                  <Button type="submit" size="sm" variant="secondary">
                    Show page
                  </Button>
                </form>
              )}
            </div>
          )}

          <div className="space-y-2">
            <h5 className="text-sm font-semibold text-surface-200">
              Text{current ? `: ${current.anchor ?? 'whole document'} (part ${current.index})` : ''}
            </h5>
            {part.status === 'loading' && (
              <p role="status" className={FIELD_HINT_CLASS}>
                Loading the text…
              </p>
            )}
            {part.status === 'error' && (
              <p role="alert" className={alertClass}>
                The text could not be loaded: {part.message}
              </p>
            )}
            {current && (
              <>
                <p className={FIELD_HINT_CLASS} data-testid="document-token-estimate">
                  Token estimate: {current.read.token_estimate} (characters ÷ 4)
                  {current.read.anchors.length ? `. Covers ${current.read.anchors.join(', ')}.` : '.'}
                </p>
                <ReaderText id={ids.text} name={item.original_name} text={current.read.text} />
                {current.read.next_cursor && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    icon={<ChevronRight aria-hidden="true" className="h-4 w-4" />}
                    onClick={() => {
                      nextPressed.current = true;
                      void load(current.anchor, current.read.next_cursor, current.index + 1);
                    }}
                  >
                    {NEXT_PART}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
