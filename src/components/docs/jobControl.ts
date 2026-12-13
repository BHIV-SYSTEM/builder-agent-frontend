import { answerDefinite } from '../../services/artifacts';
import { errorCode } from '../../services/coding';
import { isFinalJob } from '../../services/documents';
import { documentFamily } from './format';
import { pollRetryText, pollStopText } from './jobs';
import type { ArtifactView } from '../../types/artifacts';
import type { DocumentJobView, JobRequest } from '../../types/documents';

/*
 * The decisions that control a document job, as pure functions (review fix G31): which job an
 * action starts, how a watch follows the job's views and poll errors, what a cancel's answer means,
 * and what happens once a job is final. The components and hooks only apply them, so these rules
 * are unit tested without a browser.
 */

// ------------------------------------------------------------------ start

/** The document actions, with their exact labels (contract 7). */
export const ACTION_LABELS = { read: 'Read', convert: 'Convert to Markdown', ocr: 'OCR' } as const;
export type RowAction = keyof typeof ACTION_LABELS;

/** The document tools of a stored document, by its type (contract 5.4): PDF, DOCX, images, OCR text. */
export function rowActions(item: Pick<ArtifactView, 'kind' | 'media_type' | 'extracted'>): RowAction[] {
  if (item.kind === 'ocr_text') return item.extracted ? ['read'] : [];
  switch (documentFamily(item.media_type)) {
    case 'pdf':
      return ['read', 'convert', 'ocr'];
    case 'docx':
      return ['read', 'convert'];
    case 'image':
      return ['read', 'ocr'];
    default:
      return [];
  }
}

/**
 * Read opens the reader at once when the text is stored (for an image: its manifest; an OCR text is
 * read directly); otherwise it first runs extract (manifest for an image) in a document job.
 */
export function readNeedsJob(item: Pick<ArtifactView, 'kind' | 'media_type' | 'extracted' | 'manifest_ready'>): boolean {
  if (item.kind === 'ocr_text') return false;
  return documentFamily(item.media_type) === 'image' ? !item.manifest_ready : !item.extracted;
}

/** The job an action starts: Read is extract (manifest for an image), Convert is Markdown, OCR is ocr. */
export function jobRequestFor(item: Pick<ArtifactView, 'id' | 'media_type'>, action: RowAction): JobRequest {
  if (action === 'convert') return { artifact_id: item.id, operation: 'convert', params: { target: 'markdown' } };
  if (action === 'ocr') return { artifact_id: item.id, operation: 'ocr', params: {} };
  return { artifact_id: item.id, operation: documentFamily(item.media_type) === 'image' ? 'manifest' : 'extract', params: {} };
}

type RowItem = Pick<ArtifactView, 'id' | 'kind' | 'media_type' | 'extracted' | 'manifest_ready'>;

/** What pressing an action does: open (or focus) the reader, wait for the row's job, or start a job. */
export type RowStart = { kind: 'reader'; focus: boolean } | { kind: 'wait' } | { kind: 'job'; request: JobRequest };

/**
 * Reading stored text needs no job, so it works while the row follows a job (review fix G35);
 * every other action waits until the row's job has ended.
 */
export function rowStart(item: RowItem, action: RowAction, state: { running: boolean; reading: boolean }): RowStart {
  if (action === 'read' && !readNeedsJob(item)) return { kind: 'reader', focus: state.reading };
  if (state.running) return { kind: 'wait' };
  return { kind: 'job', request: jobRequestFor(item, action) };
}

/**
 * An action button's state: disabled while the document is not stored (its status says why), while
 * a job may not start (the block's line says why), or while the row follows a job, except Read of
 * stored text (G35).
 */
export function rowActionState(
  item: RowItem,
  action: RowAction,
  state: { stored: boolean; running: boolean; blockId: string | null; statusId: string },
): { disabled: boolean; describedBy: string | undefined } {
  const needsJob = action !== 'read' || readNeedsJob(item);
  const describedBy = !state.stored ? state.statusId : needsJob && state.blockId ? state.blockId : undefined;
  return { disabled: !!describedBy || (needsJob && state.running), describedBy };
}

