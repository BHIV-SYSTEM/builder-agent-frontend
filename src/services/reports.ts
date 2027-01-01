import { apiRequest } from './api';
import {
  BASES,
  CONFIDENCES,
  COVERAGE_STATUSES,
  DECISION_VALUES,
  EV_RESULTS,
  EVIDENCE_KINDS,
  ITEM_LEVELS,
  REPORT_AUTHORS,
  REPORT_KINDS,
  REPORT_STATUSES,
  SEVERITIES,
  THREAT_CATEGORIES,
  THREAT_ELEMENT_KINDS,
  THREAT_STATUSES,
  VERDICTS,
} from '../types/reports';
import type {
  PlainRecord,
  ReportCoverage,
  ReportDecision,
  ReportDecisionRequest,
  ReportDigests,
  ReportEvCheck,
  ReportEvidence,
  ReportFinding,
  ReportLedgerEntry,
  ReportLimit,
  ReportList,
  ReportLocation,
  ReportModelRecord,
  ReportSummary,
  ReportView,
  ReviewPolicy,
  RevisionText,
  ThreatModelView,
} from '../types/reports';

/*
 * The advisory review reports as the browser reads them (Stage 2 part 3; ARCHITECTURE.md A-13, A-14
 * and A-17, with A-26 CR-3 and CR-14 and Amendment B-6 and B-7; backend app/api/routes/agent_reports.py,
 * mounted at /api/v1/agent). Builder accounts only; while REVIEW_COMMANDS_ENABLED is off every route
 * answers 503 feature_disabled. Every call keeps apiRequest's 15 s deadline and catches nothing, so
 * an ApiError (401, 403, 404, 409, 422, 503) reaches the caller unchanged.
 *
 * The readers are tolerant (the pattern of normalizeCommandList): a missing or malformed field becomes
 * null, [] or false and is never invented; a value outside its union becomes null; a number sent as a
 * string is null; a flag is true only when the server sends true. The banner is never read: every
 * view shows the fixed BANNER of src/components/reports/reportText.ts.
 */

const BASE = '/agent/reports';
const enc = encodeURIComponent;

// ------------------------------------------------------------------ tolerant readers

/** A plain object (what JSON gives for `{…}`), else null. */
const plain = (value: unknown): PlainRecord | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null ? (value as PlainRecord) : null;
};
/** The string as sent (an empty string stays a string), else null. */
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
/** A finite number, else null (a number sent as a string is null). */
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
/** True only when the server sends true. */
const yes = (value: unknown): boolean => value === true;
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | null =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null;
/** A list's plain-object entries, each read by `entry`; anything else gives []. */
const entries = <T>(value: unknown, entry: (item: PlainRecord) => T): T[] =>
  Array.isArray(value) ? value.map(plain).filter((item): item is PlainRecord => item !== null).map(entry) : [];
/** A list's string entries; anything else gives []. */
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const limitOf = (value: PlainRecord): ReportLimit => ({ code: str(value.code), text: str(value.text) });

const locationOf = (raw: unknown): ReportLocation | null => {
  const value = plain(raw);
  return value ? { path: str(value.path), line_start: num(value.line_start), line_end: num(value.line_end) } : null;
};

const evidenceOf = (value: PlainRecord): ReportEvidence => ({
  kind: oneOf(value.kind, EVIDENCE_KINDS),
  ref: str(value.ref),
  excerpt: str(value.excerpt),
  excerpt_sha256: str(value.excerpt_sha256),
});

/** The view's per-finding decision: its five fields only. */
const decisionOf = (value: PlainRecord): ReportDecision => ({
  decision: oneOf(value.decision, DECISION_VALUES),
  note: str(value.note),
  decided_by: str(value.decided_by),
  decided_at: str(value.decided_at),
  seq: num(value.seq),
});

