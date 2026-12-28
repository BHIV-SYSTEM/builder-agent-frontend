import { apiRequest, ApiError, getApiBaseUrl } from './api';
import { CREDITS_TEXT } from '../components/models/modelText';
import type {
  CodingAssignment,
  CodingCapabilities,
  CodingExecutionEvent,
  CodingFailureDetails,
  CodingRun,
  CodingRunSummary,
  RunIntentGap,
  SumScriptDecision,
  SumScriptValidationResult,
} from '../types/coding';
// Types only: services/specs.ts imports values from this module, so a value import back from it
// would be a cycle that fails at load time (WS15 step B, Amendment B-5).
import type { FocusDecision, FocusRecommendation, FocusSignal, RunFocus, SpecReason } from '../types/specs';

/**
 * The deadline of the local SUM-SCRIPT decision validator: the backend runs up to five sequential
 * loopback stages (a health check, compile, forward, enforce, validate), each at most 30 s.
 */
export const SUMSCRIPT_TIMEOUT_MS = 160000;

type Pending = { key: string; body: unknown };
/**
 * How a saved, unconfirmed request may be reused:
 * - 'body': only for identical input (intake and revision text the user can edit);
 * - 'operation': for the same run operation, whatever revision the UI now shows
 *   (plan/execute replays must resend the original revision to get the saved outcome).
 */
type ReplayScope = 'body' | 'operation';
export interface RepeatOptions {
  /** Called before a saved request is resent with its original Idempotency-Key. */
  onReplay?: () => void;
}
const pending = new Map<string, Pending>();
const storage = () => (typeof window !== 'undefined' ? window.sessionStorage : undefined);
const path = (id: string) => `/coding/runs/${encodeURIComponent(id)}`;

function storageKey(actor: string, operation: string) {
  return `bhiv_coding:${getApiBaseUrl()}:${actor}:${operation}`;
}
function clear(key: string) {
  pending.delete(key);
  try { storage()?.removeItem(key); } catch { /* memory fallback */ }
}
function saved(key: string): Pending | undefined {
  const memory = pending.get(key);
  if (memory) return memory;
  try {
    const value = JSON.parse(storage()?.getItem(key) || 'null');
    if (value && typeof value.key === 'string' && value.body) return value;
  } catch { /* no persisted request */ }
  return undefined;
}

/** Key-order independent JSON, so a retried request is compared by its content. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(item => stableJson(item === undefined ? null : item)).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

async function repeatable(actor: string, operation: string, endpoint: string, body: unknown, scope: ReplayScope, options: RepeatOptions = {}): Promise<CodingRun> {
  const savedKey = storageKey(actor, operation);
  let request = saved(savedKey);
  // Edited input is a new request: never resend an older, different body under its key.
  if (request && scope === 'body' && stableJson(request.body) !== stableJson(body)) {
    clear(savedKey);
    request = undefined;
  }
  if (request) options.onReplay?.();
  request ??= { key: crypto.randomUUID(), body };
  pending.set(savedKey, request);
  try { storage()?.setItem(savedKey, JSON.stringify(request)); } catch { /* memory fallback */ }
  try {
    const result = await apiRequest<CodingRun>(endpoint, {
      method: 'POST', body: JSON.stringify(request.body),
      headers: { 'Idempotency-Key': request.key }, timeoutMs: 300000,
    });
    if (!['planning', 'running'].includes(result.status)) clear(savedKey);
    return result;
  } catch (error) {
    if (definiteRefusal(error)) clear(savedKey);
    throw error;
  }
}
const revision = (run: CodingRun) => ({ expected_revision: run.revision });
const post = (run: CodingRun, action: string, data: unknown) =>
  apiRequest<CodingRun>(path(run.id) + '/' + action, { method: 'POST', body: JSON.stringify(data) });

