/**
 * The advisory review reports (Stage 2 part 3, WS3 v1; ARCHITECTURE.md A-17 with A-26 and Amendment
 * B-6; backend app/agent/reviews/ and the routes app/api/routes/agent_reports.py under /api/v1/agent).
 * A report is advisory and read-only: one model call (or one call to the offline review double), no
 * tools, tests or changes, and nothing in it approves, rejects or closes anything.
 *
 * The server's answers are read tolerantly by src/services/reports.ts: a missing or malformed field
 * becomes null, [] or false, a value outside its union becomes null, and nothing is invented. Field
 * names are the server's (snake_case); only the list reader renames its result
 * (`{ runId, reports, nextBefore }`). The fields a view acts on are required; the provenance a view
 * only displays (times, actor and object ids, counts, digests, the model call, the honesty record,
 * data use, inputs and source references) is optional (A-17), and so are R3's extra decision fields
 * (B-6). The readers still fill every field.
 */

export type ReportKind = 'review' | 'security' | 'audit';
export type ReportStatus = 'running' | 'finishing' | 'completed' | 'failed';
export type Verdict = 'inconclusive' | 'serious_findings' | 'changes_recommended' | 'minor_findings' | 'no_findings';
export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type Basis = 'confirmed_by_check' | 'code_reading' | 'suspected';
export type CoverageStatus = 'checked' | 'not_applicable' | 'not_checked';
export type EvResult = 'pass' | 'fail' | 'not_applicable' | 'not_checked';
/** Who wrote a finding or a coverage entry: the model, or Builder's code. */
export type ReportAuthor = 'model' | 'builder';
export type ItemLevel = 'mandatory' | 'conditional';
export type Confidence = 'low' | 'medium' | 'high';
export type DecisionValue = 'approved_for_fix' | 'dismissed';
/** The forms of a finding's cited support (backend app/agent/reviews/schema.py `EvidenceRef`). */
export type EvidenceKind =
  | 'file_lines'
  | 'evidence_check'
  | 'runner_record'
  | 'plan_section'
  | 'honesty_code'
  | 'integrity_flag'
  | 'acceptance_criterion'
  | 'task_plan_section';
export type ThreatElementKind = 'external_entity' | 'process' | 'data_store';
export type ThreatCategory =
  | 'spoofing'
  | 'tampering'
  | 'repudiation'
  | 'information_disclosure'
  | 'denial_of_service'
  | 'elevation_of_privilege';
export type ThreatStatus = 'mitigated_in_change' | 'open' | 'not_applicable';

export const REPORT_KINDS: readonly ReportKind[] = ['review', 'security', 'audit'];
export const REPORT_STATUSES: readonly ReportStatus[] = ['running', 'finishing', 'completed', 'failed'];
export const VERDICTS: readonly Verdict[] = ['inconclusive', 'serious_findings', 'changes_recommended', 'minor_findings', 'no_findings'];
export const SEVERITIES: readonly Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
export const BASES: readonly Basis[] = ['confirmed_by_check', 'code_reading', 'suspected'];
export const COVERAGE_STATUSES: readonly CoverageStatus[] = ['checked', 'not_applicable', 'not_checked'];
export const EV_RESULTS: readonly EvResult[] = ['pass', 'fail', 'not_applicable', 'not_checked'];
export const REPORT_AUTHORS: readonly ReportAuthor[] = ['model', 'builder'];
export const ITEM_LEVELS: readonly ItemLevel[] = ['mandatory', 'conditional'];
export const CONFIDENCES: readonly Confidence[] = ['low', 'medium', 'high'];
export const DECISION_VALUES: readonly DecisionValue[] = ['approved_for_fix', 'dismissed'];
export const EVIDENCE_KINDS: readonly EvidenceKind[] = [
  'file_lines',
  'evidence_check',
  'runner_record',
  'plan_section',
  'honesty_code',
  'integrity_flag',
  'acceptance_criterion',
  'task_plan_section',
];
export const THREAT_ELEMENT_KINDS: readonly ThreatElementKind[] = ['external_entity', 'process', 'data_store'];
export const THREAT_CATEGORIES: readonly ThreatCategory[] = [
  'spoofing',
  'tampering',
  'repudiation',
  'information_disclosure',
  'denial_of_service',
  'elevation_of_privilege',
];
export const THREAT_STATUSES: readonly ThreatStatus[] = ['mitigated_in_change', 'open', 'not_applicable'];