/** A finding; one without an id is kept with `id: null`, never given one. */
const findingOf = (value: PlainRecord): ReportFinding => {
  const decision = plain(value.decision);
  return {
    id: str(value.id),
    author: oneOf(value.author, REPORT_AUTHORS),
    rubric_ref: str(value.rubric_ref),
    title: str(value.title),
    severity: oneOf(value.severity, SEVERITIES),
    confidence: oneOf(value.confidence, CONFIDENCES),
    location: locationOf(value.location),
    evidence: entries(value.evidence, evidenceOf),
    recommendation: str(value.recommendation),
    basis: oneOf(value.basis, BASES),
    claimed_basis: oneOf(value.claimed_basis, BASES),
    flags: entries(value.flags, limitOf),
    decision: decision ? decisionOf(decision) : null,
    history_count: num(value.history_count),
  };
};

const coverageOf = (value: PlainRecord): ReportCoverage => ({
  item: str(value.item),
  title: str(value.title),
  level: oneOf(value.level, ITEM_LEVELS),
  status: oneOf(value.status, COVERAGE_STATUSES),
  reason: str(value.reason),
  author: oneOf(value.author, REPORT_AUTHORS),
  label: str(value.label),
  note: str(value.note),
});

const evCheckOf = (value: PlainRecord): ReportEvCheck => ({
  id: str(value.id),
  title: str(value.title),
  result: oneOf(value.result, EV_RESULTS),
  code: str(value.code),
  detail: str(value.detail),
  label: str(value.label),
  note: str(value.note),
});

/** A threat model only when the server sends an object; anything else is null, never an empty one. */
const threatModelOf = (raw: unknown): ThreatModelView | null => {
  const value = plain(raw);
  if (!value) return null;
  const questions = plain(value.questions) ?? {};
  return {
    questions: {
      working_on: str(questions.working_on),
      can_go_wrong: str(questions.can_go_wrong),
      doing_about_it: str(questions.doing_about_it),
      good_enough: str(questions.good_enough),
    },
    elements: entries(value.elements, (item) => ({
      id: str(item.id),
      name: str(item.name),
      kind: oneOf(item.kind, THREAT_ELEMENT_KINDS),
      zone: str(item.zone),
    })),
    flows: entries(value.flows, (item) => ({ id: str(item.id), source: str(item.source), target: str(item.target), data: str(item.data) })),
    boundaries: entries(value.boundaries, (item) => ({ id: str(item.id), name: str(item.name), zones: strings(item.zones) })),
    threats: entries(value.threats, (item) => ({
      target: str(item.target),
      category: oneOf(item.category, THREAT_CATEGORIES),
      description: str(item.description),
      mitigation: str(item.mitigation),
      status: oneOf(item.status, THREAT_STATUSES),
      rubric_ref: str(item.rubric_ref),
    })),
  };
};

/** An /audit report's claims ledger only when the server sends a list; anything else is null. */
const ledgerOf = (raw: unknown): ReportLedgerEntry[] | null =>
  Array.isArray(raw)
    ? entries(raw, (item) => ({ marker: str(item.marker), evidence_ids: strings(item.evidence_ids), result: str(item.result) }))
    : null;

const digestsOf = (raw: unknown): ReportDigests => {
  const value = plain(raw) ?? {};
  return {
    target_digest: str(value.target_digest),
    input_sha256: str(value.input_sha256),
    contents_sha256: str(value.contents_sha256),
    response_schema_sha256: str(value.response_schema_sha256),
    policy_sha256: str(value.policy_sha256),
    run_policy_sha256: str(value.run_policy_sha256),
    report_sha256: str(value.report_sha256),
  };
};

/** The view's model record: `double` is the double's name (a string) or null, `origin` as sent. */
const viewModelOf = (raw: unknown): ReportModelRecord => {
  const value = plain(raw) ?? {};
  return {
    profile_id: str(value.profile_id),
    provider: str(value.provider),
    model: str(value.model),
    version: str(value.version),
    key_label: str(value.key_label),
    run_profile_id: str(value.run_profile_id),
    same_as_run_profile: yes(value.same_as_run_profile),
    profile_changed: yes(value.profile_changed),
    origin: str(value.origin),
    double: str(value.double),
  };
};

