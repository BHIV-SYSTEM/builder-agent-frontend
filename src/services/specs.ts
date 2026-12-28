import { ApiError, apiBlobRequest, apiRequest, getApiBaseUrl } from './api';
import { normalizeModelCall } from '../components/models/modelText';
import { answerDefinite, DOWNLOAD_TIMEOUT_MS } from './artifacts';
import { errorCode, focusDecisionOf, focusRecommendationOf, NOTHING_SENT_CODES, stableJson } from './coding';
import { requestTickets, textIdentity } from './requestTickets';
import { safeDownloadName, saveBlob } from './saveFile';
import {
  ARTIFACT_KINDS,
  SPEC_POLICY_KEYS,
  TRACKS,
  type ApprovalView,
  type ArtifactEntry,
  type ArtifactKind,
  type DraftAttempt,
  type DroppedEntry,
  type ImpactView,
  type LintCounts,
  type LintFinding,
  type ModelCallEstimate,
  type ModelDraftResult,
  type PatchPreview,
  type PlannedStackEntry,
  type PolicyDeviation,
  type PrefillBlocker,
  type Readiness,
  type ReadinessFinding,
  type RevisionRef,
  type SpecChange,
  type SpecConfig,
  type SpecCounts,
  type SpecCoverage,
  type SpecCreateRequest,
  type SpecDocument,
  type SpecEvent,
  type SpecPolicy,
  type SpecReason,
  type SpecState,
  type SpecSummary,
  type SpecTrack,
  type SpineDecision,
  type SpineQuestion,
  type StoryEntry,
  type StoryPacket,
  type StoryPrefill,
  type StoryReason,
  type StoryRecommendation,
  type StorySetView,
  type SwitchResult,
  type TaskFocus,
  type TaskFocusDirect,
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
 * - WS15 step B: the switch (POST /specs/switch) is a creating write and carries a key; the story
 *   actions (intent gap, keep acceptance) send `expected_revision` and no key; the patch-series
 *   preview and download get the 120 s download deadline, and the download only hands a file to
 *   the person (Builder applies it to no repository). New fields of existing views are kept only
 *   when the server sent them, so every step A object stays exactly as it was (REQ-35).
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
/** The server sent this key (whatever its value): step B's fields are added only then (REQ-35). */
const has = (value: Json, key: string) => Object.prototype.hasOwnProperty.call(value, key);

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

/** The step B switches the server sent: each known key whose value is a boolean, a finite number or a string. */
function policyOf(raw: Json): SpecPolicy {
  const policy: SpecPolicy = {};
  for (const key of SPEC_POLICY_KEYS) {
    const item = raw[key];
    if (typeof item === 'boolean' || typeof item === 'string' || (typeof item === 'number' && Number.isFinite(item))) policy[key] = item;
  }
  return policy;
}

const deviationOf = (value: Json): PolicyDeviation | null =>
  typeof value.setting === 'string' && typeof value.value === 'string' && typeof value.text === 'string' && value.text.trim()
    ? { setting: value.setting, value: value.value, text: value.text }
    : null;

/** GET /specs/config as the server sent it: drafting is available only when it says so, without a reason. */
export function normalizeConfig(raw: unknown): SpecConfig {
  const value = record(raw) ?? {};
  const drafting = record(value.drafting) ?? {};
  const packet = record(value.packet) ?? {};
  const reason = reasonOf(drafting.reason);
  const available = drafting.available === true && !reason;
  const config: SpecConfig = {
    enabled: value.enabled === true,
    drafting: {
      available,
      reason: available ? null : (reason ?? { code: 'not_reported', text: DRAFTING_UNKNOWN }),
      budget_remaining: num(drafting.budget_remaining),
    },
    packet: { soft: num(packet.soft), hard: num(packet.hard) },
    rules_version: str(value.rules_version),
  };
  // WS15 step B (A-7, A-26 CR-18): only when the server sent them, so an older server's config
  // stays exactly as it was.
  const policy = record(value.policy);
  if (policy) config.policy = policyOf(policy);
  if (Array.isArray(value.policy_deviations)) config.policy_deviations = list(value.policy_deviations, deviationOf);
  return config;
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

/** One planned stack entry (a string story key); it is satisfied only when the server says so. */
const stackEntryOf = (value: Json): PlannedStackEntry | null =>
  typeof value.story_key === 'string'
    ? {
        story_key: value.story_key,
        epic_key: text(value.epic_key),
        run_id: str(value.run_id),
        status: text(value.status) || 'not_started',
        satisfied: value.satisfied === true,
      }
    : null;

/** A planned stack: null when the server says there is none; anything but a list fails closed as `[]`. */
const stackOf = (raw: unknown): PlannedStackEntry[] | null => (raw === null ? null : list(raw, stackEntryOf));

/** A story's reason in the server's words; `detail` (a person's text) only when sent. */
function storyReasonOf(raw: unknown): StoryReason | null {
  const value = record(raw);
  if (!value || typeof value.text !== 'string' || !value.text.trim()) return null;
  const reason: StoryReason = { code: text(value.code), text: value.text };
  if (typeof value.detail === 'string') reason.detail = value.detail;
  return reason;
}

function storyOf(value: Json): StoryEntry | null {
  if (typeof value.key !== 'string') return null;
  const entry: StoryEntry = {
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
  };
  // WS15 step B (A-6, D-B35): each field only when the server sent its key. `satisfied` only as a
  // boolean (the board then falls back to the status) and `dependency_notes` only as a string.
  if (typeof value.satisfied === 'boolean') entry.satisfied = value.satisfied;
  if (has(value, 'reason')) entry.reason = storyReasonOf(value.reason);
  if (has(value, 'evidence_origin')) entry.evidence_origin = str(value.evidence_origin);
  if (has(value, 'review_decision')) entry.review_decision = str(value.review_decision);
  if (has(value, 'stack')) entry.stack = stackOf(value.stack);
  if (typeof value.dependency_notes === 'string') entry.dependency_notes = value.dependency_notes;
  return entry;
}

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

const spineQuestionOf = (value: Json): SpineQuestion | null =>
  typeof value.id === 'string' && typeof value.text === 'string'
    ? {
        id: value.id,
        source: text(value.source),
        text: value.text,
        blocking: value.blocking === true,
        answered: value.answered === true,
      }
    : null;
const spineDecisionOf = (value: Json): SpineDecision | null =>
  typeof value.id === 'string' ? { id: value.id, title: text(value.title), status: text(value.status) } : null;

/** The spine (A-6): the approved open questions and decisions; empty lists for anything but a record. */
function spineOf(raw: unknown): { questions: SpineQuestion[]; decisions: SpineDecision[] } {
  const value = record(raw);
  if (!value) return { questions: [], decisions: [] };
  return { questions: list(value.questions, spineQuestionOf), decisions: list(value.decisions, spineDecisionOf) };
}

/** The done gate's coverage (A-10); a missing or malformed one does not apply. */
function coverageOf(raw: unknown): SpecCoverage {
  const value = record(raw);
  if (!value) return { applies: false, accepted: 0, total: 0, text: null, missing_epics: [], stale_sets: [], old_plan_stories: [] };
  const coverage: SpecCoverage = {
    applies: value.applies === true,
    accepted: count(value.accepted),
    total: count(value.total),
    text: typeof value.text === 'string' && value.text.trim() ? value.text : null,
    missing_epics: strings(value.missing_epics),
    stale_sets: strings(value.stale_sets),
    old_plan_stories: strings(value.old_plan_stories),
  };
  // A-26 CR-7: only when the server sent the key.
  if (has(value, 'removed_epics'))
    coverage.removed_epics = list(value.removed_epics, (item) => ({ epic_key: text(item.epic_key), stories: count(item.stories) }));
  return coverage;
}

/** A focus-monitor notice for one story (codes only): a string story key and run id. */
const storyRecommendationOf = (value: Json): StoryRecommendation | null =>
  typeof value.story_key === 'string' && typeof value.run_id === 'string'
    ? {
        story_key: value.story_key,
        epic_key: text(value.epic_key),
        run_id: value.run_id,
        actions: strings(value.actions),
        codes: strings(value.codes),
      }
    : null;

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
  const state: SpecState = {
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
  // WS15 step B (A-6, A-10, A-13): only when the server sent the key, so a step A state stays as it was.
  if (has(value, 'spine')) state.spine = spineOf(value.spine);
  if (has(value, 'coverage')) state.coverage = coverageOf(value.coverage);
  if (has(value, 'recommendations')) state.recommendations = list(value.recommendations, storyRecommendationOf);
  return state;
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
  const form: StoryPrefill = {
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
  // WS15 step B (A-6): the planned stack and the server's text, only when it sent one.
  const stack = record(value.stack);
  if (stack && Array.isArray(stack.runs)) form.stack = { runs: list(stack.runs, stackEntryOf), text: text(stack.text) };
  return form;
}

// ------------------------------------------------------------------ WS15 step B readers (always every key)

const taskSignalOf = (value: Json): { code: string; text: string } | null =>
  typeof value.code === 'string' && typeof value.text === 'string' ? { code: value.code, text: value.text } : null;

function taskDirectOf(raw: unknown): TaskFocusDirect | null {
  const value = record(raw);
  if (!value || typeof value.run_id !== 'string') return null;
  return {
    run_id: value.run_id,
    recommendation: focusRecommendationOf(value.recommendation),
    suggested_reason: str(value.suggested_reason),
    signals: list(value.signals, taskSignalOf),
    decision: focusDecisionOf(value.decision),
    spec_status: value.spec_status === 'abandoned' ? 'abandoned' : null,
  };
}

/**
 * GET /specs/focus?task_id= as the server sent it (A-13). A missing or malformed value never reads
 * as enabled, recommended or decided.
 */
export function normalizeTaskFocus(raw: unknown): TaskFocus {
  const value = record(raw) ?? {};
  return {
    enabled: value.enabled === true,
    rules_version: str(value.rules_version),
    direct: taskDirectOf(value.direct),
    stories: list(value.stories, storyRecommendationOf),
  };
}

const storyRefOf = (value: Json): { story_key: string; epic_key: string } | null =>
  typeof value.story_key === 'string' ? { story_key: value.story_key, epic_key: text(value.epic_key) } : null;

/** GET .../artifacts/{aid}/impact as the server sent it (A-14, A-26 CR-2 and CR-7). */
export function normalizeImpact(raw: unknown): ImpactView {
  const value = record(raw) ?? {};
  const ids = record(value.ids) ?? {};
  const stories = record(value.stories) ?? {};
  const replaces = record(value.replaces);
  return {
    schema: text(value.schema),
    artifact_id: text(value.artifact_id),
    kind: text(value.kind),
    epic_key: text(value.epic_key),
    version: count(value.version),
    status: text(value.status),
    replaces: replaces && typeof replaces.id === 'string' ? { id: replaces.id, version: count(replaces.version) } : null,
    ids: { added: strings(ids.added), changed: strings(ids.changed), removed: strings(ids.removed), sections: strings(ids.sections) },
    stories: {
      intent_changed: list(stories.intent_changed, storyRefOf),
      needs_refresh: list(stories.needs_refresh, (item) =>
        typeof item.story_key === 'string'
          ? { story_key: item.story_key, run_id: text(item.run_id), stops_with: text(item.stops_with) }
          : null,
      ),
      reverify: list(stories.reverify, (item) =>
        typeof item.story_key === 'string' ? { story_key: item.story_key, run_id: text(item.run_id), reason: text(item.reason) } : null,
      ),
      removed_with_epic: list(stories.removed_with_epic, storyRefOf),
      stale: strings(stories.stale),
    },
    note: text(value.note),
    computed_at: str(value.computed_at),
  };
}

type PreviewPatch = PatchPreview['patches'][number];
const patchOf = (value: Json): PreviewPatch | null =>
  typeof value.story_key === 'string' && typeof value.run_id === 'string'
    ? {
        n: count(value.n),
        story_key: value.story_key,
        epic_key: text(value.epic_key),
        run_id: value.run_id,
        evidence_origin: str(value.evidence_origin),
        files: list(value.files, (file) => (typeof file.path === 'string' ? { path: file.path, action: text(file.action) } : null)),
      }
    : null;

/**
 * GET /specs/{id}/patch-series as the server sent it (A-15): a missing or malformed value never
 * reads as enabled, `crlf` is true only when the server says so, and the left-out stories keep
 * the server's code and text.
 */
export function normalizePatchPreview(raw: unknown): PatchPreview {
  const value = record(raw) ?? {};
  return {
    schema: text(value.schema),
    enabled: value.enabled === true,
    default_format: value.default_format === 'diff' ? 'diff' : 'mbox',
    repository_id: str(value.repository_id),
    commit: str(value.commit),
    patches: list(value.patches, patchOf),
    already_present: list(value.already_present, (item) =>
      typeof item.story_key === 'string' ? { story_key: item.story_key, run_id: text(item.run_id) } : null,
    ),
    left_out: list(value.left_out, (item) =>
      typeof item.story_key === 'string' ? { story_key: item.story_key, code: text(item.code), text: text(item.text) } : null,
    ),
    crlf: value.crlf === true,
    bytes: count(value.bytes),
    max_bytes: num(value.max_bytes),
    apply_note: str(value.apply_note),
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

/**
 * GET /specs/focus?task_id= (WS15 step B, A-13): the focus monitor's notices for the Spec tab, with
 * counts and no path. A recommendation only: reading it writes nothing.
 */
export async function taskFocus(taskId: string, signal?: AbortSignal): Promise<TaskFocus> {
  return normalizeTaskFocus(await apiRequest<unknown>(`${BASE}/focus?task_id=${enc(taskId)}`, { signal }));
}

/** GET /specs/{id}/artifacts/{aid}/impact (A-14): what an approved or superseded version changed; it changes nothing. */
export async function impact(specId: string, artifactId: string): Promise<ImpactView> {
  return normalizeImpact(await apiRequest<unknown>(`${versionPath(specId, artifactId)}/impact`));
}

/**
 * GET /specs/{id}/patch-series[?story_key=] (A-15): what a download would hold, built from the
 * pinned commit, so it gets the download deadline. Its refusals (404, 409
 * patch_repositories_differ, 503 feature_disabled) reach the caller as the server's ApiError.
 */
export async function patchPreview(specId: string, storyKey?: string): Promise<PatchPreview> {
  const search = storyKey ? `?story_key=${enc(storyKey)}` : '';
  return normalizePatchPreview(
    await apiRequest<unknown>(`${specPath(specId)}/patch-series${search}`, { timeoutMs: DOWNLOAD_TIMEOUT_MS }),
  );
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

// ------------------------------------------------------------------ WS15 step B writes

/**
 * POST /specs/switch with an Idempotency-Key (A-13): a task editor's one confirmation for a Direct
 * run the focus monitor recommends a spec for, with the person's reason; for light or full it also
 * starts the spec. Never automatic (INV-5). The key's identity is the task, the run and the track;
 * a lost answer or a non-final 5xx keeps it, so a retry reads the stored result (200).
 */
export async function switchTrack({
  taskId,
  runId,
  track,
  reason,
}: {
  taskId: string;
  runId: string;
  track: Track;
  reason: string;
}): Promise<SwitchResult> {
  const id = await identity('switch', taskId, runId, track);
  const value = record(await keyed(id, (key) => post(`${BASE}/switch`, { task_id: taskId, run_id: runId, track, reason }, { key }))) ?? {};
  const triage = normalizeTriage(value.triage);
  if (!triage) throw new Error(UNREADABLE_ANSWER);
  return { triage, spec: normalizeState(value.spec) };
}

/**
 * POST /specs/{id}/stories/{key}/intent-gap with the spec's expected_revision (A-7): a task editor
 * reports that an approved story asks for the wrong thing, with a reason of 5 to 600 characters.
 * No Idempotency-Key (the route reads none; the revision guards a repeat).
 */
export async function reportIntentGap(
  spec: RevisionRef,
  storyKey: string,
  { reason, runId }: { reason: string; runId?: string },
): Promise<SpecState> {
  const body: Json = { expected_revision: spec.revision, reason };
  if (runId) body.run_id = runId;
  return stateOrThrow(await post(`${specPath(spec.id)}/stories/${enc(storyKey)}/intent-gap`, body));
}

/**
 * POST /specs/{id}/stories/{key}/keep-acceptance with the spec's expected_revision (A-7): a task
 * editor keeps an acceptance without a new run, with a reason; the server decides whether it may
 * (409 keep_not_allowed, story_not_reverify). It stays labelled "not re-verified". No key.
 */
export async function keepAcceptance(spec: RevisionRef, storyKey: string, reason: string): Promise<SpecState> {
  return stateOrThrow(
    await post(`${specPath(spec.id)}/stories/${enc(storyKey)}/keep-acceptance`, { expected_revision: spec.revision, reason }),
  );
}

/**
 * POST /specs/{id}/patch-series (A-15): the accepted stories as a patch series (mbox, for git am)
 * or a combined diff (for git apply), saved as a local file under the server's name rule and
 * returned. Builder applies it to no repository. No Idempotency-Key: the route reads none and
 * records one audit event per download.
 */
export async function downloadPatches(
  specId: string,
  { format, storyKey }: { format: 'mbox' | 'diff'; storyKey?: string },
  save: (blob: Blob, filename: string) => void = saveBlob,
): Promise<string> {
  const blob = await apiBlobRequest(`${specPath(specId)}/patch-series`, {
    method: 'POST',
    body: JSON.stringify({ format, story_key: storyKey ?? null }),
    headers: { Accept: '*/*' },
    timeoutMs: DOWNLOAD_TIMEOUT_MS,
  });
  // apiBlobRequest returns no headers, so the name follows the server's rule (patches.filename).
  const name = safeDownloadName(`spec-${specId.slice(0, 8)}-${storyKey ?? 'stories'}.${format}`);
  save(blob, name);
  return name;
}
