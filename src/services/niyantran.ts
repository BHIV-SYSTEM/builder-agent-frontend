import { ApiError, apiRequest, getApiBaseUrl } from './api';
import { stableJson } from './coding';
import { sameEmail } from './users';
import { EXTERNAL_REF_MAX, EXTERNAL_REF_PATTERN } from '../types/tasks';
import type {
  NiyantranAccount,
  NiyantranActionResult,
  NiyantranImportProject,
  NiyantranImportRequest,
  NiyantranMyTask,
  NiyantranPerson,
  NiyantranProgressDraft,
  NiyantranProgressRequest,
  NiyantranReadiness,
  NiyantranStatus,
  NiyantranSubmissionPreview,
  NiyantranSubmitRequest,
  NiyantranTaskStatus,
  ParikshakResult,
  StoryCount,
} from '../types/niyantran';

/*
 * Builder's Niyantran adapter, as the browser sees it (Phase B contract B2/B3, 9 Dec 2026;
 * backend routes app/api/routes/niyantran.py). Every call goes to Builder's own API; the
 * Builder server alone talks to the LOCAL Niyantran and keeps the Niyantran token. Writes
 * (progress notes, submissions) are sent only after the user previews and confirms them, and
 * Builder never closes, approves, reviews or reassigns anything in Niyantran.
 *
 * Responses are read tolerantly: unknown or missing fields become null, so a partial answer is
 * shown as "not recorded" instead of being invented.
 */

const BASE = '/integrations/niyantran';
const enc = encodeURIComponent;
/** Reads involve a server-to-server call to Niyantran (bounded by the server's own timeout). */
const READ_TIMEOUT_MS = 30000;
/** Writes may need two Niyantran calls (re-fetch, then write). */
const WRITE_TIMEOUT_MS = 45000;
const SHA256 = /^[0-9a-f]{64}$/;

// ------------------------------------------------------------------ tolerant readers

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
/** A non-blank string (trimmed), a finite number as text, or null. */
const text = (value: unknown): string | null => {
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
};
const num = (value: unknown): number | null => {
  const parsed =
    typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};
const bool = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);
/** The first value that is not null or undefined. */
function first<T>(...values: (T | null | undefined)[]): T | null {
  for (const value of values) if (value !== null && value !== undefined) return value;
  return null;
}
/** The first readable value of `key` across several objects. */
function pick<T>(sources: (Json | null | undefined)[], key: string, read: (value: unknown) => T | null): T | null {
  for (const source of sources) {
    const value = source ? read(source[key]) : null;
    if (value !== null) return value;
  }
  return null;
}
const lower = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();
const upper = (value: string | null | undefined) => (value ?? '').trim().toUpperCase();

// ------------------------------------------------------------------ errors

/** The server's machine-readable error code (top level, or inside an object `detail`). */
export function niyantranErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const data = record(error.data);
  return text(data?.code) ?? text(record(data?.detail)?.code);
}

const DISABLED_CODES = new Set(['integration_disabled', 'niyantran_disabled']);

/** 503 because the operator left the integration off (NIYANTRAN_MODE=off). */
export const isIntegrationDisabled = (error: unknown) =>
  error instanceof ApiError &&
  error.status === 503 &&
  DISABLED_CODES.has(niyantranErrorCode(error) ?? '');

/** Fallback text for known codes when the server sent no message of its own. */
const ERROR_TEXT: Record<string, string> = {
  integration_disabled:
    'The Niyantran integration is off on this server. The operator turns it on with NIYANTRAN_MODE=local_test_account.',
  niyantran_unreachable:
    'The local Niyantran could not be reached. Check that the local Niyantran stack is running, then retry.',
  niyantran_not_linked: 'Link your Niyantran local test account first, in Settings → Connected accounts.',
  niyantran_relink_required:
    'Niyantran no longer accepts the stored link. Link your local test account again in Settings → Connected accounts.',
  request_in_progress:
    'The Builder server has not recorded an outcome for this same request yet (it may still be running).',
  request_key_failed: 'The Builder server had recorded this request as failed, so nothing new was sent.',
  niyantran_outcome_unrecorded:
    'Builder sent the request to Niyantran but could not record the outcome. Niyantran may already have it.',
};
ERROR_TEXT.niyantran_disabled = ERROR_TEXT.integration_disabled;

/** An earlier request with the same key was recorded as failed; nothing new was sent. */
export class NiyantranActionFailed extends Error {
  result: NiyantranActionResult;
  constructor(result: NiyantranActionResult) {
    super(
      'The Builder server had recorded this request as failed, so nothing new was sent. Refresh the status, then preview and send it again.',
    );
    this.name = 'NiyantranActionFailed';
    this.result = result;
  }
}

/**
 * Readable text for a failed Niyantran request. The Builder server words its own errors (it
 * never echoes Niyantran's text), so its message is shown; known codes have a fallback; any
 * other failure keeps the request error and its code.
 */
export function niyantranErrorText(error: unknown): string {
  if (!(error instanceof Error)) return 'Request failed. Refresh to check its outcome.';
  const code = niyantranErrorCode(error);
  const data = error instanceof ApiError ? record(error.data) : null;
  const server = first(text(data?.detail), text(record(data?.detail)?.message));
  if (server) return server;
  if (code && ERROR_TEXT[code]) return ERROR_TEXT[code];
  return code ? `${error.message} (${code})` : error.message;
}

/**
 * Coded answers after which the Builder server holds this request's Idempotency-Key without a
 * recorded outcome, or recorded nothing at all: the request is still in flight or its outcome
 * is unknown (request_in_progress), it was sent but the outcome could not be recorded
 * (niyantran_outcome_unrecorded), or storage failed before anything was sent
 * (storage_unavailable). The key is kept, so a retry gets the server's recorded answer
 * instead of a second send.
 */
const KEY_KEPT_CODES = new Set(['request_in_progress', 'niyantran_outcome_unrecorded', 'storage_unavailable']);
/** Coded answers to a write whose outcome is unknown: it may have reached Niyantran. */
const OUTCOME_UNKNOWN_CODES = new Set(['niyantran_unreachable', 'request_in_progress', 'niyantran_outcome_unrecorded']);

/**
 * The Builder server answered deliberately (a 4xx, or a 5xx carrying its code) and recorded the
 * outcome, so the Idempotency-Key is done and the next attempt is a new request. A lost answer
 * (no response, or a gateway error without a Builder code) and the KEY_KEPT_CODES keep the key.
 */
export function definiteAnswer(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status < 400) return false;
  const code = niyantranErrorCode(error);
  if (code && KEY_KEPT_CODES.has(code)) return false;
  // Niyantran did not confirm the write (e.g. a timeout): the server keeps the attempt
  // pending under this key, so the key is kept and a retry is answered from that record
  // (409 request_in_progress) instead of posting a second note. Only an explicit
  // `outcome_unknown: false` (no connection to Niyantran was ever made) ends the key.
  if (code === 'niyantran_unreachable' && record(error.data)?.outcome_unknown !== false) return false;
  return error.status < 500 || code !== null;
}