const summaryOf = (value: PlainRecord): ReportSummary => {
  const model = plain(value.model) ?? {};
  return {
    id: str(value.id),
    kind: oneOf(value.kind, REPORT_KINDS),
    status: oneOf(value.status, REPORT_STATUSES),
    verdict: oneOf(value.verdict, VERDICTS),
    verdict_text: str(value.verdict_text),
    created_by: str(value.created_by),
    created_at: str(value.created_at),
    completed_at: str(value.completed_at),
    stale: yes(value.stale),
    findings_count: num(value.findings_count),
    approved_count: num(value.approved_count),
    error_code: str(value.error_code),
    error_text: str(value.error_text),
    running_text: str(value.running_text),
    model: { provider: str(model.provider), model: str(model.model), profile_id: str(model.profile_id), double: yes(model.double) },
    agent_identity: str(value.agent_identity),
  };
};

/**
 * One report summary (R1's entries, an invocation's `data.report`), or null when the value is not an
 * object, so a replay's `data: null` reads as no report.
 */
export function normalizeReportSummary(raw: unknown): ReportSummary | null {
  const value = plain(raw);
  return value ? summaryOf(value) : null;
}

/** GET /agent/reports (R1), read: newest first, with `nextBefore` for the next, older page. */
export function normalizeReportList(raw: unknown): ReportList {
  const value = plain(raw) ?? {};
  return {
    runId: str(value.run_id),
    reports: entries(value.reports, summaryOf),
    nextBefore: typeof value.next_before === 'string' && value.next_before ? value.next_before : null,
  };
}

/** GET /agent/reports/{id} (R2), read. `advisory` and `banner` are not read: the banner is fixed. */
export function normalizeReportView(raw: unknown): ReportView {
  const value = plain(raw) ?? {};
  return {
    id: str(value.id),
    kind: oneOf(value.kind, REPORT_KINDS),
    status: oneOf(value.status, REPORT_STATUSES),
    target: str(value.target),
    run_id: str(value.run_id),
    task_id: str(value.task_id),
    created_by: str(value.created_by),
    created_at: str(value.created_at),
    completed_at: str(value.completed_at),
    agent_identity: str(value.agent_identity),
    focus: str(value.focus),
    verdict: oneOf(value.verdict, VERDICTS),
    verdict_text: str(value.verdict_text),
    verdict_reasons: entries(value.verdict_reasons, limitOf),
    error_code: str(value.error_code),
    error_text: str(value.error_text),
    running_text: str(value.running_text),
    stale: yes(value.stale),
    stale_text: str(value.stale_text),
    summary: str(value.summary),
    findings: entries(value.findings, findingOf),
    coverage: entries(value.coverage, coverageOf),
    evidence_checks: entries(value.evidence_checks, evCheckOf),
    threat_model: threatModelOf(value.threat_model),
    threat_model_mermaid: str(value.threat_model_mermaid),
    ledger: ledgerOf(value.ledger),
    limits: entries(value.limits, limitOf),
    honesty: plain(value.honesty),
    model: viewModelOf(value.model),
    model_call: plain(value.model_call),
    resolved_model: str(value.resolved_model),
    tokens_used: num(value.tokens_used),
    duration_ms: num(value.duration_ms),
    data_use: plain(value.data_use),
    inputs: plain(value.inputs),
    digests: digestsOf(value.digests),
    layer_digests: plain(value.layer_digests),
    persona_ref: plain(value.persona_ref),
    rubric_refs: entries(value.rubric_refs, (item) => item),
    decisions_allowed: yes(value.decisions_allowed),
    decision_reason: str(value.decision_reason),
    revision_text_available: yes(value.revision_text_available),
    revision_text_reason: str(value.revision_text_reason),
  };
}

