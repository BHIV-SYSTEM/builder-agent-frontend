// Stage 2 part 3, frontend S-9.1 (ARCHITECTURE.md A-19 with A-26 CR-2, Amendment B-5 and B-10;
// D-R19, D-R62, D-R100, D-R105): one advisory report's full view, rendered statically from views
// that P8's tolerant reader built out of server-shaped answers. The limits are the server's, shown
// as sent: the six always-shown texts on a completed report (D-R62's six on the offline review
// double's report), the three on a failed one. Amber or neutral only, and inert text. No server, no
// model and no browser here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { formatWhen } from './components/coding/activity';
import { chipTone, statusChipClass, toneBox, toneText } from './components/coding/ui';
import {
  DECISION_LABELS,
  FINAL_HINT_ID,
  LIMITS_HEADING,
  ReportView,
  THREAT_QUESTION_LABELS,
  VIEW_LABELS,
  findingIds,
  locationText,
  reportModelLine,
  type ReportViewProps,
} from './components/reports/ReportView';
import {
  ALWAYS_TEXTS,
  APPROVE_BUTTON,
  AUTHOR_LABELS,
  BANNER,
  BASIS_LABELS,
  CONDITIONAL_TEXTS,
  COVERAGE_COUNTS_TEXT,
  COVERAGE_LABELS,
  DECISIONS_FINAL_HINT,
  DISMISS_BUTTON,
  DOUBLE_CALL_FAILED_TEXT,
  DOUBLE_FIXED_ANSWERS_TEXT,
  EV_RESULT_LABELS,
  EXCERPT_LABEL,
  FAILED_LIMIT_TEXTS,
  FAILURE_TEXTS,
  MERMAID_LABEL,
  NOTE_LABEL,
  ONE_DOUBLE_CALL_TEXT,
  RUNNING_TEXT,
  SEVERITY_LABELS,
  STALE_TEXT,
  VERDICT_TEXTS,
  fillText,
} from './components/reports/reportText';
import { normalizeReportView } from './services/reports';
import type { ReportView as ReportViewData } from './types/reports';

/** The pass colour's markers (the folder's guard, src/reportsGuard.test.ts). */
const GREEN = /success|emerald|green|#14532d|#bbf7d0/i;
const decode = (html: string) =>
  html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
const escapeRe = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Each needle occurs, each after the one before it. */
const expectInOrder = (haystack: string, needles: string[]) => {
  let at = -1;
  for (const needle of needles) {
    const next = haystack.indexOf(needle, at + 1);
    expect({ needle, found: next > at }).toEqual({ needle, found: true });
    at = next;
  }
};
/** The markup of each finding element (a finding runs until the next one starts). */
const findingsOf = (html: string) => html.split('data-testid="report-finding"').slice(1);

const render = (view: ReportViewData, props: Partial<ReportViewProps> = {}) => {
  const html = renderToStaticMarkup(<ReportView view={view} owner={true} {...props} />);
  // Every render: amber or neutral only, and no inner HTML (INV-8, contract 6.13).
  expect(html).not.toMatch(GREEN);
  expect(html).not.toContain('dangerouslySetInnerHTML');
  return html;
};

// ---------------------------------------------------------------- the server's limits (as harness.py builds them)

const limit = (code: string, text: string) => ({ code, text });
const COVERAGE_COUNTS = fillText(COVERAGE_COUNTS_TEXT, { checked: 9, not_applicable: 2, not_checked: 1, total: 12 });
const FILES_REVIEWED = fillText(ALWAYS_TEXTS.files_reviewed, { count: 3 });
/** A completed report a provider answered: the six always-shown texts, the counts, then a conditional. */
const PROVIDER_LIMITS = [
  limit('one_model_call', ALWAYS_TEXTS.one_model_call),
  limit('no_findings_is_not_proof', ALWAYS_TEXTS.no_findings_is_not_proof),
  limit('evidence_checks_by_code', ALWAYS_TEXTS.evidence_checks_by_code),
  limit('agent_judged', ALWAYS_TEXTS.agent_judged),
  limit('files_reviewed', FILES_REVIEWED),
  limit('no_tests_or_attacks', ALWAYS_TEXTS.no_tests_or_attacks),
  limit('coverage_counts', COVERAGE_COUNTS),
  limit('same_model_profile', CONDITIONAL_TEXTS.same_model_profile),
];
/** A completed report the offline review double answered: D-R62's six, the counts, then the double's conditionals. */
const DOUBLE_LIMITS = [
  limit('one_double_call', ONE_DOUBLE_CALL_TEXT),
  limit('no_findings_is_not_proof', ALWAYS_TEXTS.no_findings_is_not_proof),
  limit('evidence_checks_only', FAILED_LIMIT_TEXTS.evidence_checks_only),
  limit('double_fixed_answers', DOUBLE_FIXED_ANSWERS_TEXT),
  limit('files_reviewed', FILES_REVIEWED),
  limit('no_tests_or_attacks', ALWAYS_TEXTS.no_tests_or_attacks),
  limit('coverage_counts', COVERAGE_COUNTS),
  limit('offline_review_double', CONDITIONAL_TEXTS.offline_review_double),
  limit('double_evidence', CONDITIONAL_TEXTS.double_evidence),
];
const FAILED_PROVIDER_LIMITS = [
  limit('call_failed', FAILED_LIMIT_TEXTS.call_failed),
  limit('evidence_checks_only', FAILED_LIMIT_TEXTS.evidence_checks_only),
  limit('no_tests_or_attacks', FAILED_LIMIT_TEXTS.no_tests_or_attacks),
];
const FAILED_DOUBLE_LIMITS = [
  limit('double_call_failed', DOUBLE_CALL_FAILED_TEXT),
  limit('evidence_checks_only', FAILED_LIMIT_TEXTS.evidence_checks_only),
  limit('no_tests_or_attacks', FAILED_LIMIT_TEXTS.no_tests_or_attacks),
];

// ---------------------------------------------------------------- server-shaped answers (backend report_view)