/**
 * A write whose outcome is unknown: the answer was lost (no response, or a gateway error
 * without a Builder code), the server says so (`outcome_unknown: true`, whatever the code: a
 * Niyantran 5xx on a progress note is `niyantran_error` with that flag), Niyantran did not
 * confirm it (niyantran_unreachable, unless the server says no request reached Niyantran:
 * `outcome_unknown: false`), or the Builder server has no recorded outcome for it
 * (request_in_progress, niyantran_outcome_unrecorded).
 */
export function writeOutcomeUncertain(error: unknown): boolean {
  if (error instanceof NiyantranActionFailed) return false;
  if (!(error instanceof ApiError)) return true;
  if (error.status === 0) return true;
  const flag = record(error.data)?.outcome_unknown;
  if (flag === true) return true;
  const code = niyantranErrorCode(error);
  if (code && OUTCOME_UNKNOWN_CODES.has(code)) return flag !== false;
  return error.status >= 500 && !code;
}

/**
 * A request the Builder server started is settled well within this time: its one Niyantran call
 * is capped at 60 s (NIYANTRAN_TIMEOUT_SECONDS, at most 60), and the server counts a recorded
 * attempt as in flight for that timeout plus 30 s.
 */
export const IN_FLIGHT_LIMIT_MS = 120000;

/**
 * Progress notes only: whether a 409 request_in_progress ends this request key. The server keeps a
 * note whose outcome is unknown pending for good and answers its key with request_in_progress
 * every time, while it reconciles a re-send of the same note under a NEW key (it first reads your
 * own Niyantran progress entries, then adopts the earlier note or sends; contract 2.17.7). The key
 * ends only when the previous send under it is older than IN_FLIGHT_LIMIT_MS: the attempt the
 * server holds can then no longer be in flight and turn "sent" after a new key posted the note again.
 */
export function progressKeyEnds(error: unknown, previousSentAt: number | undefined, now = Date.now()): boolean {
  return (
    error instanceof ApiError &&
    niyantranErrorCode(error) === 'request_in_progress' &&
    typeof previousSentAt === 'number' &&
    now - previousSentAt > IN_FLIGHT_LIMIT_MS
  );
}

/**
 * What to do after a failed write, matching what happened to its Idempotency-Key ('' when the
 * outcome is certain and the server's reason says it all).
 * - Key kept (a lost answer, niyantran_outcome_unrecorded, or niyantran_unreachable with an
 *   unknown outcome): a retry reuses the key, so the server answers it from its record
 *   instead of sending it twice.
 * - request_in_progress: the server holds this key without an outcome yet; same as above.
 * - niyantran_unreachable with `outcome_unknown: false`: nothing reached Niyantran, the
 *   failure is certain and a retry is simply a new request (no advice is added).
 */
export function writeRetryAdvice(error: unknown): string {
  if (!writeOutcomeUncertain(error)) return '';
  if (niyantranErrorCode(error) === 'request_in_progress')
    return ' The outcome is not known yet: refresh the status before trying again. A retry reuses the same request key, so it is not sent twice.';
  if (definiteAnswer(error))
    return ' The outcome is uncertain: Niyantran may still have received it. Builder recorded this attempt and will not resend it, but a retry from here is sent as a new request, so refresh the status and check Niyantran first.';
  return ' The outcome is uncertain: refresh the status before trying again (a retry reuses the same request key).';
}

// ------------------------------------------------------------------ integration status

export const OFF_STATUS: NiyantranStatus = {
  mode: 'off',
  base_url: null,
  web_url: null,
  configured: null,
  configuration_error: null,
  linked: false,
  account: null,
  reachable: null,
};

function accountOf(value: unknown): NiyantranAccount | null {
  const account = record(value);
  if (!account) return null;
  return {
    subject: text(account.subject) ?? '',
    email: text(account.email) ?? '',
    name: text(account.name) ?? '',
    role: text(account.role) ?? '',
    linked_at: text(account.linked_at),
    token_expires_at: text(account.token_expires_at),
    relink_required: account.relink_required === true,
  };
}

/** GET /status (also the answer of POST /link, which carries the same fields). */
export function normalizeStatus(raw: unknown): NiyantranStatus {
  const value = record(raw) ?? {};
  const linked = value.linked === true;
  return {
    mode: text(value.mode) ?? 'off',
    base_url: text(value.base_url),
    web_url: text(value.web_url),
    configured: bool(value.configured),
    configuration_error: text(value.configuration_error),
    linked,
    account: linked ? accountOf(value.account) : null,
    reachable: bool(value.reachable),
  };
}

/** The operator turned the integration on (any mode other than off). */
export const integrationOn = (status: Pick<NiyantranStatus, 'mode'> | null | undefined) =>
  !!status && status.mode !== 'off';

/** On, configured and linked with a usable token: Niyantran calls can work. */
export const linkUsable = (status: NiyantranStatus | null | undefined) =>
  !!status &&
  integrationOn(status) &&
  status.configured !== false &&
  status.linked &&
  !status.account?.relink_required;

export const MODE_LABELS: Record<string, string> = {
  off: 'Off',
  local_test_account: 'Local test account',
};
export const modeLabel = (mode: string) => MODE_LABELS[mode] ?? mode.replace(/_/g, ' ');

const CONFIGURATION_TEXT: Record<string, string> = {
  niyantran_base_url_invalid:
    'NIYANTRAN_BASE_URL must be a loopback address such as http://127.0.0.1:5050.',
  niyantran_token_key_missing: 'NIYANTRAN_TOKEN_KEY (a Fernet key) is not set.',
  niyantran_token_key_invalid: 'NIYANTRAN_TOKEN_KEY is not a valid Fernet key.',
};
/** What the operator must fix before the enabled integration can run. */
export const configurationText = (code: string | null) =>
  code ? (CONFIGURATION_TEXT[code] ?? `The server reported ${code}.`) : 'The server settings are incomplete.';

/** What the UI knows about the integration. */
export type IntegrationState =
  | { status: 'loading' }
  | { status: 'ready'; value: NiyantranStatus }
  /** The server has no Niyantran routes (404), or the account may not use them (403). */
  | { status: 'unavailable'; reason: 'not_supported' | 'forbidden'; message: string }
  | { status: 'error'; message: string };

/** The state after GET /status failed: "off" (503 disabled) is an answer, not an error. */
export function integrationFailure(error: unknown): IntegrationState {
  if (isIntegrationDisabled(error)) return { status: 'ready', value: OFF_STATUS };
  if (error instanceof ApiError && error.status === 404)
    return {
      status: 'unavailable',
      reason: 'not_supported',
      message: 'This Builder server has no Niyantran integration.',
    };
  if (error instanceof ApiError && error.status === 403)
    return {
      status: 'unavailable',
      reason: 'forbidden',
      message: 'Connected accounts are available to builder accounts.',
    };
  return { status: 'error', message: niyantranErrorText(error) };
}

