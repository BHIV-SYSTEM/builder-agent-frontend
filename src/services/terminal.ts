import { apiRequest, getApiBaseUrl } from './api';
import { answerDefinite } from './artifacts';
import { requestTickets, textIdentity } from './requestTickets';
import type {
  TerminalAudit,
  TerminalChunk,
  TerminalCommandStatus,
  TerminalCommandView,
  TerminalEligibility,
  TerminalFailure,
  TerminalLimits,
  TerminalOrigin,
  TerminalPolicy,
  TerminalPoll,
  TerminalRunView,
  TerminalSessionStatus,
  TerminalSessionView,
  TerminalSource,
  TerminalSourceState,
  TerminalStream,
  TerminalViewer,
} from '../types/terminal';

/**
 * The sandbox terminal (WS14 terminal v1; architecture A-12 and A-13): the run view, sessions,
 * commands and their output under /api/v1/terminal. Builder accounts only (a candidate gets 403);
 * while the terminal is off every route answers 503 feature_disabled. Only the run's owner opens,
 * uses and closes a session; the run's reviewer may read while TERMINAL_REVIEWER_CAN_READ is on.
 * Commands run in the server's network-off sandbox container (or, in browser tests, the labelled
 * offline test double); nothing runs in the browser or on the host.
 *
 * Starting a session and running a command carry an Idempotency-Key (the `keyed` rule of
 * services/documents.ts): the key is kept after a lost answer or a 5xx that is not final, so the
 * retry is answered from the server's record; every 2xx, every 4xx and 503 feature_disabled end it.
 * A key belongs to the newest record the panel has seen (FE-T2, D-T53): a start's identity names
 * the newest session the panel knows for the run, and a command's the highest command seq it knows
 * for the session (`none` without one). An immediate retry, with no newer state seen, reuses the
 * key; a request sent after a reload showed a newer session or command gets a new one, so an old
 * request is never replayed in its place.
 *
 * The normalizers are tolerant: an unknown or missing value becomes a safe default (null, false,
 * an empty list, the status 'unknown', no controls), and every view says "sandbox terminal" and
 * official_evidence false, whatever the server sent.
 */

const BASE = '/terminal/sessions';
const enc = encodeURIComponent;
const tickets = requestTickets('bhiv_terminal_request:');

/** Starting a session waits for the sandbox container (the server starts it inside the request). */
export const START_TIMEOUT_MS = 120000;
export const COMMAND_TIMEOUT_MS = 30000;
/** Closing removes the container and checks its removal inside the request. */
export const CLOSE_TIMEOUT_MS = 120000;
export const TERMINAL_LABEL = 'sandbox terminal';

export const SESSION_STATUSES = ['starting', 'active', 'closing', 'ended', 'cleanup_pending'] as const;
export const COMMAND_STATUSES = ['queued', 'running', 'finished', 'timed_out', 'output_limit', 'cancelled', 'failed', 'interrupted'] as const;
/** A final command: nothing more runs; its stored output may still take more pages. */
export const FINAL_COMMAND_STATUSES: readonly TerminalCommandStatus[] = ['finished', 'timed_out', 'output_limit', 'cancelled', 'failed', 'interrupted'];
export const isFinalCommand = (status: TerminalCommandStatus) => FINAL_COMMAND_STATUSES.includes(status);

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const flag = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | null =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null;
const wholeNumber = (value: unknown, minimum: number): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= minimum ? value : null;

const LIMIT_NUMBERS = [
  'command_timeout_seconds',
  'output_max_bytes',
  'excerpt_bytes',
  'tail_bytes',
  'idle_seconds',
  'session_max_seconds',
  'workspace_bytes',
  'workspace_files',
  'tmp_bytes',
  'memory_mb',
  'cpus',
  'pids',
  'nofile',
  'commands_per_minute',
  'commands_per_session',
] as const;

/** A limits record; a value of the wrong type is null. */
export function normalizeLimits(raw: unknown): TerminalLimits {
  const value = record(raw) ?? {};
  const limits = {} as TerminalLimits;
  for (const name of LIMIT_NUMBERS) limits[name] = num(value[name]);
  limits.network = str(value.network);
  limits.runtime_class = str(value.runtime_class);
  limits.end_session_on_timeout = flag(value.end_session_on_timeout);
  return limits;
}

/** The three switches; a missing policy gives every switch null ("not reported"). */
export function normalizePolicy(raw: unknown): TerminalPolicy {
  const value = record(raw) ?? {};
  return {
    snapshot_before_approval: flag(value.snapshot_before_approval),
    end_session_on_timeout: flag(value.end_session_on_timeout),
    reviewer_can_read: flag(value.reviewer_can_read),
  };
}

/**
 * The viewer, fail-safe: `can_use` is true only for the owner role with can_use true, so never for
 * a reviewer; anything malformed gives the unknown role without controls.
 */
export function normalizeViewer(raw: unknown): TerminalViewer {
  const value = record(raw);
  const role = value ? oneOf(value.role, ['owner', 'reviewer'] as const) : null;
  if (!value || !role) return { role: 'unknown', can_use: false };
  return { role, can_use: role === 'owner' && value.can_use === true };
}

