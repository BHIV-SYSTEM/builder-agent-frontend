import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Download, RefreshCw, Trash2, Upload } from 'lucide-react';
import { Button } from '../common/Button';
import { Modal, preventRepeatedEnter } from '../common/Modal';
import { toneText } from '../coding/ui';
import { ApiError } from '../../services/api';
import { errorCode } from '../../services/coding';
import {
  answerDefinite,
  deleteArtifact,
  downloadArtifact,
  listArtifacts,
  refusalRule,
  uploadArtifact,
  uploadCheck,
  uploadOutcomeUncertain,
  UPLOAD_ACCEPT,
} from '../../services/artifacts';
import type { ArtifactView } from '../../types/artifacts';
import { documentStatus, documentTypeLabel, sizeText } from './format';

export const DOCUMENTS_TITLE = 'Documents';
export const UPLOAD_DOCUMENT = 'Upload document';
export const DROP_ZONE_TEXT = 'Drop a file here, or select this area to choose one.';
export const UPLOAD_HINT = 'PDF, DOCX, PNG, JPEG, TIFF or WebP, up to 25 MB.';
/**
 * Step 1a stores and returns files only. Read, Convert to Markdown and OCR are not shown until the
 * next step adds the document container; this line says so instead.
 */
export const CONTAINER_NOTE =
  'Builder stores each file as uploaded. Reading, converting to Markdown and OCR need the document container (coming in the next step).';
export const READ_ONLY_NOTE = "Only this task's creator and assigned builder can upload or delete documents.";
/** The page's own reason for controls an archived task disables (the server answers 409 task_archived). */
export const ARCHIVED_NOTE = 'Restore the archived task first.';
export const CANDIDATE_NOTE = 'Documents are available to builder accounts.';
export const EMPTY_TEXT = 'No documents are stored with this task yet.';
export const UNCERTAIN_UPLOAD =
  'It may have been stored: refresh the list before trying again. Choosing the same file again reuses its request key, so it is stored only once.';

export const DOCUMENTS_TITLE_ID = 'documents-title';
export const UPLOAD_BUTTON_ID = 'documents-upload';
export const DROP_INPUT_ID = 'documents-drop-input';
export const ARCHIVED_NOTE_ID = 'documents-archived';
const DROP_TEXT_ID = 'documents-drop-text';
const DROP_HINT_ID = 'documents-drop-hint';
const REFRESH_ID = 'documents-refresh';
const MORE_ID = 'documents-more';
export const DOCUMENTS_LIST_ID = 'documents-list';

const sheet = 'rounded-lg border border-surface-800 bg-surface-900 p-4 sm:p-5';
const alertClass = 'rounded-md border border-rose-800 bg-rose-950/30 px-4 py-3 text-sm text-rose-200';
const statusClass = 'rounded-md border border-surface-700 bg-surface-950 px-4 py-3 text-sm text-surface-100';

type ListState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  /** The server's document tools are switched off (503 feature_disabled): its words. */
  | { status: 'off'; message: string }
  | { status: 'ready'; items: ArtifactView[]; nextCursor: string | null };

type Message = { tone: 'error' | 'notice'; text: string };

/** A document's own ids: its buttons and the status that explains a disabled Download. */
const itemIds = (id: string) => ({
  download: `document-download-${id}`,
  remove: `document-delete-${id}`,
  status: `document-status-${id}`,
});

