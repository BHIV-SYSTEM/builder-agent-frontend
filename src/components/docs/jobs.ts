import { sentenceCase } from '../tasks/format';
import { ApiError } from '../../services/api';
import { answerDefinite } from '../../services/artifacts';
import { getJob, isFinalJob } from '../../services/documents';
import type { ArtifactView } from '../../types/artifacts';
import type { DocumentJobView, DocumentRuntime, JobEvidence, RuntimeOrigin } from '../../types/documents';

/*
 * Document job wording and polling (Stage 2 part 1 contract section 7; integrator decisions C1 and
 * C2 of 13 Dec 2026). The texts are exact and asserted by tests: do not reword them. A result is
 * shown only from a job view whose status is final, never from the 202 answer that started it.
 */

/** The exact status texts (contract 7; C1 adds the double's running text). */
export const JOB_TEXT = {
  queued: 'Queued',
  running: 'Running in the document container',
  runningDouble: 'Running in the offline test double',
  done: 'Done',
  doneDouble: 'Done (offline test double)',
  failed: 'Failed: ',
  timedOut: 'Timed out',
  cancelled: 'Cancelled',
} as const;

/** When a failed job carries no text (it always should): never left blank. */
export const NO_FAILURE_TEXT = 'the server gave no reason.';

/** C2: an OCR text made by the real document container (RapidOCR with PP-OCR models). */
export const OCR_LABEL = 'OCR text from RapidOCR (PP-OCR models). Accuracy is not checked for this document.';
/** C2: anything the offline test double made; it never shows the OCR label or container wording. */
export const DOUBLE_LABEL =
  'Made by the offline test double: fixed test text, not a reading, conversion or OCR of your document.';
/** The double's tool version prefix on the artifacts it made (backend results.DOUBLE_TOOL_VERSION). */
export const DOUBLE_TOOL_PREFIX = 'bhiv-docs-offline-double/';
/** The real container's tool version prefix (`bhiv-docs/<x.y.z>+r.<8 hex>...`). */
export const CONTAINER_TOOL_PREFIX = 'bhiv-docs/';
/** A cached job reused an earlier identical job's stored result (`evidence.cached`). */
export const CACHED_NOTE = 'Reused the stored result of an earlier identical job.';
/**
 * A request that starts a job and whose answer was lost (or a 5xx that is not final): the job may
 * exist. The same request keeps its request key (F3), so trying again cannot start it twice. Used
 * where a retry is always the same request (a document's Read, Convert to Markdown and OCR).
 */
export const UNCERTAIN_JOB_START = ' It may have started: trying again reuses its request key, so it does not start twice.';
/** Brief as PDF: a changed task is a new request with a new key (review fix G24). */
export const UNCERTAIN_BRIEF_START =
  ' It may have started: trying again before the task changes reuses its request key, so it does not start twice.';
/** An Editor export: edited text is a new request with a new key (review fix G25). */
export const UNCERTAIN_EXPORT_START =
  ' It may have started: exporting the same text again reuses its request key, so it does not start twice. Edited text is a new export.';
/** Import document: the upload's key ended with its answer, so a retry uploads again (review fix G25). */
export const UNCERTAIN_IMPORT_START = ' It may have started. Importing again uploads the file again.';
/** The runtime is the labelled offline double (browser tests): say so wherever jobs can start. */
export const DOUBLE_RUNTIME_NOTE =
  'This server runs document jobs in the offline test double, not the document container: every result is fixed test text.';

export const isDoubleEvidence = (evidence: JobEvidence | null | undefined) => evidence?.origin === 'offline_test_double';
export const isDoubleArtifact = (item: Pick<ArtifactView, 'tool_version'>) =>
  typeof item.tool_version === 'string' && item.tool_version.startsWith(DOUBLE_TOOL_PREFIX);
const isContainerArtifact = (item: Pick<ArtifactView, 'tool_version'>) =>
  typeof item.tool_version === 'string' && item.tool_version.startsWith(CONTAINER_TOOL_PREFIX);

