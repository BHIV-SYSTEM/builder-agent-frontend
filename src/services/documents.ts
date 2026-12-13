import { apiRequest, getApiBaseUrl } from './api';
import { answerDefinite } from './artifacts';
import { requestTickets, textIdentity } from './requestTickets';
import type {
  DocumentJobView,
  DocumentRuntime,
  GenerateRequest,
  JobAccepted,
  JobEvidence,
  JobOutput,
  JobRequest,
  RuntimeOrigin,
} from '../types/documents';

/**
 * Document jobs (WS7 step 1b; Stage 2 part 1 contract 5.4 and 7): is the document container
 * available, start a job on a stored document, read a job's view, cancel it, and generate a DOCX,
 * PDF or HTML file. The document container (or, in browser tests, the labelled offline double)
 * does the work; the browser only asks and shows the server's answers. Builder accounts only (a
 * candidate gets 403); with the tools off every route answers 503 feature_disabled.
 *
 * Requests that start work carry an Idempotency-Key (F3, the same rule as uploads): the key is
 * kept after a lost answer or a 5xx that is not final (such as 503 storage_unavailable), so the
 * retry is answered from the server's record; every 2xx, every 4xx and 503 feature_disabled end it.
 */

const BASE = '/documents';
const enc = encodeURIComponent;
const tickets = requestTickets('bhiv_document_request:');

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** Final job states: polling stops, and only now may a result be shown. */
export const FINAL_JOB_STATUSES: ReadonlySet<string> = new Set(['succeeded', 'failed', 'cancelled', 'timed_out']);
export const isFinalJob = (status: string | null | undefined) => FINAL_JOB_STATUSES.has(String(status ?? ''));

/** The runtime as the server sent it; anything missing reads as "not reachable" (never as available). */
export function normalizeRuntime(raw: unknown): DocumentRuntime {
  const value = record(raw) ?? {};
  const container = record(value.container) ?? {};
  const reason = record(container.reason);
  const origin: RuntimeOrigin = container.origin === 'offline_test_double' ? 'offline_test_double' : 'container';
  return {
    enabled: value.enabled === true,
    container: {
      configured: container.configured === true,
      image: str(container.image),
      reachable: container.reachable === true,
      origin,
      reason: reason && typeof reason.text === 'string' && reason.text.trim() ? { code: str(reason.code) ?? '', text: reason.text } : null,
    },
  };
}

/** GET /documents/runtime: is the document container configured and reachable (cached 30 s on the server). */
export async function runtimeStatus(signal?: AbortSignal): Promise<DocumentRuntime> {
  return normalizeRuntime(await apiRequest<unknown>(`${BASE}/runtime`, { signal }));
}

function outputsOf(value: unknown): JobOutput[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(record)
    .filter((item): item is Json => !!item && typeof item.id === 'string')
    .map((item) => ({
      id: item.id as string,
      kind: str(item.kind) ?? '',
      media_type: str(item.media_type) ?? '',
      original_name: str(item.original_name) ?? 'document',
      bytes: typeof item.bytes === 'number' ? item.bytes : 0,
    }));
}

/** A job view as the server sent it; unknown fields are dropped and missing ones are null. */
export function normalizeJob(raw: unknown): DocumentJobView {
  const value = record(raw) ?? {};
  const evidence = record(value.evidence);
  const ids = Array.isArray(value.output_artifact_ids)
    ? value.output_artifact_ids.filter((item): item is string => typeof item === 'string')
    : [];
  return {
    id: str(value.id) ?? '',
    operation: str(value.operation) ?? '',
    status: str(value.status) ?? 'unknown',
    input_artifact_id: str(value.input_artifact_id),
    output_artifact_ids: ids,
    outputs: outputsOf(value.outputs),
    evidence: evidence ? (evidence as JobEvidence) : null,
    error_code: str(value.error_code),
    error_text: str(value.error_text),
    created_at: str(value.created_at),
    started_at: str(value.started_at),
    finished_at: str(value.finished_at),
  };
}

function acceptedOf(raw: unknown): JobAccepted {
  const value = record(raw) ?? {};
  return { job_id: str(value.job_id) ?? '', status: str(value.status) ?? 'queued', replayed: value.replayed === true };
}

