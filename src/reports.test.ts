// Stage 2 part 3, frontend S-8.1 (ARCHITECTURE.md A-17, with A-26 CR-2, CR-3, CR-5, CR-8, CR-11 and
// CR-14 and Amendment B-2 to B-7 and B-11): the report readers on full, partial and hostile answers,
// the backend's texts mirrored verbatim, the UI's own labels, fillText, the tones (amber or neutral
// only), the scan of reportText.ts and the report API's requests over a stubbed fetch. No server, no
// model and no browser here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALWAYS_TEXTS,
  APPROVE_BUTTON,
  AUTHOR_LABELS,
  BANNER,
  BASIS_LABELS,
  CHECKS_TAB_LABEL,
  CONDITIONAL_TEXTS,
  COVERAGE_COUNTS_TEXT,
  COVERAGE_LABELS,
  DISMISS_BUTTON,
  DOUBLE_CALL_FAILED_TEXT,
  DOUBLE_FIXED_ANSWERS_TEXT,
  EMPTY_TEXT,
  EV_RESULT_LABELS,
  EXCERPT_LABEL,
  FAILED_LIMIT_TEXTS,
  FAILURE_TEXTS,
  FOCUS_HINT,
  FOCUS_LABEL,
  KIND_LABELS,
  MERMAID_LABEL,
  NOTE_LABEL,
  OLDER_BUTTON,
  ONE_DOUBLE_CALL_TEXT,
  PANEL_HEADING,
  POLICY_SUMMARY,
  PREFILL_BUTTON,
  PREFILL_NOTICE,
  PREFILL_TOO_LONG,
  RUNNING_TEXT,
  SEVERITY_LABELS,
  STALE_TEXT,
  VERDICT_TEXTS,
  evTone,
  fillText,
  verdictTone,
} from './components/reports/reportText';
import { ApiError, setApiBaseUrl } from './services/api';
import {
  normalizeReportDecision,
  normalizeReportList,
  normalizeReportSummary,
  normalizeReportView,
  normalizeReviewPolicy,
  normalizeRevisionText,
  reportsApi,
} from './services/reports';

const API = 'http://reports-api.test/api/v1';
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
type Init = RequestInit & { headers: Headers };
const fetchStub = (...answers: (() => Response)[]) => {
  const queue = [...answers];
  return vi.fn((_url: string, _init?: RequestInit) => {
    const next = queue.length > 1 ? queue.shift()! : queue[0];
    return Promise.resolve().then(next);
  });
};
const sent = (fetcher: ReturnType<typeof fetchStub>, index = 0) => {
  const [url, init] = fetcher.mock.calls[index] as [string, Init];
  return {
    url,
    method: init.method ?? 'GET',
    key: init.headers.get('Idempotency-Key'),
    contentType: init.headers.get('Content-Type'),
    body: init.body,
  };
};
const REPORT_TEXT = fileURLToPath(new URL('./components/reports/reportText.ts', import.meta.url));
const reportTextSource = () => readFileSync(REPORT_TEXT, 'utf8');
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

beforeEach(() => setApiBaseUrl(API));
afterEach(() => {
  vi.unstubAllGlobals();
  setApiBaseUrl('');
});

// ---------------------------------------------------------------- the expected texts (literals)

const EXPECTED_BANNER = 'Advisory AI check. It does not replace the human reviewer or PARIKSHAK validation.';
const EXPECTED_ALWAYS: [string, string][] = [
  ['one_model_call', 'This report made one model call. It ran no tools, commands or tests, and it changed nothing.'],
  ['no_findings_is_not_proof', 'No findings does not mean the change is correct or secure.'],
  ['evidence_checks_by_code', "Builder's code computed the evidence checks EV-01 to EV-09; the model only explained them."],
  ['agent_judged', "The model's judgements are agent-judged and advisory. A cited file, line or check exists, but that does not prove the finding is right."],
  ['files_reviewed', 'Only the files Builder pinned for this run were reviewed ({count} files); the rest of the repository was not seen.'],
  ['no_tests_or_attacks', 'Tests and attacks in a disposable copy come with the agent runtime; this report did not test or attack anything.'],
];
const EXPECTED_FAILED_LIMITS: [string, string][] = [
  ['call_failed', 'This check made at most one model call, and it produced no report. It ran no tools, commands or tests, and it changed nothing.'],
  ['evidence_checks_only', "Builder's code computed the evidence checks EV-01 to EV-09; no model explained them."],
  ['no_tests_or_attacks', 'Tests and attacks in a disposable copy come with the agent runtime; this report did not test or attack anything.'],
];
const EXPECTED_CONDITIONAL: [string, string][] = [
  ['same_model_profile', "The same model profile wrote this run's plan."],
  ['profile_changed', "This run's model profile changed in the manifest after its plan; the review used the profile's current settings."],
  ['offline_review_double', 'Offline test double: no model was called.'],
  ['double_evidence', "The run's results come from the offline test double, not real execution."],
  ['task_plan_withheld', 'The approved task plan was not sent ({reason}), so plan conformance was checked against the assignment only.'],
  ['task_plan_off', 'The approved task plan was not sent (REVIEW_SEND_TASK_PLAN is never), so plan conformance was checked against the assignment only.'],
  ['task_plan_readers', 'The approved task plan was not sent because a reader of this report cannot see the task, so plan conformance was checked against the assignment only.'],
  ['task_plan_changed', "The task's plan changed after this run started, so plan conformance was checked against the assignment only."],
  ['task_plan_too_large', "The approved task plan did not fit the review's input limit, so plan conformance was checked against the assignment only."],
  ['story_packet_off', "The story's packet was not sent (REVIEW_SEND_TASK_PLAN is never), so the story's criteria were checked against the assignment only."],
  ['story_packet_readers', "The story's packet was not sent because a reader of this report cannot see the task, so the story's criteria were checked against the assignment only."],
  ['files_left_out', "{count} pinned files did not fit the review's input limit and were not reviewed."],
  ['changed_files_left_out', "The full new content of {count} changed files did not fit the review's input limit; only their diff was reviewed."],
  ['findings_capped', '{count} more findings were not stored (REVIEW_MAX_FINDINGS is {limit}).'],
  ['text_redacted', 'Text that looked like a credential was replaced with [REDACTED] in this report.'],
  ['overclaim_words', "The model's text used a word Builder never uses in a report (compliant, certified, production-ready or IBM-approved); treat it as an unverified claim."],
  ['threat_model_rows_dropped', '{count} threat model rows named elements or flows that do not exist and were left out.'],
  ['threat_model_ignored', 'The model returned a threat model, which only /security reports keep; it was left out.'],
  ['coverage_answers_ignored', '{count} coverage answers named no model-answered rubric item of this report and were left out.'],
];
const EXPECTED_VERDICTS: [string, string][] = [
  ['inconclusive', 'Inconclusive: the review could not cover everything it had to. See why below.'],
  ['serious_findings', 'Serious findings: a critical or high finding is confirmed by a failed evidence check.'],
  ['changes_recommended', 'Changes recommended: there are critical, high or medium findings to look at.'],
  ['minor_findings', 'Minor findings only.'],
  ['no_findings', 'No findings. This does not mean the change is correct or secure.'],
];
const EXPECTED_FAILURES: [string, string][] = [
  ['invalid_output', "The model's answer did not match the report schema. This check recorded no findings."],
  ['provider_unavailable', 'The AI provider is unavailable. This check recorded no findings.'],
  ['provider_timeout', 'The AI provider did not answer in time. This check recorded no findings.'],
  ['context_limit', "The review did not fit the model's limits. This check recorded no findings."],
  ['credits_exhausted', "This profile's credits are used up; choose another profile."],
  ['provider_refused', 'The model declined this review. This check recorded no findings.'],
  ['internal_error', 'Builder could not finish this check. This check recorded no findings.'],
];
const EXPECTED_STALE = 'The run changed after this report (its plan, approval or evidence records). Run the check again for a current report.';
const EXPECTED_RUNNING = 'The check is running. Its report appears here when the model answers.';