/**
 * A job's status in the exact words of contract 7. `runtimeOrigin` is GET /documents/runtime's
 * origin: while it is the offline double, a running job is not in a container (C1). "Done" and its
 * double variant come only from a succeeded job view, and the double variant whenever the evidence
 * names the double, a cached result included.
 */
export function jobStatusText(
  job: Pick<DocumentJobView, 'status' | 'evidence' | 'error_text'>,
  runtimeOrigin?: RuntimeOrigin | null,
): string {
  switch (job.status) {
    case 'queued':
      return JOB_TEXT.queued;
    case 'running':
      return runtimeOrigin === 'offline_test_double' || isDoubleEvidence(job.evidence) ? JOB_TEXT.runningDouble : JOB_TEXT.running;
    case 'succeeded':
      return isDoubleEvidence(job.evidence) ? JOB_TEXT.doneDouble : JOB_TEXT.done;
    case 'failed':
      return JOB_TEXT.failed + (job.error_text?.trim() || NO_FAILURE_TEXT);
    case 'timed_out':
      return JOB_TEXT.timedOut;
    case 'cancelled':
      return JOB_TEXT.cancelled;
    default:
      return sentenceCase(job.status) || 'Unknown';
  }
}

/** A failure or a stop is rose; nothing a job did is ever green (no state here is verified). */
export const jobTone = (status: string): 'neutral' | 'error' => (status === 'failed' || status === 'timed_out' ? 'error' : 'neutral');

/**
 * The honest label of a stored output (C2): the double's outputs say they are fixed test text;
 * an OCR text from the real container says which engine made it and that accuracy is unchecked.
 */
export function outputLabel(item: Pick<ArtifactView, 'kind' | 'tool_version'>): string | null {
  if (isDoubleArtifact(item)) return DOUBLE_LABEL;
  if (item.kind === 'ocr_text' && isContainerArtifact(item)) return OCR_LABEL;
  return null;
}

/** The label of a finished job's outputs, from its evidence (C2). */
export function jobOutputLabel(job: Pick<DocumentJobView, 'status' | 'evidence' | 'operation' | 'outputs'>): string | null {
  if (job.status !== 'succeeded') return null;
  if (isDoubleEvidence(job.evidence)) return DOUBLE_LABEL;
  if (job.evidence?.origin === 'actual_container_execution' && job.outputs.some((output) => output.kind === 'ocr_text'))
    return OCR_LABEL;
  return null;
}

/** The texts of a job's warnings (already the server's fixed texts). */
export function warningTexts(job: Pick<DocumentJobView, 'evidence'>): string[] {
  const warnings = job.evidence?.warnings;
  if (!Array.isArray(warnings)) return [];
  return warnings
    .map((warning) => (warning && typeof warning.text === 'string' ? warning.text.trim() : ''))
    .filter((text) => !!text);
}

// ------------------------------------------------------------------ the runtime

export type RuntimeState =
  | { status: 'loading' }
  | { status: 'ready'; runtime: DocumentRuntime }
  | { status: 'error'; message: string; code: string | null };

export const RUNTIME_CHECKING = 'Checking whether the document container is available…';
export const RUNTIME_CHECK_FAILED = 'The document container could not be checked: ';
const RUNTIME_UNAVAILABLE_FALLBACK = 'The document container is not available.';

/**
 * Why actions that start a document job are disabled, or null when they may start. The server's
 * reason text is shown verbatim ("The document container is not configured on this server." or
 * "The document container is not available (Docker is not running or not reachable).").
 */
export function runtimeBlock(state: RuntimeState): string | null {
  if (state.status === 'loading') return RUNTIME_CHECKING;
  if (state.status === 'error') return state.code === 'feature_disabled' ? state.message : RUNTIME_CHECK_FAILED + state.message;
  const { container } = state.runtime;
  if (container.reachable) return null;
  return container.reason?.text ?? RUNTIME_UNAVAILABLE_FALLBACK;
}