const SCRIPT = '<script>window.reviewTextExecuted=true</script>';
const HIGH = {
  id: 'F-001',
  author: 'model',
  rubric_ref: 'REV-01',
  title: 'The parser drops the last token',
  severity: 'high',
  confidence: 'medium',
  location: { path: 'app/parser.py', line_start: 10, line_end: 14 },
  evidence: [
    { kind: 'file_lines', ref: 'app/parser.py:10-14', excerpt: 'def parse(text):\n    return text.split()[:-1]', excerpt_sha256: 'a'.repeat(64) },
    { kind: 'runner_record', ref: 'evidence:run-0:unit', excerpt: null, excerpt_sha256: null },
  ],
  recommendation: 'Keep the last token when the text ends without a separator.',
  basis: 'code_reading',
  claimed_basis: null,
  flags: [{ code: 'evidence_ref_unresolved', text: '1 cited references did not resolve and were left out.' }],
  decision: { decision: 'approved_for_fix', note: 'Fix it in the revision.', decided_by: 'owner-1', decided_at: '2026-12-31T10:05:00Z', seq: 1 },
  history_count: 1,
};
const MEDIUM = {
  id: 'F-002',
  author: 'builder',
  rubric_ref: 'EV-03',
  title: 'Runner records name their origin: failed',
  severity: 'medium',
  confidence: 'high',
  location: null,
  evidence: [{ kind: 'evidence_check', ref: 'EV-03', excerpt: null, excerpt_sha256: null }],
  recommendation: 'Do not count records without a known origin as evidence; run the approved commands again.',
  basis: 'confirmed_by_check',
  claimed_basis: null,
  flags: [],
  decision: null,
  history_count: 0,
};
const LOW = {
  id: 'F-003',
  author: 'model',
  rubric_ref: 'REV-07',
  title: 'The unit test checks only one input',
  severity: 'low',
  confidence: 'low',
  location: { path: 'tests/test_parser.py', line_start: 3, line_end: null },
  evidence: [{ kind: 'plan_section', ref: 'plan.steps.2', excerpt: 'Keep the unit test unchanged', excerpt_sha256: null }],
  recommendation: 'Add a case for an empty text.',
  basis: 'suspected',
  claimed_basis: 'code_reading',
  flags: [{ code: 'basis_downgraded', text: 'The claimed basis (code_reading) is not supported by its references, so it is shown as suspected.' }],
  decision: null,
  history_count: 0,
};
/** No id and a severity outside the union (read as null): no decision is offered for it, and it comes last. */
const UNSORTED = {
  author: 'model',
  rubric_ref: 'REV-09',
  title: 'A name does not say what it holds',
  severity: 'urgent',
  confidence: 'low',
  location: { path: 'app/parser.py', line_start: null, line_end: null },
  evidence: [],
  recommendation: 'Rename it.',
  basis: 'code_reading',
  claimed_basis: null,
  flags: [],
  decision: null,
  history_count: 0,
};

/** A completed /review a provider (Gemini) answered, as backend `report_view` sends it to the run's owner. */
const COMPLETED = {
  id: 'rep-1',
  kind: 'review',
  status: 'completed',
  target: 'run',
  run_id: 'run-1',
  task_id: null,
  created_by: 'owner-1',
  created_at: '2026-12-31T10:00:00Z',
  completed_at: '2026-12-31T10:00:04Z',
  advisory: true,
  banner: 'A server banner the view never reads.',
  agent_identity: 'agent:reviewer@report:rep-1',
  focus: 'the parser',
  verdict: 'changes_recommended',
  verdict_text: VERDICT_TEXTS.changes_recommended,
  verdict_reasons: [],
  error_code: null,
  error_text: null,
  running_text: null,
  stale: false,
  stale_text: null,
  summary: 'The change edits the parser as the plan describes.',
  findings: [UNSORTED, LOW, MEDIUM, HIGH],
  coverage: [
    { item: 'REV-01', title: 'Logic and edge cases', level: 'mandatory', status: 'checked', reason: '', author: 'model', label: 'agent-judged (advisory)', note: null },
    { item: 'REV-03', title: 'State and concurrency', level: 'mandatory', status: 'not_checked', reason: 'The model gave no answer for this item.', author: 'builder', label: 'agent-judged (advisory)', note: null },
    { item: 'WA-02', title: 'Operational runbook', level: 'mandatory', status: 'not_applicable', reason: 'No service here.', author: 'model', label: 'agent-judged (advisory)', note: 'needs a person' },
  ],
  evidence_checks: [
    { id: 'EV-01', title: 'Plan approval matches the stored plan', result: 'pass', code: 'approval_matches', detail: 'The approval names the stored plan.', label: null, note: null },
    { id: 'EV-03', title: 'Runner records name their origin', result: 'fail', code: 'origin_missing', detail: 'One runner record names no origin.', label: null, note: 'The unit record has no origin.' },
    { id: 'EV-05', title: 'A distinct reviewer reviewed this evidence', result: 'not_applicable', code: 'not_reviewed', detail: 'No reviewer decision is recorded.', label: null, note: null },
    { id: 'EV-08', title: 'Execution claims cite matching records', result: 'not_checked', code: 'claim_only_double', detail: 'A claim is backed only by offline test double records, not real execution.', label: 'offline_test_double', note: null },
  ],
  threat_model: null,
  threat_model_mermaid: null,
  ledger: null,
  limits: PROVIDER_LIMITS,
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
  data_use: { schema: 'model-data-use/1', provider: 'gemini', classes: ['repository_source'], withheld_classes: [], withheld_reason: null },
  inputs: { schema: 'review-inputs/1', files_sent: 3 },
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
  persona_ref: { source: 'code', id: 'reviewer', version: 'reviewer/1.0', path: 'app/agent/personas/reviewer.md', sha256: '9'.repeat(64) },
  rubric_refs: [
    { source: 'code', id: 'review', version: 'review/1.0', path: 'app/agent/rubrics/review.json', sha256: 'b'.repeat(64) },
    { source: 'code', id: 'evidence', version: 'evidence/1.0', path: 'app/agent/rubrics/evidence.json', sha256: 'c'.repeat(64) },
    { source: 'code', id: 'checklist', version: 'builder-standards/1.0', path: 'standards/checklist.json', sha256: 'd'.repeat(64) },
  ],
  decisions_allowed: true,
  decision_reason: null,
  revision_text_available: false,
  revision_text_reason: 'This run cannot be revised now. A revision starts from a run that was rejected, sent back for revision, blocked, failed, timed out or cancelled.',
};
const DOUBLE_MODEL = { ...COMPLETED.model, origin: 'offline_test_double', double: 'offline-review-double' };
const viewOf = (overrides: Record<string, unknown> = {}) => normalizeReportView({ ...COMPLETED, ...overrides });
/** A failed report: no verdict, findings or coverage; its three limits (A-26 CR-2). */
const failedOf = (overrides: Record<string, unknown> = {}) =>
  viewOf({
    status: 'failed',
    verdict: null,
    verdict_text: null,
    error_code: 'provider_timeout',
    error_text: FAILURE_TEXTS.provider_timeout,
    summary: null,
    findings: [],
    coverage: [],
    limits: FAILED_PROVIDER_LIMITS,
    decisions_allowed: false,
    decision_reason: "Only a completed report's findings can be approved or dismissed.",
    ...overrides,
  });