/** A plain object passed through as the server sent it (the model call, data use, inputs, …), else null. */
export type PlainRecord = Record<string, unknown>;

/** A `{ code, text }` entry in the server's words: a limit, a verdict reason or a finding flag. */
export interface ReportLimit {
  code: string | null;
  text: string | null;
}

/** The summary's model: `double` is true only when the server says the offline review double answered. */
export interface ReportSummaryModel {
  provider?: string | null;
  model?: string | null;
  profile_id?: string | null;
  double: boolean;
}

/** One report in a run's list (R1) and an invocation's `data.report` (backend `service.summary`). */
export interface ReportSummary {
  id: string | null;
  kind: ReportKind | null;
  status: ReportStatus | null;
  verdict: Verdict | null;
  verdict_text: string | null;
  created_by?: string | null;
  created_at?: string | null;
  completed_at?: string | null;
  /** True only when the server says the run changed after this report. */
  stale: boolean;
  findings_count?: number | null;
  approved_count?: number | null;
  error_code: string | null;
  error_text: string | null;
  running_text: string | null;
  model: ReportSummaryModel;
  agent_identity?: string | null;
}

/** R1 as read: `nextBefore` pages to the older reports (a non-empty `next_before`, else null). */
export interface ReportList {
  runId: string | null;
  reports: ReportSummary[];
  nextBefore: string | null;
}

/** The single place a finding is about. */
export interface ReportLocation {
  path: string | null;
  line_start: number | null;
  line_end: number | null;
}

/** A finding's cited support; `excerpt` was cut by Builder from the run's records, or is null. */
export interface ReportEvidence {
  kind: EvidenceKind | null;
  ref: string | null;
  excerpt: string | null;
  excerpt_sha256?: string | null;
}

/**
 * A decision on a finding: the view's newest one for each finding (its highest `seq`), or R3's
 * answer, which adds `report_id`, `finding_id` and `replayed`.
 */
export interface ReportDecision {
  report_id?: string | null;
  finding_id?: string | null;
  decision: DecisionValue | null;
  note: string | null;
  decided_by?: string | null;
  decided_at?: string | null;
  seq?: number | null;
  replayed?: boolean;
}

/** A finding as Builder kept it: the model's (agent-judged) or Builder's own, for a failed evidence check. */
export interface ReportFinding {
  /** F-001 and on; null when the server sent none (never invented, so no decision is offered for it). */
  id: string | null;
  author: ReportAuthor | null;
  rubric_ref: string | null;
  title: string | null;
  severity: Severity | null;
  confidence: Confidence | null;
  location: ReportLocation | null;
  evidence: ReportEvidence[];
  recommendation: string | null;
  basis: Basis | null;
  /** The basis the model claimed when Builder shows the finding as suspected instead. */
  claimed_basis: Basis | null;
  flags: ReportLimit[];
  decision: ReportDecision | null;
  history_count?: number | null;
}

/** One rubric item's coverage: the model's answer (agent-judged) or Builder's (the evidence checks). */
export interface ReportCoverage {
  item: string | null;
  title: string | null;
  level: ItemLevel | null;
  status: CoverageStatus | null;
  reason: string | null;
  author: ReportAuthor | null;
  label: string | null;
  note: string | null;
}

/** One evidence check as Builder's code computed it, with the model's note on it (D-R56). */
export interface ReportEvCheck {
  id: string | null;
  title: string | null;
  result: EvResult | null;
  code: string | null;
  detail: string | null;
  label: string | null;
  note: string | null;
}

export interface ThreatQuestions {
  working_on: string | null;
  can_go_wrong: string | null;
  doing_about_it: string | null;
  good_enough: string | null;
}
export interface ThreatElement {
  id: string | null;
  name: string | null;
  kind: ThreatElementKind | null;
  zone: string | null;
}
export interface ThreatFlow {
  id: string | null;
  source: string | null;
  target: string | null;
  data: string | null;
}
export interface ThreatBoundary {
  id: string | null;
  name: string | null;
  zones: string[];
}
export interface ThreatEntry {
  target: string | null;
  category: ThreatCategory | null;
  description: string | null;
  mitigation: string | null;
  status: ThreatStatus | null;
  rubric_ref: string | null;
}
/** A /security report's threat model (agent-judged). */
export interface ThreatModelView {
  questions: ThreatQuestions;
  elements: ThreatElement[];
  flows: ThreatFlow[];
  boundaries: ThreatBoundary[];
  threats: ThreatEntry[];
}