/** "Name <email>" of the linked account (the email alone when the name is missing). */
export function linkedAccountLabel(account: Pick<NiyantranAccount, 'name' | 'email' | 'subject'> | null): string {
  if (!account) return 'Not linked';
  const name = account.name.trim();
  const email = account.email.trim();
  if (!email) return name || `Niyantran user ${account.subject}`;
  return name && name.toLowerCase() !== email.toLowerCase() ? `${name} <${email}>` : email;
}

// ------------------------------------------------------------------ my tasks

function person(value: unknown): NiyantranPerson | null {
  const item = record(value);
  if (!item) return null;
  const result = { name: text(item.name), email: text(item.email) };
  return result.name || result.email ? result : null;
}

function normalizeMyTask(value: unknown): NiyantranMyTask | null {
  const item = record(value);
  const externalId = text(item?.external_id);
  if (!item || !externalId) return null;
  const submission = record(item.latest_submission);
  const sha = text(item.source_sha256);
  return {
    external_id: externalId,
    display_id: text(item.display_id) ?? externalId,
    title: text(item.title) ?? 'Untitled Niyantran task',
    status: text(item.status) ?? 'Unknown',
    priority: text(item.priority),
    due_date: text(item.due_date),
    department: text(item.department) ?? text(record(item.department)?.name),
    assignee: person(item.assignee),
    latest_submission: submission
      ? {
          id: text(submission.id),
          status: text(submission.status),
          parikshak_status: text(submission.parikshak_status),
          parikshak_state: text(submission.parikshak_state),
          // The server's flag (latest_submission.parikshak_standin), or a stand-in label or
          // review text when the row carries one.
          parikshak_standin: isStandInReview(
            first(text(submission.parikshak_review), text(submission.parikshak_summary)),
            first(submission.parikshak_standin, submission.standin, submission.stand_in),
            text(submission.parikshak_label),
            text(submission.parikshak_readiness),
          ),
        }
      : null,
    already_imported_task_id: text(item.already_imported_task_id),
    importable: bool(item.importable),
    source_sha256: sha && SHA256.test(sha) ? sha : null,
    web_link: text(item.web_link),
  };
}

/** The my-tasks list; rows without an external ID cannot be imported and are left out. */
export function normalizeMyTasks(raw: unknown): NiyantranMyTask[] {
  const list = Array.isArray(raw)
    ? raw
    : (first(record(raw)?.tasks, record(raw)?.items) as unknown[] | null) ?? [];
  if (!Array.isArray(list)) return [];
  return list.map(normalizeMyTask).filter((task): task is NiyantranMyTask => task !== null);
}

/** Niyantran statuses a task can be imported from (Completed, Closed etc. are read-only). */
export const IMPORTABLE_STATUSES = ['Pending', 'Approved', 'In Progress'];

/** Why a listed task cannot be imported, or null when it can (the server decides when it says). */
export function importBlocker(task: NiyantranMyTask): string | null {
  if (task.already_imported_task_id) return 'Already imported into Builder.';
  const allowed =
    task.importable ?? IMPORTABLE_STATUSES.some((status) => lower(status) === lower(task.status));
  if (!allowed)
    return `Not importable while its Niyantran status is ${task.status}. Tasks that are ${IMPORTABLE_STATUSES.join(', ')} can be imported.`;
  return null;
}

/** A Niyantran date as a calendar day (the UTC date of an ISO timestamp), or null. */
export function niyantranDate(value: string | null | undefined): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec((value ?? '').trim());
  return match ? match[1] : null;
}

/**
 * The PMC reference Builder records for an imported task: `niyantran:<display ID>`, or
 * `niyantran:<external ID>` when the display ID does not fit the reference rule.
 * The server decides; this is shown as the expected value.
 */
export function niyantranRef(task: Pick<NiyantranMyTask, 'display_id' | 'external_id'>): string {
  const preferred = `niyantran:${task.display_id}`;
  return preferred.length <= EXTERNAL_REF_MAX && EXTERNAL_REF_PATTERN.test(preferred)
    ? preferred
    : `niyantran:${task.external_id}`;
}

/** The task records a Niyantran reference (imported tasks carry `niyantran:<id>`). */
export const isNiyantranRef = (value: string | null | undefined) =>
  /^niyantran:\S/i.test((value ?? '').trim());

// ------------------------------------------------------------------ import form

export type ImportProjectChoice =
  | { mode: 'none' }
  | { mode: 'link'; id: string }
  | { mode: 'create'; name: string; description: string; language: string; framework: string };

export interface ImportForm {
  module_ids: string[];
  /** Email of the chosen mentor; '' for none. */
  mentor_email: string;
  project: ImportProjectChoice;
}

/** The server accepts at most this many modules per import. */
export const IMPORT_MODULES_MAX = 8;

export const emptyImportForm = (): ImportForm => ({
  module_ids: [],
  mentor_email: '',
  project: { mode: 'none' },
});

/** What the import form still needs before it can be sent. */
export function importFormProblems(form: ImportForm): string[] {
  const problems: string[] = [];
  if (!form.module_ids.length) problems.push('Select at least one module context.');
  if (form.module_ids.length > IMPORT_MODULES_MAX)
    problems.push(`Select at most ${IMPORT_MODULES_MAX} module contexts.`);
  if (form.project.mode === 'link' && !form.project.id)
    problems.push('Choose one of your projects to link, or choose another project option.');
  if (form.project.mode === 'create' && !form.project.name.trim())
    problems.push('Name the new project.');
  return problems;
}

/**
 * The request body for POST /tasks/{external_id}/import. With the listed task's digest, the
 * server refuses the import if the Niyantran task changed since it was listed.
 */
export function importRequestBody(
  form: ImportForm,
  task?: Pick<NiyantranMyTask, 'source_sha256'> | null,
): NiyantranImportRequest {
  let project: NiyantranImportProject = null;
  if (form.project.mode === 'link') project = { id: form.project.id };
  if (form.project.mode === 'create')
    project = {
      create: {
        name: form.project.name.trim(),
        // Blank keeps the server default.
        description: form.project.description.trim() || null,
        language: form.project.language,
        framework: form.project.framework,
      },
    };
  const body: NiyantranImportRequest = { module_ids: [...new Set(form.module_ids)], project };
  const mentor = form.mentor_email.trim();
  if (mentor) body.mentor_email = mentor;
  if (task?.source_sha256 && SHA256.test(task.source_sha256)) body.expected_source_sha256 = task.source_sha256;
  return body;
}

/** The Builder task an import created (or found already imported), or null when not stated. */
export function importedTaskId(raw: unknown): string | null {
  const value = record(raw);
  if (!value) return null;
  const task = first(record(value.task), record(value.builder_task));
  const own = typeof value.title === 'string' || Array.isArray(value.module_ids) ? text(value.id) : null;
  return first(
    text(task?.id),
    text(value.task_id),
    text(value.builder_task_id),
    text(value.already_imported_task_id),
    own,
  );
}

export const importWasRepeat = (raw: unknown) => record(raw)?.already_imported === true;

// ------------------------------------------------------------------ task status

const STAND_IN = /parikshak\s+stand-?in|not an independent review/i;
/** How the UI labels a verdict from the local stand-in. */
export const STAND_IN_LABEL = 'local Parikshak stand-in — not an independent review';

