import { ApiError, apiBlobRequest, apiRequest, getApiBaseUrl } from './api';
import { normalizeModelCall } from '../components/models/modelText';
import { answerDefinite } from './artifacts';
import { errorCode, NOTHING_SENT_CODES, stableJson } from './coding';
import { requestTickets, textIdentity } from './requestTickets';
import {
  ARTIFACT_KINDS,
  TRACKS,
  type ApprovalView,
  type ArtifactEntry,
  type ArtifactKind,
  type DraftAttempt,
  type DroppedEntry,
  type LintCounts,
  type LintFinding,
  type ModelCallEstimate,
  type ModelDraftResult,
  type PrefillBlocker,
  type Readiness,
  type ReadinessFinding,
  type RevisionRef,
  type SpecChange,
  type SpecConfig,
  type SpecCounts,
  type SpecCreateRequest,
  type SpecDocument,
  type SpecEvent,
  type SpecReason,
  type SpecState,
  type SpecSummary,
  type SpecTrack,
  type StoryEntry,
  type StoryPacket,
  type StoryPrefill,
  type StorySetView,
  type Track,
  type TrackChange,
  type TriageHistory,
  type TriageOverride,
  type TriageSignal,
  type TriageView,
  type VersionSummary,
  type VersionView,
  type Waves,
} from '../types/specs';

/**
 * Spec-driven planning (WS15 step A, architecture A-12): plain functions over the shared API
 * client for /api/v1/specs. The server decides every rule and answers in its own words; nothing
 * here approves, drafts or decides anything by itself.
 *
 * - Creating writes (a spec, a person's draft, a template draft, a model draft) carry an
 *   Idempotency-Key from `requestTickets("bhiv_spec_request:")`. The key belongs to one request
 *   identity (the API address, the spec and its revision, and the request) and is kept after a
 *   lost answer or a 5xx that is not final, so a retry is answered from the server's record; a
 *   definite answer ends it (`specAnswerDefinite`).
 * - State changes send `expected_revision`: the spec's revision for PATCH /specs/{id}, the
 *   version's own revision for edit and propose (409 revision_conflict with current_revision).
 *   A decision is pinned by the version's sha256 instead; the server refuses any other field.
 * - A model draft gets 155 s (one bounded provider call); everything else keeps the 15 s default.
 * - POST /triage takes no Idempotency-Key (the route reads none), so none is sent.
 */

const BASE = '/specs';
const enc = encodeURIComponent;
const tickets = requestTickets('bhiv_spec_request:');

/** The deadline of POST /specs/{id}/drafts, like task guidance's one bounded model call. */
export const MODEL_DRAFT_TIMEOUT_MS = 155000;

/** Shown when the server did not say that model drafting is available. */
export const DRAFTING_UNKNOWN = 'This server did not report model drafting as available. Use a template draft.';
/** A 2xx answer without a readable spec or version: the change may have been made. */
export const UNREADABLE_ANSWER = 'The server answered without a readable spec. Reload the spec to check it.';

/** 5xx codes given before anything was stored or sent: model drafting off, and the data-use gate. */
const NOTHING_STORED_CODES: ReadonlySet<string> = new Set(['spec_drafting_off', ...NOTHING_SENT_CODES]);
/** Attempt statuses of a model draft that is still in progress: its key is kept for the replay. */
const ATTEMPT_IN_PROGRESS: ReadonlySet<string> = new Set(['running', 'finishing']);

/**
 * A definite answer to a creating write: any 4xx, 503 feature_disabled (answerDefinite), or a 5xx
 * given before anything was stored (503 spec_drafting_off; the data-use gate's paid_tier_required
 * and data_use_unclassified; the instruction layers). The request key is then done. A lost answer
 * or any other 5xx may still have been recorded, so the key is kept.
 */
export function specAnswerDefinite(error: unknown): boolean {
  if (answerDefinite(error)) return true;
  return error instanceof ApiError && error.status >= 500 && NOTHING_STORED_CODES.has(errorCode(error) ?? '');
}
export const specOutcomeUncertain = (error: unknown) => !specAnswerDefinite(error);