export const runtimeOrigin = (state: RuntimeState): RuntimeOrigin | null =>
  state.status === 'ready' ? state.runtime.container.origin : null;

/**
 * The runtime's own reason (not configured, not reachable, the check failed, or the tools are off)
 * once the check has answered, or null: "Check again" is offered beside it (review fix G30).
 */
export const runtimeReason = (state: RuntimeState): string | null => (state.status === 'loading' ? null : runtimeBlock(state));

/** The window's focus or visibility re-reads the runtime at most this often (the server caches 30 s). */
export const RUNTIME_RECHECK_MS = 30000;
/** Whether a focus or visibility change may read the runtime again (review fix G30). */
export const runtimeRecheckDue = (lastCheck: number | null, now: number) =>
  lastCheck === null || now - lastCheck >= RUNTIME_RECHECK_MS;
export const CHECK_AGAIN = 'Check again';

/** The runtime check's failure as a state; a 503 feature_disabled keeps the server's sentence. */
export function runtimeFailure(error: unknown): RuntimeState {
  const code = error instanceof ApiError && typeof error.data?.code === 'string' ? error.data.code : null;
  return { status: 'error', message: error instanceof Error ? error.message : 'Request failed.', code };
}

// ------------------------------------------------------------------ polling

/** Poll a job's view this often while it is queued or running (like the Coding run poll). */
export const JOB_POLL_MS = 1500;
/** Consecutive poll failures back off up to this delay (review fix G35). */
export const POLL_BACKOFF_MAX_MS = 15000;

/**
 * The wait before the next poll: 1.5 s after an answer; after consecutive failures 1.5 s, 3 s,
 * 6 s, 12 s, then 15 s (review fix G35). An answer resets it.
 */
export function pollDelay(failures: number, intervalMs = JOB_POLL_MS): number {
  if (failures <= 0) return intervalMs;
  return Math.min(intervalMs * 2 ** (failures - 1), Math.max(POLL_BACKOFF_MAX_MS, intervalMs));
}

/** A poll that did not answer is reported, and polling goes on; nothing is claimed meanwhile. */
export const pollRetryText = (error: unknown) =>
  `The job could not be checked just now (${error instanceof Error ? error.message : 'no answer'}). Trying again.`;
/** A definite refusal (for example the job is no longer visible) ends polling. */
export const pollStopText = (error: unknown) =>
  `The job could not be checked: ${error instanceof Error ? error.message : 'no answer'}`;

export interface JobWatchHandlers {
  onJob: (job: DocumentJobView) => void;
  /** `final`: a definite refusal (a 4xx or 503 feature_disabled) that ended polling. */
  onError: (error: unknown, final: boolean) => void;
}

/**
 * Polls GET /documents/jobs/{id} at once, then every `intervalMs` while the job is queued or
 * running. Stops on a final status, on a definite refusal, and when the returned function is
 * called (for example on unmount). A lost answer or a 5xx that is not final is reported and the
 * next poll still runs, later after each consecutive failure (pollDelay): it never ends the job
 * or claims a result.
 */
export function watchJob(
  jobId: string,
  handlers: JobWatchHandlers,
  options: { get?: (id: string) => Promise<DocumentJobView>; intervalMs?: number } = {},
): () => void {
  const get = options.get ?? ((id: string) => getJob(id));
  const interval = options.intervalMs ?? JOB_POLL_MS;
  let stopped = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const tick = async () => {
    timer = null;
    if (stopped) return;
    try {
      const job = await get(jobId);
      if (stopped) return;
      failures = 0;
      handlers.onJob(job);
      if (isFinalJob(job.status)) {
        stopped = true;
        return;
      }
    } catch (error) {
      if (stopped) return;
      const final = answerDefinite(error);
      handlers.onError(error, final);
      if (final) {
        stopped = true;
        return;
      }
      failures += 1;
    }
    if (!stopped) timer = setTimeout(() => void tick(), pollDelay(failures, interval));
  };
  void tick();
  return () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
}