/**
 * The review came from the local stand-in: the server says so, or the review text (or its
 * readiness line) does. The stand-in writes "LOCAL PARIKSHAK STAND-IN — not an independent
 * review" inside its summary, which Niyantran stores after its own "Parikshak Assessment" line.
 */
export const isStandInReview = (
  review: string | null | undefined,
  flag?: unknown,
  ...more: (string | null | undefined)[]
) => flag === true || [review, ...more].some((value) => STAND_IN.test(value ?? ''));

function parikshakOf(raw: Json | null, submission: Json | null, top: Json): ParikshakResult | null {
  const review = first(
    text(raw?.review),
    text(raw?.summary),
    text(raw?.verdict_text),
    text(submission?.parikshak_review),
    text(top.parikshak_review),
  );
  const readiness = text(raw?.readiness);
  const result: ParikshakResult = {
    // Builder's normalised block names the verdict `verdict`; Niyantran's own block `status`.
    status: first(
      text(raw?.verdict),
      text(raw?.status),
      text(submission?.parikshak_status),
      text(top.parikshak_status),
    ),
    result: first(text(raw?.result), text(submission?.parikshak_result)),
    state: text(raw?.state),
    decided_by: text(raw?.decided_by),
    score: first(num(raw?.score), num(submission?.parikshak_score), num(top.parikshak_score)),
    readiness,
    review,
    stand_in: isStandInReview(
      review,
      first(raw?.standin, raw?.stand_in, raw?.is_stand_in, submission?.stand_in, top.stand_in),
      readiness,
      text(raw?.label),
    ),
    reviewed_at: first(text(raw?.reviewed_at), text(submission?.reviewed_at)),
  };
  const state = lower(result.state);
  const known =
    result.status || result.result || result.score !== null || review || (state && state !== 'not_submitted');
  return known ? result : null;
}

function readinessOf(value: unknown): NiyantranReadiness | null {
  const ready = record(value);
  if (!ready) return null;
  const next = lower(text(ready.next_action));
  const stories = storyCountOf(ready.stories);
  return {
    accepted_coding_run_id: text(ready.accepted_coding_run_id),
    next_action: next === 'submission' || next === 'resubmission' ? next : null,
    can_submit: ready.can_submit === true,
    can_resubmit: ready.can_resubmit === true,
    blockers: Array.isArray(ready.blockers)
      ? ready.blockers.map(text).filter((item): item is string => item !== null)
      : [],
    ...(stories ? { stories } : {}),
  };
}

/** D-A15's `stories` view ({accepted, total, text}), or null when it is missing or malformed. */
export function storyCountOf(value: unknown): StoryCount | null {
  const count = record(value);
  if (!count) return null;
  const words = text(count.text);
  if (typeof count.accepted !== 'number' || typeof count.total !== 'number' || !words) return null;
  return { accepted: count.accepted, total: count.total, text: words };
}

export function normalizeActionResult(raw: unknown): NiyantranActionResult {
  const value = record(raw) ?? {};
  const action = first(record(value.integration_action), record(value.action)) ?? value;
  return {
    action: first(text(action.action), text(value.action)),
    status: text(action.status),
    external_submission_id: first(
      text(action.external_submission_id),
      text(record(value.submission)?.id),
      text(value.external_submission_id),
    ),
    trace_id: first(text(action.trace_id), text(value.trace_id)),
    created_at: text(action.created_at),
    replayed: value.replayed === true,
  };
}

/**
 * GET /tasks/{builder_task_id}/status as the panel shows it. The server's observation
 * (`niyantran-observation/1`: task_status, submission, parikshak, fetched_at) comes under
 * `observation`, next to the import record, `live`, `reason`, `message`,
 * `submission_ready` and `last_action`; flatter shapes are read too.
 */
export function normalizeTaskStatus(raw: unknown): NiyantranTaskStatus {
  const top = record(raw) ?? {};
  const root = first(record(top.observation), record(top.last_status), record(top.last_observed)) ?? top;
  const task = first(record(root.task), record(top.task), record(top.niyantran)) ?? {};
  const sources = [root, top, task];
  const submission = first(
    record(root.latest_submission),
    record(root.submission),
    record(top.latest_submission),
    record(top.submission),
    record(task.latest_submission),
    record(task.submission),
  );
  const parikshak = parikshakOf(
    first(record(root.parikshak), record(top.parikshak), record(submission?.parikshak), record(task.parikshak)),
    submission,
    top,
  );
  const submissionId = first(text(top.submission_id), text(submission?.id));
  const submissionStatus = first(
    text(top.submission_status),
    text(submission?.status),
    // Builder's parikshak block repeats the submission status.
    text(record(root.parikshak)?.submission_status),
  );
  const human = record(first(root.human_review, top.human_review, task.human_review));
  const lastAction = record(top.last_action);
  return {
    external_id: first(pick(sources, 'external_id', text), text(top.niyantran_task_id)),
    display_id: pick(sources, 'display_id', text),
    title: pick(sources, 'title', text),
    task_status: first(
      pick(sources, 'niyantran_task_status', text),
      pick(sources, 'task_status', text),
      text(task.status),
      // A flat my-tasks style row carries the Niyantran task status as `status`.
      root === top ? text(top.status) : text(root.status),
    ),
    progress: pick(sources, 'progress', num),
    due_date: pick(sources, 'due_date', text),
    assignee: first(person(root.assignee), person(top.assignee), person(task.assignee)),
    submission:
      submissionId || submissionStatus
        ? { id: submissionId, status: submissionStatus, resubmitted_at: text(submission?.resubmitted_at) }
        : null,
    parikshak,
    human_review: human
      ? {
          status: first(text(human.status), text(human.decision)),
          reviewer: first(text(human.reviewer), text(human.reviewer_name), text(human.reviewed_by)),
          reviewed_at: text(human.reviewed_at),
        }
      : null,
    fetched_at: first(
      pick(sources, 'fetched_at', text),
      pick(sources, 'checked_at', text),
      pick(sources, 'last_synced_at', text),
      pick(sources, 'observed_at', text),
    ),
    web_link: first(text(top.web_link), text(root.web_link)),
    live: bool(top.live),
    reason: text(top.reason),
    message: text(top.message),
    readiness: readinessOf(first(top.submission_ready, top.readiness)),
    last_action: lastAction ? normalizeActionResult(lastAction) : null,
  };
}

const PASSING = ['PASS', 'APPROVED', 'SUCCESS'];
/** Verdicts with which Niyantran rejects the work (the local stand-in answers PARTIAL). */
const FAILING = ['FAIL', 'PARTIAL', 'REJECTED'];

/** Parikshak could not review and Niyantran queued the submission for manual review. */
export function parikshakOffline(parikshak: ParikshakResult | null | undefined): boolean {
  if (!parikshak) return false;
  return (
    upper(parikshak.status) === 'OFFLINE' ||
    upper(parikshak.result) === 'OFFLINE' ||
    /offline|manual/.test(lower(parikshak.state)) ||
    /currently offline/i.test(parikshak.review ?? '')
  );
}