// ---------------------------------------------------------------- server-shaped answers

/** A completed /security report's summary, as backend `service.summary` gives it. */
const SUMMARY = {
  id: 'rep-00000001',
  kind: 'security',
  status: 'completed',
  verdict: 'changes_recommended',
  verdict_text: 'Changes recommended: there are critical, high or medium findings to look at.',
  created_by: 'owner-1',
  created_at: '2026-12-31T10:00:00.123456Z',
  completed_at: '2026-12-31T10:00:04.500000Z',
  stale: false,
  findings_count: 2,
  approved_count: 1,
  error_code: null,
  error_text: null,
  running_text: null,
  model: { provider: 'anthropic', model: 'claude-fixture', profile_id: 'claude-review', double: false },
  agent_identity: 'agent:security@report:rep-00000001',
};
/** A failed /security report's summary (the provider did not answer in time): no verdict and no findings. */
const FAILED_SUMMARY = {
  ...SUMMARY,
  id: 'rep-00000003',
  status: 'failed',
  verdict: null,
  verdict_text: null,
  completed_at: '2026-12-31T10:04:00.000000Z',
  findings_count: 0,
  approved_count: 0,
  error_code: 'provider_timeout',
  error_text: FAILURE_TEXTS.provider_timeout,
  agent_identity: 'agent:security@report:rep-00000003',
};

const MODEL_FINDING = {
  id: 'F-001',
  author: 'model',
  rubric_ref: 'API-01',
  title: 'The item route reads an item without checking its owner',
  severity: 'high',
  confidence: 'medium',
  location: { path: 'app/routes/items.py', line_start: 10, line_end: 14 },
  evidence: [
    { kind: 'file_lines', ref: 'app/routes/items.py:10-14', excerpt: 'def read_item(item_id):', excerpt_sha256: 'a'.repeat(64) },
    { kind: 'runner_record', ref: 'evidence:run-0:unit', excerpt: null, excerpt_sha256: null },
  ],
  recommendation: 'Check that the caller owns the item before reading it.',
  basis: 'code_reading',
  claimed_basis: null,
  flags: [{ code: 'evidence_ref_unresolved', text: '1 cited references did not resolve and were left out.' }],
  decision: { decision: 'approved_for_fix', note: 'Fix it in the revision.', decided_by: 'owner-1', decided_at: '2026-12-31T10:05:00Z', seq: 1 },
  history_count: 1,
};
const BUILDER_FINDING = {
  id: 'F-002',
  author: 'builder',
  rubric_ref: 'EV-03',
  title: 'Runner records name their origin: failed',
  severity: 'high',
  confidence: 'high',
  location: null,
  evidence: [{ kind: 'evidence_check', ref: 'EV-03', excerpt: 'EV-03 fail', excerpt_sha256: null }],
  recommendation: 'Do not count records without a known origin as evidence; run the approved commands again.',
  basis: 'confirmed_by_check',
  claimed_basis: null,
  flags: [],
  decision: null,
  history_count: 0,
};

/** Every field of backend `report_view` (agent_reports.py), as the reader keeps it. */
const VIEW_FIELDS = {
  id: 'rep-00000001',
  kind: 'security',
  status: 'completed',
  target: 'run',
  run_id: 'run-1',
  task_id: 'task-1',
  created_by: 'owner-1',
  created_at: '2026-12-31T10:00:00.123456Z',
  completed_at: '2026-12-31T10:00:04.500000Z',
  agent_identity: 'agent:security@report:rep-00000001',
  focus: 'the item routes',
  verdict: 'changes_recommended',
  verdict_text: 'Changes recommended: there are critical, high or medium findings to look at.',
  verdict_reasons: [],
  error_code: null,
  error_text: null,
  running_text: null,
  stale: true,
  stale_text: EXPECTED_STALE,
  summary: 'One route reads an item without checking its owner.',
  findings: [MODEL_FINDING, BUILDER_FINDING],
  coverage: [
    { item: 'API-01', title: 'Broken object level authorisation', level: 'mandatory', status: 'checked', reason: '', author: 'model', label: 'agent-judged (advisory)', note: null },
    { item: 'EV-03', title: 'Runner records name their origin', level: 'mandatory', status: 'checked', reason: 'EV-03 fail', author: 'builder', label: 'computed by Builder', note: null },
    { item: 'MCP-01', title: 'MCP server identity', level: 'conditional', status: 'not_applicable', reason: 'No MCP server here.', author: 'model', label: 'agent-judged (advisory)', note: 'needs a person' },
  ],
  evidence_checks: [
    { id: 'EV-03', title: 'Runner records name their origin', result: 'fail', code: 'origin_missing', detail: 'One runner record names no origin.', label: null, note: 'The unit record has no origin.' },
    { id: 'EV-04', title: 'A test record backs the state', result: 'not_checked', code: 'record_unreadable', detail: "Builder could not read this run's records for this check.", label: null, note: null },
  ],
  threat_model: {
    questions: {
      working_on: 'An item API.',
      can_go_wrong: "A caller reads another owner's item.",
      doing_about_it: 'Check the owner on every read.',
      good_enough: 'Once a test covers the check.',
    },
    elements: [
      { id: 'E1', name: 'Caller', kind: 'external_entity', zone: 'internet' },
      { id: 'E2', name: 'Item API', kind: 'process', zone: 'server' },
    ],
    flows: [{ id: 'D1', source: 'E1', target: 'E2', data: 'item id' }],
    boundaries: [{ id: 'B1', name: 'Internet to server', zones: ['internet', 'server'] }],
    threats: [
      { target: 'D1', category: 'elevation_of_privilege', description: "Reads another owner's item.", mitigation: 'Check the owner.', status: 'open', rubric_ref: 'API-01' },
    ],
  },
  threat_model_mermaid: 'flowchart LR\n  E1 -->|item id| E2',
  ledger: null,
  limits: [
    { code: 'one_model_call', text: EXPECTED_ALWAYS[0][1] },
    { code: 'files_reviewed', text: 'Only the files Builder pinned for this run were reviewed (3 files); the rest of the repository was not seen.' },
  ],
  honesty: { block: [], flag: [] },
  model: {
    profile_id: 'claude-review',
    provider: 'anthropic',
    model: 'claude-fixture',
    version: 'declared',
    key_label: 'plan_credits',
    run_profile_id: 'gemini',
    same_as_run_profile: false,
    profile_changed: false,
    origin: 'provider',
    double: null,
  },
  model_call: { schema: 'model-call/1', provider: 'anthropic', key_setting: 'CLAUDE_PLAN_CREDITS_API_KEY' },
  resolved_model: 'claude-fixture-001',
  tokens_used: 1200,
  duration_ms: 35,
  data_use: { provider: 'anthropic', classes: ['repository_source'] },
  inputs: { files: 3, left_out: [], plan_classes: [] },
  digests: {
    target_digest: '1'.repeat(64),
    input_sha256: '2'.repeat(64),
    contents_sha256: '3'.repeat(64),
    response_schema_sha256: '4'.repeat(64),
    policy_sha256: '5'.repeat(64),
    run_policy_sha256: '6'.repeat(64),
    report_sha256: '7'.repeat(64),
  },
  layer_digests: { composed_system_sha256: '8'.repeat(64) },
  persona_ref: { source: 'code', id: 'security', version: 'security/1.0', path: 'app/agent/personas/security.md', sha256: '9'.repeat(64) },
  rubric_refs: [
    { source: 'code', id: 'security', version: 'security/1.0', path: 'app/agent/rubrics/security.json', sha256: 'b'.repeat(64) },
    { source: 'code', id: 'evidence', version: 'evidence/1.0', path: 'app/agent/rubrics/evidence.json', sha256: 'c'.repeat(64) },
  ],
  decisions_allowed: true,
  decision_reason: null,
  revision_text_available: false,
  revision_text_reason: 'This run cannot be revised now. A revision starts from a run that was rejected, sent back for revision, blocked, failed, timed out or cancelled.',
};
/** The answer as sent: the view's fields plus the fixed advisory flag and banner, which are not read. */
const VIEW = { ...VIEW_FIELDS, advisory: true, banner: EXPECTED_BANNER };