const origin = (value: unknown): TerminalOrigin => oneOf(value, ['actual_container_execution', 'offline_test_double'] as const);

function sourceState(raw: unknown): TerminalSourceState {
  const value = record(raw);
  if (!value) return { available: false, reason: null };
  return { available: value.available === true, reason: text(value.reason) };
}

function eligibilityOf(raw: unknown): TerminalEligibility {
  const value = record(raw) ?? {};
  return { candidate: sourceState(value.candidate), snapshot: sourceState(value.snapshot) };
}

/** A list of records whose items carry a string id; other items are dropped. */
const withIds = (value: unknown): Json[] =>
  Array.isArray(value) ? value.map(record).filter((item): item is Json => !!item && typeof item.id === 'string' && !!item.id) : [];

/** A command view as the server sent it (its text is the server's redacted form). */
export function normalizeCommand(raw: unknown): TerminalCommandView {
  const value = record(raw) ?? {};
  const actor = record(value.actor) ?? {};
  return {
    id: str(value.id) ?? '',
    session_id: str(value.session_id),
    seq: num(value.seq),
    command: str(value.command),
    cwd: str(value.cwd),
    status: oneOf(value.status, COMMAND_STATUSES) ?? 'unknown',
    exit_code: num(value.exit_code),
    termination_reason: str(value.termination_reason),
    runner_origin: origin(value.runner_origin),
    stdout_sha256: str(value.stdout_sha256),
    stderr_sha256: str(value.stderr_sha256),
    stdout_bytes: num(value.stdout_bytes),
    stderr_bytes: num(value.stderr_bytes),
    excerpt_truncated: value.excerpt_truncated === true,
    output_redacted: value.output_redacted === true,
    chunk_count: num(value.chunk_count),
    duration_ms: num(value.duration_ms),
    actor: { kind: str(actor.kind), id: str(actor.id) },
    created_at: str(value.created_at),
    started_at: str(value.started_at),
    finished_at: str(value.finished_at),
    stopped_in_place: value.stopped_in_place === true,
    label: 'sandbox terminal',
    official_evidence: false,
  };
}

function failureOf(raw: unknown): TerminalFailure | null {
  const value = record(raw);
  const code = value ? str(value.code) : null;
  return value && code ? { code, text: str(value.text) } : null;
}

function auditOf(raw: unknown): TerminalAudit {
  const value = record(raw) ?? {};
  return { entries: num(value.entries), head_sha256: str(value.head_sha256), verified: value.verified === true };
}

/** A session view; `commands` stays absent when the server sent none (create and close). */
export function normalizeSession(raw: unknown): TerminalSessionView {
  const value = record(raw) ?? {};
  const session: TerminalSessionView = {
    id: str(value.id) ?? '',
    run_id: str(value.run_id),
    owner_id: str(value.owner_id),
    status: (oneOf(value.status, SESSION_STATUSES) ?? 'unknown') as TerminalSessionStatus,
    end_reason: str(value.end_reason),
    failure: failureOf(value.failure),
    source: oneOf(value.source, ['candidate', 'snapshot'] as const) as TerminalSource | null,
    language: str(value.language),
    image_ref: str(value.image_ref),
    image_id: str(value.image_id),
    runtime_class: str(value.runtime_class),
    runner_origin: origin(value.runner_origin),
    files_sha256: str(value.files_sha256),
    file_count: num(value.file_count),
    limits: normalizeLimits(value.limits),
    container_removed: value.container_removed === true,
    created_at: str(value.created_at),
    started_at: str(value.started_at),
    ended_at: str(value.ended_at),
    last_activity_at: str(value.last_activity_at),
    idle_expires_at: str(value.idle_expires_at),
    expires_at: str(value.expires_at),
    audit: auditOf(value.audit),
    viewer: normalizeViewer(value.viewer),
    label: 'sandbox terminal',
    official_evidence: false,
  };
  if (value.commands !== undefined) session.commands = withIds(value.commands).map(normalizeCommand);
  return session;
}

const STREAMS: readonly TerminalStream[] = ['stdout', 'stderr', 'system'];

function chunkOf(raw: unknown): TerminalChunk | null {
  const value = record(raw);
  const seq = value ? wholeNumber(value.seq, 1) : null;
  if (!value || seq === null || typeof value.text !== 'string') return null;
  return { seq, stream: oneOf(value.stream, STREAMS) ?? 'system', text: value.text };
}

/** One page of a command's output; `complete` is true only when the server says so. */
export function normalizePoll(raw: unknown): TerminalPoll {
  const value = record(raw) ?? {};
  const chunks = Array.isArray(value.chunks)
    ? value.chunks.map(chunkOf).filter((item): item is TerminalChunk => item !== null)
    : [];
  const last = chunks.length ? chunks[chunks.length - 1].seq : 0;
  return {
    command: normalizeCommand(value.command),
    chunks,
    next_after: wholeNumber(value.next_after, 0) ?? last,
    complete: value.complete === true,
  };
}