export type VerdictTone = 'success' | 'error' | 'warning' | 'neutral';

/**
 * A verdict and who gave it: "Parikshak PASS (score 88/100)", or for the local stand-in
 * "local Parikshak stand-in PASS (score 88/100) — not an independent review".
 */
export function verdictPhrase(verdict: string, score: number | null | undefined, standIn: boolean): string {
  const scored = score !== null && score !== undefined ? ` (score ${score}/100)` : '';
  return standIn
    ? `local Parikshak stand-in ${verdict}${scored} — not an independent review`
    : `Parikshak ${verdict}${scored}`;
}

/** A one-line reading of the latest submission and its Parikshak result (or the stand-in's). */
export function verdictSummary(status: NiyantranTaskStatus | null): { tone: VerdictTone; text: string } {
  if (!status?.submission) return { tone: 'neutral', text: 'Not submitted to Niyantran yet.' };
  const submission = lower(status.submission.status);
  const parikshak = status.parikshak;
  const verdict = upper(parikshak?.status);
  if (parikshakOffline(parikshak))
    return {
      tone: 'warning',
      text: 'Parikshak could not review the submission; Niyantran queued it for manual review.',
    };
  const byReviewer = lower(parikshak?.decided_by) === 'niyantran_human_review';
  const standIn = !!parikshak?.stand_in;
  const phrase = verdict ? verdictPhrase(verdict, parikshak?.score, standIn) : '';
  const detail = phrase ? ` (${phrase})` : '';
  // A local Parikshak stand-in is not a real verdict: its outcome stays neutral, never green or red.
  if (submission === 'approved')
    return {
      tone: standIn ? 'neutral' : 'success',
      text: byReviewer
        ? `Approved in Niyantran by a reviewer${detail}.`
        : PASSING.includes(verdict)
          ? `Approved in Niyantran: ${phrase}.`
          : 'Approved in Niyantran.',
    };
  if (submission === 'rejected')
    return {
      tone: standIn ? 'neutral' : 'error',
      text: byReviewer
        ? `Returned for revisions by a Niyantran reviewer${detail}. Rework, then resubmit.`
        : phrase
          ? `Rejected in Niyantran: ${phrase}. Rework, then resubmit.`
          : 'Rejected in Niyantran. Rework, then resubmit.',
    };
  if (submission === 'pending') return { tone: 'neutral', text: 'Submitted; the Parikshak review is in progress.' };
  return {
    tone: 'neutral',
    text: `Submission status: ${status.submission.status ?? 'not recorded'}${phrase ? ` · ${phrase}` : ''}.`,
  };
}

/**
 * A safe link into the local Niyantran web UI (http/https only, no credentials): the server's
 * own link when it gave one, otherwise built from the web UI address.
 */
export function niyantranTaskUrl(
  webUrl: string | null | undefined,
  externalId: string | null,
  serverLink?: string | null,
): string | null {
  const safe = (value: string) => {
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null;
    } catch {
      return null;
    }
  };
  if (serverLink && safe(serverLink)) return serverLink;
  const base = webUrl ? safe(webUrl) : null;
  if (!base) return null;
  const root = `${base.origin}${base.pathname.replace(/\/+$/, '')}`;
  return externalId ? `${root}/tasks/${enc(externalId)}` : root;
}

// ------------------------------------------------------------------ gates

/** Coding runs of the task as TaskDetail loads them (only the fields the gate reads). */
export type RunsView =
  | { status: 'loading' }
  | { status: 'ready'; runs: { id: string; status: string; review_decision?: string | null }[] }
  | { status: 'unavailable' | 'error'; message: string };

export const acceptedRunOf = (runs: RunsView) =>
  runs.status === 'ready'
    ? (runs.runs.find((run) => run.status === 'accepted_local_review') ?? null)
    : null;

export interface WriteGate {
  enabled: boolean;
  /** Why the action is unavailable (empty when enabled). */
  reasons: string[];
}
export interface SubmitGate extends WriteGate {
  /** A first submission, or a resubmission after Niyantran rejected the last one. */
  action: 'submission' | 'resubmission';
}

export interface GateInput {
  /** The integration status, or null while it is unknown (loading or failed). */
  integration: NiyantranStatus | null;
  status: NiyantranTaskStatus | null;
  /** The viewer is a builder and the task's creator or assignee. */
  canAct: boolean;
  /** The Builder task is archived. */
  archived?: boolean;
}

const LINK_REASON = 'Link your Niyantran local test account in Settings → Connected accounts.';
const RELINK_REASON = 'Your Niyantran link expired or was refused: link your local test account again in Settings → Connected accounts.';
const ARCHIVED_REASON = 'Restore the archived task first.';
const PENDING_REASON = 'A submission is already waiting for review in Niyantran.';

function commonReasons({ integration, status, canAct, archived }: GateInput, verb: string): string[] {
  const reasons: string[] = [];
  if (!integration) reasons.push('The Niyantran connection status has not loaded; refresh it first.');
  else if (!integrationOn(integration)) reasons.push('The Niyantran integration is off on this server.');
  else if (integration.configured === false)
    reasons.push(`The Niyantran integration is not configured on this server: ${configurationText(integration.configuration_error)}`);
  else if (!integration.linked) reasons.push(LINK_REASON);
  else if (integration.account?.relink_required) reasons.push(RELINK_REASON);
  if (!canAct) reasons.push(`Only the task creator or its assigned builder can ${verb}.`);
  if (archived) reasons.push(ARCHIVED_REASON);
  if (!status) reasons.push('The Niyantran status has not loaded; refresh it first.');
  else {
    const assignee = status.assignee?.email;
    const linked = integration?.linked ? integration.account?.email : null;
    if (assignee && linked && !sameEmail(assignee, linked))
      reasons.push(`Your linked Niyantran account (${linked}) is not this task's Niyantran assignee (${assignee}).`);
  }
  return reasons;
}

const closedIn = (status: NiyantranTaskStatus | null) =>
  ['completed', 'closed'].includes(lower(status?.task_status));
const statusIn = (status: NiyantranTaskStatus | null, list: string[]) =>
  list.some((item) => lower(item) === lower(status?.task_status));

/** Niyantran statuses in which a progress note would lower the progress (none is posted then). */
export const NO_PROGRESS_STATUSES = ['Submitted for Review', 'Completed', 'Closed'];
/**
 * The only Niyantran statuses Builder posts progress notes for (Stage 1 contract 2.17.7, the
 * server's PROGRESS_ALLOWED). Below 100 %, Niyantran moves Pending and Approved to In Progress.
 */
export const PROGRESS_ALLOWED_STATUSES = ['Pending', 'Approved', 'In Progress'];
/** Niyantran statuses a task can be first submitted from. */
export const SUBMITTABLE_STATUSES = IMPORTABLE_STATUSES;

/**
 * "Post progress note": linked creator/assignee, and Niyantran shows the task as Pending,
 * Approved or In Progress (an allow-list; the server checks again). The three statuses in which a
 * note would lower the recorded progress keep their own reason.
 */