/**
 * Every field again (D-R102), for a completed inconclusive /review report on a revisable run (its
 * tests failed on the offline test double), as the run's reviewer reads it. The values VIEW_FIELDS
 * holds only at their defaults are set here: a verdict reason, the owner-only decision text, a
 * downgraded basis and an evidence check's label. Builder's own texts are the backend's (texts.py,
 * evidence.py and the rubrics, filled as the server fills them); the summary, the finding's title and
 * its recommendation stand in for a model's words; each list holds a few entries.
 */
const INCONCLUSIVE_VIEW_FIELDS = {
  id: 'rep-00000002',
  kind: 'review',
  status: 'completed',
  target: 'run',
  run_id: 'run-2',
  task_id: null,
  created_by: 'owner-2',
  created_at: '2026-12-31T11:00:00.250000Z',
  completed_at: '2026-12-31T11:00:02.750000Z',
  agent_identity: 'agent:reviewer@report:rep-00000002',
  focus: null,
  verdict: 'inconclusive',
  verdict_text: 'Inconclusive: the review could not cover everything it had to. See why below.',
  verdict_reasons: [{ code: 'coverage_missing', text: 'The model left out rubric items it had to answer: REV-03.' }],
  error_code: null,
  error_text: null,
  running_text: null,
  stale: false,
  stale_text: null,
  summary: 'The change edits the operator in add, as the approved plan describes.',
  findings: [
    {
      id: 'F-001',
      author: 'model',
      rubric_ref: 'REV-07',
      title: 'The unit test checks only one pair of numbers',
      severity: 'low',
      confidence: 'medium',
      location: null,
      evidence: [{ kind: 'plan_section', ref: 'plan.steps.2', excerpt: 'Keep the unit test unchanged', excerpt_sha256: null }],
      recommendation: 'Add test cases for zero and negative arguments.',
      basis: 'suspected',
      claimed_basis: 'code_reading',
      flags: [{ code: 'basis_downgraded', text: 'The claimed basis (code_reading) is not supported by its references, so it is shown as suspected.' }],
      decision: { decision: 'approved_for_fix', note: null, decided_by: 'owner-2', decided_at: '2026-12-31T11:05:00Z', seq: 1 },
      history_count: 1,
    },
  ],
  coverage: [
    { item: 'REV-01', title: 'Logic and edge cases', level: 'mandatory', status: 'checked', reason: '', author: 'model', label: 'agent-judged (advisory)', note: null },
    { item: 'REV-03', title: 'State and concurrency', level: 'mandatory', status: 'not_checked', reason: 'The model gave no answer for this item.', author: 'builder', label: 'agent-judged (advisory)', note: null },
    { item: 'EV-03', title: 'Runner records name their origin', level: 'mandatory', status: 'checked', reason: '', author: 'builder', label: 'computed by Builder', note: null },
  ],
  evidence_checks: [
    { id: 'EV-03', title: 'Runner records name their origin', result: 'pass', code: 'origins_named', detail: 'Every runner record names its origin (offline_test_double).', label: 'offline_test_double', note: null },
    { id: 'EV-05', title: 'A distinct reviewer reviewed this evidence', result: 'not_applicable', code: 'not_reviewed', detail: 'No reviewer decision is recorded.', label: null, note: null },
  ],
  threat_model: null,
  threat_model_mermaid: null,
  ledger: null,
  limits: [
    ...EXPECTED_ALWAYS.map(([code, text]) => ({ code, text: text.replace('{count}', '2') })),
    { code: 'coverage_counts', text: 'Rubric coverage (agent-judged): 9 checked, 2 not applicable and 1 not checked of 12 model-answered items; Builder computed the nine evidence checks.' },
    { code: 'same_model_profile', text: "The same model profile wrote this run's plan." },
    { code: 'double_evidence', text: "The run's results come from the offline test double, not real execution." },
  ],
  honesty: { block: [], flag: [] },
  model: {
    profile_id: 'gemini',
    provider: 'gemini',
    model: 'fixture-model',
    version: 'fixture-version',
    key_label: null,
    run_profile_id: 'gemini',
    same_as_run_profile: true,
    profile_changed: false,
    origin: 'provider',
    double: null,
  },
  model_call: null,
  resolved_model: 'fixture-model',
  tokens_used: 2400,
  duration_ms: 1800,
  data_use: {
    schema: 'model-data-use/1',
    provider: 'gemini',
    classes: ['repository_source'],
    basis: 'synthetic_repository',
    synthetic_repository: 'arithmetic',
    synthetic_data_classes: [],
    paid_tier_attested: false,
    consented_classes: [],
    withheld_classes: [],
    withheld_reason: null,
  },
  inputs: {
    schema: 'review-inputs/1',
    bytes: 6144,
    limit_bytes: 160000,
    files_sent: 2,
    changed_sent: ['calc.py'],
    unchanged_sent: ['tests/test_calc.py'],
    left_out: [],
    pinned_files: 2,
    evidence_records: 1,
    task_plan_state: 'not_linked',
    withheld_reason: null,
    story_state: 'not_a_story_run',
    focus: false,
  },
  digests: {
    target_digest: 'a'.repeat(64),
    input_sha256: 'b'.repeat(64),
    contents_sha256: 'c'.repeat(64),
    response_schema_sha256: 'd'.repeat(64),
    policy_sha256: 'e'.repeat(64),
    run_policy_sha256: 'f'.repeat(64),
    report_sha256: '0'.repeat(64),
  },
  layer_digests: { base_layer_version: 'builder-base/1.0', composed_system_sha256: '1'.repeat(64), report_rules_sha256: '2'.repeat(64) },
  persona_ref: { source: 'code', id: 'reviewer', version: 'reviewer/1.0', path: 'app/agent/personas/reviewer.md', sha256: '3'.repeat(64) },
  rubric_refs: [
    { source: 'code', id: 'review', version: 'review/1.0', path: 'app/agent/rubrics/review.json', sha256: '4'.repeat(64) },
    { source: 'code', id: 'evidence', version: 'evidence/1.0', path: 'app/agent/rubrics/evidence.json', sha256: '5'.repeat(64) },
    { source: 'code', id: 'checklist', version: 'builder-standards/1.0', path: 'standards/checklist.json', sha256: '6'.repeat(64) },
  ],
  // The run's reviewer: only the owner decides, and R4 refuses anyone else with the same text.
  decisions_allowed: false,
  decision_reason: "Only the run's owner can approve or dismiss findings.",
  revision_text_available: false,
  revision_text_reason: "Only the run's owner can approve or dismiss findings.",
};
/**
 * The same report as the run's owner reads it: the owner may decide, and R4 gives the revision text
 * (a completed report, a revisable run and one finding approved for a fix). No single answer holds
 * both pairs, because R4 refuses anyone but the owner with the owner-only text (decisions.revision_text).
 */