export const codingApi = {
  capabilities: () => apiRequest<CodingCapabilities>('/coding/capabilities'),
  /** Visible runs; `taskId` narrows them to one task (servers with the task-scoped listing). */
  list: (taskId?: string) =>
    apiRequest<CodingRunSummary[]>(taskId ? `/coding/runs?task_id=${encodeURIComponent(taskId)}` : '/coding/runs'),
  get: (id: string) => apiRequest<CodingRun>(path(id)),
  create: (actor: string, body: CodingAssignment, options?: RepeatOptions) =>
    repeatable(actor, 'create', '/coding/runs', body, 'body', options),
  plan: (actor: string, run: CodingRun, options?: RepeatOptions) =>
    repeatable(actor, run.id + ':plan', path(run.id) + '/plan', revision(run), 'operation', options),
  execute: (actor: string, run: CodingRun, options?: RepeatOptions) =>
    repeatable(actor, run.id + ':execute', path(run.id) + '/execute', revision(run), 'operation', options),
  /**
   * Approves the exact plan digest. `acknowledgedFlags` are the honesty FLAG codes the owner read
   * (the server compares them as a set with the current flags); sent only when there are some.
   */
  approve: (run: CodingRun, acknowledgedFlags: string[] = []) => post(run, 'approve-plan', {
    ...revision(run), plan_sha256: run.details.plan_sha256,
    ...(acknowledgedFlags.length ? { acknowledged_flags: acknowledgedFlags } : {}),
  }),
  cancel: (run: CodingRun) => post(run, 'cancel', revision(run)),
  review: (run: CodingRun, decision: string, comment: string) => post(run, 'review', { ...revision(run), decision, comment }),
  revise: (actor: string, run: CodingRun, goal: string, options?: RepeatOptions) =>
    repeatable(actor, run.id + ':revise', path(run.id) + '/revise', { ...revision(run), goal }, 'body', options),
  evidence: (run: CodingRun) => apiRequest<unknown>(path(run.id) + '/evidence'),
  /** Proposed TANTRA execution_event mapping. Export only: nothing is sent anywhere. */
  executionEvent: (id: string) => apiRequest<CodingExecutionEvent>(path(id) + '/execution-event'),
  dataset: () => apiRequest<unknown>('/coding/evaluation/dataset'),
  /**
   * POST /coding/sumscript/compile-validate: the local SUM-SCRIPT decision validator (Developer
   * Tools). The backend calls only the operator's loopback validator and never its execute route;
   * the stages may write records to the validator's local store. The route reads no
   * Idempotency-Key, so none is sent. Answers are read with a tolerant reader (sumscript.ts).
   */
  compileValidateSumScript: (body: SumScriptDecision) =>
    apiRequest<SumScriptValidationResult>('/coding/sumscript/compile-validate', {
      method: 'POST',
      body: JSON.stringify(body),
      timeoutMs: SUMSCRIPT_TIMEOUT_MS,
    }),
  /**
   * GET /coding/runs/{id}/focus (WS15 step B, A-13): the focus monitor's notice for this run. A
   * recommendation only; reading it writes nothing and nothing changes until a person decides.
   */
  focus: async (runId: string, signal?: AbortSignal): Promise<RunFocus> =>
    normalizeRunFocus(await apiRequest<unknown>(path(runId) + '/focus', { signal })),
  /**
   * POST /coding/runs/{id}/intent-gap (A-9): the run's story asks for the wrong thing, with the
   * person's reason of 5 to 600 characters. The body is the reason only (the route refuses any
   * other key) and the route reads no Idempotency-Key, so none is sent.
   */
  reportIntentGap: (runId: string, reason: string) =>
    apiRequest<RunIntentGap>(path(runId) + '/intent-gap', { method: 'POST', body: JSON.stringify({ reason }) }),
};

/** The server's machine-readable error code, when it sent one. */
export const errorCode = (error: unknown): string | null =>
  error instanceof ApiError && typeof error.data?.code === 'string' ? error.data.code : null;

export function errorText(error: unknown) {
  if (!(error instanceof Error)) return 'Request failed. Reload to check its outcome.';
  const code = errorCode(error);
  return error.message + (code ? ` (${code})` : '');
}

/** Codes meaning a run's pinned Builder Studio version can no longer do work (capabilities may be stale). */
export const AGENT_STOP_CODES = ['agent_suspended', 'agent_not_active', 'agent_version_not_found'];