export function progressGate(input: GateInput): WriteGate {
  const reasons = commonReasons(input, 'post progress notes');
  const status = input.status?.task_status?.trim() ?? '';
  if (statusIn(input.status, NO_PROGRESS_STATUSES))
    reasons.push(
      `Niyantran shows this task as ${input.status?.task_status}; a progress note now would lower its recorded progress, so none is posted.`,
    );
  else if (status && !statusIn(input.status, PROGRESS_ALLOWED_STATUSES))
    reasons.push(
      `Niyantran shows this task as ${status}; Builder posts progress only for Pending, Approved or In Progress tasks.`,
    );
  return { enabled: reasons.length === 0, reasons };
}

/** The server's readiness codes, in words. */
export const READINESS_TEXT: Record<string, string> = {
  not_task_editor: 'Only the task creator or its assigned builder can submit to Niyantran.',
  task_archived: ARCHIVED_REASON,
  plan_approval_required: 'The plan must be approved before submitting.',
  accepted_coding_run_required:
    "No coding run of this task's current approved plan has been accepted in local review yet. Submitting needs a run accepted by a different reviewer.",
  niyantran_link_required: LINK_REASON,
  niyantran_task_not_submittable: `Niyantran's task status does not allow a first submission (it must be ${IMPORTABLE_STATUSES.join(', ')}).`,
  niyantran_review_pending: PENDING_REASON,
  niyantran_already_approved: 'Niyantran already approved this work; there is nothing to submit.',
  completion_not_verified:
    'The accepted coding run is not verified by a container run (or a labelled test double the server allows), so it cannot be submitted.',
  honesty_block_present: 'The accepted coding run has an honesty block, so it cannot be submitted.',
  spec_stories_not_accepted:
    "Every story of the task's approved spec needs an accepted run of its current content, verified from real container evidence and accepted by its distinct reviewer, before submitting.",
};
export const readinessText = (code: string) => READINESS_TEXT[code] ?? `Not ready: ${code.replace(/_/g, ' ')}.`;

/**
 * "Submit to Niyantran for review" (or "Resubmit" after a rejection). It needs a coding run of
 * this task accepted in local review by a different reviewer, and no submission waiting or
 * approved in Niyantran. When the server sent its readiness (`submission_ready`), its answer
 * decides those points (it also checks that the run implemented the current approved plan);
 * otherwise they are worked out here. The submit call checks everything again.
 */
export function submitGate(input: GateInput & { runs: RunsView }): SubmitGate {
  const { status, runs } = input;
  const reasons = new Set(commonReasons(input, 'submit to Niyantran'));
  const readiness = status?.readiness ?? null;
  const submission = lower(status?.submission?.status);
  let action: SubmitGate['action'] = submission === 'rejected' ? 'resubmission' : 'submission';
  if (readiness) {
    if (readiness.next_action) action = readiness.next_action;
    for (const code of readiness.blockers) {
      // The link check above already explains a missing or expired link.
      if (code === 'niyantran_link_required' && input.integration && !linkUsable(input.integration)) continue;
      // D-A15: the server's "N of M stories accepted" comes first when it sent the count.
      if (code === 'spec_stories_not_accepted' && readiness.stories)
        reasons.add(`${readiness.stories.text}. ${readinessText(code)}`);
      else reasons.add(readinessText(code));
    }
    const allowed = action === 'resubmission' ? readiness.can_resubmit : readiness.can_submit;
    if (!allowed && !readiness.blockers.length)
      reasons.add('The server reports that nothing can be submitted right now; refresh the status.');
  } else {
    if (status) {
      if (closedIn(status) || submission === 'approved')
        reasons.add(
          `Niyantran already shows this work as ${status.task_status && closedIn(status) ? status.task_status : 'approved'}; there is nothing to submit.`,
        );
      else if (submission === 'pending') reasons.add(PENDING_REASON);
      else if (!submission && status.task_status && !statusIn(status, SUBMITTABLE_STATUSES))
        reasons.add(READINESS_TEXT.niyantran_task_not_submittable);
    }
    if (runs.status === 'loading') reasons.add("Checking this task's coding runs…");
    else if (runs.status !== 'ready') reasons.add(`An accepted coding run cannot be confirmed: ${runs.message}`);
    else if (!acceptedRunOf(runs))
      reasons.add(
        'No coding run of this task has been accepted in local review yet. Submitting needs a run accepted by a different reviewer.',
      );
  }
  return { action, enabled: reasons.size === 0, reasons: [...reasons] };
}

// ------------------------------------------------------------------ progress notes

/** The server accepts 0–90: at 100 Niyantran would mark the task Completed. */
export const PROGRESS_MIN = 0;
export const PROGRESS_MAX = 90;
export const PROGRESS_TEXT_MAX = 2000;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/;

export const emptyProgressDraft = (): NiyantranProgressDraft => ({
  progress_percentage: '',
  notes: '',
  achievements: '',
  blockers: 'None',
});

/** What the progress form still needs (empty when it can be previewed). */
export function progressProblems(draft: NiyantranProgressDraft): string[] {
  const problems: string[] = [];
  const value = draft.progress_percentage;
  if (value === '' || !Number.isInteger(value) || value < PROGRESS_MIN || value > PROGRESS_MAX)
    problems.push(
      `Progress must be a whole number from ${PROGRESS_MIN} to ${PROGRESS_MAX}. At 100 Niyantran would mark the task Completed, which only its review may do.`,
    );
  if (!draft.notes.trim()) problems.push('Write the progress notes.');
  if (!draft.achievements.trim()) problems.push('Write what was achieved.');
  const fields: [string, string][] = [
    ['Notes', draft.notes],
    ['Achievements', draft.achievements],
    ['Blockers', draft.blockers],
  ];
  for (const [label, value] of fields) {
    if (value.trim().length > PROGRESS_TEXT_MAX)
      problems.push(`${label} can have at most ${PROGRESS_TEXT_MAX} characters.`);
    if (EMAIL.test(value)) problems.push(`Remove email addresses from ${label.toLowerCase()}.`);
  }
  return problems;
}

/** The exact request a confirmed progress note sends (blank blockers become "None"). */
export function progressRequest(draft: NiyantranProgressDraft): NiyantranProgressRequest {
  return {
    progress_percentage: Number(draft.progress_percentage),
    notes: draft.notes.trim(),
    achievements: draft.achievements.trim(),
    blockers: draft.blockers.trim() || 'None',
    confirm: true,
  };
}

// ------------------------------------------------------------------ submission preview

export const countWords = (value: string) => (value.trim() ? value.trim().split(/\s+/).length : 0);