/** One claim of an /audit report's claims ledger, from Builder's evidence check EV-08. */
export interface ReportLedgerEntry {
  marker: string | null;
  evidence_ids: string[];
  result: string | null;
}

/** The report's input and output digests (each a hex string, or null). */
export interface ReportDigests {
  target_digest: string | null;
  input_sha256: string | null;
  contents_sha256: string | null;
  response_schema_sha256: string | null;
  policy_sha256: string | null;
  run_policy_sha256: string | null;
  report_sha256: string | null;
}

/** The view's stored model record (backend `service.request_review`'s `model`). */
export interface ReportModelRecord {
  profile_id?: string | null;
  provider?: string | null;
  model?: string | null;
  version?: string | null;
  key_label?: string | null;
  run_profile_id?: string | null;
  same_as_run_profile?: boolean;
  profile_changed?: boolean;
  /** 'provider' or 'offline_test_double', as the server sent it (a string, else null). */
  origin: string | null;
  /** The offline review double's name when it answered, else null (a boolean on summaries). */
  double: string | null;
}

/** One report's full view (R2). The banner is fixed in the browser (reportText.ts), never read. */
export interface ReportView {
  id: string | null;
  kind: ReportKind | null;
  status: ReportStatus | null;
  target?: string | null;
  run_id?: string | null;
  task_id?: string | null;
  created_by?: string | null;
  created_at?: string | null;
  completed_at?: string | null;
  agent_identity?: string | null;
  focus: string | null;
  verdict: Verdict | null;
  verdict_text: string | null;
  verdict_reasons: ReportLimit[];
  error_code: string | null;
  error_text: string | null;
  running_text: string | null;
  stale: boolean;
  stale_text: string | null;
  /** The report's own summary text (inert, agent-judged), not a `ReportSummary`. */
  summary: string | null;
  findings: ReportFinding[];
  coverage: ReportCoverage[];
  evidence_checks: ReportEvCheck[];
  threat_model: ThreatModelView | null;
  threat_model_mermaid: string | null;
  ledger: ReportLedgerEntry[] | null;
  limits: ReportLimit[];
  honesty?: PlainRecord | null;
  model: ReportModelRecord;
  model_call?: PlainRecord | null;
  resolved_model?: string | null;
  tokens_used?: number | null;
  duration_ms?: number | null;
  data_use?: PlainRecord | null;
  inputs?: PlainRecord | null;
  digests?: ReportDigests;
  layer_digests?: PlainRecord | null;
  persona_ref?: PlainRecord | null;
  rubric_refs?: PlainRecord[];
  decisions_allowed: boolean;
  decision_reason: string | null;
  revision_text_available: boolean;
  revision_text_reason: string | null;
}

/** The body of R3; `DecisionRequest` refuses any other key (422). */
export interface ReportDecisionRequest {
  finding_id: string;
  decision: DecisionValue;
  note?: string | null;
}

/** R4: the approved findings as text for the owner's revision (nothing is submitted). */
export interface RevisionText {
  report_id?: string | null;
  run_id?: string | null;
  /** The findings part only. */
  text: string | null;
  /** The run's assignment goal, a blank line, then `text` (A-26 CR-3). */
  goal_text: string | null;
  finding_ids: string[];
  truncated: boolean;
  chars?: number | null;
}

/** R5's model reviews: whether the operator's budget allows one, and why not. */
export interface ReviewBudget {
  available: boolean;
  reason: ReportLimit | null;
  budget?: number | null;
  budget_used?: number | null;
  budget_remaining?: number | null;
}

export interface ReviewPolicyTexts {
  banner: string | null;
  always: string[];
}

/** R5: the server's review switches (the thirteen REVIEW_* settings, in the server's order). */
export interface ReviewPolicy {
  enabled: boolean;
  model_reviews: ReviewBudget;
  policy: Readonly<Record<string, string | number | boolean>>;
  texts: ReviewPolicyTexts;
}