/** POST /agent/reports/{id}/decisions (R3), read: the decision with its report, finding and replay flag. */
export function normalizeReportDecision(raw: unknown): ReportDecision {
  const value = plain(raw) ?? {};
  return { report_id: str(value.report_id), finding_id: str(value.finding_id), ...decisionOf(value), replayed: yes(value.replayed) };
}

/** GET /agent/reports/{id}/revision-text (R4), read: `text` and `goal_text` are each a string or null. */
export function normalizeRevisionText(raw: unknown): RevisionText {
  const value = plain(raw) ?? {};
  return {
    report_id: str(value.report_id),
    run_id: str(value.run_id),
    text: str(value.text),
    goal_text: str(value.goal_text),
    finding_ids: strings(value.finding_ids),
    truncated: yes(value.truncated),
    chars: num(value.chars),
  };
}

/** A setting as the policy view shows it: a string value (the empty one too), a finite number or a flag. */
const setting = (entry: [string, unknown]): entry is [string, string | number | boolean] =>
  typeof entry[1] === 'string' || typeof entry[1] === 'boolean' || (typeof entry[1] === 'number' && Number.isFinite(entry[1]));

/** GET /agent/review-policy (R5), read: the settings keep the server's order; any other value is dropped. */
export function normalizeReviewPolicy(raw: unknown): ReviewPolicy {
  const value = plain(raw) ?? {};
  const reviews = plain(value.model_reviews) ?? {};
  const reason = plain(reviews.reason);
  const texts = plain(value.texts) ?? {};
  return {
    enabled: yes(value.enabled),
    model_reviews: {
      available: yes(reviews.available),
      reason: reason ? limitOf(reason) : null,
      budget: num(reviews.budget),
      budget_used: num(reviews.budget_used),
      budget_remaining: num(reviews.budget_remaining),
    },
    // Object.fromEntries defines each setting as an own property, whatever its name.
    policy: Object.fromEntries(Object.entries(plain(value.policy) ?? {}).filter(setting)),
    texts: { banner: str(texts.banner), always: strings(texts.always) },
  };
}

// ------------------------------------------------------------------ API

export const reportsApi = {
  /**
   * GET /agent/reports?run_id= (R1): a run's reports, newest first. `before` (a report's
   * `created_at`, the list's `next_before`) asks for the older page; it is sent only when it is a
   * non-empty string. No `limit` is sent (the server's default is 20).
   */
  list: async (runId: string, before?: string | null) =>
    normalizeReportList(
      await apiRequest<unknown>(`${BASE}?run_id=${enc(runId)}${typeof before === 'string' && before ? `&before=${enc(before)}` : ''}`),
    ),
  /** GET /agent/reports/{id} (R2): one report's full view. */
  get: async (id: string) => normalizeReportView(await apiRequest<unknown>(`${BASE}/${enc(id)}`)),
  /**
   * POST /agent/reports/{id}/decisions (R3): the run owner's decision on one finding. Only these keys
   * are sent (the server refuses any other); an empty note is not sent. No Idempotency-Key: R3
   * answers a repeat by its own rule.
   */
  decide: async (id: string, { finding_id, decision, note }: ReportDecisionRequest) =>
    normalizeReportDecision(
      await apiRequest<unknown>(`${BASE}/${enc(id)}/decisions`, {
        method: 'POST',
        body: JSON.stringify({ finding_id, decision, ...(note ? { note } : {}) }),
      }),
    ),
  /** GET /agent/reports/{id}/revision-text (R4): the approved findings as text; nothing is submitted. */
  revisionText: async (id: string) => normalizeRevisionText(await apiRequest<unknown>(`${BASE}/${enc(id)}/revision-text`)),
  /** GET /agent/review-policy (R5): the server's review switches. */
  policy: async () => normalizeReviewPolicy(await apiRequest<unknown>('/agent/review-policy')),
};