/** The run view: what the caller may open, the server's current settings and the sessions. */
export function normalizeRunView(raw: unknown): TerminalRunView {
  const value = record(raw) ?? {};
  return {
    run_id: str(value.run_id),
    eligibility: eligibilityOf(value.eligibility),
    languages: Array.isArray(value.languages)
      ? value.languages.filter((item): item is string => typeof item === 'string' && !!item.trim())
      : [],
    limits: normalizeLimits(value.limits),
    policy: normalizePolicy(value.policy),
    sessions: withIds(value.sessions).map(normalizeSession),
    viewer: normalizeViewer(value.viewer),
    label: 'sandbox terminal',
    official_evidence: false,
  };
}

/** Sends a request that starts work, with the request key of its identity (kept until a definite answer). */
async function keyed<T>(identity: string, send: (key: string) => Promise<T>): Promise<T> {
  const key = tickets.take(identity);
  try {
    const answer = await send(key);
    tickets.drop(identity, key);
    return answer;
  } catch (error) {
    if (answerDefinite(error)) tickets.drop(identity, key);
    throw error;
  }
}

/** What a start request is: its run, source and language, and the newest session the panel knows for that run. */
export interface StartRequest {
  runId: string;
  source: TerminalSource;
  language?: string | null;
  /** The newest session id the panel knows for the run (FE-T2); null or absent: none. */
  newestSessionId?: string | null;
}

/** The text a start's request key belongs to: the API address, the run, source and language, then the newest known session or `none`. */
export const startIdentityText = (base: string, request: StartRequest): string =>
  `${base}\nsession\n${request.runId}\n${request.source}\n${request.language ?? ''}\n${request.newestSessionId || 'none'}`;

/** The text a command's request key belongs to: the API address, the session, the highest known command seq or `none`, then the text. */
export const commandIdentityText = (base: string, sessionId: string, command: string, highestSeq: number | null = null): string =>
  `${base}\ncommand\n${sessionId}\n${highestSeq ?? 'none'}\n${command}`;

/** GET /terminal/sessions?run_id=: the run view (404 for a run the caller may not read). */
export async function listForRun(runId: string, signal?: AbortSignal): Promise<TerminalRunView> {
  return normalizeRunView(await apiRequest<unknown>(`${BASE}?run_id=${enc(runId)}`, { signal }));
}

/** GET /terminal/sessions/{id}: the session with its commands, in seq order. */
export async function getSession(sessionId: string, signal?: AbortSignal): Promise<TerminalSessionView> {
  return normalizeSession(await apiRequest<unknown>(`${BASE}/${enc(sessionId)}`, { signal }));
}

/**
 * POST /terminal/sessions `{run_id, source, language?}` with an Idempotency-Key: the session view
 * (201 new, 200 replay), without commands. A failed start still answers with the ended (or
 * cleanup_pending) session and its failure. The key belongs to the request and the newest session
 * the panel knows for the run (`newestSessionId`).
 */
export async function startSession(request: StartRequest): Promise<TerminalSessionView> {
  const language = request.language ?? null;
  const identity = await textIdentity(startIdentityText(getApiBaseUrl(), { ...request, language }));
  const body: Json = { run_id: request.runId, source: request.source };
  if (language) body.language = language;
  return normalizeSession(
    await keyed(identity, (key) =>
      apiRequest<unknown>(BASE, {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'Idempotency-Key': key },
        timeoutMs: START_TIMEOUT_MS,
      }),
    ),
  );
}

/**
 * POST /terminal/sessions/{id}/commands `{command}` with an Idempotency-Key: the command view (202
 * new, 200 replay). The key belongs to the text and the highest command seq the panel knows for the
 * session (`highestSeq`).
 */
export async function runCommand(sessionId: string, command: string, highestSeq: number | null = null): Promise<TerminalCommandView> {
  const identity = await textIdentity(commandIdentityText(getApiBaseUrl(), sessionId, command, highestSeq));
  return normalizeCommand(
    await keyed(identity, (key) =>
      apiRequest<unknown>(`${BASE}/${enc(sessionId)}/commands`, {
        method: 'POST',
        body: JSON.stringify({ command }),
        headers: { 'Idempotency-Key': key },
        timeoutMs: COMMAND_TIMEOUT_MS,
      }),
    ),
  );
}

/** GET /terminal/sessions/{id}/commands/{command_id}?after=n: the command and its chunks after n. */
export async function pollCommand(sessionId: string, commandId: string, after: number, signal?: AbortSignal): Promise<TerminalPoll> {
  return normalizePoll(
    await apiRequest<unknown>(`${BASE}/${enc(sessionId)}/commands/${enc(commandId)}?after=${after}`, { signal }),
  );
}

/** POST /terminal/sessions/{id}/close `{}`: the session view, without commands (idempotent). */
export async function closeSession(sessionId: string): Promise<TerminalSessionView> {
  return normalizeSession(
    await apiRequest<unknown>(`${BASE}/${enc(sessionId)}/close`, {
      method: 'POST',
      body: JSON.stringify({}),
      timeoutMs: CLOSE_TIMEOUT_MS,
    }),
  );
}