const OWNER_ONLY = "Only the run's owner can approve or dismiss findings.";

/** A completed /security report with its threat model (agent-judged) and Builder's Mermaid text. */
const THREAT_MODEL = {
  questions: {
    working_on: 'A parser behind an upload route.',
    can_go_wrong: "A caller reads another owner's upload.",
    doing_about_it: 'Check the owner on every read.',
    good_enough: 'Once a test covers the check.',
  },
  elements: [
    { id: 'E1', name: 'Caller', kind: 'external_entity', zone: 'internet' },
    { id: 'E2', name: 'Upload API', kind: 'process', zone: 'server' },
    { id: 'E3', name: 'Upload store', kind: 'data_store', zone: 'server' },
  ],
  flows: [{ id: 'D1', source: 'E1', target: 'E2', data: 'upload id' }],
  boundaries: [{ id: 'B1', name: 'Internet to server', zones: ['internet', 'server'] }],
  threats: [
    { target: 'D1', category: 'elevation_of_privilege', description: "Reads another owner's upload.", mitigation: 'Check the owner.', status: 'mitigated_in_change', rubric_ref: 'API-01' },
  ],
};
const MERMAID = 'flowchart LR\n  subgraph B1["Internet to server"]\n    E1["Caller"]\n  end\n  E1 -->|"upload id"| E2';
const securityOf = (overrides: Record<string, unknown> = {}) =>
  viewOf({ id: 'rep-3', kind: 'security', agent_identity: 'agent:security@report:rep-3', threat_model: THREAT_MODEL, threat_model_mermaid: MERMAID, ...overrides });
const LEDGER = [
  { marker: 'passed', evidence_ids: ['evidence:run-1:unit'], result: 'backed' },
  { marker: 'ran', evidence_ids: [], result: 'unsupported' },
  { marker: 'verified', evidence_ids: ['evidence:run-1:smoke'], result: 'double_only' },
];
const auditOf = (overrides: Record<string, unknown> = {}) =>
  viewOf({ id: 'rep-4', kind: 'audit', agent_identity: 'agent:auditor@report:rep-4', ledger: LEDGER, ...overrides });

// ---------------------------------------------------------------- AC-1: the banner and the limits (A-26 CR-2, D-R62)