/** Why a request that starts a job did not start; `uncertain` is added when its answer was lost. */
export function startFailureText(prefix: string, error: unknown, uncertain: string): string {
  const message = error instanceof Error ? error.message : 'no answer';
  return `${prefix}${message}${answerDefinite(error) ? '' : uncertain}`;
}

// ------------------------------------------------------------------ follow

export interface JobWatchState {
  jobId: string | null;
  /** The last job view the server sent; null until the first answer. */
  job: DocumentJobView | null;
  /** Why the last poll did not answer (polling goes on unless `ended`). */
  pollError: string | null;
  /** Polling has ended: a final status, a definite refusal, or the view was shown directly. */
  ended: boolean;
}

export const IDLE_WATCH: JobWatchState = { jobId: null, job: null, pollError: null, ended: true };

export type WatchEvent =
  /** Start following a new job (any earlier one is no longer followed). */
  | { type: 'watch'; jobId: string }
  /** A poll answered with the job's view. */
  | { type: 'view'; jobId: string; job: DocumentJobView }
  /** A poll did not answer; `final` when the refusal is definite (polling ends). */
  | { type: 'poll_error'; jobId: string; error: unknown; final: boolean }
  /** A view the server answered directly (a cancel); polling ends. */
  | { type: 'show'; job: DocumentJobView }
  | { type: 'reset' };

/**
 * The watch state after an event. A view or poll error of a job that is no longer followed is
 * ignored; a view ends the watch only when its status is final, and an answer clears the last
 * poll error.
 */
export function followJob(state: JobWatchState, event: WatchEvent): JobWatchState {
  switch (event.type) {
    case 'watch':
      return { jobId: event.jobId, job: null, pollError: null, ended: false };
    case 'view':
      if (state.jobId !== event.jobId) return state;
      return { jobId: event.jobId, job: event.job, pollError: null, ended: isFinalJob(event.job.status) };
    case 'poll_error':
      if (state.jobId !== event.jobId) return state;
      return { ...state, pollError: event.final ? pollStopText(event.error) : pollRetryText(event.error), ended: event.final };
    case 'show':
      return { jobId: event.job.id, job: event.job, pollError: null, ended: true };
    case 'reset':
      return IDLE_WATCH;
  }
}

// ------------------------------------------------------------------ final

/** After a row's job is final: a success reads the list again, and a successful Read opens the reader. */
export function afterFinal(action: RowAction, final: Pick<DocumentJobView, 'status'>): { refresh: boolean; openReader: boolean } {
  const succeeded = final.status === 'succeeded';
  return { refresh: succeeded, openReader: succeeded && action === 'read' };
}

// ------------------------------------------------------------------ cancel

/** A cancel the server refused for good (for example 403: only the job's creator may cancel it). */
export const NOT_CANCELLED = 'Not cancelled: ';
/** A cancel whose answer was lost or not final: the job may or may not have stopped (review fix G32). */
export const CANCEL_UNCONFIRMED = 'The cancel was not confirmed: ';

export interface CancelNote {
  text: string;
  /** The answer was lost or not final; the note goes once the polled job is final. */
  unconfirmed: boolean;
}

/**
 * What a failed cancel request means. 409 job_finished: the job ended meanwhile and polling shows
 * how (no note). A definite refusal: not cancelled. Anything else: the cancel is not confirmed.
 */
export function cancelFailure(error: unknown): CancelNote | null {
  if (errorCode(error) === 'job_finished') return null;
  const message = error instanceof Error ? error.message : 'no answer';
  return answerDefinite(error)
    ? { text: NOT_CANCELLED + message, unconfirmed: false }
    : { text: CANCEL_UNCONFIRMED + message, unconfirmed: true };
}

/** The cancel note shown now: an unconfirmed one is cleared once the polled job is final (G32). */
export function cancelNoteText(note: CancelNote | null, job: Pick<DocumentJobView, 'status'> | null): string {
  if (!note) return '';
  if (note.unconfirmed && job && isFinalJob(job.status)) return '';
  return note.text;
}