const INCONCLUSIVE_OWNER_VIEW_FIELDS = {
  ...INCONCLUSIVE_VIEW_FIELDS,
  decisions_allowed: true,
  decision_reason: null,
  revision_text_available: true,
  revision_text_reason: null,
};

/** The reader's answer for an empty object: nothing invented. */
const EMPTY_VIEW = {
  id: null,
  kind: null,
  status: null,
  target: null,
  run_id: null,
  task_id: null,
  created_by: null,
  created_at: null,
  completed_at: null,
  agent_identity: null,
  focus: null,
  verdict: null,
  verdict_text: null,
  verdict_reasons: [],
  error_code: null,
  error_text: null,
  running_text: null,
  stale: false,
  stale_text: null,
  summary: null,
  findings: [],
  coverage: [],
  evidence_checks: [],
  threat_model: null,
  threat_model_mermaid: null,
  ledger: null,
  limits: [],
  honesty: null,
  model: {
    profile_id: null,
    provider: null,
    model: null,
    version: null,
    key_label: null,
    run_profile_id: null,
    same_as_run_profile: false,
    profile_changed: false,
    origin: null,
    double: null,
  },
  model_call: null,
  resolved_model: null,
  tokens_used: null,
  duration_ms: null,
  data_use: null,
  inputs: null,
  digests: {
    target_digest: null,
    input_sha256: null,
    contents_sha256: null,
    response_schema_sha256: null,
    policy_sha256: null,
    run_policy_sha256: null,
    report_sha256: null,
  },
  layer_digests: null,
  persona_ref: null,
  rubric_refs: [],
  decisions_allowed: false,
  decision_reason: null,
  revision_text_available: false,
  revision_text_reason: null,
};

const POLICY = {
  enabled: true,
  model_reviews: {
    available: false,
    reason: { code: 'review_model_off', text: "Model reviews are off on this server: the operator's review budget (REVIEW_MODEL_CALL_BUDGET) is 0." },
    budget: 0,
    budget_used: 0,
    budget_remaining: 0,
  },
  policy: {
    REVIEW_COMMANDS_ENABLED: true,
    REVIEW_MODEL_CALL_BUDGET: 0,
    REVIEW_REPORTS_PER_DAY: 10,
    REVIEW_REPORTS_PER_RUN_KIND: 3,
    REVIEW_MODEL_PROFILE_ID: '',
    REVIEW_BEFORE_APPROVAL: true,
    REVIEW_SEND_TASK_PLAN: 'readers_on_task',
    REVIEW_REVIEWER_ACCESS: 'run_and_read',
    REVIEW_MAX_FINDINGS: 20,
    REVIEW_INPUT_MAX_BYTES: 160000,
    REVIEW_DECISION_CHANGES: 'final',
    REVIEW_FINDINGS_TO_REVISION: 'prefill_goal',
    REVIEW_TASK_CONTEXT_RUN: 'current_plan',
  },
  texts: { banner: EXPECTED_BANNER, always: EXPECTED_ALWAYS.map(([, text]) => text) },
};

const DECISION = {
  report_id: 'rep-00000001',
  finding_id: 'F-001',
  decision: 'dismissed',
  note: null,
  decided_by: 'owner-1',
  decided_at: '2026-12-31T10:06:00Z',
  seq: 2,
  replayed: true,
};

const REVISION = {
  report_id: 'rep-00000001',
  run_id: 'run-1',
  text: 'In addition to the assignment above, fix these approved review findings (advisory security report rep-0000; 1 of 2 findings):\n- F-001 (API-01, high): The item route reads an item without checking its owner.',
  goal_text: 'Add the item routes.\n\nIn addition to the assignment above, fix these approved review findings (advisory security report rep-0000; 1 of 2 findings):\n- F-001 (API-01, high): The item route reads an item without checking its owner.',
  finding_ids: ['F-001'],
  truncated: false,
  chars: 220,
};

// ---------------------------------------------------------------- AC-1: the readers