describe('S-9.1 AC-1: every completed view shows the banner and its six texts; a failed view its three', () => {
  it('a completed provider /review: the banner in a note, then the six always-shown texts, the counts and a conditional, in order', () => {
    const html = render(viewOf());
    expect(html).toContain(`<p role="note" class="max-w-prose rounded-lg border px-3 py-2 ${toneBox.neutral}">${BANNER}</p>`);
    expect(count(html, BANNER)).toBe(1);
    const shown = decode(html);
    expectInOrder(shown, [BANNER, LIMITS_HEADING, ...PROVIDER_LIMITS.map((item) => item.text)]);
    expect(shown).toContain('Only the files Builder pinned for this run were reviewed (3 files); the rest of the repository was not seen.');
    expect(shown).not.toContain(ONE_DOUBLE_CALL_TEXT);
    expect(shown).not.toContain(DOUBLE_FIXED_ANSWERS_TEXT);
    expect(shown).not.toContain(CONDITIONAL_TEXTS.offline_review_double);
    // The server's own banner field is never read: the banner is fixed in the browser.
    expect(shown).not.toContain('A server banner');
  });

  it('a completed double /review: D-R62’s six, the counts and the double’s conditionals, the header’s double line, and never a model call', () => {
    const view = viewOf({ model: DOUBLE_MODEL, limits: DOUBLE_LIMITS });
    const html = render(view);
    const shown = decode(html);
    expectInOrder(shown, [BANNER, LIMITS_HEADING, ...DOUBLE_LIMITS.map((item) => item.text)]);
    expectInOrder(shown, [
      ONE_DOUBLE_CALL_TEXT,
      ALWAYS_TEXTS.no_findings_is_not_proof,
      FAILED_LIMIT_TEXTS.evidence_checks_only,
      DOUBLE_FIXED_ANSWERS_TEXT,
      FILES_REVIEWED,
      ALWAYS_TEXTS.no_tests_or_attacks,
      COVERAGE_COUNTS,
      CONDITIONAL_TEXTS.offline_review_double,
      CONDITIONAL_TEXTS.double_evidence,
    ]);
    // The header's double line (before the banner), and the same text among the limits: at least once.
    expect(html).toContain(`<p class="${toneText.neutral}">${CONDITIONAL_TEXTS.offline_review_double}</p>`);
    expect(shown.indexOf(CONDITIONAL_TEXTS.offline_review_double)).toBeLessThan(shown.indexOf(BANNER));
    expect(count(shown, CONDITIONAL_TEXTS.offline_review_double)).toBeGreaterThanOrEqual(1);
    // The model line names the double.
    expect(reportModelLine(view)).toBe('gemini · fixture-model (offline test double)');
    expect(html).toContain('gemini · fixture-model (offline test double)');
    for (const untrue of [ALWAYS_TEXTS.one_model_call, ALWAYS_TEXTS.evidence_checks_by_code, ALWAYS_TEXTS.agent_judged]) expect(shown).not.toContain(untrue);
    // The double's summary is a fixed test answer: its label does not call it agent-judged (D-R62).
    expect(html).toContain(`<p class="text-surface-400">${VIEW_LABELS.summary}</p>`);
    expect(shown).not.toContain(`${VIEW_LABELS.summary} · ${AUTHOR_LABELS.model}`);
  });

  it('a failed provider view: the banner, its failure text, then the three failed-report texts in order, and nothing of a completed report', () => {
    const html = render(failedOf());
    const shown = decode(html);
    expectInOrder(shown, [BANNER, FAILURE_TEXTS.provider_timeout, LIMITS_HEADING, ...FAILED_PROVIDER_LIMITS.map((item) => item.text)]);
    // The failure text is amber (D-R105): never the error or the pass colour.
    expect(html).toContain(`<p class="max-w-prose rounded-lg border px-3 py-2 break-words ${toneBox.warning}">${FAILURE_TEXTS.provider_timeout}</p>`);
    expect(shown).not.toContain('Rubric coverage (agent-judged)');
    for (const [code, text] of Object.entries(ALWAYS_TEXTS)) if (code !== 'no_tests_or_attacks') expect(shown).not.toContain(fillText(text, { count: 3 }));
    expect(shown).not.toContain(ONE_DOUBLE_CALL_TEXT);
    expect(shown).not.toContain(DOUBLE_CALL_FAILED_TEXT);
    // No verdict chip on a failed report.
    expect(html).not.toContain(statusChipClass);
  });

  it('a failed double view: DOUBLE_CALL_FAILED_TEXT first, and the double line', () => {
    const html = render(failedOf({ model: DOUBLE_MODEL, limits: FAILED_DOUBLE_LIMITS }));
    const shown = decode(html);
    expectInOrder(shown, [CONDITIONAL_TEXTS.offline_review_double, BANNER, FAILURE_TEXTS.provider_timeout, ...FAILED_DOUBLE_LIMITS.map((item) => item.text)]);
    expect(shown).not.toContain(FAILED_LIMIT_TEXTS.call_failed);
    expect(shown).not.toContain(ALWAYS_TEXTS.one_model_call);
  });

  it('shows the limits exactly as the server sent them: none added, re-filled or reordered, and a limit without text skipped', () => {
    const shuffled = [PROVIDER_LIMITS[7], PROVIDER_LIMITS[0], limit('unknown_code', 'A limit text the browser has not seen.'), { code: 'no_text', text: null }];
    const html = render(viewOf({ limits: shuffled }));
    const shown = decode(html);
    const list = shown.slice(shown.indexOf(LIMITS_HEADING));
    expectInOrder(list, [CONDITIONAL_TEXTS.same_model_profile, ALWAYS_TEXTS.one_model_call, 'A limit text the browser has not seen.']);
    expect(count(list.slice(0, list.indexOf('</ul>')), '<li')).toBe(3);
    // Nothing is built from the mirrored texts: the other always-shown texts are not there.
    expect(shown).not.toContain(ALWAYS_TEXTS.no_findings_is_not_proof);
    expect(shown).not.toContain('{count}');
  });
});

// ---------------------------------------------------------------- the status texts and their fallbacks (D-R19)

describe('the failure, running and stale texts, as the server sends them, with the mirrored texts as the fallback', () => {
  it('shows the server’s failure text, else FAILURE_TEXTS by its code, and nothing for a code it does not know', () => {
    expect(decode(render(failedOf({ error_text: 'The server’s own failure text.' })))).toContain('The server’s own failure text.');
    expect(decode(render(failedOf({ error_text: null })))).toContain(FAILURE_TEXTS.provider_timeout);
    for (const code of ['constructor', '__proto__', 'not_a_code']) {
      const html = render(failedOf({ error_code: code, error_text: null }));
      expect(html).not.toContain(toneBox.warning);
    }
  });

  it('shows the running text for running and finishing reports, neutral, with RUNNING_TEXT as the fallback', () => {
    for (const status of ['running', 'finishing']) {
      const fallback = render(viewOf({ status, verdict: null, verdict_text: null, limits: [], running_text: null }));
      expect(fallback).toContain(`<p class="${toneText.neutral}">${RUNNING_TEXT}</p>`);
      const sent = render(viewOf({ status, verdict: null, verdict_text: null, limits: [], running_text: 'The server says it is running.' }));
      expect(sent).toContain('The server says it is running.');
      expect(sent).not.toContain(RUNNING_TEXT);
      expect(fallback).not.toContain(statusChipClass);
    }
    expect(render(viewOf())).not.toContain(RUNNING_TEXT);
  });

  it('labels a stale report with the server’s text in amber, with STALE_TEXT as the fallback, and only when stale is true', () => {
    expect(render(viewOf({ stale: true, stale_text: null }))).toContain(`<p class="max-w-prose rounded-lg border px-3 py-2 ${toneBox.warning}">${STALE_TEXT}</p>`);
    expect(render(viewOf({ stale: true, stale_text: 'The run changed (the server’s words).' }))).toContain('The run changed (the server’s words).');
    // A stale text without stale true is not shown (the reader keeps stale true only when the server says true).
    expect(render(viewOf({ stale: 'yes', stale_text: STALE_TEXT }))).not.toContain(STALE_TEXT);
  });
});

// ---------------------------------------------------------------- verdicts (amber or neutral, D-R15)

describe('the verdict chip and its reasons: amber for the three a person should look at, neutral for the other two', () => {
  it('gives each verdict its text and tone, the server’s text first and the mirrored one as the fallback', () => {
    const amber = ['inconclusive', 'serious_findings', 'changes_recommended'];
    for (const [verdict, text] of Object.entries(VERDICT_TEXTS)) {
      const tone = amber.includes(verdict) ? chipTone.warning : chipTone.neutral;
      const chip = `<span class="${statusChipClass} ${tone}">${text}</span>`;
      expect(render(viewOf({ verdict, verdict_text: null }))).toContain(chip);
      expect(render(viewOf({ verdict, verdict_text: text }))).toContain(chip);
    }
    expect(render(viewOf({ verdict: 'minor_findings', verdict_text: 'Minor findings only (the server’s words).' }))).toContain('Minor findings only (the server’s words).');
  });

  it('lists the verdict reasons the server gave', () => {
    const reasons = [
      { code: 'coverage_missing', text: 'The model left out rubric items it had to answer: REV-03.' },
      { code: 'nothing_checked', text: 'The model checked none of the mandatory rubric items.' },
    ];
    const shown = decode(render(viewOf({ verdict: 'inconclusive', verdict_text: VERDICT_TEXTS.inconclusive, verdict_reasons: reasons })));
    expectInOrder(shown, [VERDICT_TEXTS.inconclusive, reasons[0].text, reasons[1].text]);
  });
});