/** The spec's current revision a 409 revision_conflict names, when it sent one. */
export function conflictRevision(error: unknown): number | null {
  const value = error instanceof ApiError ? error.data?.current_revision : undefined;
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

/** The refs a refusal names (409 ears_errors: the requirements and criteria with errors). */
export function errorRefs(error: unknown): string[] {
  const refs = error instanceof ApiError ? error.data?.refs : undefined;
  return Array.isArray(refs) ? refs.filter((item): item is string => typeof item === 'string') : [];
}

/**
 * The field paths a 422 spec_document_invalid names, dotted and without the leading "content"
 * ("requirements.0.text"). The server sends paths only, never a submitted value (INV-6).
 */
export function errorFields(error: unknown): string[] {
  const fields = error instanceof ApiError ? error.data?.fields : undefined;
  if (!Array.isArray(fields)) return [];
  return fields
    .filter((path): path is unknown[] => Array.isArray(path))
    .map((path) => path.filter((part) => typeof part === 'string' || typeof part === 'number').map(String))
    .map((parts) => (parts[0] === 'content' ? parts.slice(1) : parts).join('.'))
    .filter(Boolean);
}

// ------------------------------------------------------------------ tolerant readers

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const count = (value: unknown): number => {
  const parsed = num(value);
  return parsed !== null && parsed >= 0 ? Math.trunc(parsed) : 0;
};
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
function list<T>(value: unknown, read: (item: Json) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  const out: T[] = [];
  for (const item of value) {
    const entry = record(item);
    const parsed = entry ? read(entry) : null;
    if (parsed !== null) out.push(parsed);
  }
  return out;
}

export const isTrack = (value: unknown): value is Track => (TRACKS as readonly unknown[]).includes(value);
export const isKind = (value: unknown): value is ArtifactKind => (ARTIFACT_KINDS as readonly unknown[]).includes(value);
const trackOf = (value: unknown, fallback: Track = 'direct'): Track => (isTrack(value) ? value : fallback);
const specTrackOf = (value: unknown): SpecTrack => (value === 'full' ? 'full' : 'light');

function reasonOf(raw: unknown): SpecReason | null {
  const value = record(raw);
  return value && typeof value.text === 'string' && value.text.trim() ? { code: text(value.code), text: value.text } : null;
}

function estimateOf(raw: unknown): ModelCallEstimate | null {
  const value = record(raw);
  if (!value) return null;
  return {
    full: num(value.full),
    light: num(value.light),
    epics: num(value.epics),
    epics_assumed: value.epics_assumed === true,
    basis: text(value.basis),
  };
}

const signalOf = (value: Json): TriageSignal | null =>
  typeof value.id === 'string'
    ? { id: value.id, weight: num(value.weight) ?? 0, count: count(value.count), matched: strings(value.matched) }
    : null;

/** A triage decision as the server sent it (null without an id). The options keep the rule track first. */
export function normalizeTriage(raw: unknown): TriageView | null {
  const value = record(raw);
  if (!value || typeof value.id !== 'string') return null;
  const rule = trackOf(value.rule_track);
  const options = strings(value.options).filter(isTrack);
  return {
    id: value.id,
    task_id: text(value.task_id),
    input_sha256: text(value.input_sha256),
    rules_version: text(value.rules_version),
    score: num(value.score),
    margin: num(value.margin),
    rule_track: rule,
    signals: list(value.signals, signalOf),
    question: value.question === true,
    options: options.length === TRACKS.length && options[0] === rule ? options : [rule, ...TRACKS.filter((item) => item !== rule)],
    final_track: trackOf(value.final_track, rule),
    decided_by: value.decided_by === 'user' ? 'user' : 'rules',
    override_reason: str(value.override_reason),
    created_by: text(value.created_by),
    created_at: str(value.created_at),
    model_call_estimate: estimateOf(value.model_call_estimate),
  };
}

/** GET /specs/config as the server sent it: drafting is available only when it says so, without a reason. */
export function normalizeConfig(raw: unknown): SpecConfig {
  const value = record(raw) ?? {};
  const drafting = record(value.drafting) ?? {};
  const packet = record(value.packet) ?? {};
  const reason = reasonOf(drafting.reason);
  const available = drafting.available === true && !reason;
  return {
    enabled: value.enabled === true,
    drafting: {
      available,
      reason: available ? null : (reason ?? { code: 'not_reported', text: DRAFTING_UNKNOWN }),
      budget_remaining: num(drafting.budget_remaining),
    },
    packet: { soft: num(packet.soft), hard: num(packet.hard) },
    rules_version: str(value.rules_version),
  };
}

const approvalOf = (value: Json): ApprovalView | null =>
  typeof value.user_id === 'string'
    ? {
        user_id: value.user_id,
        role: text(value.role),
        decision: text(value.decision),
        sha256: text(value.sha256),
        self_authored: value.self_authored === true,
        note: str(value.note),
        at: str(value.at),
      }
    : null;

const findingOfLint = (value: Json): LintFinding | null =>
  typeof value.message === 'string'
    ? { ref: text(value.ref), code: text(value.code), severity: text(value.severity), message: value.message }
    : null;

function lintOf(raw: unknown): LintCounts {
  const value = record(raw) ?? {};
  const out: LintCounts = { errors: count(value.errors), warnings: count(value.warnings) };
  if (Array.isArray(value.findings)) out.findings = list(value.findings, findingOfLint);
  if (Array.isArray(value.blocking_refs)) out.blocking_refs = strings(value.blocking_refs);
  return out;
}

function summaryOf(value: Json): VersionSummary | null {
  if (typeof value.id !== 'string' || !isKind(value.kind)) return null;
  // WS16: a Claude or OpenAI model version's record; kept only when it is one, so every other
  // version keeps exactly its earlier keys.
  const call = normalizeModelCall(value.model_call);
  return {
    id: value.id,
    spec_id: text(value.spec_id),
    kind: value.kind,
    epic_key: text(value.epic_key),
    version: count(value.version),
    status: text(value.status) || 'unknown',
    origin: text(value.origin) || 'unknown',
    provider: str(value.provider),
    content_sha256: text(value.content_sha256),
    revision: count(value.revision),
    // Staleness is the server's: a missing flag is null (shown as "Staleness not reported"),
    // never false, which the cards would show as current.
    stale: typeof value.stale === 'boolean' ? value.stale : null,
    stale_reasons: strings(value.stale_reasons),
    lint: lintOf(value.lint),
    required_roles: strings(value.required_roles),
    // D-A11: whether the approvals cover the roles required now; null when not reported.
    approval_complete: typeof value.approval_complete === 'boolean' ? value.approval_complete : null,
    missing_roles: strings(value.missing_roles),
    approval_label: typeof value.approval_label === 'string' && value.approval_label.trim() ? value.approval_label : null,
    approvals: list(value.approvals, approvalOf),
    author_ids: strings(value.author_ids),
    created_by: text(value.created_by),
    created_at: str(value.created_at),
    updated_at: str(value.updated_at),
    ...(call ? { model_call: call } : {}),
  };
}

/** A version view (content, Markdown, findings) as the server sent it; null without an id or a known kind. */
export function normalizeVersion(raw: unknown): VersionView | null {
  const value = record(raw);
  const summary = value ? summaryOf(value) : null;
  if (!value || !summary) return null;
  const view: VersionView = { ...summary };
  if (typeof value.schema_version === 'string') view.schema_version = value.schema_version;
  const content = record(value.content);
  if (content) view.content = content as unknown as SpecDocument;
  const detail = record(value.origin_detail);
  if (detail) view.origin_detail = detail;
  const basis = record(value.based_on);
  if (basis) view.based_on = basis;
  if (typeof value.markdown === 'string') view.markdown = value.markdown;
  return view;
}

const findingOf = (value: Json): ReadinessFinding | null =>
  typeof value.message === 'string'
    ? { code: text(value.code), severity: text(value.severity), message: value.message, refs: strings(value.refs) }
    : null;

function wavesOf(raw: unknown): Waves {
  const value = record(raw) ?? {};
  const byStory: Record<string, number> = {};
  for (const [key, wave] of Object.entries(record(value.by_story) ?? {})) {
    const number = num(wave);
    if (number !== null) byStory[key] = number;
  }
  const order = Array.isArray(value.order) ? value.order.map(strings).filter((keys) => keys.length > 0) : [];
  return { by_story: byStory, order, external: strings(value.external), cycle: strings(value.cycle) };
}

/** A readiness result (GET /readiness, or a story set's) as the server sent it. */
export function normalizeReadiness(raw: unknown): Readiness {
  const value = record(raw) ?? {};
  return { verdict: text(value.verdict) || 'unknown', findings: list(value.findings, findingOf), waves: wavesOf(value.waves) };
}

const storyOf = (value: Json): StoryEntry | null =>
  typeof value.key === 'string'
    ? {
        key: value.key,
        title: text(value.title),
        status: text(value.status) || 'unknown',
        run_id: str(value.run_id),
        run_status: str(value.run_status),
        wave: num(value.wave),
        depends_on: strings(value.depends_on),
        size: text(value.size),
        risk: text(value.risk),
        packet_tokens: num(value.packet_tokens),
      }
    : null;

const droppedOf = (value: Json): DroppedEntry | null =>
  typeof value.key === 'string' ? { key: value.key, reason: text(value.reason), status: text(value.status) || 'dropped' } : null;

function storySetOf(value: Json): StorySetView | null {
  if (typeof value.stories_artifact_id !== 'string') return null;
  const readiness = normalizeReadiness({ ...(record(value.readiness) ?? {}), waves: value.waves });
  return {
    epic_key: text(value.epic_key),
    stories_artifact_id: value.stories_artifact_id,
    stories_version: count(value.stories_version),
    stories_status: text(value.stories_status) || 'unknown',
    stale: value.stale === true,
    readiness: { verdict: readiness.verdict, findings: readiness.findings },
    waves: readiness.waves,
    stories: list(value.stories, storyOf),
    dropped: list(value.dropped, droppedOf),
  };
}

function entryOf(value: Json): ArtifactEntry | null {
  const latest = record(value.latest);
  const summary = latest ? summaryOf(latest) : null;
  if (!summary) return null;
  const approved = record(value.approved);
  return {
    kind: summary.kind,
    epic_key: text(value.epic_key),
    latest: summary,
    approved: approved ? summaryOf(approved) : null,
  };
}

function countsOf(raw: unknown): SpecCounts | null {
  const value = record(raw);
  if (!value) return null;
  const byStatus: Record<string, number> = {};
  for (const [key, item] of Object.entries(record(value.stories_by_status) ?? {})) byStatus[key] = count(item);
  return {
    artifacts: count(value.artifacts),
    approved: count(value.approved),
    stale: count(value.stale),
    awaiting_approval: count(value.awaiting_approval),
    drafts: count(value.drafts),
    stories: count(value.stories),
    stories_by_status: byStatus,
  };
}

/** The state view (spec-state/1.0) as the server sent it; null without a spec id. */
export function normalizeState(raw: unknown): SpecState | null {
  const value = record(raw);
  const spec = record(value?.spec);
  if (!value || !spec || typeof spec.id !== 'string') return null;
  const task = record(value.task) ?? {};
  const triage = record(value.triage) ?? {};
  const summary: SpecSummary = {
    id: spec.id,
    task_id: text(spec.task_id),
    track: specTrackOf(spec.track ?? value.track),
    status: text(spec.status) || 'unknown',
    revision: count(spec.revision),
    triage_id: str(spec.triage_id),
    task_plan_sha256: text(spec.task_plan_sha256),
    created_by: text(spec.created_by),
    created_at: str(spec.created_at),
    updated_at: str(spec.updated_at),
  };
  if (typeof spec.plan_current === 'boolean') summary.plan_current = spec.plan_current;
  return {
    schema_version: text(value.schema_version),
    as_of: str(value.as_of),
    task: {
      id: text(task.id),
      title: text(task.title),
      plan_approved: task.plan_approved === true,
      plan_sha256: text(task.plan_sha256),
    },
    spec: summary,
    track: summary.track,
    triage: {
      spec_decision: normalizeTriage(triage.spec_decision),
      latest: normalizeTriage(triage.latest),
      conflicts_with_spec: triage.conflicts_with_spec === true,
    },
    artifacts: list(value.artifacts, entryOf),
    story_sets: list(value.story_sets, storySetOf),
    next_actions: strings(value.next_actions),
    counts: countsOf(value.counts),
    model_call_estimate: estimateOf(value.model_call_estimate),
  };
}

function attemptOf(raw: unknown): DraftAttempt {
  const value = record(raw) ?? {};
  // WS16: the server sends model_call on every attempt (null for Gemini and the doubles); the key
  // is kept only for a record.
  const call = normalizeModelCall(value.model_call);
  return {
    id: text(value.id),
    spec_id: text(value.spec_id),
    kind: text(value.kind),
    epic_key: text(value.epic_key),
    status: text(value.status) || 'unknown',
    error_code: str(value.error_code),
    text: str(value.text),
    provider: str(value.provider),
    model: str(value.model),
    base_revision: num(value.base_revision),
    input_sha256: str(value.input_sha256),
    artifact_id: str(value.artifact_id),
    tokens_used: num(value.tokens_used),
    duration_ms: num(value.duration_ms),
    created_by: text(value.created_by),
    created_at: str(value.created_at),
    finished_at: str(value.finished_at),
    ...(call ? { model_call: call } : {}),
  };
}

const blockerOf = (value: Json): PrefillBlocker | null =>
  typeof value.text === 'string' ? { code: text(value.code), text: value.text } : null;

const eventOf = (value: Json): SpecEvent | null =>
  typeof value.action === 'string'
    ? {
        seq: count(value.seq),
        action: value.action,
        actor_id: text(value.actor_id),
        data: record(value.data) ?? {},
        created_at: str(value.created_at),
      }
    : null;

/** A `track_changed` event's who, from, to and reason (the reason is the person's text). */
const trackChangeOf = (event: SpecEvent): TrackChange => ({
  actor_id: event.actor_id,
  from: text(event.data.from),
  to: text(event.data.to),
  reason: text(event.data.reason),
  at: event.created_at,
});

/** GET .../packet as the server sent it. */
export function normalizePacket(raw: unknown): StoryPacket {
  const value = record(raw) ?? {};
  return {
    packet: record(value.packet) ?? {},
    sha256: text(value.sha256),
    tokens: num(value.tokens),
    soft: num(value.soft),
    hard: num(value.hard),
    over_soft: value.over_soft === true,
    over_hard: value.over_hard === true,
  };
}

/** GET .../prefill as the server sent it; its blockers are the server's words. */
export function normalizePrefill(raw: unknown): StoryPrefill {
  const value = record(raw) ?? {};
  return {
    task_id: text(value.task_id),
    story_key: text(value.story_key),
    goal: text(value.goal),
    acceptance_criteria: text(value.acceptance_criteria),
    non_goals: text(value.non_goals),
    write_paths: strings(value.write_paths),
    packet_sha256: text(value.packet_sha256),
    tokens: num(value.tokens),
    blockers: list(value.blockers, blockerOf),
  };
}

const stateOrThrow = (raw: unknown): SpecState => {
  const state = normalizeState(raw);
  if (!state) throw new Error(UNREADABLE_ANSWER);
  return state;
};
const versionOrThrow = (raw: unknown): VersionView => {
  const view = normalizeVersion(raw);
  if (!view) throw new Error(UNREADABLE_ANSWER);
  return view;
};

// ------------------------------------------------------------------ request keys

/** One creating request: the API address and the request's own parts. */
const identity = (...parts: (string | number)[]) => textIdentity([getApiBaseUrl(), ...parts].join('\n'));

/**
 * Sends a creating write with the request key of its identity. Every 2xx ends the key unless
 * `keep` says the work is still in progress (a model draft still running); a definite failure
 * ends it too; a lost answer or a non-final 5xx keeps it, so the retry reads the server's record.
 */
async function keyed(id: string, send: (key: string) => Promise<unknown>, keep: (answer: unknown) => boolean = () => false): Promise<unknown> {
  const key = tickets.take(id);
  try {
    const answer = await send(key);
    if (!keep(answer)) tickets.drop(id, key);
    return answer;
  } catch (error) {
    if (specAnswerDefinite(error)) tickets.drop(id, key);
    throw error;
  }
}

const post = (endpoint: string, body: unknown, extra: { key?: string; timeoutMs?: number } = {}) =>
  apiRequest<unknown>(endpoint, {
    method: 'POST',
    body: JSON.stringify(body),
    ...(extra.key ? { headers: { 'Idempotency-Key': extra.key } } : {}),
    ...(extra.timeoutMs ? { timeoutMs: extra.timeoutMs } : {}),
  });
const patch = (endpoint: string, body: unknown) => apiRequest<unknown>(endpoint, { method: 'PATCH', body: JSON.stringify(body) });
const specPath = (specId: string) => `${BASE}/${enc(specId)}`;
const versionPath = (specId: string, artifactId: string) => `${specPath(specId)}/artifacts/${enc(artifactId)}`;

// ------------------------------------------------------------------ reads

/** GET /specs/config: whether model drafting is available (and why not), the packet caps and the rules. */
export async function getConfig(signal?: AbortSignal): Promise<SpecConfig> {
  return normalizeConfig(await apiRequest<unknown>(`${BASE}/config`, { signal }));
}

/** GET /specs/triage?task_id=: the newest decision first (up to 20). */
export async function getTriage(taskId: string, signal?: AbortSignal): Promise<TriageHistory> {
  const value = record(await apiRequest<unknown>(`${BASE}/triage?task_id=${enc(taskId)}`, { signal })) ?? {};
  const history = list(value.history, (item) => normalizeTriage(item));
  return { latest: normalizeTriage(value.latest) ?? history[0] ?? null, history };
}

/** GET /specs?task_id=: the task's one spec, or null when it has none (Direct). */
export async function getSpecForTask(taskId: string, signal?: AbortSignal): Promise<SpecState | null> {
  const value = record(await apiRequest<unknown>(`${BASE}?task_id=${enc(taskId)}`, { signal })) ?? {};
  return normalizeState(value.spec);
}

/** GET /specs/{id}: the state view. */
export async function getSpec(specId: string, signal?: AbortSignal): Promise<SpecState> {
  return stateOrThrow(await apiRequest<unknown>(specPath(specId), { signal }));
}

/** GET /specs/{id}/artifacts: every version (or one kind and epic's), newest first, without content. */
export async function listVersions(
  specId: string,
  filter: { kind?: ArtifactKind; epic_key?: string } = {},
): Promise<VersionSummary[]> {
  const params = new URLSearchParams();
  if (filter.kind) params.set('kind', filter.kind);
  if (filter.epic_key !== undefined) params.set('epic_key', filter.epic_key);
  const search = params.toString();
  const value = record(await apiRequest<unknown>(`${specPath(specId)}/artifacts${search ? `?${search}` : ''}`)) ?? {};
  return list(value.versions, summaryOf);
}

/** GET /specs/{id}/artifacts/{aid}: one version with its content, lint findings and Markdown view. */
export async function getVersion(specId: string, artifactId: string, signal?: AbortSignal): Promise<VersionView> {
  return versionOrThrow(await apiRequest<unknown>(versionPath(specId, artifactId), { signal }));
}

/** GET /specs/{id}/readiness: one story set's verdict, findings and waves ('' is the light set). */
export async function readiness(specId: string, epicKey = ''): Promise<Readiness> {
  const search = epicKey ? `?epic_key=${enc(epicKey)}` : '';
  return normalizeReadiness(await apiRequest<unknown>(`${specPath(specId)}/readiness${search}`));
}

/** GET /specs/{id}/stories/{key}/packet: the story's context packet, built from approved records only. */
export async function packet(specId: string, storyKey: string): Promise<StoryPacket> {
  return normalizePacket(await apiRequest<unknown>(`${specPath(specId)}/stories/${enc(storyKey)}/packet`));
}

/** GET /specs/{id}/stories/{key}/prefill: the coding intake fields and every reason a run cannot start. */
export async function prefill(specId: string, storyKey: string): Promise<StoryPrefill> {
  return normalizePrefill(await apiRequest<unknown>(`${specPath(specId)}/stories/${enc(storyKey)}/prefill`));
}

/** GET /specs/{id}/state?format=markdown: the state as Builder's Markdown text (show it as inert text). */
export async function stateMarkdown(specId: string): Promise<string> {
  const blob = await apiBlobRequest(`${specPath(specId)}/state?format=markdown`, { headers: { Accept: 'text/markdown' } });
  return blob.text();
}

/** The largest page GET /specs/{id}/events gives (the server's EVENTS_MAX). */
export const EVENTS_PAGE = 200;
/** At most this many pages are read when looking for the newest track change (10,000 events). */
export const EVENT_PAGES_MAX = 50;
/** Said instead of guessing when the pages run out before the newest track change is known. */
export const TRACK_CHANGE_NOT_FOUND = 'The newest track change could not be found in the spec’s event pages.';

/** GET /specs/{id}/events?after_seq=&limit=: one page of the spec's events, oldest first. */
export async function listEvents(specId: string, afterSeq = 0, limit = EVENTS_PAGE, signal?: AbortSignal): Promise<SpecEvent[]> {
  const params = new URLSearchParams({ after_seq: String(afterSeq), limit: String(limit) });
  const value = record(await apiRequest<unknown>(`${specPath(specId)}/events?${params}`, { signal })) ?? {};
  return list(value.events, eventOf);
}

/**
 * The newest `track_changed` event of a spec (who switched light and full, and why), or null when
 * it has none. The server lists events oldest first in pages of at most 200, so the pages are read
 * in order; when they stop advancing or EVENT_PAGES_MAX is reached, it says so instead of guessing.
 */
export async function latestTrackChange(specId: string, signal?: AbortSignal): Promise<TrackChange | null> {
  let after = 0;
  let found: SpecEvent | null = null;
  for (let page = 0; page < EVENT_PAGES_MAX; page += 1) {
    const events = await listEvents(specId, after, EVENTS_PAGE, signal);
    for (const event of events) if (event.action === 'track_changed') found = event;
    if (events.length < EVENTS_PAGE) return found ? trackChangeOf(found) : null;
    const last = events[events.length - 1].seq;
    if (last <= after) break;
    after = last;
  }
  throw new Error(TRACK_CHANGE_NOT_FOUND);
}

// ------------------------------------------------------------------ writes

/**
 * POST /specs/triage: the rules' track for a task, or a task editor's override with its reason
 * (stored as decided by the user, REQ-3). Each call records a decision; the newest one counts.
 */
export async function triage(taskId: string, override?: TriageOverride): Promise<TriageView> {
  const body: Json = { task_id: taskId };
  if (override) body.override = { track: override.track, reason: override.reason };
  const view = normalizeTriage(await post(`${BASE}/triage`, body));
  if (!view) throw new Error(UNREADABLE_ANSWER);
  return view;
}

/**
 * POST /specs with an Idempotency-Key: the task's one spec, from its approved plan. Send the id of
 * the triage decision on screen; a decision that chose another track is 409 triage_track_mismatch
 * (record the override with POST /triage first).
 */
export async function createSpec(request: SpecCreateRequest): Promise<SpecState> {
  const body = { task_id: request.task_id, track: request.track, triage_id: request.triage_id ?? null };
  const id = await identity('create_spec', stableJson(body));
  return stateOrThrow(await keyed(id, (key) => post(BASE, body, { key })));
}

/** PATCH /specs/{id} with the spec's expected_revision: another track or status, with a reason. */
export async function patchSpec(spec: RevisionRef, change: SpecChange): Promise<SpecState> {
  const body: Json = { expected_revision: spec.revision, reason: change.reason };
  if (change.track) body.track = change.track;
  if (change.status) body.status = change.status;
  return stateOrThrow(await patch(specPath(spec.id), body));
}

/**
 * POST /specs/{id}/artifacts with an Idempotency-Key: a person's draft (422 with field paths when
 * the schema refuses it; 409 draft_exists). The spec's revision joins the identity in the browser
 * only, so a draft sent after the spec changed is a new request.
 */
export async function createDraft(
  spec: RevisionRef,
  request: { kind: ArtifactKind; epic_key?: string; content: SpecDocument },
): Promise<VersionView> {
  const body = { kind: request.kind, epic_key: request.epic_key ?? '', content: request.content };
  const id = await identity('create_artifact', spec.id, `revision ${spec.revision}`, stableJson(body));
  return versionOrThrow(await keyed(id, (key) => post(`${specPath(spec.id)}/artifacts`, body, { key })));
}

/** POST /specs/{id}/artifacts/template with an Idempotency-Key: a deterministic draft; no model call. */
export async function createTemplate(spec: RevisionRef, request: { kind: ArtifactKind; epic_key?: string }): Promise<VersionView> {
  const body = { kind: request.kind, epic_key: request.epic_key ?? '' };
  const id = await identity('template_draft', spec.id, `revision ${spec.revision}`, stableJson(body));
  return versionOrThrow(await keyed(id, (key) => post(`${specPath(spec.id)}/artifacts/template`, body, { key })));
}

/** PATCH /specs/{id}/artifacts/{aid} with the version's expected_revision: new content for a draft. */
export async function editDraft(specId: string, version: RevisionRef, content: SpecDocument): Promise<VersionView> {
  return versionOrThrow(await patch(versionPath(specId, version.id), { expected_revision: version.revision, content }));
}

/** POST .../propose with the version's expected_revision: draft to proposed; the sha256 is frozen. */
export async function propose(specId: string, version: RevisionRef): Promise<VersionView> {
  return versionOrThrow(await post(`${versionPath(specId, version.id)}/propose`, { expected_revision: version.revision }));
}

/**
 * POST .../decision: a required approver's approve or reject of the exact version reviewed (its
 * sha256; 409 approval_mismatch when it changed). Nothing is approved by default or by a model.
 */
export async function decide(
  specId: string,
  version: { id: string; content_sha256: string },
  decision: 'approve' | 'reject',
  note?: string,
): Promise<VersionView> {
  const body: Json = { sha256: version.content_sha256, decision };
  const trimmed = note?.trim();
  if (trimmed) body.note = trimmed;
  return versionOrThrow(await post(`${versionPath(specId, version.id)}/decision`, body));
}

/**
 * POST /specs/{id}/drafts with an Idempotency-Key and a 155 s deadline: one model draft through
 * every server gate (503 spec_drafting_off while drafting is off; 429 spec_budget_exhausted). An
 * attempt that is still running keeps its key, so asking again reads its stored result.
 */
export async function modelDraft(
  spec: RevisionRef,
  request: { kind: ArtifactKind; epic_key?: string; focus?: string },
): Promise<ModelDraftResult> {
  const body: Json = { kind: request.kind, epic_key: request.epic_key ?? '' };
  const focus = request.focus?.trim();
  if (focus) body.focus = focus;
  const id = await identity('model_draft', spec.id, `revision ${spec.revision}`, stableJson(body));
  const raw = await keyed(
    id,
    (key) => post(`${specPath(spec.id)}/drafts`, body, { key, timeoutMs: MODEL_DRAFT_TIMEOUT_MS }),
    (answer) => ATTEMPT_IN_PROGRESS.has(attemptOf(record(answer)?.attempt).status),
  );
  const value = record(raw) ?? {};
  return { attempt: attemptOf(value.attempt), artifact: normalizeVersion(value.artifact) };
}