/** GET preview-submission. The notes are kept exactly as the server wrote them. */
export function normalizePreview(raw: unknown): NiyantranSubmissionPreview {
  const value = record(raw) ?? {};
  const payload = first(record(value.payload), record(value.request));
  const notes =
    typeof value.notes === 'string' ? value.notes : typeof payload?.notes === 'string' ? payload.notes : '';
  const githubLink =
    typeof value.github_link === 'string'
      ? value.github_link
      : typeof payload?.githubLink === 'string'
        ? payload.githubLink
        : null;
  const action = /resubmi/i.test(first(text(value.action), text(value.kind)) ?? '') ? 'resubmission' : 'submission';
  const sha = text(value.notes_sha256);
  const tests = record(value.tests);
  const files = Array.isArray(value.changed_files) ? value.changed_files : [];
  return {
    action,
    notes,
    notes_sha256: sha && SHA256.test(sha) ? sha : null,
    github_link: githubLink,
    github_link_source: text(value.github_link_source),
    payload,
    method: text(value.method),
    path: text(value.path),
    word_count: first(num(value.word_count), countWords(notes)) ?? 0,
    coding_run_id: text(value.coding_run_id),
    tests:
      tests && num(tests.total) !== null
        ? { total: num(tests.total) ?? 0, passed: num(tests.passed) ?? 0, failed: num(tests.failed) ?? 0 }
        : null,
    changed_files: files
      .map(record)
      .filter((item): item is Json => !!item && !!text(item.path))
      .map((item) => ({ path: text(item.path) ?? '', added: num(item.added) ?? 0, removed: num(item.removed) ?? 0 })),
    niyantran_status: text(value.niyantran_status),
  };
}

/**
 * The submit body for a previewed submission: the confirmation, the GitHub link only when the
 * user provided one, and the notes digest so the server refuses notes that changed since.
 */
export function submitRequest(preview: NiyantranSubmissionPreview): NiyantranSubmitRequest {
  const body: NiyantranSubmitRequest = { confirm: true };
  if (preview.github_link_source === 'provided' && preview.github_link) body.github_link = preview.github_link;
  if (preview.notes_sha256) body.expected_notes_sha256 = preview.notes_sha256;
  return body;
}

// ------------------------------------------------------------------ polling

export const STATUS_POLL_INTERVAL_MS = 3000;
export const STATUS_POLL_LIMIT_MS = 120000;
/** Slack for local clock differences when comparing review times with the submit time. */
const CLOCK_SLACK_MS = 5000;

const parseTime = (value: string | null | undefined) => {
  if (!value) return NaN;
  const zoned = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(value);
  return Date.parse(zoned ? value : value + 'Z');
};

/**
 * The observation can describe a submission sent at `since`: it was made after it (`fetched_at`)
 * and, for a resubmission, Niyantran already shows that resubmission (`resubmitted_at`); until
 * then an Approved or Rejected shown is the previous outcome.
 */
function observedAfter(status: NiyantranTaskStatus, since: number, action?: string): boolean {
  const earliest = since - CLOCK_SLACK_MS;
  const fetched = parseTime(status.fetched_at);
  if (!Number.isNaN(fetched) && fetched < earliest) return false;
  if (action === 'resubmission') {
    const resubmitted = parseTime(status.submission?.resubmitted_at);
    if (Number.isNaN(resubmitted) || resubmitted < earliest) return false;
  }
  return true;
}

/**
 * The review after a submission is over: Niyantran approved or rejected it, the task is
 * completed or closed, or Parikshak was unreachable and the submission waits for manual
 * review. Only a live answer counts: the server's stored observation (`live: false`) is never
 * a new result. With `since` (the submit time) the observation must be newer than the
 * submission (and show it, for a resubmission: `action`); a verdict recorded before it is
 * stale, and so is a verdict next to a Pending submission (a resubmission keeps the previous
 * verdict until the new one).
 */
export function reviewFinished(
  status: NiyantranTaskStatus,
  since?: number,
  action?: 'submission' | 'resubmission',
): boolean {
  if (status.live === false) return false;
  if (since !== undefined && !observedAfter(status, since, action)) return false;
  const submission = lower(status.submission?.status);
  if (submission === 'approved' || submission === 'rejected') return true;
  if (closedIn(status)) return true;
  const parikshak = status.parikshak;
  if (!parikshak) return false;
  const reviewed = parseTime(parikshak.reviewed_at);
  if (since !== undefined && !Number.isNaN(reviewed) && reviewed < since - CLOCK_SLACK_MS) return false;
  if (parikshakOffline(parikshak)) return true;
  if (submission === 'pending') return false;
  return [...PASSING, ...FAILING].includes(upper(parikshak.status));
}

/** Errors worth another poll: lost responses, rate limits and server-side failures. */
export function pollRetryable(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  if (error.status === 0 || error.status === 408 || error.status === 429) return true;
  return error.status >= 500 && !isIntegrationDisabled(error);
}

export type PollEnd = 'final' | 'timeout' | 'failed';

/** A status check the server answered from its stored observation, not a live Niyantran read. */
export class NiyantranNotLive extends Error {
  /** The server's reason code (for example niyantran_unreachable), when it gave one. */
  reason: string | null;
  constructor(status: Pick<NiyantranTaskStatus, 'reason' | 'message'>) {
    super(
      status.message ??
        `Niyantran was not read live${status.reason ? ` (${status.reason.replace(/_/g, ' ')})` : ''}.`,
    );
    this.name = 'NiyantranNotLive';
    this.reason = status.reason;
  }
}

/** Reasons for a stored answer that another check cannot fix: the user has to act first. */
export const LASTING_NOT_LIVE_REASONS = new Set([
  'issuer_changed',
  'niyantran_not_linked',
  'niyantran_link_required',
  'niyantran_relink_required',
  'niyantran_not_assignee',
  'niyantran_task_not_listed',
  'niyantran_account_deactivated',
  'niyantran_forbidden',
  'niyantran_identity_mismatch',
]);

export interface StatusPollOptions {
  load: () => Promise<NiyantranTaskStatus>;
  onStatus: (status: NiyantranTaskStatus, checks: number) => void;
  onEnd: (end: PollEnd, error?: unknown) => void;
  /** A check that will be retried at the next interval: a failure, or a stored (not live) answer. */
  onRetry?: (error: unknown, checks: number) => void;
  /** Whether a LIVE answer is final (a stored answer never is). */
  isFinal?: (status: NiyantranTaskStatus) => boolean;
  intervalMs?: number;
  limitMs?: number;
  now?: () => number;
}

/**
 * Checks the status every `intervalMs` (3 s), one check at a time, until the review is
 * finished, a check fails for good (4xx, integration off), or `limitMs` (120 s) have passed.
 * An answer the server gave from its stored observation (`live: false`) is never final: it is
 * retried with its reason (NiyantranNotLive), or ends the checks when the reason lasts (for
 * example the link must be renewed). Returns a function that stops it silently (for example
 * when the page closes).
 */