// ---------------------------------------------------------------- findings

describe('the findings: by severity, each one element with its labels, location, support and recommendation', () => {
  it('groups them in severity order under their labels, a finding without a known severity last and unlabelled', () => {
    const html = render(viewOf());
    expectInOrder(html, [
      `>${SEVERITY_LABELS.high}</h5>`,
      HIGH.title,
      `>${SEVERITY_LABELS.medium}</h5>`,
      MEDIUM.title,
      `>${SEVERITY_LABELS.low}</h5>`,
      LOW.title,
      UNSORTED.title,
    ]);
    expect(count(html, '<h5')).toBe(3);
    expect(count(html, 'data-testid="report-finding"')).toBe(4);
    const [high, medium, low, unsorted] = findingsOf(html);
    expect(decode(high)).toContain(`${AUTHOR_LABELS.model} · ${SEVERITY_LABELS.high}`);
    expect(decode(medium)).toContain(`${AUTHOR_LABELS.builder} · ${SEVERITY_LABELS.medium}`);
    expect(decode(low)).toContain(`${AUTHOR_LABELS.model} · ${SEVERITY_LABELS.low}`);
    expect(decode(unsorted)).toContain(`<p class="text-surface-300">${AUTHOR_LABELS.model}</p>`);
  });

  it('shows the basis (and a basis Builder lowered), the flags, the location, the cited support with excerpts in <pre> and the recommendation', () => {
    const [high, medium, low] = findingsOf(render(viewOf())).map(decode);
    expect(high).toContain(`${VIEW_LABELS.basis}</span> ${BASIS_LABELS.code_reading}`);
    expect(high).toContain('1 cited references did not resolve and were left out.');
    expect(high).toContain(`${VIEW_LABELS.where}</span> <span class="font-mono text-[13px] break-all text-surface-100">app/parser.py lines 10-14</span>`);
    expect(high).toContain('app/parser.py:10-14');
    expect(high).toMatch(new RegExp(`<p class="text-sm text-surface-400">${escapeRe(EXCERPT_LABEL)}</p><pre class="[^"]*">${escapeRe(HIGH.evidence[0].excerpt as string)}</pre>`));
    // A reference without an excerpt (a parent run's record) shows the reference only.
    expect(high).toContain('evidence:run-0:unit');
    expect(count(high, '<pre')).toBe(1);
    expect(high).toContain(`${VIEW_LABELS.recommendation}</span> ${HIGH.recommendation}`);
    expect(medium).toContain(`${VIEW_LABELS.basis}</span> ${BASIS_LABELS.confirmed_by_check}`);
    expect(medium).not.toContain(VIEW_LABELS.where);
    expect(low).toContain(`${VIEW_LABELS.basis}</span> ${BASIS_LABELS.suspected}`);
    expect(low).toContain(`${VIEW_LABELS.claimedBasis}</span> ${BASIS_LABELS.code_reading}`);
    expect(low).toContain('The claimed basis (code_reading) is not supported by its references, so it is shown as suspected.');
    expect(low).toContain('tests/test_parser.py line 3');
    expect(high).not.toContain(VIEW_LABELS.claimedBasis);
  });

  it('writes a location as the backend’s revision text does', () => {
    expect(locationText({ path: 'app/calc.py', line_start: 10, line_end: 14 })).toBe('app/calc.py lines 10-14');
    expect(locationText({ path: 'app/calc.py', line_start: 7, line_end: null })).toBe('app/calc.py line 7');
    expect(locationText({ path: 'app/calc.py', line_start: null, line_end: null })).toBe('app/calc.py');
    expect(locationText({ path: null, line_start: 1, line_end: 2 })).toBeNull();
    expect(locationText(null)).toBeNull();
  });

  it('shows model and file text as inert text: a script in the summary, a finding title and an excerpt is escaped', () => {
    const hostile = {
      ...HIGH,
      title: SCRIPT,
      evidence: [{ kind: 'file_lines', ref: 'app/parser.py:1-1', excerpt: SCRIPT, excerpt_sha256: null }],
    };
    const html = render(viewOf({ summary: SCRIPT, findings: [hostile], focus: SCRIPT }));
    expect(html).not.toContain('<script');
    expect(count(html, '&lt;script&gt;window.reviewTextExecuted=true&lt;/script&gt;')).toBe(4);
  });
});

// ---------------------------------------------------------------- coverage, evidence checks, threat model, ledger