/** Sends a request that starts work, with the request key of its identity (kept until a definite answer). */
async function keyed(identity: string, send: (key: string) => Promise<unknown>): Promise<JobAccepted> {
  const key = tickets.take(identity);
  try {
    const answer = acceptedOf(await send(key));
    tickets.drop(identity, key);
    return answer;
  } catch (error) {
    if (answerDefinite(error)) tickets.drop(identity, key);
    throw error;
  }
}

/** Object keys in a fixed order, so the same request always has the same identity. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const object = record(value);
  if (object)
    return `{${Object.keys(object)
      .filter((key) => object[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`)
      .join(',')}}`;
  return JSON.stringify(value ?? null);
}

/**
 * POST /documents/jobs `{artifact_id, operation, params}` with an Idempotency-Key: 202
 * `{job_id, status, replayed}`. The status may already be final (a cached result, or a quota
 * failure): read the job view (getJob) before showing any result.
 */
export async function createJob(request: JobRequest): Promise<JobAccepted> {
  const body = { artifact_id: request.artifact_id, operation: request.operation, params: request.params ?? {} };
  const identity = await textIdentity(`${getApiBaseUrl()}\njobs\n${canonical(body)}`);
  return keyed(identity, (key) =>
    apiRequest<unknown>(`${BASE}/jobs`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Idempotency-Key': key },
    }),
  );
}

/** GET /documents/jobs/{id}: the job as the server sees it now (a queued job also nudges its worker). */
export async function getJob(id: string, signal?: AbortSignal): Promise<DocumentJobView> {
  return normalizeJob(await apiRequest<unknown>(`${BASE}/jobs/${enc(id)}`, { signal }));
}

/**
 * POST /documents/jobs/{id}/cancel (no body, no key): 200 with the cancelled job view. Only the
 * person who started it may (403 forbidden otherwise); a finished job answers 409 job_finished.
 */
export async function cancelJob(id: string): Promise<DocumentJobView> {
  return normalizeJob(await apiRequest<unknown>(`${BASE}/jobs/${enc(id)}/cancel`, { method: 'POST' }));
}

/** The Markdown limit of POST /documents/generate: 200 KB of UTF-8 (204,800 bytes). */
export const MARKDOWN_SOURCE_MAX_BYTES = 200 * 1024;
export const SOURCE_TOO_LARGE = 'The Markdown source is over the 200 KB limit.';
export const utf8Bytes = (text: string) => new TextEncoder().encode(text).length;

/**
 * POST /documents/generate `{format, source, title?, task_id?, project_id?}` with an
 * Idempotency-Key: 202 `{job_id, status, replayed}`. Without a task or project the outputs are the
 * caller's own temporary documents (integrator decision C3: Brief as PDF and the Editor exports).
 * Markdown over 204,800 UTF-8 bytes answers 413 source_too_large.
 *
 * `version` joins the request identity in the browser only (it is never sent): Brief as PDF passes
 * the task's revision, so a brief generated after the task changed is a new request with a new
 * key, never the replay of an earlier brief's kept key (review fix G24).
 */
export async function generateDocument(
  request: GenerateRequest,
  options: { version?: string | number } = {},
): Promise<JobAccepted> {
  const body: Json = { format: request.format, source: request.source };
  if (request.title !== undefined) body.title = request.title;
  if (request.task_id) body.task_id = request.task_id;
  if (request.project_id) body.project_id = request.project_id;
  // The identity names large Markdown by its digest, not its text.
  const source = record(request.source) ?? {};
  const sourceName =
    typeof source.markdown === 'string'
      ? { markdown: await textIdentity(source.markdown) }
      : { artifact_id: source.artifact_id, task_brief: source.task_brief };
  const version = options.version === undefined ? '' : `\nversion ${String(options.version)}`;
  const identity = await textIdentity(`${getApiBaseUrl()}\ngenerate\n${canonical({ ...body, source: sourceName })}${version}`);
  return keyed(identity, (key) =>
    apiRequest<unknown>(`${BASE}/generate`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Idempotency-Key': key },
    }),
  );
}