/** The confirmation before a soft delete, on the shared Modal (focus trap, Escape, focus return). */
export function DeleteDocumentDialog({
  item,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  item: ArtifactView;
  busy: boolean;
  error: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      id="delete-document-dialog"
      title={`Delete ${item.original_name}?`}
      description="The document leaves this task's list for everyone who can see the task, and it can no longer be downloaded. There is no undo."
      onClose={onClose}
      busy={busy}
      // The Delete button that opened the dialog is gone after a delete.
      returnFocus={() => [document.getElementById(UPLOAD_BUTTON_ID), document.getElementById(DOCUMENTS_TITLE_ID)]}
    >
      {error && (
        <p role="alert" className={alertClass}>
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="danger"
          loading={busy}
          icon={<Trash2 aria-hidden="true" className="h-4 w-4" />}
          onKeyDown={preventRepeatedEnter}
          onClick={onConfirm}
        >
          Delete document
        </Button>
      </div>
    </Modal>
  );
}

/**
 * The Documents tab of a task's records (WS7 step 1a): the documents stored with this task, each
 * with its name, type, size and status, and Download. Task editors (its creator and assigned
 * builder) also see Upload document, a keyboard-reachable drop zone and Delete; the server decides
 * every request and its refusal text is shown as it is. A candidate account sees only a note.
 */
export function DocumentsPanel({
  taskId,
  canEdit,
  candidate = false,
  archived = false,
  initialItems,
}: {
  taskId: string;
  /** The task's creator or assigned builder. Others read the list and download. */
  canEdit: boolean;
  /**
   * The task is archived: its documents can still be listed and downloaded, but Upload document
   * and Delete are disabled with the page's reason until the task is restored (review finding F4).
   */
  archived?: boolean;
  /** Candidate accounts have no document tools (the server answers 403); nothing is requested. */
  candidate?: boolean;
  /** Documents to start from, for rendering without a server (static tests); the panel still loads. */
  initialItems?: ArtifactView[];
}) {
  const [list, setList] = useState<ListState>(
    initialItems ? { status: 'ready', items: initialItems, nextCursor: null } : { status: 'loading' },
  );
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ArtifactView | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const live = useRef(true);
  const sequence = useRef(0);
  const listRef = useRef(list);
  listRef.current = list;
  const picker = useRef<HTMLInputElement>(null);
  // The control to give keyboard focus back to after the request it started (it was disabled meanwhile).
  const focusAfter = useRef<string | null>(null);

  const load = async (cursor: string | null = null) => {
    const seq = ++sequence.current;
    setRefreshing(true);
    if (listRef.current.status !== 'ready') setList({ status: 'loading' });
    try {
      const page = await listArtifacts({ taskId, cursor });
      if (!live.current || seq !== sequence.current) return;
      setList((current) => {
        const kept = cursor && current.status === 'ready' ? current.items : [];
        const seen = new Set(kept.map((item) => item.id));
        return {
          status: 'ready',
          items: [...kept, ...page.items.filter((item) => !seen.has(item.id))],
          nextCursor: page.next_cursor,
        };
      });
    } catch (error) {
      if (!live.current || seq !== sequence.current) return;
      const text = (error as Error).message;
      if (errorCode(error) === 'feature_disabled') setList({ status: 'off', message: text });
      // A list already shown stays: the failed read is reported beside it.
      else if (listRef.current.status === 'ready')
        setMessage({ tone: 'error', text: `${cursor ? 'More documents could not be loaded' : 'The list could not refresh'}: ${text}` });
      else setList({ status: 'error', message: text });
    } finally {
      if (live.current && seq === sequence.current) setRefreshing(false);
    }
  };

  useEffect(() => {
    live.current = true;
    if (!candidate) void load();
    return () => {
      live.current = false;
    };
    // The panel belongs to one task; the page remounts it for another.
  }, [taskId, candidate]);

  useEffect(() => {
    if (uploading || downloading || refreshing || !focusAfter.current) return;
    const target = document.getElementById(focusAfter.current) ?? document.getElementById(DOCUMENTS_TITLE_ID);
    focusAfter.current = null;
    if (!document.activeElement || document.activeElement === document.body) target?.focus();
  }, [uploading, downloading, refreshing]);

  const startFrom = (fallback: string) => {
    const active = document.activeElement as HTMLElement | null;
    focusAfter.current = active && active !== document.body && active.id ? active.id : fallback;
  };

  const onPick = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Cleared at once, so choosing the same file again (a retry) is a new choice.
    input.value = '';
    if (!file || uploading || archived) return;
    const reasons = uploadCheck(file);
    if (reasons.length) {
      setMessage({ tone: 'error', text: `${file.name} was not uploaded. ${reasons.join(' ')}` });
      return;
    }
    startFrom(UPLOAD_BUTTON_ID);
    setUploading(file.name);
    setMessage(null);
    try {
      const stored = await uploadArtifact(file, { taskId });
      if (!live.current) return;
      if (listRef.current.status === 'ready') {
        // Any list read still in flight may predate this upload: it no longer replaces the list.
        sequence.current += 1;
        setRefreshing(false);
        setList((current) =>
          current.status === 'ready'
            ? { ...current, items: [stored, ...current.items.filter((item) => item.id !== stored.id)] }
            : current,
        );
      } else void load();
      setMessage({ tone: 'notice', text: `Uploaded ${stored.original_name}.` });
    } catch (error) {
      if (!live.current) return;
      const text = (error as Error).message;
      const rule = refusalRule(error);
      setMessage({
        tone: 'error',
        text: uploadOutcomeUncertain(error)
          ? `The upload of ${file.name} was not confirmed: ${text} ${UNCERTAIN_UPLOAD}`
          : `${file.name} was not uploaded: ${text}${rule ? ` (rule: ${rule})` : ''}`,
      });
    } finally {
      if (live.current) setUploading(null);
    }
  };

  const download = async (item: ArtifactView) => {
    startFrom(itemIds(item.id).download);
    setDownloading(item.id);
    setMessage(null);
    try {
      await downloadArtifact(item);
      if (live.current) setMessage({ tone: 'notice', text: `Downloaded ${item.original_name}.` });
    } catch (error) {
      if (live.current)
        setMessage({ tone: 'error', text: `${item.original_name} was not downloaded: ${(error as Error).message}` });
    } finally {
      if (live.current) setDownloading(null);
    }
  };

  const forget = (id: string) =>
    setList((current) =>
      current.status === 'ready' ? { ...current, items: current.items.filter((item) => item.id !== id) } : current,
    );

  const remove = async () => {
    const item = pendingDelete;
    if (!item || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteArtifact(item.id);
      if (!live.current) return;
      forget(item.id);
      setPendingDelete(null);
      setMessage({ tone: 'notice', text: `Deleted ${item.original_name}.` });
    } catch (error) {
      if (!live.current) return;
      if (error instanceof ApiError && error.status === 404) {
        // Listed a moment ago: it was deleted meanwhile (perhaps by a lost earlier answer) or is out of reach.
        forget(item.id);
        setPendingDelete(null);
        setMessage({
          tone: 'notice',
          text: `${item.original_name} is no longer listed: it was already deleted, or this account can no longer see it.`,
        });
        return;
      }
      // Only a final answer (a 4xx, or 503 feature_disabled) settles it; a lost answer or another 5xx
      // (such as 503 storage_unavailable, which may follow a commit) leaves the outcome unknown.
      const uncertain = !answerDefinite(error);
      setDeleteError(
        `Not deleted: ${(error as Error).message}${uncertain ? ' Refresh the list to check whether it was deleted.' : ''}`,
      );
    } finally {
      if (live.current) setDeleting(false);
    }
  };

  if (candidate) return <p className="max-w-prose text-base text-surface-300">{CANDIDATE_NOTE}</p>;

  const off = list.status === 'off';
  const uploads = canEdit && !off;
  return (
    <div className={sheet}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={DOCUMENTS_TITLE_ID} tabIndex={-1} className="text-lg font-semibold text-white">
            {DOCUMENTS_TITLE}
          </h3>
          {!off && <p className="mt-1 max-w-prose text-sm text-surface-300">{CONTAINER_NOTE}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {uploads && (
            <Button
              id={UPLOAD_BUTTON_ID}
              type="button"
              variant="secondary"
              icon={<Upload aria-hidden="true" className="h-4 w-4" />}
              loading={!!uploading}
              disabled={archived}
              aria-describedby={archived ? ARCHIVED_NOTE_ID : undefined}
              onClick={() => picker.current?.click()}
            >
              {UPLOAD_DOCUMENT}
            </Button>
          )}
          <Button
            id={REFRESH_ID}
            type="button"
            variant="ghost"
            icon={<RefreshCw aria-hidden="true" className="h-4 w-4" />}
            loading={refreshing}
            onClick={() => {
              startFrom(REFRESH_ID);
              setMessage(null);
              void load();
            }}
          >
            Refresh
          </Button>
        </div>
      </div>

      {uploads && archived && (
        <p id={ARCHIVED_NOTE_ID} className="mt-3 max-w-prose text-sm text-surface-300">
          {ARCHIVED_NOTE}
        </p>
      )}
      {uploads && !archived && (
        // The file input covers the zone (transparent): a click, Enter or Space opens the file chooser,
        // and a file dropped on the zone lands on the input itself, so no drag handling is needed here.
        <div className="relative mt-4 rounded-lg border-2 border-dashed border-surface-600 bg-surface-950 px-4 py-6 text-center hover:border-surface-500 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-400">
          <input
            ref={picker}
            id={DROP_INPUT_ID}
            type="file"
            accept={UPLOAD_ACCEPT}
            aria-labelledby={DROP_TEXT_ID}
            aria-describedby={DROP_HINT_ID}
            disabled={!!uploading}
            onChange={(event) => void onPick(event)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          />
          <p id={DROP_TEXT_ID} className="text-base text-surface-200">
            {DROP_ZONE_TEXT}
          </p>
          <p id={DROP_HINT_ID} className="mt-1 text-sm text-surface-400">
            {UPLOAD_HINT}
          </p>
        </div>
      )}
      {!canEdit && !off && <p className="mt-3 max-w-prose text-sm text-surface-300">{READ_ONLY_NOTE}</p>}

      {uploading && (
        <p role="status" className={`mt-4 ${statusClass}`}>
          Uploading {uploading}…
        </p>
      )}
      {message && (
        <p role={message.tone === 'error' ? 'alert' : 'status'} className={`mt-4 ${message.tone === 'error' ? alertClass : statusClass}`}>
          {message.text}
        </p>
      )}

      {list.status === 'loading' && (
        <p role="status" className="mt-4 text-sm text-surface-300">
          Loading documents…
        </p>
      )}
      {list.status === 'error' && (
        <p role="alert" className={`mt-4 ${alertClass}`}>
          Documents could not be loaded: {list.message} Use Refresh to try again.
        </p>
      )}
      {list.status === 'off' && (
        <p role="status" className="mt-4 text-base text-surface-300">
          {list.message}
        </p>
      )}
      {list.status === 'ready' &&
        (list.items.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-surface-700 p-4 text-sm text-surface-300">{EMPTY_TEXT}</p>
        ) : (
          <ul id={DOCUMENTS_LIST_ID} aria-labelledby={DOCUMENTS_TITLE_ID} className="mt-4 divide-y divide-surface-800 border-t border-surface-800">
            {list.items.map((item) => {
              const ids = itemIds(item.id);
              const status = documentStatus(item.status);
              const stored = item.status === 'ready';
              return (
                <li
                  key={item.id}
                  data-artifact-id={item.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="break-all text-base font-medium text-surface-100">{item.original_name}</p>
                    <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      <div className="flex gap-x-1.5">
                        <dt className="text-surface-400">Type</dt>
                        <dd className="text-surface-200">{documentTypeLabel(item.media_type)}</dd>
                      </div>
                      <div className="flex gap-x-1.5">
                        <dt className="text-surface-400">Size</dt>
                        <dd className="text-surface-200">{sizeText(item.bytes)}</dd>
                      </div>
                      <div className="flex gap-x-1.5">
                        <dt className="text-surface-400">Status</dt>
                        <dd id={ids.status} className={toneText[status.tone]}>
                          {status.text}
                        </dd>
                      </div>
                    </dl>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      id={ids.download}
                      type="button"
                      size="sm"
                      variant="secondary"
                      icon={<Download aria-hidden="true" className="h-4 w-4" />}
                      loading={downloading === item.id}
                      // One download at a time; a file that is not stored cannot be downloaded.
                      disabled={!stored || (downloading !== null && downloading !== item.id)}
                      aria-label={`Download ${item.original_name}`}
                      aria-describedby={stored ? undefined : ids.status}
                      onClick={() => void download(item)}
                    >
                      Download
                    </Button>
                    {canEdit && (
                      <Button
                        id={ids.remove}
                        type="button"
                        size="sm"
                        variant="danger-outline"
                        icon={<Trash2 aria-hidden="true" className="h-4 w-4" />}
                        aria-label={`Delete ${item.original_name}`}
                        disabled={archived}
                        aria-describedby={archived ? ARCHIVED_NOTE_ID : undefined}
                        onClick={() => {
                          setDeleteError('');
                          setPendingDelete(item);
                        }}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ))}
      {list.status === 'ready' && list.nextCursor && (
        <Button
          id={MORE_ID}
          type="button"
          variant="secondary"
          className="mt-4"
          loading={refreshing}
          onClick={() => {
            startFrom(MORE_ID);
            void load(list.nextCursor);
          }}
        >
          Show more documents
        </Button>
      )}

      {pendingDelete && (
        <DeleteDocumentDialog
          item={pendingDelete}
          busy={deleting}
          error={deleteError}
          onConfirm={() => void remove()}
          onClose={() => {
            if (!deleting) setPendingDelete(null);
          }}
        />
      )}
    </div>
  );
}