describe('the coverage table, the evidence checks computed by Builder, the threat model and the ledger', () => {
  it('lists each coverage entry with its status label, reason, label and note', () => {
    const shown = decode(render(viewOf()));
    expectInOrder(shown, [VIEW_LABELS.coverage, 'REV-01', 'Logic and edge cases', COVERAGE_LABELS.checked, 'REV-03', COVERAGE_LABELS.not_checked, 'The model gave no answer for this item.', 'WA-02', COVERAGE_LABELS.not_applicable, 'No service here.', 'needs a person']);
  });

  it('labels each evidence check’s result as Builder computed it, amber only on a failure, with the model’s note after the agent-judged label', () => {
    // A neutral verdict, so the only amber text is the failed check's result.
    const html = render(viewOf({ verdict: 'minor_findings', verdict_text: null }));
    for (const result of ['pass', 'not_applicable', 'not_checked'] as const)
      expect(html).toContain(`<span class="${toneText.neutral}">${EV_RESULT_LABELS[result]}</span>`);
    expect(html).toContain(`<span class="${toneText.warning}">${EV_RESULT_LABELS.fail}</span>`);
    expect(count(html, toneText.warning)).toBe(1);
    expect(decode(html)).toContain(`${AUTHOR_LABELS.model}: The unit record has no origin.`);
    expect(decode(html)).toContain('A claim is backed only by offline test double records, not real execution.');
    expect(html).toContain('offline test double');
  });

  it('shows a /security report’s threat model: the four questions, the tables and the Mermaid text as text under its label', () => {
    const html = render(securityOf());
    const shown = decode(html);
    expectInOrder(shown, [
      VIEW_LABELS.threatModel,
      THREAT_QUESTION_LABELS.working_on,
      THREAT_MODEL.questions.working_on,
      THREAT_QUESTION_LABELS.can_go_wrong,
      THREAT_MODEL.questions.can_go_wrong,
      THREAT_QUESTION_LABELS.doing_about_it,
      THREAT_QUESTION_LABELS.good_enough,
      'Caller',
      'external entity',
      'Upload API',
      'process',
      'data store',
      'upload id',
      'Internet to server',
      'internet, server',
      'elevation of privilege',
      'mitigated in change',
      'API-01',
      MERMAID_LABEL,
    ]);
    expect(html).toMatch(new RegExp(`<p class="text-sm text-surface-400">${escapeRe(MERMAID_LABEL)}</p><pre class="[^"]*">flowchart LR\n`));
    expect(shown).toContain(MERMAID);
    expect(THREAT_QUESTION_LABELS).toEqual({
      working_on: 'What are we working on?',
      can_go_wrong: 'What can go wrong?',
      doing_about_it: 'What are we going to do about it?',
      good_enough: 'Did we do a good enough job?',
    });
    // No ledger on a /security report.
    expect(shown).not.toContain(VIEW_LABELS.ledger);
  });

  it('shows the claims ledger on an /audit report only, and Builder’s empty-ledger line for an empty one', () => {
    const shown = decode(render(auditOf()));
    expectInOrder(shown, [VIEW_LABELS.ledger, 'passed', 'evidence:run-1:unit', 'backed', 'ran', 'unsupported', 'verified', 'evidence:run-1:smoke', 'double only']);
    expect(shown).not.toContain(MERMAID_LABEL);
    expect(shown).not.toContain(THREAT_QUESTION_LABELS.working_on);
    expect(decode(render(auditOf({ ledger: [] })))).toContain(VIEW_LABELS.ledgerEmpty);
    for (const view of [viewOf(), securityOf(), auditOf({ ledger: null })]) expect(decode(render(view))).not.toContain(VIEW_LABELS.ledger);
  });
});

// ---------------------------------------------------------------- AC-3: the owner's decisions (D-R17, D-R100)

describe('S-9.1 AC-3: Approve for fixing and Dismiss for the run’s owner on a completed report; otherwise the server’s reason', () => {
  it('offers both buttons and a 500-character note to the owner for each finding with an id, and none for a finding without one', () => {
    const html = render(viewOf());
    const findings = findingsOf(html);
    expect(findings).toHaveLength(4);
    // Ordered high, medium, low, then the finding without an id.
    for (const finding of findings.slice(0, 3)) {
      expect(count(finding, `>${APPROVE_BUTTON}</button>`)).toBe(1);
      expect(count(finding, `>${DISMISS_BUTTON}</button>`)).toBe(1);
      // HTML attribute names are case-insensitive (React writes maxLength).
      expect(finding).toMatch(new RegExp(`<label class="[^"]*">${escapeRe(NOTE_LABEL)}<textarea maxlength="500"`, 'i'));
    }
    expect(findings[3]).not.toContain(APPROVE_BUTTON);
    expect(findings[3]).not.toContain(NOTE_LABEL);
    expect(html).not.toContain(OWNER_ONLY);
  });

  it('gives a reader, or a view the server does not open to decisions, no button and the server’s reason once', () => {
    for (const html of [
      render(viewOf({ decisions_allowed: false, decision_reason: OWNER_ONLY }), { owner: false }),
      render(viewOf({ decisions_allowed: true, decision_reason: OWNER_ONLY }), { owner: false }),
      render(viewOf({ decisions_allowed: false, decision_reason: OWNER_ONLY }), { owner: true }),
    ]) {
      expect(html).not.toContain(APPROVE_BUTTON);
      expect(html).not.toContain(DISMISS_BUTTON);
      expect(html).not.toContain('<textarea');
      expect(count(decode(html), OWNER_ONLY)).toBe(1);
    }
    // Never on a report that is not completed, whatever the flag says.
    const running = render(viewOf({ status: 'running', verdict: null, verdict_text: null, decisions_allowed: true }));
    expect(running).not.toContain(APPROVE_BUTTON);
  });

  it('shows a decided finding’s decision, its note as inert text and its time, in the neutral tone', () => {
    const [high] = findingsOf(render(viewOf()));
    expect(DECISION_LABELS).toEqual({ approved_for_fix: 'Approved for fixing', dismissed: 'Dismissed' });
    const line = `${DECISION_LABELS.approved_for_fix} ${VIEW_LABELS.decidedOn} <time dateTime="2026-12-31T10:05:00Z">${formatWhen('2026-12-31T10:05:00Z')}</time>: <span class="whitespace-pre-wrap">Fix it in the revision.</span>`;
    // The owner's view: the decided line is the finding's status (D-R116 item 7); a reader's view keeps the plain line.
    expect(decode(high)).toContain(`<p role="status" class="break-words ${toneText.neutral}">${line}</p>`);
    const [readerHigh] = findingsOf(render(viewOf({ decisions_allowed: false, decision_reason: OWNER_ONLY }), { owner: false }));
    expect(decode(readerHigh)).toContain(`<p class="break-words ${toneText.neutral}">${line}</p>`);
    const dismissed = findingsOf(render(viewOf({ findings: [{ ...HIGH, decision: { ...HIGH.decision, decision: 'dismissed', note: SCRIPT } }] })))[0];
    expect(dismissed).toContain(DECISION_LABELS.dismissed);
    expect(dismissed).toContain('&lt;script&gt;');
  });

  it('disables every finding’s two buttons while one decision is in flight (D-R116 item 4), and shows a refused decision in an alert beside its finding', () => {
    const html = render(viewOf(), { deciding: 'F-001', decisionError: { findingId: 'F-001', text: 'This finding already has a decision, and decisions are final on this server (REVIEW_DECISION_CHANGES).' } });
    const [high, medium, low] = findingsOf(html);
    // One decision at a time: the deciding finding's buttons and every other finding's.
    for (const finding of [high, medium, low]) expect(count(finding, 'disabled=""')).toBe(2);
    expect(count(html, 'disabled=""')).toBe(6);
    expect(high).toContain('<p role="alert" class="break-words text-amber-300">This finding already has a decision, and decisions are final on this server (REVIEW_DECISION_CHANGES).</p>');
    expect(medium).not.toContain('role="alert"');
    // Another finding's decision in flight disables this one's buttons too.
    for (const finding of findingsOf(render(viewOf(), { deciding: 'F-003' })).slice(0, 3)) expect(count(finding, 'disabled=""')).toBe(2);
    // With no decision in flight, none is disabled.
    expect(render(viewOf())).not.toContain('disabled=""');
    expect(render(viewOf(), { deciding: null })).not.toContain('disabled=""');
  });
});