export function startStatusPolling({
  load,
  onStatus,
  onEnd,
  onRetry,
  isFinal = (status) => reviewFinished(status),
  intervalMs = STATUS_POLL_INTERVAL_MS,
  limitMs = STATUS_POLL_LIMIT_MS,
  now = Date.now,
}: StatusPollOptions): () => void {
  const started = now();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let checks = 0;
  const finish = (end: PollEnd, error?: unknown) => {
    if (stopped) return;
    stopped = true;
    onEnd(end, error);
  };
  const tick = async () => {
    timer = undefined;
    if (stopped) return;
    checks += 1;
    try {
      const status = await load();
      if (stopped) return;
      onStatus(status, checks);
      if (status.live === false) {
        const notLive = new NiyantranNotLive(status);
        if (LASTING_NOT_LIVE_REASONS.has(notLive.reason ?? '')) return finish('failed', notLive);
        onRetry?.(notLive, checks);
      } else if (isFinal(status)) return finish('final');
    } catch (error) {
      if (stopped) return;
      if (!pollRetryable(error)) return finish('failed', error);
      onRetry?.(error, checks);
    }
    schedule();
  };
  const schedule = () => {
    if (stopped) return;
    if (now() + intervalMs - started > limitMs) return finish('timeout');
    timer = setTimeout(() => void tick(), intervalMs);
  };
  schedule();
  return () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
  };
}

// ------------------------------------------------------------------ idempotent writes

/** `sentAt`: when a request last went out under this key (ms since the epoch; progress notes). */
type Ticket = { key: string; body: string; sentAt?: number };
const tickets = new Map<string, Ticket>();
const storage = () => (typeof window !== 'undefined' ? window.sessionStorage : undefined);
const ticketStorageKey = (scope: string) => `bhiv_niyantran:${getApiBaseUrl()}:${scope}`;

/** A short, stable fingerprint of a request (cyrb53); the request text itself is not stored. */
export function fingerprint(value: unknown): string {
  const input = stableJson(value);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * The Idempotency-Key for a write: reused for the same request until a definite answer (so a
 * retry after a lost response cannot send it twice), new for anything that changed.
 */
export function ticketFor(scope: string, identity: unknown): Ticket {
  const storageKey = ticketStorageKey(scope);
  const body = fingerprint(identity);
  let saved = tickets.get(storageKey);
  if (!saved) {
    try {
      const value = JSON.parse(storage()?.getItem(storageKey) || 'null');
      if (value && typeof value.key === 'string' && typeof value.body === 'string')
        saved = { key: value.key, body: value.body, ...(typeof value.sentAt === 'number' ? { sentAt: value.sentAt } : {}) };
    } catch {
      /* unavailable storage still allows the request */
    }
  }
  if (!saved || saved.body !== body) saved = { key: crypto.randomUUID(), body };
  tickets.set(storageKey, saved);
  try {
    storage()?.setItem(storageKey, JSON.stringify(saved));
  } catch {
    /* memory fallback */
  }
  return saved;
}

/** Forgets the key of `scope` after a definite answer, so the next request gets a new one. */
export function dropTicket(scope: string, key: string) {
  const storageKey = ticketStorageKey(scope);
  if (tickets.get(storageKey)?.key !== key) return;
  tickets.delete(storageKey);
  try {
    storage()?.removeItem(storageKey);
  } catch {
    /* memory fallback */
  }
}

/** Records that a request goes out under this ticket now (kept with it, also across a reload). */
function markSent(scope: string, ticket: Ticket, now: number) {
  ticket.sentAt = now;
  try {
    storage()?.setItem(ticketStorageKey(scope), JSON.stringify(ticket));
  } catch {
    /* memory fallback */
  }
}

async function keyedPost(
  scope: string,
  endpoint: string,
  body: unknown,
  identity: unknown = body,
  { progressNote = false }: { progressNote?: boolean } = {},
) {
  const ticket = ticketFor(scope, identity);
  const previousSentAt = ticket.sentAt;
  markSent(scope, ticket, Date.now());
  try {
    const result = await apiRequest<unknown>(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Idempotency-Key': ticket.key },
      timeoutMs: WRITE_TIMEOUT_MS,
      externalAuth: true,
    });
    dropTicket(scope, ticket.key);
    return result;
  } catch (error) {
    // writeRetryAdvice tells the user what this means for a retry.
    if (definiteAnswer(error) || (progressNote && progressKeyEnds(error, previousSentAt))) dropTicket(scope, ticket.key);
    throw error;
  }
}

/** A recorded action that the server replayed as failed is a failure, not a success. */
function sentAction(raw: unknown): NiyantranActionResult {
  const result = normalizeActionResult(raw);
  if (lower(result.status) === 'failed') throw new NiyantranActionFailed(result);
  return result;
}

// ------------------------------------------------------------------ API

const read = (endpoint: string, signal?: AbortSignal) =>
  apiRequest<unknown>(endpoint, { timeoutMs: READ_TIMEOUT_MS, externalAuth: true, signal });
const taskPath = (taskId: string) => `${BASE}/tasks/${enc(taskId)}`;

export const niyantranApi = {
  status: async (signal?: AbortSignal) => normalizeStatus(await read(`${BASE}/status`, signal)),
  /**
   * Server-to-server sign-in to the local Niyantran. The password travels once in this request
   * body and is never stored by the browser; the response never contains the Niyantran token.
   */
  link: async (email: string, password: string) =>
    normalizeStatus(
      await apiRequest<unknown>(`${BASE}/link`, {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
        timeoutMs: WRITE_TIMEOUT_MS,
        externalAuth: true,
      }),
    ),
  unlink: () =>
    apiRequest<unknown>(`${BASE}/link`, { method: 'DELETE', timeoutMs: READ_TIMEOUT_MS, externalAuth: true }),
  myTasks: async (signal?: AbortSignal) => normalizeMyTasks(await read(`${BASE}/my-tasks`, signal)),
  /** Imports one Niyantran task as a Builder task (a replay returns the existing one). */
  importTask: (actor: string, externalId: string, body: NiyantranImportRequest) =>
    keyedPost(`${actor}:import:${externalId}`, `${BASE}/tasks/${enc(externalId)}/import`, body),
  taskStatus: async (taskId: string, signal?: AbortSignal) =>
    normalizeTaskStatus(await read(`${taskPath(taskId)}/status`, signal)),
  /**
   * Posts a confirmed progress note, exactly the request the user previewed (the Builder
   * server forwards it to Niyantran's POST /api/progress).
   */
  postProgress: async (actor: string, taskId: string, request: NiyantranProgressRequest) =>
    sentAction(
      await keyedPost(`${actor}:progress:${taskId}`, `${taskPath(taskId)}/progress`, request, request, { progressNote: true }),
    ),
  /** Exactly what Submit would send now; `githubLink` previews a GitHub link instead of the run link. */
  previewSubmission: async (taskId: string, githubLink?: string) => {
    const link = (githubLink ?? '').trim();
    const query = link ? `?${new URLSearchParams({ github_link: link })}` : '';
    return normalizePreview(await read(`${taskPath(taskId)}/preview-submission${query}`));
  },
  /**
   * Sends the confirmed submission. The key follows the previewed content, so a retry of the
   * same submission reuses it and a later resubmission (new notes or action) gets a new one.
   */
  submit: async (actor: string, taskId: string, preview: NiyantranSubmissionPreview) =>
    sentAction(
      await keyedPost(`${actor}:submit:${taskId}`, `${taskPath(taskId)}/submit`, submitRequest(preview), {
        action: preview.action,
        notes_sha256: preview.notes_sha256,
        notes: preview.notes_sha256 ? null : preview.notes,
        github_link: preview.github_link,
      }),
    ),
};
