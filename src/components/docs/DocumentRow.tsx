import { useEffect, useRef, useState } from 'react';
import { BookOpen, Download, FileText, ScanText, Trash2, X } from 'lucide-react';
import { Button } from '../common/Button';
import { toneText } from '../coding/ui';
import { cancelJob, createJob } from '../../services/documents';
import { DOCUMENTS_HEADING_ID } from './documentCommands';
import { useDocumentJob } from './hooks';
import { DocumentReader, readerIds } from './DocumentReader';
import { documentStatus, documentTypeLabel, kindLabel, pagesText, sizeText } from './format';
import {
  ACTION_LABELS,
  afterFinal,
  cancelFailure,
  cancelNoteText,
  rowActions,
  rowActionState,
  rowStart,
  startFailureText,
  type CancelNote,
  type RowAction,
} from './jobControl';
import { CACHED_NOTE, jobOutputLabel, jobStatusText, jobTone, outputLabel, UNCERTAIN_JOB_START, warningTexts } from './jobs';
import type { ArtifactView } from '../../types/artifacts';
import type { DocumentJobView, RuntimeOrigin } from '../../types/documents';

// The action rules moved to jobControl.ts (review fix G31); re-exported for the existing imports.
export { ACTION_LABELS, jobRequestFor, readNeedsJob, rowActions, type RowAction } from './jobControl';

/** The server's exact refusal for a reader who is not a task editor (403 not_task_editor on a job). */
export const NOT_TASK_EDITOR = "Only the task creator or its assigned builder can run document tools on this task's documents.";
/** An OCR job that succeeded without an output says so, followed by its warnings' texts. */
export const OCR_NOTHING_STORED = 'No OCR text was stored.';
/** The panel heading: where focus goes when a control that started a job no longer exists. */
export const DOCUMENTS_TITLE_ID = DOCUMENTS_HEADING_ID;
/** The panel's "Restore the archived task first." line, which disabled controls point to. */
export const ARCHIVED_NOTE_ID = 'documents-archived';

/** A document's ids: its buttons, its status (the reason a stored-file action is disabled) and its job line. */
export const rowIds = (id: string) => ({
  download: `document-download-${id}`,
  remove: `document-delete-${id}`,
  status: `document-status-${id}`,
  read: `document-read-${id}`,
  convert: `document-convert-${id}`,
  ocr: `document-ocr-${id}`,
  job: `document-job-${id}`,
  cancel: `document-cancel-${id}`,
});

/** Why actions that start a job are disabled, and the element that says so (aria-describedby). */
export interface ToolsBlock {
  text: string;
  id: string;
}

export interface DocumentRowProps {
  item: ArtifactView;
  /** The listed document this one was made from (a job's input), if any. */
  parent: ArtifactView | null;
  /** A task editor: may delete and start document jobs. */
  canEdit: boolean;
  archived: boolean;
  /** Why job actions are disabled now (null when they may start). Reading stored text never needs a job. */
  block: ToolsBlock | null;
  /** GET /documents/runtime's origin, for the running text (integrator decision C1). */
  origin: RuntimeOrigin | null;
  /** The reader is open on this document. */
  reading: boolean;
  /** The document being downloaded (one at a time), or null. */
  downloading: string | null;
  onDownload: (item: ArtifactView) => void;
  onDelete: (item: ArtifactView) => void;
  onRead: (item: ArtifactView) => void;
  onCloseReader: () => void;
  /** A job succeeded: read the list again (its outputs, pages and stored text). */
  onChanged: () => void;
  /** A job's view in a static render (tests). */
  initialJob?: { action: RowAction; job: DocumentJobView };
}

const ICONS: Record<RowAction, JSX.Element> = {
  read: <BookOpen aria-hidden="true" className="h-4 w-4" />,
  convert: <FileText aria-hidden="true" className="h-4 w-4" />,
  ocr: <ScanText aria-hidden="true" className="h-4 w-4" />,
};