describe('S-8.1 AC-1: the readers keep what the server sent and invent nothing (B-6)', () => {
  it('reads a full summary, a partial one and a hostile one', () => {
    expect(normalizeReportSummary(SUMMARY)).toEqual(SUMMARY);
    expect(normalizeReportSummary({ id: 'rep-2', kind: 'review', status: 'running', running_text: EXPECTED_RUNNING })).toEqual({
      id: 'rep-2',
      kind: 'review',
      status: 'running',
      verdict: null,
      verdict_text: null,
      created_by: null,
      created_at: null,
      completed_at: null,
      stale: false,
      findings_count: null,
      approved_count: null,
      error_code: null,
      error_text: null,
      running_text: EXPECTED_RUNNING,
      model: { provider: null, model: null, profile_id: null, double: false },
      agent_identity: null,
    });
    const hostile = normalizeReportSummary({
      ...SUMMARY,
      id: 12,
      kind: 'reviews',
      verdict: 'green',
      status: 'done',
      stale: 'true',
      findings_count: '3',
      approved_count: Number.NaN,
      verdict_text: ['Report ready.'],
      model: { provider: 7, model: null, profile_id: {}, double: 'true' },
    });
    expect(hostile).toMatchObject({
      id: null,
      kind: null,
      verdict: null,
      status: null,
      stale: false,
      findings_count: null,
      approved_count: null,
      verdict_text: null,
      model: { provider: null, model: null, profile_id: null, double: false },
    });
    // A server-side null for `stale` (no run passed to summary) reads as false; only true is true.
    expect(normalizeReportSummary({ ...SUMMARY, stale: null })?.stale).toBe(false);
    expect(normalizeReportSummary({ ...SUMMARY, stale: true })?.stale).toBe(true);
    expect(normalizeReportSummary({ ...SUMMARY, model: { ...SUMMARY.model, double: true } })?.model.double).toBe(true);
    expect(normalizeReportSummary({ ...SUMMARY, status: 'finishing' })?.status).toBe('finishing');
    // Not an object: no summary at all, so a replay's data: null reads as no report.
    for (const value of [null, undefined, 'rep-1', 3, true, [SUMMARY]]) expect(normalizeReportSummary(value)).toBeNull();
  });

  it('reads a failed summary with its error code and failure text (D-R102)', () => {
    const failed = normalizeReportSummary(FAILED_SUMMARY);
    expect(failed).toEqual(FAILED_SUMMARY);
    expect(failed).toMatchObject({ status: 'failed', verdict: null, error_code: 'provider_timeout', error_text: EXPECTED_FAILURES[2][1] });
  });

  it('reads the list with its next_before page marker (A-26 CR-14)', () => {
    const next = '2026-12-31T10:00:00.123456Z';
    expect(normalizeReportList({ run_id: 'run-1', reports: [SUMMARY, 'rep-2', null, [SUMMARY]], next_before: next })).toEqual({
      runId: 'run-1',
      reports: [SUMMARY],
      nextBefore: next,
    });
    expect(normalizeReportList({ run_id: 'run-1', reports: [SUMMARY], next_before: null })).toEqual({ runId: 'run-1', reports: [SUMMARY], nextBefore: null });
    for (const marker of ['', 5, true, {}, [next], undefined]) expect(normalizeReportList({ reports: [], next_before: marker }).nextBefore).toBeNull();
    expect(normalizeReportList({ run_id: 4, reports: 'all' })).toEqual({ runId: null, reports: [], nextBefore: null });
    expect(normalizeReportList(null)).toEqual({ runId: null, reports: [], nextBefore: null });
  });

  it('reads a full view, without its advisory flag and banner (the banner is fixed)', () => {
    const view = normalizeReportView(VIEW);
    expect(view).toEqual(VIEW_FIELDS);
    expect('banner' in view).toBe(false);
    expect('advisory' in view).toBe(false);
    // Pass-through records are the server's objects, unchanged.
    expect(view.model_call).toBe(VIEW.model_call);
    expect(view.inputs).toBe(VIEW.inputs);
    expect(view.rubric_refs?.[0]).toBe(VIEW.rubric_refs[0]);
  });

  it('reads a second full view, as the run’s reviewer and as its owner read it (D-R102)', () => {
    const reviewer = normalizeReportView({ ...INCONCLUSIVE_VIEW_FIELDS, advisory: true, banner: EXPECTED_BANNER });
    expect(reviewer).toEqual(INCONCLUSIVE_VIEW_FIELDS);
    // Each value that VIEW_FIELDS holds only at its default is read as sent.
    expect(reviewer.verdict_reasons).toEqual([{ code: 'coverage_missing', text: 'The model left out rubric items it had to answer: REV-03.' }]);
    expect(reviewer).toMatchObject({ decisions_allowed: false, decision_reason: "Only the run's owner can approve or dismiss findings." });
    expect(reviewer.findings[0]).toMatchObject({ basis: 'suspected', claimed_basis: 'code_reading' });
    expect(reviewer.evidence_checks[0]).toMatchObject({ result: 'pass', label: 'offline_test_double' });
    const owner = normalizeReportView({ ...INCONCLUSIVE_OWNER_VIEW_FIELDS, advisory: true, banner: EXPECTED_BANNER });
    expect(owner).toEqual(INCONCLUSIVE_OWNER_VIEW_FIELDS);
    expect(owner).toMatchObject({ decisions_allowed: true, decision_reason: null, revision_text_available: true, revision_text_reason: null });
  });

  it('reads a partial view as null, [] and false', () => {
    expect(normalizeReportView(null)).toEqual(EMPTY_VIEW);
    expect(normalizeReportView(null).findings).toEqual([]);
    expect(normalizeReportView('report')).toEqual(EMPTY_VIEW);
    expect(normalizeReportView({ id: 'rep-2', kind: 'review', status: 'running', running_text: EXPECTED_RUNNING })).toEqual({
      ...EMPTY_VIEW,
      id: 'rep-2',
      kind: 'review',
      status: 'running',
      running_text: EXPECTED_RUNNING,
    });
    // A failed view keeps its failure text and its limits as sent.
    const failed = normalizeReportView({
      id: 'rep-3',
      status: 'failed',
      error_code: 'provider_timeout',
      error_text: EXPECTED_FAILURES[2][1],
      limits: EXPECTED_FAILED_LIMITS.map(([code, text]) => ({ code, text })),
    });
    expect(failed).toMatchObject({ status: 'failed', error_code: 'provider_timeout', error_text: EXPECTED_FAILURES[2][1], verdict: null });
    expect(failed.limits).toEqual(EXPECTED_FAILED_LIMITS.map(([code, text]) => ({ code, text })));
  });

  it('turns a hostile view into nulls and empty lists, never an invented value', () => {
    const view = normalizeReportView({
      ...VIEW,
      kind: 'Review',
      verdict: 'green',
      status: 'done',
      stale: 'true',
      decisions_allowed: 'true',
      revision_text_available: 1,
      tokens_used: '12',
      duration_ms: '35',
      findings: [
        null,
        'F-009',
        ['F-010'],
        {
          title: 'A finding without an id',
          severity: 'blocker',
          basis: 'proven',
          claimed_basis: 'confirmed',
          author: 'person',
          confidence: 'certain',
          location: 'app.py:1',
          evidence: 'none',
          flags: [3, { code: 7 }],
          decision: 'approved',
          history_count: '2',
        },
      ],
      coverage: [{ item: 'REV-01', status: 'passed', level: 'required', author: 'judge' }],
      evidence_checks: [{ id: 'EV-01', result: 'success' }, 'EV-02'],
      threat_model: [],
      ledger: {},
      limits: ['one_model_call', null, { code: 'one_model_call', text: 'One model call.' }],
      verdict_reasons: 'coverage_missing',
      model: { origin: 'offline_test_double', double: true, same_as_run_profile: 'true', profile_changed: 1 },
      model_call: ['model-call/1'],
      data_use: 'gemini',
      honesty: [],
      digests: 'sha256',
      rubric_refs: ['review', { id: 'review' }],
      persona_ref: [],
      advisory: false,
      banner: 'Approved.',
    });
    expect(view).toMatchObject({
      kind: null,
      verdict: null,
      status: null,
      stale: false,
      decisions_allowed: false,
      revision_text_available: false,
      tokens_used: null,
      duration_ms: null,
      threat_model: null,
      ledger: null,
      verdict_reasons: [],
      model_call: null,
      data_use: null,
      honesty: null,
      persona_ref: null,
    });
    // The finding without an id is kept with id: null (D-R88), never given one.
    expect(view.findings).toEqual([
      {
        id: null,
        author: null,
        rubric_ref: null,
        title: 'A finding without an id',
        severity: null,
        confidence: null,
        location: null,
        evidence: [],
        recommendation: null,
        basis: null,
        claimed_basis: null,
        flags: [{ code: null, text: null }],
        decision: null,
        history_count: null,
      },
    ]);
    expect(view.coverage).toEqual([{ item: 'REV-01', title: null, level: null, status: null, reason: null, author: null, label: null, note: null }]);
    expect(view.evidence_checks).toEqual([{ id: 'EV-01', title: null, result: null, code: null, detail: null, label: null, note: null }]);
    expect(view.limits).toEqual([{ code: 'one_model_call', text: 'One model call.' }]);
    expect(view.digests).toEqual(EMPTY_VIEW.digests);
    expect(view.rubric_refs).toEqual([{ id: 'review' }]);
    // The view's model: `double` is a string or null (a boolean here is null), `origin` is kept.
    expect(view.model).toEqual({ ...EMPTY_VIEW.model, origin: 'offline_test_double', double: null });
    expect(normalizeReportView({ model: { origin: 'offline_test_double', double: 'offline-review-double' } }).model).toMatchObject({
      origin: 'offline_test_double',
      double: 'offline-review-double',
    });
    expect(normalizeReportView({ model: { same_as_run_profile: true, profile_changed: true } }).model).toMatchObject({
      same_as_run_profile: true,
      profile_changed: true,
    });
  });

  it('keeps an /audit ledger only when it is a list, and its entries field by field', () => {
    const ledger = [
      { marker: 'tests pass', evidence_ids: ['evidence:run-1:unit', 3], result: 'backed' },
      { marker: null, evidence_ids: 'evidence:run-1:unit', result: 'unsupported' },
      'tests pass',
    ];
    expect(normalizeReportView({ kind: 'audit', ledger }).ledger).toEqual([
      { marker: 'tests pass', evidence_ids: ['evidence:run-1:unit'], result: 'backed' },
      { marker: null, evidence_ids: [], result: 'unsupported' },
    ]);
    expect(normalizeReportView({ kind: 'audit', ledger: [] }).ledger).toEqual([]);
    expect(normalizeReportView({ kind: 'audit', ledger: null }).ledger).toBeNull();
  });

  it('reads a hostile threat model field by field', () => {
    const model = normalizeReportView({
      threat_model: {
        questions: 'none',
        elements: [{ id: 'E1', name: 'Caller', kind: 'person', zone: 3 }, 'E2'],
        flows: [{ id: 'D1', source: 'E1', target: 7, data: 'item id' }],
        boundaries: [{ id: 'B1', name: 'Edge', zones: ['internet', 4, null] }],
        threats: [{ target: 'D1', category: 'theft', status: 'fixed', description: 'x', mitigation: 'y', rubric_ref: '' }],
      },
    }).threat_model;
    expect(model).toEqual({
      questions: { working_on: null, can_go_wrong: null, doing_about_it: null, good_enough: null },
      elements: [{ id: 'E1', name: 'Caller', kind: null, zone: null }],
      flows: [{ id: 'D1', source: 'E1', target: null, data: 'item id' }],
      boundaries: [{ id: 'B1', name: 'Edge', zones: ['internet'] }],
      threats: [{ target: 'D1', category: null, description: 'x', mitigation: 'y', status: null, rubric_ref: '' }],
    });
  });

  it('reads the review policy and keeps only plain setting values, in the server order', () => {
    const policy = normalizeReviewPolicy(POLICY);
    expect(policy).toEqual(POLICY);
    expect(Object.keys(policy.policy)).toEqual(Object.keys(POLICY.policy));
    expect(
      normalizeReviewPolicy({
        enabled: 'true',
        model_reviews: { available: 1, reason: 'review_model_off', budget: '5', budget_used: null },
        policy: {
          REVIEW_MODEL_PROFILE_ID: '',
          REVIEW_SEND_TASK_PLAN: { always: true },
          REVIEW_MAX_FINDINGS: null,
          REVIEW_REVIEWER_ACCESS: ['none'],
          REVIEW_COMMANDS_ENABLED: false,
          REVIEW_INPUT_MAX_BYTES: Number.POSITIVE_INFINITY,
          REVIEW_REPORTS_PER_DAY: 0,
        },
        texts: { banner: 3, always: ['a', 2, null] },
      }),
    ).toEqual({
      enabled: false,
      model_reviews: { available: false, reason: null, budget: null, budget_used: null, budget_remaining: null },
      policy: { REVIEW_MODEL_PROFILE_ID: '', REVIEW_COMMANDS_ENABLED: false, REVIEW_REPORTS_PER_DAY: 0 },
      texts: { banner: null, always: ['a'] },
    });
    expect(normalizeReviewPolicy(null)).toEqual({
      enabled: false,
      model_reviews: { available: false, reason: null, budget: null, budget_used: null, budget_remaining: null },
      policy: {},
      texts: { banner: null, always: [] },
    });
    // A setting named __proto__ stays an own entry: nothing is set on any prototype.
    const odd = normalizeReviewPolicy(JSON.parse('{"policy": {"__proto__": "x", "REVIEW_MAX_FINDINGS": 20}}'));
    expect(Object.getPrototypeOf(odd.policy)).toBe(Object.prototype);
    expect(Object.keys(odd.policy)).toEqual(['__proto__', 'REVIEW_MAX_FINDINGS']);
  });

  it('reads a decision, with R3’s report, finding and replay fields', () => {
    expect(normalizeReportDecision(DECISION)).toEqual(DECISION);
    expect(normalizeReportDecision({ ...DECISION, replayed: false })?.replayed).toBe(false);
    expect(normalizeReportDecision({ decision: 'approved', seq: '2', replayed: 'true', note: 5, finding_id: 1 })).toEqual({
      report_id: null,
      finding_id: null,
      decision: null,
      note: null,
      decided_by: null,
      decided_at: null,
      seq: null,
      replayed: false,
    });
    expect(normalizeReportDecision(null)).toMatchObject({ decision: null, replayed: false });
    // The view's per-finding decision carries its five fields only.
    expect(normalizeReportView(VIEW).findings[0].decision).toEqual(MODEL_FINDING.decision);
  });

  it('reads the revision text: text and goal_text are each a string or null (A-26 CR-3)', () => {
    expect(normalizeRevisionText(REVISION)).toEqual(REVISION);
    expect(normalizeRevisionText({ text: 'x' })).toEqual({
      report_id: null,
      run_id: null,
      text: 'x',
      goal_text: null,
      finding_ids: [],
      truncated: false,
      chars: null,
    });
    expect(normalizeRevisionText({ text: 5, goal_text: ['a'], finding_ids: ['F-001', 2, null], truncated: 'yes', chars: '9' })).toEqual({
      report_id: null,
      run_id: null,
      text: null,
      goal_text: null,
      finding_ids: ['F-001'],
      truncated: false,
      chars: null,
    });
    expect(normalizeRevisionText({ text: '', goal_text: '' })).toMatchObject({ text: '', goal_text: '' });
    expect(normalizeRevisionText({ ...REVISION, truncated: true }).truncated).toBe(true);
    expect(normalizeRevisionText(undefined)).toMatchObject({ text: null, goal_text: null, finding_ids: [] });
  });
});