// ---------------------------------------------------------------- D-R116 item 7: the decision is announced

/** ReportView.tsx as text, for the handlers a static render cannot press. */
const viewSource = () =>
  readFileSync(fileURLToPath(new URL('./components/reports/ReportView.tsx', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');

describe('D-R116 item 7 (review F2-5): each offered finding’s decided line is a status, and its buttons have ids from their place', () => {
  it('keeps the decided line present and empty before the decision, after the recommendation and before the note', () => {
    const [high, medium, low, unsorted] = findingsOf(render(viewOf()));
    for (const finding of [medium, low]) {
      expect(finding).toContain('<p role="status" class="sr-only"></p>');
      expect(finding.indexOf(VIEW_LABELS.recommendation)).toBeLessThan(finding.indexOf('role="status"'));
      expect(finding.indexOf('role="status"')).toBeLessThan(finding.indexOf(NOTE_LABEL));
    }
    expect(count(high, 'role="status"')).toBe(1);
    // A finding without an id is not offered, and a reader's view has no decision controls: no status there.
    expect(unsorted).not.toContain('role="status"');
    expect(render(viewOf(), { owner: false })).not.toContain('role="status"');
  });

  it('gives the two decision buttons ids from the finding’s severity group and index, never from server text', () => {
    expect(findingIds(2, 5)).toEqual({ title: 'report-finding-2-5-title', approve: 'report-finding-2-5-approve', dismiss: 'report-finding-2-5-dismiss' });
    const [high, medium, low] = findingsOf(render(viewOf()));
    // Shown groups: high (0), medium (1), low (2), then the finding without a severity.
    for (const [finding, group] of [[high, 0], [medium, 1], [low, 2]] as const) {
      expect(finding).toMatch(new RegExp(`<button[^>]*id="report-finding-${group}-0-approve"[^>]*>${escapeRe(APPROVE_BUTTON)}</button>`));
      expect(finding).toMatch(new RegExp(`<button[^>]*id="report-finding-${group}-0-dismiss"[^>]*>${escapeRe(DISMISS_BUTTON)}</button>`));
    }
    // A hostile finding id reaches no id attribute.
    const hostile = render(viewOf({ findings: [{ ...HIGH, id: 'F-9"><script>x</script>' }] }));
    expect(hostile).toContain('id="report-finding-0-0-approve"');
    expect(hostile).not.toMatch(/id="[^"]*F-9/);
  });

  it('hands onDecide the pressed button’s id, so the panel can give focus back to it (source pins)', () => {
    const source = viewSource();
    expect(source).toContain('<Button id={ids.approve} type="button" size="sm" variant="outline" disabled={deciding !== null} ');
    expect(source).toContain("onClick={() => onDecide?.(id, 'approved_for_fix', note, ids.approve)}>{APPROVE_BUTTON}</Button>");
    expect(source).toContain('<Button id={ids.dismiss} type="button" size="sm" variant="outline" disabled={deciding !== null} ');
    expect(source).toContain("onClick={() => onDecide?.(id, 'dismissed', note, ids.dismiss)}>{DISMISS_BUTTON}</Button>");
    expect(source).toContain('ids={findingIds(groupIndex, index)}');
  });
});

// ---------------------------------------------------------------- D-R116 item 8: decisions are final

/** The aria-describedby of the finding's button with this label, or null without one. */
const describedBy = (finding: string, label: string) => {
  const attributes = new RegExp(`<button([^>]*)>${escapeRe(label)}</button>`).exec(finding)?.[1];
  expect(attributes, label).toBeDefined();
  return /aria-describedby="([^"]*)"/.exec(attributes as string)?.[1] ?? null;
};

describe('D-R116 item 8 (review F2-2): one “decisions are final” hint, named by the decision buttons', () => {
  it('is the browser’s own text, beside the mirrored ones', () => {
    expect(DECISIONS_FINAL_HINT).toBe('Decisions are final on this server: once you approve or dismiss a finding, you cannot change it.');
    expect(FINAL_HINT_ID).toBe('report-decisions-final-hint');
  });

  it('shows the hint once, first in the Findings section, and every offered finding’s two buttons name it, the decided one’s too', () => {
    const html = render(viewOf(), { decisionsFinal: true });
    expect(count(html, DECISIONS_FINAL_HINT)).toBe(1);
    expect(html).toContain(`<h4 class="font-semibold text-white">${VIEW_LABELS.findings}</h4><p id="${FINAL_HINT_ID}" class="text-sm text-surface-400">${DECISIONS_FINAL_HINT}</p>`);
    const findings = findingsOf(html);
    for (const finding of findings.slice(0, 3))
      for (const label of [APPROVE_BUTTON, DISMISS_BUTTON]) expect(describedBy(finding, label)?.split(' ')).toContain(FINAL_HINT_ID);
    // The buttons stay on a decided finding (B-10, D-R17): the high finding is approved already.
    expect(count(findings[0], '</button>')).toBe(2);
    expect(findings[0]).toContain(DECISION_LABELS.approved_for_fix);
  });

  it('shows no hint, and no button names it, without the server’s answer, under owner_may_change, or where no decision is offered', () => {
    const running = viewOf({ status: 'running', verdict: null, verdict_text: null });
    for (const html of [
      render(viewOf()),
      render(viewOf(), { decisionsFinal: false }),
      render(viewOf(), { owner: false, decisionsFinal: true }),
      render(viewOf({ decisions_allowed: false, decision_reason: OWNER_ONLY }), { decisionsFinal: true }),
      render(running, { decisionsFinal: true }),
    ]) {
      expect(html).not.toContain(DECISIONS_FINAL_HINT);
      expect(html).not.toContain(FINAL_HINT_ID);
    }
  });
});