/**
 * One document in the task's Documents tab: its name and facts, what it was made from, the honest
 * label of an output (C2), its document tools (Read, Convert to Markdown, OCR by type), Download and
 * Delete, and the status of the job it started, polled until the job ends. "Done" is shown only from
 * a succeeded job view; nothing here is ever green.
 */
export function DocumentRow({
  item,
  parent,
  canEdit,
  archived,
  block,
  origin,
  reading,
  downloading,
  onDownload,
  onDelete,
  onRead,
  onCloseReader,
  onChanged,
  initialJob,
}: DocumentRowProps) {
  const ids = rowIds(item.id);
  const job = useDocumentJob();
  const [action, setAction] = useState<RowAction | null>(initialJob?.action ?? null);
  const [starting, setStarting] = useState<RowAction | null>(null);
  const [problem, setProblem] = useState('');
  const [cancelNote, setCancelNote] = useState<CancelNote | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const pressed = useRef<string | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const view = job.job ?? (job.jobId ? null : (initialJob?.job ?? null));
  // Following a job this row started until it ends (a static render's in-progress job included).
  const following =
    job.jobId !== null ? !job.ended : !!initialJob && (initialJob.job.status === 'queued' || initialJob.job.status === 'running');
  const running = starting !== null || following;
  const actions = rowActions(item);
  const stored = item.status === 'ready';
  const status = documentStatus(item.status);
  const label = outputLabel(item);

  // A button is disabled while its job runs, which drops keyboard focus to the page: give it back
  // when the job ends (unless the reader took it, or the person has moved on).
  useEffect(() => {
    if (running || !pressed.current) return;
    const id = pressed.current;
    pressed.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    const target = document.getElementById(id) as HTMLButtonElement | null;
    (target && !target.disabled ? target : document.getElementById(DOCUMENTS_TITLE_ID))?.focus();
  }, [running]);

  const finished = (which: RowAction, final: DocumentJobView) => {
    const next = afterFinal(which, final);
    if (next.refresh) onChanged();
    if (next.openReader) onRead(item);
  };

  const start = async (which: RowAction) => {
    const plan = rowStart(item, which, { running, reading });
    if (plan.kind === 'wait') return;
    if (plan.kind === 'reader') {
      // Stored text needs no job, also while this row follows one (review fix G35).
      if (plan.focus) document.getElementById(readerIds(item.id).title)?.focus();
      else onRead(item);
      return;
    }
    pressed.current = ids[which];
    setStarting(which);
    setAction(which);
    setProblem('');
    setCancelNote(null);
    job.reset();
    try {
      const accepted = await createJob(plan.request);
      if (!live.current) return;
      job.watch(accepted.job_id, (final) => finished(which, final));
    } catch (error) {
      if (!live.current) return;
      setProblem(startFailureText(`${ACTION_LABELS[which]} did not start: `, error, UNCERTAIN_JOB_START));
    } finally {
      if (live.current) setStarting(null);
    }
  };

  // The job this row started and is still following (a static render's in-progress job included).
  const watchedId = job.jobId ?? initialJob?.job.id ?? null;
  const cancel = async () => {
    if (!watchedId || cancelling) return;
    setCancelling(true);
    setCancelNote(null);
    try {
      const cancelled = await cancelJob(watchedId);
      if (live.current) job.show(cancelled);
    } catch (error) {
      // Finished meanwhile (409 job_finished): polling shows how it ended. A lost answer: the job
      // may have stopped, so the note says the cancel is not confirmed until polling shows it (G32).
      if (live.current) setCancelNote(cancelFailure(error));
    } finally {
      if (live.current) setCancelling(false);
    }
  };

  const cancellable = !!view && !!watchedId && following && (view.status === 'queued' || view.status === 'running');
  const warnings = view?.status === 'succeeded' ? warningTexts(view) : [];
  const ocrEmpty = view?.status === 'succeeded' && view.operation === 'ocr' && view.outputs.length === 0;
  const jobLabel = view ? jobOutputLabel(view) : null;
  const lineShown = (!!view && !!action) || !!job.pollError;
  const cancelText = cancelNoteText(cancelNote, view);

  return (
    <li data-artifact-id={item.id} className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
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
              <dt className="text-surface-400">Pages</dt>
              <dd className="text-surface-200">{pagesText(item.pages)}</dd>
            </div>
            <div className="flex gap-x-1.5">
              <dt className="text-surface-400">Status</dt>
              <dd id={ids.status} className={toneText[status.tone]}>
                {status.text}
              </dd>
            </div>
            {item.kind !== 'upload' && (
              <div className="flex gap-x-1.5">
                <dt className="text-surface-400">Kind</dt>
                <dd className="text-surface-200">{kindLabel(item.kind)}</dd>
              </div>
            )}
          </dl>
          {parent && <p className="mt-1 break-all text-sm text-surface-300">From {parent.original_name}</p>}
          {label && <p className="mt-1 max-w-prose text-sm font-medium text-amber-300">{label}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {actions.map((which) => {
            const state = rowActionState(item, which, { stored, running, blockId: block?.id ?? null, statusId: ids.status });
            return (
              <Button
                key={which}
                id={ids[which]}
                type="button"
                size="sm"
                variant="secondary"
                icon={ICONS[which]}
                loading={running && action === which}
                disabled={state.disabled}
                aria-label={`${ACTION_LABELS[which]} ${item.original_name}`}
                aria-describedby={state.describedBy}
                onClick={() => void start(which)}
              >
                {ACTION_LABELS[which]}
              </Button>
            );
          })}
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
            onClick={() => onDownload(item)}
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
              onClick={() => onDelete(item)}
            >
              Delete
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        {/* The job's status line, announced politely as it changes (contract 7). It stays in the
            accessibility tree while empty (visually hidden), so its first status is announced too. */}
        <div id={ids.job} role="status" aria-live="polite" className={lineShown ? 'mt-2 min-w-0 flex-1 space-y-1 text-sm' : 'sr-only'}>
          {view && action && (
            <p className={view.status === 'failed' || view.status === 'timed_out' ? toneText[jobTone(view.status)] : 'text-surface-100'}>
              <span className="font-medium">{ACTION_LABELS[action]}:</span>{' '}
              <span data-job-status="">{jobStatusText(view, origin)}</span>
            </p>
          )}
          {view?.status === 'succeeded' && view.evidence?.cached === true && <p className="text-surface-300">{CACHED_NOTE}</p>}
          {jobLabel && <p className="max-w-prose font-medium text-amber-300">{jobLabel}</p>}
          {ocrEmpty && <p className="text-surface-200">{OCR_NOTHING_STORED}</p>}
          {warnings.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-5 text-surface-300">
              {warnings.map((text, index) => (
                <li key={index}>{text}</li>
              ))}
            </ul>
          )}
          {job.pollError && <p className="text-surface-300">{job.pollError}</p>}
        </div>
        {cancellable && action && (
          <Button
            id={ids.cancel}
            type="button"
            size="sm"
            variant="outline"
            className="mt-2"
            icon={<X aria-hidden="true" className="h-4 w-4" />}
            loading={cancelling}
            aria-label={`Cancel ${ACTION_LABELS[action]} of ${item.original_name}`}
            onClick={() => void cancel()}
          >
            Cancel
          </Button>
        )}
      </div>
      {problem && (
        <p role="alert" className="mt-2 rounded-md border border-rose-800 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">
          {problem}
        </p>
      )}
      {cancelText && (
        <p role="alert" className="mt-2 rounded-md border border-rose-800 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">
          {cancelText}
        </p>
      )}
      {reading && <DocumentReader item={item} onClose={onCloseReader} />}
    </li>
  );
}