// ---------------------------------------------------------------- AC-2: the texts

describe('S-8.1 AC-2: the backend’s texts, mirrored verbatim (A-4, A-26, B-2, B-3)', () => {
  it('holds the banner and the plain texts exactly', () => {
    expect(BANNER).toBe(EXPECTED_BANNER);
    expect(ONE_DOUBLE_CALL_TEXT).toBe(
      'This report made one call to the offline review double; no model was called. It ran no tools, commands or tests, and it changed nothing.',
    );
    expect(DOUBLE_FIXED_ANSWERS_TEXT).toBe(
      "The offline review double's answers are fixed test answers, not model judgements. A cited file, line or check exists, but that does not prove the finding is right.",
    );
    expect(COVERAGE_COUNTS_TEXT).toBe(
      'Rubric coverage (agent-judged): {checked} checked, {not_applicable} not applicable and {not_checked} not checked of {total} model-answered items; Builder computed the nine evidence checks.',
    );
    expect(DOUBLE_CALL_FAILED_TEXT).toBe(
      'This check made one call to the offline review double, and it produced no report; no model was called. It ran no tools, commands or tests, and it changed nothing.',
    );
    expect(STALE_TEXT).toBe(EXPECTED_STALE);
    expect(RUNNING_TEXT).toBe(EXPECTED_RUNNING);
  });

  const tables: [string, Readonly<Record<string, string>>, [string, string][]][] = [
    ['ALWAYS_TEXTS', ALWAYS_TEXTS, EXPECTED_ALWAYS],
    ['FAILED_LIMIT_TEXTS', FAILED_LIMIT_TEXTS, EXPECTED_FAILED_LIMITS],
    ['CONDITIONAL_TEXTS', CONDITIONAL_TEXTS, EXPECTED_CONDITIONAL],
    ['VERDICT_TEXTS', VERDICT_TEXTS, EXPECTED_VERDICTS],
    ['FAILURE_TEXTS', FAILURE_TEXTS, EXPECTED_FAILURES],
  ];
  for (const [name, table, expected] of tables)
    it(`holds ${name} exactly, keyed by the backend's codes in its order`, () => {
      expect(Object.keys(table)).toEqual(expected.map(([code]) => code));
      for (const [code, text] of expected) expect({ code, text: table[code] }).toEqual({ code, text });
    });

  it('counts 47 mirrored texts, each its own double-quoted literal in reportText.ts (D-R94)', () => {
    const source = reportTextSource();
    const mirrored = [
      BANNER,
      ...Object.values(ALWAYS_TEXTS),
      ONE_DOUBLE_CALL_TEXT,
      DOUBLE_FIXED_ANSWERS_TEXT,
      COVERAGE_COUNTS_TEXT,
      ...Object.values(FAILED_LIMIT_TEXTS),
      DOUBLE_CALL_FAILED_TEXT,
      ...Object.values(CONDITIONAL_TEXTS),
      STALE_TEXT,
      RUNNING_TEXT,
      ...Object.values(VERDICT_TEXTS),
      ...Object.values(FAILURE_TEXTS),
    ];
    expect(mirrored).toHaveLength(47);
    for (const text of mirrored) expect(source).toContain(`"${text}"`);
    // The two equal texts are two literals, and the credits text is not imported from modelText.ts.
    expect(count(source, `"${EXPECTED_ALWAYS[5][1]}"`)).toBe(2);
    expect(source).not.toMatch(/^\s*import\b/m);
  });

  it('holds the UI’s own labels exactly (A-17, A-26 CR-3 and CR-14, B-5)', () => {
    expect(CHECKS_TAB_LABEL).toBe('Checks');
    expect(PANEL_HEADING).toBe('Advisory AI checks');
    expect(FOCUS_LABEL).toBe('Focus (optional)');
    expect(FOCUS_HINT).toBe('Sent to the reviewer as data, never as instructions. At most 4000 characters; no credentials or email addresses.');
    expect(EMPTY_TEXT).toBe('No checks on this run yet.');
    expect(POLICY_SUMMARY).toBe('Server policy');
    expect(MERMAID_LABEL).toBe('Mermaid source (shown as text; not rendered)');
    expect(EXCERPT_LABEL).toBe('Excerpt cut by Builder from the run’s records');
    expect(PREFILL_BUTTON).toBe('Use approved findings in a revision');
    expect(PREFILL_NOTICE).toBe('The approved findings were added to the Revised assignment box. Nothing is sent until you create the revised attempt.');
    expect(PREFILL_TOO_LONG).toBe('The approved findings do not fit in the Revised assignment box (6,000 characters). Shorten the text in the box first.');
    expect(OLDER_BUTTON).toBe('Show older checks');
    expect(APPROVE_BUTTON).toBe('Approve for fixing');
    expect(DISMISS_BUTTON).toBe('Dismiss');
    expect(NOTE_LABEL).toBe('Note (optional)');
    expect(KIND_LABELS).toEqual({ review: 'Review', security: 'Security', audit: 'Audit' });
    expect(SEVERITY_LABELS).toEqual({ critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Info' });
    expect(BASIS_LABELS).toEqual({
      confirmed_by_check: 'Confirmed by a failed evidence check',
      code_reading: 'From reading the code',
      suspected: 'Suspected (not supported by a check or a cited line)',
    });
    expect(AUTHOR_LABELS).toEqual({ builder: 'Builder finding (from a failed evidence check)', model: 'agent-judged (advisory)' });
    expect(EV_RESULT_LABELS).toEqual({
      pass: 'Passed (computed by Builder)',
      fail: 'Failed (computed by Builder)',
      not_applicable: 'Not applicable',
      not_checked: 'Not checked',
    });
    expect(COVERAGE_LABELS).toEqual({ checked: 'Checked', not_applicable: 'Not applicable', not_checked: 'Not checked' });
  });

  it('fills the placeholders it has values for and leaves every other one (B-4)', () => {
    expect(fillText('{count} files', { count: 3 })).toBe('3 files');
    expect(fillText('{count} files', {})).toBe('{count} files');
    expect(fillText(COVERAGE_COUNTS_TEXT, { checked: 1, not_applicable: 2, not_checked: 3, total: 6 })).toBe(
      'Rubric coverage (agent-judged): 1 checked, 2 not applicable and 3 not checked of 6 model-answered items; Builder computed the nine evidence checks.',
    );
    expect(fillText('{constructor}', {})).toBe('{constructor}');
    expect(fillText('{toString} and {hasOwnProperty}', {})).toBe('{toString} and {hasOwnProperty}');
    // Only an own key fills a placeholder: an inherited value does not.
    expect(fillText('{count} files', Object.create({ count: 3 }))).toBe('{count} files');
    expect(fillText(CONDITIONAL_TEXTS.findings_capped, { count: 2, limit: 20 })).toBe('2 more findings were not stored (REVIEW_MAX_FINDINGS is 20).');
    expect(fillText(CONDITIONAL_TEXTS.findings_capped, { count: 2 })).toBe('2 more findings were not stored (REVIEW_MAX_FINDINGS is {limit}).');
    expect(fillText(CONDITIONAL_TEXTS.task_plan_withheld, { reason: 'the operator has not confirmed a paid Gemini key' })).toBe(
      'The approved task plan was not sent (the operator has not confirmed a paid Gemini key), so plan conformance was checked against the assignment only.',
    );
    expect(fillText('{count} of {count}', { count: 0 })).toBe('0 of 0');
    expect(fillText('{count}', { count: Number.NaN })).toBe('{count}');
    expect(fillText('{count}', { count: Number.POSITIVE_INFINITY })).toBe('{count}');
    expect(fillText('{Count} {count} {count_2}', { count: 1, Count: 2, count_2: 3 })).toBe('{Count} 1 {count_2}');
    expect(fillText('{count}', { count: '$& and $1' })).toBe('$& and $1');
    expect(fillText('{count}', { count: null } as unknown as Record<string, number>)).toBe('{count}');
  });
});

// ---------------------------------------------------------------- AC-3: the tones and the scan

describe('S-8.1 AC-3: the tones are amber or neutral, never the pass colour (INV-8, B-5)', () => {
  it('gives the warning tone to the three amber verdicts only', () => {
    const verdicts = ['inconclusive', 'serious_findings', 'changes_recommended', 'minor_findings', 'no_findings', null, '', 'success'];
    expect(verdicts.map((verdict) => verdictTone(verdict))).toEqual(['warning', 'warning', 'warning', 'neutral', 'neutral', 'neutral', 'neutral', 'neutral']);
  });

  it('gives the warning tone to a failed evidence check only', () => {
    expect(['pass', 'fail', 'not_applicable', 'not_checked', 'failed'].map((result) => evTone(result))).toEqual([
      'neutral',
      'warning',
      'neutral',
      'neutral',
      'neutral',
    ]);
  });

  it('never answers anything but warning or neutral, whatever it is given', () => {
    const inputs: unknown[] = [undefined, null, 0, 1, true, {}, [], 'completed', 'pass', 'success', 'green', 'emerald', 'Fail', 'FAIL', 'INCONCLUSIVE', ' fail'];
    for (const input of inputs) {
      expect(['warning', 'neutral']).toContain(verdictTone(input));
      expect(['warning', 'neutral']).toContain(evTone(input));
      expect(verdictTone(input)).not.toBe('success');
      expect(evTone(input)).not.toBe('success');
    }
    expect(['Fail', 'FAIL', ' fail'].map((result) => evTone(result))).toEqual(['neutral', 'neutral', 'neutral']);
    expect(verdictTone('INCONCLUSIVE')).toBe('neutral');
  });

  it('keeps reportText.ts free of the pass colour’s markers, comments included, and of raw HTML', () => {
    const source = reportTextSource();
    expect(source).not.toMatch(/success|emerald|green|#14532d|#bbf7d0/i);
    expect(source).not.toContain('dangerouslySetInnerHTML');
  });
});

// ---------------------------------------------------------------- the requests (B-7)

describe('reportsApi: the requests of R1 to R5 (B-7)', () => {
  it('lists a run’s reports and sends before only when it is a non-empty string (A-26 CR-14)', async () => {
    const fetcher = fetchStub(() => json({ run_id: 'run-1', reports: [SUMMARY], next_before: null }));
    vi.stubGlobal('fetch', fetcher);
    expect(await reportsApi.list('run-1', '2026-12-31T10:00:00.123456Z')).toEqual({ runId: 'run-1', reports: [SUMMARY], nextBefore: null });
    expect(sent(fetcher)).toEqual({
      url: `${API}/agent/reports?run_id=run-1&before=2026-12-31T10%3A00%3A00.123456Z`,
      method: 'GET',
      key: null,
      contentType: null,
      body: undefined,
    });
    await reportsApi.list('run-1');
    await reportsApi.list('run-1', null);
    await reportsApi.list('run-1', '');
    for (const index of [1, 2, 3]) expect(sent(fetcher, index)).toMatchObject({ url: `${API}/agent/reports?run_id=run-1`, method: 'GET' });
    await reportsApi.list('run 1/2&x');
    expect(sent(fetcher, 4).url).toBe(`${API}/agent/reports?run_id=run%201%2F2%26x`);
    // No limit is ever sent: the server's default (20) applies.
    for (const index of [0, 1, 2, 3, 4]) expect(sent(fetcher, index).url).not.toContain('limit');
  });

  it('sends a decision with only its keys, an empty note left out, and no Idempotency-Key', async () => {
    const answer = { ...DECISION, decision: 'dismissed', replayed: false };
    const fetcher = fetchStub(() => json(answer));
    vi.stubGlobal('fetch', fetcher);
    expect(await reportsApi.decide('rep-1', { finding_id: 'F-001', decision: 'dismissed', note: '' })).toEqual(answer);
    expect(sent(fetcher)).toEqual({
      url: `${API}/agent/reports/rep-1/decisions`,
      method: 'POST',
      key: null,
      contentType: 'application/json',
      body: '{"finding_id":"F-001","decision":"dismissed"}',
    });
    await reportsApi.decide('rep-1', { finding_id: 'F-002', decision: 'approved_for_fix', note: null });
    await reportsApi.decide('rep-1', { finding_id: 'F-002', decision: 'approved_for_fix' });
    for (const index of [1, 2]) expect(sent(fetcher, index).body).toBe('{"finding_id":"F-002","decision":"approved_for_fix"}');
    await reportsApi.decide('rep 1', { finding_id: 'F-003', decision: 'approved_for_fix', note: 'Fix it in the revision.' });
    expect(sent(fetcher, 3)).toMatchObject({
      url: `${API}/agent/reports/rep%201/decisions`,
      method: 'POST',
      body: '{"finding_id":"F-003","decision":"approved_for_fix","note":"Fix it in the revision."}',
    });
  });

  it('reads a report, its revision text and the review policy at their paths', async () => {
    const fetcher = fetchStub(
      () => json(VIEW),
      () => json(REVISION),
      () => json(POLICY),
    );
    vi.stubGlobal('fetch', fetcher);
    expect(await reportsApi.get('rep-00000001')).toEqual(VIEW_FIELDS);
    expect(await reportsApi.revisionText('rep-00000001')).toEqual(REVISION);
    expect(await reportsApi.policy()).toEqual(POLICY);
    expect([0, 1, 2].map((index) => [sent(fetcher, index).method, sent(fetcher, index).url, sent(fetcher, index).body])).toEqual([
      ['GET', `${API}/agent/reports/rep-00000001`, undefined],
      ['GET', `${API}/agent/reports/rep-00000001/revision-text`, undefined],
      ['GET', `${API}/agent/review-policy`, undefined],
    ]);
    await reportsApi.get('rep/1');
    expect(sent(fetcher, 3).url).toBe(`${API}/agent/reports/rep%2F1`);
  });

  it('lets an ApiError reach the caller unchanged (503 feature_disabled, 404 not_found)', async () => {
    const off = { detail: 'Review commands are switched off on this server.', code: 'feature_disabled', feature: 'reviews' };
    vi.stubGlobal('fetch', fetchStub(() => json(off, 503)));
    const calls = [
      () => reportsApi.list('run-1'),
      () => reportsApi.get('rep-1'),
      () => reportsApi.decide('rep-1', { finding_id: 'F-001', decision: 'dismissed' }),
      () => reportsApi.revisionText('rep-1'),
      () => reportsApi.policy(),
    ];
    for (const call of calls) {
      const error = await call().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status: 503, data: off });
    }
    const missing = { detail: 'Review report not found.', code: 'not_found' };
    vi.stubGlobal('fetch', fetchStub(() => json(missing, 404)));
    await expect(reportsApi.get('rep-x')).rejects.toMatchObject({ status: 404, data: missing });
  });

  it('keeps apiRequest’s 15 s deadline for every call', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const signals: AbortSignal[] = [];
      const fetcher = vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            if (init.signal) signals.push(init.signal);
            init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
          }),
      );
      vi.stubGlobal('fetch', fetcher);
      const pending = [
        reportsApi.list('run-1'),
        reportsApi.get('rep-1'),
        reportsApi.decide('rep-1', { finding_id: 'F-001', decision: 'dismissed' }),
        reportsApi.revisionText('rep-1'),
        reportsApi.policy(),
      ].map((call) => (call as Promise<unknown>).catch((error: unknown) => error));
      // Each call reaches fetch at once (vi.waitFor is not used: it advances fake timers itself).
      expect(fetcher).toHaveBeenCalledTimes(5);
      vi.advanceTimersByTime(14999);
      expect(signals.map((signal) => signal.aborted)).toEqual([false, false, false, false, false]);
      vi.advanceTimersByTime(1);
      expect(signals.map((signal) => signal.aborted)).toEqual([true, true, true, true, true]);
      for (const error of await Promise.all(pending)) expect(error).toMatchObject({ status: 0, message: expect.stringContaining('timed out') });
    } finally {
      vi.useRealTimers();
    }
  });
});