/**
 * Builder's own codes on a 5xx answer given before anything was recorded or sent: the provider
 * data-use gate (paid_tier_required, data_use_unclassified and, for Claude and OpenAI (WS16),
 * data_use_not_attested; their texts end "Nothing was sent.") and the instruction layers
 * (base_layer_over_cap, standards_layer_invalid). Definite answers.
 */
export const NOTHING_SENT_CODES: readonly string[] = ['paid_tier_required', 'data_use_unclassified', 'data_use_not_attested', 'base_layer_over_cap', 'standards_layer_invalid'];

/**
 * A definite server answer: a 4xx, or a 5xx carrying one of NOTHING_SENT_CODES. The saved request
 * key is then done (the next attempt is a new request) and no "outcome unknown" advice applies.
 */
export const definiteRefusal = (error: unknown) =>
  error instanceof ApiError &&
  ((error.status >= 400 && error.status < 500) || (error.status >= 500 && NOTHING_SENT_CODES.includes(errorCode(error) ?? '')));

/** Only a lost answer or another 5xx may still be pending; a definite refusal is not. */
export const outcomeUncertain = (error: unknown) => !definiteRefusal(error);

const reasons: Record<string, string> = {
  schema_validation: 'Model output failed the strict plan schema',
  invalid_json: 'Model output was not complete valid JSON',
  empty_response: 'Model returned no plan',
  oversized_response: 'Model output exceeded its size limit',
  incomplete_response: 'Model stopped before completing the plan',
  missing_candidate: 'Provider returned no completed candidate',
  unexpected_tool_output: 'Provider returned tool or non-text output',
  provider_contract_error: 'Provider response did not match the expected contract',
  provider_http_error: 'Provider rejected the request',
  timeout: 'Provider request timed out',
  network: 'Provider could not be reached',
  request_failed: 'Provider request failed',
  // WS16 (Claude and OpenAI through the model seam). Every provider_refused shows "refusal": an
  // explicit refusal, OpenAI's content filter or a 403 policy answer. A credits failure's reason
  // names the provider's answer (billing, credit_balance, spend_limit, usage_limit,
  // insufficient_quota); its text is always the one fixed text, and Builder never switches profiles.
  credits_exhausted: CREDITS_TEXT,
  billing: CREDITS_TEXT,
  credit_balance: CREDITS_TEXT,
  spend_limit: CREDITS_TEXT,
  usage_limit: CREDITS_TEXT,
  insufficient_quota: CREDITS_TEXT,
  refusal: 'The model declined the request',
  provider_auth_failed: 'Provider rejected the profile key',
  provider_permission_denied: 'Provider refused the key for this model or workspace',
  provider_model_unavailable: 'Provider did not find the model',
  provider_workspace_required: 'The key needs a workspace setting',
  provider_rate_limited: 'Provider rate limit reached',
  provider_rejected_request: 'Provider rejected the request',
  provider_fallback_not_permitted: 'The model does not accept the configured fallback models',
  provider_not_configured: 'Profile key not configured',
  provider_key_invalid: 'Profile key is malformed',
  provider_environment_conflict: 'A server environment variable blocks Claude requests',
  overloaded: 'Provider overloaded',
  http_5xx: 'Provider server error',
  failed: 'Provider reported the request as failed',
  http_error: 'Provider answered with an unexpected HTTP status',
};

/** Readable lines from bounded failure metadata. Values are already allow-listed by the API. */
export function describeFailure(details?: CodingFailureDetails): string[] {
  if (!details) return [];
  const lines = [`Cause: ${reasons[details.reason] || details.reason.replace(/_/g, ' ')} (${details.reason})`];
  if (details.fields?.length) lines.push('Fields: ' + details.fields.map(item => `${item.field} — ${item.type.replace(/_/g, ' ')}`).join('; '));
  if (details.finish_reason) lines.push(`Finish reason: ${details.finish_reason}`);
  const tokens = [
    details.output_tokens !== undefined && `output tokens ${details.output_tokens}`,
    details.thinking_tokens !== undefined && `thinking tokens ${details.thinking_tokens}`,
  ].filter(Boolean);
  if (tokens.length) lines.push('Usage: ' + tokens.join(' · '));
  if (details.http_status) lines.push(`HTTP status: ${details.http_status}${details.provider_status ? ` ${details.provider_status}` : ''}`);
  if (details.line) lines.push(`JSON position: line ${details.line}, column ${details.column ?? '?'}`);
  return lines;
}