// ---------------------------------------------------------------- D-R116 item 9: the controls name their finding

describe('D-R116 item 9 (review F2-4): each finding’s note field and decision buttons name the finding’s title', () => {
  it('gives every finding’s title paragraph an id from its place in the view, never from server text', () => {
    const findings = findingsOf(render(viewOf()));
    const titles = [HIGH.title, MEDIUM.title, LOW.title, UNSORTED.title];
    findings.forEach((finding, group) => expect(finding).toContain(`<p id="report-finding-${group}-0-title" class="break-words font-semibold text-white">${titles[group]}`));
    // The reader's view has the ids too (they are only names); a hostile title stays text.
    expect(findingsOf(render(viewOf(), { owner: false }))[0]).toContain('<p id="report-finding-0-0-title"');
    const hostile = render(viewOf({ findings: [{ ...HIGH, title: 'x" id="spoof' }] }));
    expect(hostile).toContain('<p id="report-finding-0-0-title" class="break-words font-semibold text-white">x&quot; id=&quot;spoof');
  });

  it('has the note field and both buttons name it, the buttons also the final hint while it shows, and keeps A-17’s labels', () => {
    for (const [finding, group] of findingsOf(render(viewOf())).slice(0, 3).map((item, index) => [item, index] as const)) {
      const title = `report-finding-${group}-0-title`;
      expect(finding).toMatch(new RegExp(`<label class="[^"]*">${escapeRe(NOTE_LABEL)}<textarea maxlength="500"[^>]*aria-describedby="${title}"`, 'i'));
      expect(describedBy(finding, APPROVE_BUTTON)).toBe(title);
      expect(describedBy(finding, DISMISS_BUTTON)).toBe(title);
    }
    const [high] = findingsOf(render(viewOf(), { decisionsFinal: true }));
    expect(describedBy(high, APPROVE_BUTTON)).toBe(`report-finding-0-0-title ${FINAL_HINT_ID}`);
    expect(describedBy(high, DISMISS_BUTTON)).toBe(`report-finding-0-0-title ${FINAL_HINT_ID}`);
    // The note field names the title only.
    expect(high).toMatch(/<textarea[^>]*aria-describedby="report-finding-0-0-title"[^>]*>/);
    expect([APPROVE_BUTTON, DISMISS_BUTTON, NOTE_LABEL]).toEqual(['Approve for fixing', 'Dismiss', 'Note (optional)']);
  });
});

// ---------------------------------------------------------------- the rest: provenance, data use and digests

describe('the report’s provenance: the requester, times, model line, agent identity, sources, data use and digests', () => {
  it('shows the header facts and every digest with its key', () => {
    const html = render(viewOf());
    const shown = decode(html);
    expectInOrder(shown, [
      'Review report',
      VIEW_LABELS.requestedBy,
      'owner-1',
      VIEW_LABELS.created,
      formatWhen('2026-12-31T10:00:00Z'),
      VIEW_LABELS.model,
      'gemini · fixture-model',
      VIEW_LABELS.agentIdentity,
      'agent:reviewer@report:rep-1',
      VIEW_LABELS.persona,
      `reviewer/1.0 · ${'9'.repeat(12)}…`,
      VIEW_LABELS.rubrics,
      `review/1.0 · ${'b'.repeat(12)}…, evidence/1.0 · ${'c'.repeat(12)}…, builder-standards/1.0 · ${'d'.repeat(12)}…`,
    ]);
    expect(html).toContain('<time dateTime="2026-12-31T10:00:00Z">');
    for (const [key, value] of Object.entries(COMPLETED.digests)) expect(html).toContain(`>${key}</dt><dd class="font-mono text-[13px] min-w-0 break-all text-surface-100">${value}</dd>`);
    expect(shown).toContain(`${VIEW_LABELS.focus}</span> <span class="whitespace-pre-wrap">the parser</span>`);
    expect(shown).toContain(`${VIEW_LABELS.summary} · ${AUTHOR_LABELS.model}`);
  });

  it('names the model call’s record when the server has one, and a double’s record as the double', () => {
    const call = { schema: 'model-call/1', origin: 'provider', provider: 'anthropic', key_label: 'plan_credits', requested_model: 'claude-fixture', resolved_model: 'claude-fixture-001' };
    expect(reportModelLine(viewOf({ model_call: call }))).toBe('Claude (Anthropic) · Plan credits · claude-fixture-001');
    expect(reportModelLine(viewOf({ model_call: { ...call, origin: 'offline_test_double' } }))).toBe('Claude (Anthropic) · Plan credits · claude-fixture-001 (offline test double)');
    expect(reportModelLine(viewOf())).toBe('gemini · fixture-model');
    expect(reportModelLine(viewOf({ model: {} }))).toBeNull();
  });

  it('shows the classes sent and those withheld with their reason code, or that none were withheld', () => {
    const none = decode(render(viewOf()));
    expectInOrder(none, [VIEW_LABELS.dataUse, VIEW_LABELS.classesSent, 'repository_source', VIEW_LABELS.classesWithheld, VIEW_LABELS.noneWithheld]);
    const withheld = decode(render(viewOf({ data_use: { classes: ['repository_source'], withheld_classes: ['task_text', 'niyantran_text'], withheld_reason: 'paid_tier_required' } })));
    expect(withheld).toContain('task_text, niyantran_text (paid_tier_required)');
    expect(decode(render(viewOf({ data_use: { classes: 'repository_source' } })))).toContain(VIEW_LABELS.noneSent);
    expect(decode(render(viewOf({ data_use: null })))).not.toContain(VIEW_LABELS.dataUse);
  });
});