export function codingStatus(status: string) {
  const labels: Record<string, string> = {
    inspected: 'Repository inspected', planning: 'Generating proposal', awaiting_approval: 'Plan approval required',
    approved: 'Plan approved · ready to run', running: 'Isolated execution in progress',
    completed_pending_review: 'Tests passed · review required', test_failed: 'Tests failed', timed_out: 'Execution timed out',
    blocked: 'Blocked', cancelled: 'Cancelled', revision_requested: 'Revision requested', rejected: 'Rejected',
    accepted_local_review: 'Accepted in local review · BHIV validation pending',
  };
  return labels[status] || status.replace(/_/g, ' ');
}

// ------------------------------------------------------------------ WS15 step B: the focus monitor (A-13)
// Tolerant readers of the run view. services/specs.ts reuses the recommendation and decision
// readers for the task view (the existing import direction, Amendment B-5).

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const kindOf = (value: unknown): RunFocus['kind'] => (value === 'direct' || value === 'story' || value === 'none' ? value : null);

/** One signal with Builder's fixed text (a string code and text), or null; its value is a number or a boolean. */
export function focusSignalOf(raw: unknown): FocusSignal | null {
  const value = record(raw);
  if (!value || typeof value.code !== 'string' || typeof value.text !== 'string') return null;
  return {
    code: value.code,
    value: typeof value.value === 'boolean' ? value.value : num(value.value),
    threshold: num(value.threshold),
    text: value.text,
  };
}

/** A recommendation only as a record with a string action and text; its track is light or full, else null. */
export function focusRecommendationOf(raw: unknown): FocusRecommendation | null {
  const value = record(raw);
  if (!value || typeof value.action !== 'string' || typeof value.text !== 'string') return null;
  return { action: value.action, track: value.track === 'light' || value.track === 'full' ? value.track : null, text: value.text };
}

/** A recorded decision only as a record with a string triage id. */
export function focusDecisionOf(raw: unknown): FocusDecision | null {
  const value = record(raw);
  if (!value || typeof value.triage_id !== 'string') return null;
  return {
    triage_id: value.triage_id,
    final_track: text(value.final_track),
    reason: str(value.reason),
    created_by: text(value.created_by),
    created_at: str(value.created_at),
  };
}

const focusReasonOf = (raw: unknown): SpecReason | null => {
  const value = record(raw);
  return value && typeof value.text === 'string' && value.text.trim() ? { code: text(value.code), text: value.text } : null;
};

/**
 * GET /coding/runs/{id}/focus as the server sent it, always with every key of the run view. A
 * missing or malformed value never reads as enabled, applying, recommended or decided.
 */
export function normalizeRunFocus(raw: unknown): RunFocus {
  const value = record(raw) ?? {};
  const spec = record(value.spec);
  return {
    schema: text(value.schema),
    enabled: value.enabled === true,
    rules_version: str(value.rules_version),
    run_id: text(value.run_id),
    kind: kindOf(value.kind),
    applies: value.applies === true,
    reason: focusReasonOf(value.reason),
    recommendation: focusRecommendationOf(value.recommendation),
    suggested_reason: str(value.suggested_reason),
    actions: Array.isArray(value.actions) ? value.actions.filter((item): item is string => typeof item === 'string') : [],
    signals: Array.isArray(value.signals)
      ? value.signals.map(focusSignalOf).filter((item): item is FocusSignal => item !== null)
      : [],
    facts: record(value.facts) ?? {},
    note: text(value.note),
    decision: focusDecisionOf(value.decision),
    spec: spec && typeof spec.id === 'string' ? { id: spec.id, status: text(spec.status) } : null,
  };
}
