// Stage 2 part 3, frontend S-9.1 (ARCHITECTURE.md A-19 with A-26 CR-3 and CR-14, Amendment B-2, B-4,
// B-6 and B-10; D-R17, D-R18, D-R39, D-R50 (c), D-R105): the Coding run page's Checks panel. The
// frontend has no DOM library, so the panel is rendered statically from a seed (its effects do not run
// there), its rules are pure exported helpers, and its handlers are reached through the element tree
// (treeOf, elementsOf) and answered by a stubbed fetch. No server, no model and no browser here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { Button } from './components/common/Button';
import { CommandButton, placedCommands, type PlacedCommand } from './components/commands/CommandButton';
import { LOADING_REASON, type CommandListState } from './components/commands/useCommandList';
import { formatWhen } from './components/coding/activity';
import { toneBox, toneText } from './components/coding/ui';
import {
  CHECKS_POLL_LIMIT,
  CHECKS_POLL_MS,
  ChecksPanel,
  NOT_VISIBLE_TEXT,
  PREFILL_UNREADABLE_TEXT,
  STALE_REPORT_LABEL,
  STILL_RUNNING_TEXT,
  afterDecision,
  checksPollDelay,
  checksPollGaveUp,
  commandButtonIn,
  decisionsAreFinal,
  focusFellToPage,
  panelBlock,
  requestPrefill,
  withFirstPage,
  withOlderPage,
  type ChecksList,
  type ChecksPanelProps,
  type ChecksSeed,
} from './components/reports/ChecksPanel';
import { ReportView, reportModelLine, type ReportViewProps } from './components/reports/ReportView';
import {
  ALWAYS_TEXTS,
  APPROVE_BUTTON,
  DECISIONS_FINAL_HINT,
  DISMISS_BUTTON,
  DOUBLE_SUFFIX,
  EMPTY_TEXT,
  FAILURE_TEXTS,
  FOCUS_HINT,
  FOCUS_LABEL,
  OLDER_BUTTON,
  PANEL_HEADING,
  POLICY_SUMMARY,
  PREFILL_BUTTON,
  PREFILL_TOO_LONG,
  RUNNING_TEXT,
  VERDICT_TEXTS,
} from './components/reports/reportText';
import { ApiError, setApiBaseUrl } from './services/api';
import { normalizeReportList, normalizeReportView, normalizeReviewPolicy } from './services/reports';
import type { CommandInfo } from './types/commands';

const mockUseAuth = vi.fn();
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockUseAuth() }));

const API = 'http://checks-api.test/api/v1';
const OWNER = { id: 'owner-1', email: 'owner@example.com', role: 'builder', full_name: 'Fixture Owner' };
/** The pass colour's markers (the folder's guard, src/reportsGuard.test.ts). */
const GREEN = /success|emerald|green|#14532d|#bbf7d0/i;
const decode = (html: string) =>
  html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
/** ChecksPanel.tsx as text, for source pins on the wiring only an effect or a later render reaches (B-2). */
const panelSource = () =>
  readFileSync(fileURLToPath(new URL('./components/reports/ChecksPanel.tsx', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');

interface Call {
  url: string;
  method: string;
  raw: unknown;
  body: unknown;
}
/** A fetch stub that answers each request by its method and path, and records every request. */
function server(answer: (method: string, path: string) => Response): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ url, method, raw: init?.body, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
      return Promise.resolve().then(() => answer(method, url.slice(API.length)));
    }),
  );
  return calls;
}

beforeEach(() => {
  setApiBaseUrl(API);
  mockUseAuth.mockReturnValue({ user: OWNER, logout: vi.fn() });
});
afterEach(() => {
  vi.unstubAllGlobals();
  setApiBaseUrl('');
});

// ---------------------------------------------------------------- renders and the element tree

const props = (overrides: Partial<ChecksPanelProps> = {}): ChecksPanelProps => ({
  run: { id: 'run-1' },
  owner: true,
  reviewer: false,
  openReportId: null,
  onPrefill: () => true,
  ...overrides,
});
/** The panel's static markup from a seed; every render is amber or neutral only, with no inner HTML. */
const panel = (seed: ChecksSeed, overrides: Partial<ChecksPanelProps> = {}) => {
  const html = renderToStaticMarkup(
    <StaticRouter location="/coding?run=run-1&tab=checks">
      <ChecksPanel {...props(overrides)} seed={seed} />
    </StaticRouter>,
  );
  expect(html).not.toMatch(GREEN);
  expect(html).not.toContain('dangerouslySetInnerHTML');
  return html;
};
/**
 * The element tree a component returns (the pattern of src/specPanelStepB.test.tsx). The component is
 * called inside another component's render, so its hooks run there; its effects do not.
 */
function treeOf(render: () => ReactNode): ReactNode {
  let tree: ReactNode = null;
  function Capture() {
    tree = render();
    return null;
  }
  renderToStaticMarkup(
    <StaticRouter location="/coding?run=run-1&tab=checks">
      <Capture />
    </StaticRouter>,
  );
  return tree;
}
/** Every element of `type` in a tree, in document order, through host elements and fragments. */
function elementsOf(tree: ReactNode, type: unknown): ReactElement[] {
  const found: ReactElement[] = [];
  const walk = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!isValidElement(node)) return;
    if (node.type === type) found.push(node);
    walk((node.props as { children?: ReactNode }).children);
  };
  walk(tree);
  return found;
}
const capture = (seed: ChecksSeed, overrides: Partial<ChecksPanelProps> = {}) => treeOf(() => ChecksPanel({ ...props(overrides), seed }));
const buttonLabelled = (tree: ReactNode, label: string) =>
  elementsOf(tree, Button).find((element) => (element.props as { children?: unknown }).children === label);

// ---------------------------------------------------------------- server-shaped answers

const MODEL_OFF = "Model reviews are off on this server: the operator's review budget (REVIEW_MODEL_CALL_BUDGET) is 0.";
const NOT_EXECUTED = 'Review this run after it has executed (REVIEW_BEFORE_APPROVAL is off).';
const commandInfo = (name: string, available: boolean, reasons: { code: string; text: string }[] = []): CommandInfo => ({
  name,
  description: `Advisory /${name} check of a coding run.`,
  argument_hint: '[focus]',
  owner_ws: 'WS3',
  scope: 'run',
  handler: 'server',
  busy: 'immediate',
  side_effects: 'report',
  button: { label: name[0].toUpperCase() + name.slice(1), placements: ['task_bar.checks', 'coding_run.checks'] },
  prompt_max: 4000,
  permission_summary: 'Reads the run; changes nothing.',
  available,
  unavailable_reasons: reasons,
  command_sha256: 'f'.repeat(64),
});
/**
 * The registry's /triage (backend app/agent/commands/triage.md) as a run's listing sends it, with a
 * button on the task bar's Checks group only. Today no command sits on just one of the two Checks
 * placements (review, security and audit are on both), so this placement is the test's own: it tells
 * the panel's coding_run.checks from task_bar.checks (D-R108 SF-4).
 */
const TASK_BAR_CHECK: CommandInfo = {
  ...commandInfo('triage', true),
  description: "Show or redo this task's planning track: Direct, Light spec or Full spec.",
  argument_hint: '',
  owner_ws: 'WS15',
  scope: 'task',
  handler: 'ui',
  side_effects: 'builder_records',
  button: { label: 'Triage', placements: ['task_bar.checks'] },
  permission_summary: "Opens the task's Spec tab in your browser; a new triage or a track override (with a reason) is a Builder record, never source.",
};
const READY: CommandListState = {
  status: 'ready',
  list: {
    registry_sha256: 'e'.repeat(64),
    context: { kind: 'run', id: 'run-1' },
    commands: [
      commandInfo('review', true),
      commandInfo('security', false, [{ code: 'review_model_off', text: MODEL_OFF }]),
      commandInfo('audit', false, [{ code: 'run_not_executed', text: NOT_EXECUTED }]),
      TASK_BAR_CHECK,
    ],
  },
};

const summary = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  kind: 'review',
  status: 'completed',
  verdict: 'minor_findings',
  verdict_text: VERDICT_TEXTS.minor_findings,
  created_by: 'owner-1',
  created_at: '2026-12-31T10:00:00Z',
  completed_at: '2026-12-31T10:00:04Z',
  stale: false,
  findings_count: 1,
  approved_count: 0,
  error_code: null,
  error_text: null,
  running_text: null,
  model: { provider: 'gemini', model: 'fixture-model', profile_id: 'gemini', double: false },
  agent_identity: `agent:reviewer@report:${id}`,
  ...overrides,
});
const RUNNING = { status: 'running', verdict: null, verdict_text: null, running_text: RUNNING_TEXT };
const pageOf = (reports: unknown[], next_before: string | null = null) => normalizeReportList({ run_id: 'run-1', reports, next_before });
const listOf = (reports: unknown[], nextBefore: string | null = null, older = false): ChecksList => ({ reports: pageOf(reports).reports, nextBefore, older });
/** Newest first, as R1 sends them: a /security report, then an older stale /review report. */
const TWO = [
  summary('rep-2', { kind: 'security', verdict: 'changes_recommended', verdict_text: VERDICT_TEXTS.changes_recommended, created_at: '2026-12-31T11:00:00Z' }),
  summary('rep-1', { stale: true }),
];
/** An older /audit report that failed: R1 sends no verdict, its error code and the failure text (backend reviews summary()). */
const FAILED = summary('rep-0', {
  kind: 'audit',
  status: 'failed',
  verdict: null,
  verdict_text: null,
  created_at: '2026-12-31T09:00:00Z',
  completed_at: '2026-12-31T09:02:00Z',
  findings_count: 0,
  error_code: 'provider_timeout',
  error_text: FAILURE_TEXTS.provider_timeout,
  agent_identity: 'agent:auditor@report:rep-0',
});

const VIEW = {
  id: 'rep-1',
  kind: 'review',
  status: 'completed',
  target: 'run',
  run_id: 'run-1',
  task_id: null,
  created_by: 'owner-1',
  created_at: '2026-12-31T10:00:00Z',
  completed_at: '2026-12-31T10:00:04Z',
  agent_identity: 'agent:reviewer@report:rep-1',
  focus: null,
  verdict: 'minor_findings',
  verdict_text: VERDICT_TEXTS.minor_findings,
  verdict_reasons: [],
  error_code: null,
  error_text: null,
  running_text: null,
  stale: false,
  stale_text: null,
  summary: 'One small finding.',
  findings: [
    {
      id: 'F-001',
      author: 'model',
      rubric_ref: 'REV-07',
      title: 'The unit test checks only one input',
      severity: 'low',
      confidence: 'medium',
      location: null,
      evidence: [],
      recommendation: 'Add a case for an empty text.',
      basis: 'suspected',
      claimed_basis: null,
      flags: [],
      decision: null,
      history_count: 0,
    },
  ],
  coverage: [],
  evidence_checks: [],
  threat_model: null,
  threat_model_mermaid: null,
  ledger: null,
  limits: [{ code: 'one_model_call', text: ALWAYS_TEXTS.one_model_call }],
  model: { provider: 'gemini', model: 'fixture-model', origin: 'provider', double: null },
  decisions_allowed: true,
  decision_reason: null,
  revision_text_available: true,
  revision_text_reason: null,
};
const viewOf = (overrides: Record<string, unknown> = {}) => normalizeReportView({ ...VIEW, ...overrides });
const NOT_REVISABLE = 'This run cannot be revised now. A revision starts from a run that was rejected, sent back for revision, blocked, failed, timed out or cancelled.';
const REVISION = {
  report_id: 'rep-1',
  run_id: 'run-1',
  text: 'In addition to the assignment above, fix these approved review findings (advisory review report rep-1; 1 of 1 findings):\n- F-001 (REV-07, low): The unit test checks only one input. Fix: Add a case for an empty text.',
  goal_text:
    'Make the parser keep the last token.\n\nIn addition to the assignment above, fix these approved review findings (advisory review report rep-1; 1 of 1 findings):\n- F-001 (REV-07, low): The unit test checks only one input. Fix: Add a case for an empty text.',
  finding_ids: ['F-001'],
  truncated: false,
  chars: 190,
};
/** R5's thirteen settings, in the server's order. */
const POLICY = {
  enabled: true,
  model_reviews: { available: true, reason: null, budget: 5, budget_used: 1, budget_remaining: 4 },
  policy: {
    REVIEW_COMMANDS_ENABLED: true,
    REVIEW_MODEL_CALL_BUDGET: 5,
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
  texts: { banner: 'ignored', always: [] },
};

/** The run's reports in the list: each entry's markup, in order. */
const listEntries = (html: string) => {
  const start = html.indexOf('<ul class="space-y-1">');
  if (start < 0) return [];
  return html.slice(start, html.indexOf('</ul>', start)).split('<li>').slice(1);
};
const commandButton = (html: string, name: string) => new RegExp(`<button([^>]*)data-command="${name}"([^>]*)>([^<]*)</button>`).exec(html);

// ---------------------------------------------------------------- the commands and the focus

describe('the panel’s Review, Security and Audit buttons: the run’s command list, with their reasons', () => {
  it('shows each coding_run.checks button, the unavailable ones disabled with the server’s reason under them, and none placed only on the task bar', () => {
    const html = panel({ commands: READY, list: listOf([]) });
    expect(html).toContain(`<h3 id="checks-panel-title" class="text-base font-semibold text-white">${PANEL_HEADING}</h3>`);
    const review = commandButton(html, 'review');
    expect(review?.[3]).toBe('Review');
    // The attribute, not the class's disabled: utilities.
    expect(`${review?.[1]}${review?.[2]}`).not.toContain('disabled=""');
    for (const [name, label, reason] of [['security', 'Security', MODEL_OFF], ['audit', 'Audit', NOT_EXECUTED]]) {
      const button = commandButton(html, name);
      expect(button?.[3]).toBe(label);
      expect(`${button?.[1]}${button?.[2]}`).toContain('disabled=""');
      expect(`${button?.[1]}${button?.[2]}`).toContain(`aria-describedby="checks-${name}-reason"`);
      expect(decode(html)).toContain(`<span id="checks-${name}-reason" class="text-sm text-surface-400">${reason}</span>`);
    }
    expect(count(html, 'data-command="')).toBe(3);
    // The listing also holds /triage, which the task bar's Checks group would show; this panel does not.
    expect(placedCommands(READY, 'task_bar.checks').map((item) => item.name)).toEqual(['review', 'security', 'audit', 'triage']);
    expect(html).not.toContain('data-command="triage"');
    expect(html).not.toContain('>Triage<');
  });

  it('lays out the three defaults, disabled, while the command list loads', () => {
    const html = panel({ list: listOf([]) });
    for (const [name, label] of [['review', 'Review'], ['security', 'Security'], ['audit', 'Audit']]) {
      const button = commandButton(html, name);
      expect(button?.[3]).toBe(label);
      expect(`${button?.[1]}${button?.[2]}`).toContain('disabled=""');
      expect(html).toContain(`<span id="checks-${name}-reason" class="text-sm text-surface-400">${LOADING_REASON}</span>`);
    }
  });

  it('labels the focus field, limits it to 4000 characters and links its hint', () => {
    const html = panel({ commands: READY, list: listOf([]), focus: 'the parser' });
    // HTML attribute names are case-insensitive (React writes maxLength).
    expect(html).toMatch(/<label class="[^"]*">Focus \(optional\)<textarea maxlength="4000"[^>]*aria-describedby="checks-focus-hint"[^>]*>the parser<\/textarea><\/label>/i);
    expect(FOCUS_LABEL).toBe('Focus (optional)');
    expect(html).toContain(`<p id="checks-focus-hint" class="text-sm text-surface-400">${FOCUS_HINT}</p>`);
  });

  it('runs a command with the focus and the run as its context: one POST (answered with a refusal, which a static router cannot leave)', async () => {
    const calls = server((method, path) =>
      method === 'POST' && path === '/agent/commands/invoke'
        ? json({ detail: MODEL_OFF, code: 'command_unavailable', reasons: [{ code: 'review_model_off', text: MODEL_OFF }] }, 409)
        : json({ run_id: 'run-1', reports: [], next_before: null }),
    );
    const tree = capture({ commands: READY, list: listOf([]), focus: '  the parser  ' });
    const buttons = elementsOf(tree, CommandButton);
    expect(buttons.map((element) => (element.props as { item: PlacedCommand }).item.name)).toEqual(['review', 'security', 'audit']);
    (buttons[0].props as { onRun: (name: string) => void }).onRun('review');
    // Then the panel reads R1's first page again.
    await vi.waitFor(() => expect(calls.some((call) => call.method === 'GET' && call.url === `${API}/agent/reports?run_id=run-1`)).toBe(true));
    await flush();
    const posts = calls.filter((call) => call.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe(`${API}/agent/commands/invoke`);
    expect(posts[0].body).toEqual({ command: 'review', prompt: 'the parser', context: { kind: 'run', id: 'run-1' } });
  });

  it('disables every Checks button while a command runs (B-6; a source pin, since a seed cannot set the runner’s busy state)', () => {
    const source = panelSource();
    expect(source).toContain("<CommandButton item={item} variant={item.available ? 'secondary' : 'outline'} disabled={runner.busy !== null}");
    // Each placed command is this one element, so the rule covers every button.
    expect(count(source, '<CommandButton ')).toBe(1);
  });

  it('shows the runner’s message as the task bar does: an error in an alert, a notice in a status', () => {
    const error = panel({ list: listOf([]), message: { kind: 'error', text: 'The check failed: the provider did not answer.' } });
    expect(error).toContain('<div role="alert" class="space-y-1 rounded-md border p-3 text-sm border-rose-800 bg-rose-950/30 text-rose-200"><p class="break-words">The check failed: the provider did not answer.</p></div>');
    const notice = panel({ list: listOf([]), message: { kind: 'notice', text: 'Opening the report.' } });
    expect(notice).toContain('<div role="status" class="space-y-1 rounded-md border p-3 text-sm border-surface-700 bg-surface-950 text-surface-100"><p class="break-words">Opening the report.</p></div>');
  });
});

// ---------------------------------------------------------------- the list and the selection

describe('the run’s reports: newest first, stale ones labelled, the selected one marked', () => {
  it('lists the reports in the server’s order with their kind, verdict text (a failed one’s failure text, never its status) and time, and Stale in amber on the stale one', () => {
    const html = panel({ list: listOf([...TWO, FAILED]) });
    const [newer, older, failed] = listEntries(html);
    expect(decode(newer)).toContain(`<span class="font-semibold text-white">Security</span><span class="min-w-0 break-words text-surface-200">${VERDICT_TEXTS.changes_recommended}</span>`);
    expect(newer).toContain(`<time dateTime="2026-12-31T11:00:00Z" class="text-surface-400">${formatWhen('2026-12-31T11:00:00Z')}</time>`);
    expect(newer).not.toContain(STALE_REPORT_LABEL);
    expect(older).toContain(`<span class="font-medium ${toneText.warning}">${STALE_REPORT_LABEL}</span>`);
    expect(STALE_REPORT_LABEL).toBe('Stale');
    // The newest is selected by default.
    expect(newer).toContain('aria-current="true"');
    expect(older).not.toContain('aria-current');
    // A failed report has no verdict: its entry shows the server's failure text, not the bare status.
    expect(decode(failed)).toContain(`<span class="font-semibold text-white">Audit</span><span class="min-w-0 break-words text-surface-200">${FAILURE_TEXTS.provider_timeout}</span>`);
    expect(failed).not.toContain('<span class="min-w-0 break-words text-surface-200">failed</span>');
  });

  it('shows the empty text only once the list answered empty', () => {
    expect(panel({ list: listOf([]) })).toContain(`<p class="text-surface-300">${EMPTY_TEXT}</p>`);
    // Before R1 answered, nothing claims the run has no checks.
    expect(panel({})).not.toContain(EMPTY_TEXT);
  });

  it('selects the person’s pick, else the report a command’s route opened, else the newest', () => {
    const marked = (html: string) => listEntries(html).map((entry) => entry.includes('aria-current="true"'));
    expect(marked(panel({ list: listOf(TWO) }))).toEqual([true, false]);
    expect(marked(panel({ list: listOf(TWO) }, { openReportId: 'rep-1' }))).toEqual([false, true]);
    expect(marked(panel({ list: listOf(TWO), picked: 'rep-2' }, { openReportId: 'rep-1' }))).toEqual([true, false]);
  });

  it('shows the selected report’s view only, and never a view of another run', () => {
    const list = listOf(TWO);
    expect(panel({ list, view: viewOf() }, { openReportId: 'rep-1' })).toContain('data-testid="report-view"');
    expect(panel({ list, view: viewOf() })).not.toContain('data-testid="report-view"');
    expect(panel({ list, view: viewOf({ run_id: 'run-9' }) }, { openReportId: 'rep-1' })).not.toContain('data-testid="report-view"');
  });
});

// ---------------------------------------------------------------- AC-5: polling (A-19's limits)

describe('S-9.1 AC-5: while a listed report is running the panel polls the list, every 5 s, at most 72 times', () => {
  it('keeps the limits and the delay rule: running and finishing count, completed and failed do not', () => {
    expect(CHECKS_POLL_MS).toBe(5000);
    expect(CHECKS_POLL_LIMIT).toBe(72);
    for (const status of ['running', 'finishing'] as const) {
      expect(checksPollDelay([{ status }], 0)).toBe(5000);
      expect(checksPollDelay([{ status: 'completed' }, { status }], 71)).toBe(5000);
      expect(checksPollDelay([{ status }], 72)).toBeNull();
      expect(checksPollGaveUp([{ status }], 71)).toBe(false);
      expect(checksPollGaveUp([{ status }], 72)).toBe(true);
    }
    for (const status of ['completed', 'failed', null] as const)
      for (const polls of [0, 71, 72]) {
        expect(checksPollDelay([{ status }], polls)).toBeNull();
        expect(checksPollGaveUp([{ status }], polls)).toBe(false);
      }
    expect(checksPollDelay([], 0)).toBeNull();
  });

  it('says “Still running” once the polls ran out with a report still running, and not before', () => {
    const running = listOf([summary('rep-3', RUNNING)]);
    expect(panel({ list: running, polls: 72 })).toContain(`<p role="status" class="${toneText.neutral}">${STILL_RUNNING_TEXT}</p>`);
    expect(STILL_RUNNING_TEXT).toBe('Still running. Reload to check again.');
    expect(panel({ list: running, polls: 71 })).not.toContain(STILL_RUNNING_TEXT);
    expect(panel({ list: listOf(TWO), polls: 72 })).not.toContain(STILL_RUNNING_TEXT);
    // A running report reads as its status in the list (it has no verdict yet).
    expect(listEntries(panel({ list: running }))[0]).toContain('<span class="min-w-0 break-words text-surface-200">running</span>');
  });

  it('reads R1 on mount and for each new report link (the pick and the poll count reset), and schedules each counted poll through checksPollDelay, one timeout at a time (source pins)', () => {
    const source = panelSource();
    expect(source).toContain('const delay = seeded.current || off !== null ? null : checksPollDelay(reports, polls);');
    expect(source).toContain('if (delay === null || polling.current) return;');
    expect(count(source, 'setTimeout(')).toBe(1);
    expect(count(source, 'checksPollDelay(')).toBe(2);
    // The poll timer: it waits checksPollDelay's delay, then reads R1 as a counted poll (readFirst(true)).
    expect(source).toContain(
      [
        '  useEffect(() => {',
        '    if (delay === null || polling.current) return;',
        '    const timer = setTimeout(() => {',
        '      polling.current = true;',
        '      void readFirst(true);',
        '    }, delay);',
        '    return () => clearTimeout(timer);',
        '  }, [delay, polls]);',
      ].join('\n'),
    );
    // On mount and for each new report link: the pick and the poll count start again, then R1's first page is read.
    expect(source).toContain(
      [
        '  useEffect(() => {',
        '    if (seeded.current) return;',
        '    setPicked(null);',
        '    setPolls(0);',
        '    void readFirst(false);',
        '  }, [run.id, openReportId]);',
      ].join('\n'),
    );
  });
});

// ---------------------------------------------------------------- AC-6: older pages (A-26 CR-14, D-R50 c)

describe('S-9.1 AC-6: while the list has next_before the panel offers “Show older checks”, which appends the next page', () => {
  it('merges a re-read first page: the older pages and their cursor stay once read, and a summary without an id is dropped', () => {
    const shown = listOf([summary('rep-3'), summary('rep-2')], '2026-12-31T09:00:00Z', true);
    const first = pageOf([summary('rep-4'), summary('rep-3'), { ...summary('x'), id: null }], '2026-12-31T10:30:00Z');
    expect(withFirstPage(shown, first)).toEqual({
      reports: [first.reports[0], first.reports[1], shown.reports[1]],
      nextBefore: '2026-12-31T09:00:00Z',
      older: true,
    });
    const fresh = withFirstPage({ reports: [], nextBefore: null, older: false }, first);
    expect(fresh.reports.map((report) => report.id)).toEqual(['rep-4', 'rep-3']);
    expect(fresh).toMatchObject({ nextBefore: '2026-12-31T10:30:00Z', older: false });
    expect(withFirstPage(listOf([summary('rep-1')], 'old-cursor'), pageOf([summary('rep-2')], null))).toMatchObject({ nextBefore: null, older: false });
  });

  it('appends an older page without repeats and marks the list as holding older pages', () => {
    const shown = listOf([summary('rep-3'), summary('rep-2')], '2026-12-31T09:00:00Z');
    const page = pageOf([summary('rep-2'), summary('rep-1'), { ...summary('y'), id: '' }], null);
    const merged = withOlderPage(shown, page);
    expect(merged.reports.map((report) => report.id)).toEqual(['rep-3', 'rep-2', 'rep-1']);
    expect(merged).toMatchObject({ nextBefore: null, older: true });
  });

  it('shows the button only while the list has a cursor', () => {
    expect(panel({ list: listOf(TWO, '2026-12-31T10:00:00.123456Z') })).toMatch(new RegExp(`<button[^>]*type="button"[^>]*>${OLDER_BUTTON}</button>`));
    expect(panel({ list: listOf(TWO) })).not.toContain(OLDER_BUTTON);
  });

  it('reads the next page with before= the cursor, once, when pressed', async () => {
    const calls = server(() => json({ run_id: 'run-1', reports: [summary('rep-0')], next_before: null }));
    const tree = capture({ list: listOf(TWO, '2026-12-31T10:00:00.123456Z') });
    const older = buttonLabelled(tree, OLDER_BUTTON);
    expect(older).toBeDefined();
    (older!.props as { onClick: () => void }).onClick();
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'GET', url: `${API}/agent/reports?run_id=run-1&before=2026-12-31T10%3A00%3A00.123456Z` });
  });
});

// ---------------------------------------------------------------- AC-4: the prefill (A-26 CR-3, B-4)

describe('S-9.1 AC-4: “Use approved findings in a revision” fetches the server’s text and passes { text, goal_text } to onPrefill', () => {
  const button = (html: string) => new RegExp(`<button([^>]*)>${PREFILL_BUTTON}</button>`).exec(html);

  it('offers the owner the button, enabled only when the server has the revision text, else disabled with its reason; the reviewer none', () => {
    const list = listOf([summary('rep-1')]);
    const enabled = button(panel({ list, view: viewOf() }));
    expect(enabled).not.toBeNull();
    expect(enabled?.[1]).not.toContain('disabled=""');
    const off = panel({ list, view: viewOf({ revision_text_available: false, revision_text_reason: NOT_REVISABLE }) });
    expect(button(off)?.[1]).toContain('disabled=""');
    expect(button(off)?.[1]).toContain('aria-describedby="checks-prefill-reason"');
    expect(off).toContain(`<span id="checks-prefill-reason" class="text-sm text-surface-400">${NOT_REVISABLE}</span>`);
    expect(panel({ list, view: viewOf() }, { owner: false })).not.toContain(PREFILL_BUTTON);
  });

  it('requestPrefill makes one R4 read and one onPrefill with exactly { text, goal_text }: filled on true, too long on false', async () => {
    for (const [answer, outcome] of [[true, 'filled'], [false, 'too_long']] as const) {
      const calls = server(() => json(REVISION));
      const onPrefill = vi.fn((_value: { text: string; goal_text: string }) => answer);
      await expect(requestPrefill('rep-1', onPrefill)).resolves.toBe(outcome);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ method: 'GET', url: `${API}/agent/reports/rep-1/revision-text` });
      expect(onPrefill).toHaveBeenCalledTimes(1);
      expect(onPrefill.mock.calls[0][0]).toStrictEqual({ text: REVISION.text, goal_text: REVISION.goal_text });
    }
  });

  it('requestPrefill calls no onPrefill for an answer without the two texts, and rejects with the server’s refusal', async () => {
    server(() => json({ ...REVISION, goal_text: undefined }));
    const onPrefill = vi.fn(() => true);
    await expect(requestPrefill('rep-1', onPrefill)).resolves.toBe('unreadable');
    expect(onPrefill).not.toHaveBeenCalled();
    server(() => json({ ...REVISION, text: 42 }));
    await expect(requestPrefill('rep-1', onPrefill)).resolves.toBe('unreadable');
    expect(onPrefill).not.toHaveBeenCalled();
    server(() => json({ detail: 'Approve at least one finding for fixing first.', code: 'no_approved_findings' }, 409));
    const refused = await requestPrefill('rep-1', onPrefill).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ApiError);
    expect((refused as ApiError).status).toBe(409);
    expect(onPrefill).not.toHaveBeenCalled();
  });

  it('shows PREFILL_TOO_LONG or the unreadable text beside the button, in an amber alert', () => {
    const list = listOf([summary('rep-1')]);
    expect(panel({ list, view: viewOf(), prefill: 'too_long' })).toContain(`<p role="alert" class="break-words ${toneText.warning}">${PREFILL_TOO_LONG}</p>`);
    expect(panel({ list, view: viewOf(), prefill: 'unreadable' })).toContain(`<p role="alert" class="break-words ${toneText.warning}">${PREFILL_UNREADABLE_TEXT}</p>`);
    expect(PREFILL_UNREADABLE_TEXT).toBe('The server sent no revision text, so nothing was added to the box.');
    expect(panel({ list, view: viewOf() })).not.toContain(PREFILL_TOO_LONG);
  });

  it('sends exactly one request when pressed (R4), passes the two texts to onPrefill, and posts nothing', async () => {
    const calls = server((method, path) => (method === 'GET' && path === '/agent/reports/rep-1/revision-text' ? json(REVISION) : json({ detail: 'unexpected' }, 500)));
    const onPrefill = vi.fn((_value: { text: string; goal_text: string }) => true);
    const tree = capture({ list: listOf([summary('rep-1')]), view: viewOf() }, { onPrefill });
    const prefill = buttonLabelled(tree, PREFILL_BUTTON);
    expect(prefill).toBeDefined();
    (prefill!.props as { onClick: () => void }).onClick();
    await vi.waitFor(() => expect(onPrefill).toHaveBeenCalledTimes(1));
    await flush();
    expect(onPrefill.mock.calls[0][0]).toStrictEqual({ text: REVISION.text, goal_text: REVISION.goal_text });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'GET', url: `${API}/agent/reports/rep-1/revision-text` });
  });

  it('hands an answer to the newest onPrefill, and to none once the panel is gone (B-4; source pins: a static render neither re-renders nor unmounts)', () => {
    const source = panelSource();
    // Every render keeps the newest onPrefill, so an answer reads the box as it is when the answer arrives.
    expect(source).toContain('\n  const prefillRef = useRef(onPrefill);\n  prefillRef.current = onPrefill;\n');
    // An answer that arrives after unmount calls no onPrefill, so it adds nothing to the box.
    expect(source).toContain('const outcome = await requestPrefill(id, value => (live.current ? prefillRef.current(value) : false));');
  });
});

// ---------------------------------------------------------------- decisions (AC-3) through the view

describe('S-9.1 AC-3: a decision from the view is sent for the report, then the report is read again', () => {
  it('posts the finding’s decision with the trimmed note, then reads the view', async () => {
    const calls = server((method, path) => {
      if (method === 'POST' && path === '/agent/reports/rep-1/decisions')
        return json({ report_id: 'rep-1', finding_id: 'F-001', decision: 'approved_for_fix', note: 'Fix it.', decided_by: 'owner-1', decided_at: '2026-12-31T10:06:00Z', seq: 1, replayed: false });
      if (method === 'GET' && path === '/agent/reports/rep-1') return json(VIEW);
      return json({ detail: 'unexpected' }, 500);
    });
    const tree = capture({ list: listOf([summary('rep-1')]), view: viewOf() });
    const [view] = elementsOf(tree, ReportView);
    expect((view.props as ReportViewProps).owner).toBe(true);
    (view.props as ReportViewProps).onDecide!('F-001', 'approved_for_fix', ' Fix it. ');
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    await flush();
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ method: 'POST', url: `${API}/agent/reports/rep-1/decisions` });
    expect(calls[0].raw).toBe('{"finding_id":"F-001","decision":"approved_for_fix","note":"Fix it."}');
    expect(calls[1]).toMatchObject({ method: 'GET', url: `${API}/agent/reports/rep-1` });
  });

  it('sends no note for a blank one', async () => {
    const calls = server((method) => (method === 'POST' ? json({ report_id: 'rep-1', finding_id: 'F-001', decision: 'dismissed' }) : json(VIEW)));
    const [view] = elementsOf(capture({ list: listOf([summary('rep-1')]), view: viewOf() }), ReportView);
    (view.props as ReportViewProps).onDecide!('F-001', 'dismissed', '   ');
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0].raw).toBe('{"finding_id":"F-001","decision":"dismissed"}');
  });
});

// ---------------------------------------------------------------- the blocks and the policy disclosure

describe('a refused list replaces the panel: the server’s text for 503 feature_disabled, the not-visible text for 404', () => {
  it('reads the refusals with panelBlock', () => {
    const off = 'Review commands are switched off on this server.';
    expect(panelBlock(new ApiError(503, off, { detail: off, code: 'feature_disabled', feature: 'reviews' }))).toBe(off);
    expect(panelBlock(new ApiError(404, 'Coding run not found.', { detail: 'Coding run not found.', code: 'not_found' }))).toBe(NOT_VISIBLE_TEXT);
    expect(NOT_VISIBLE_TEXT).toBe('Reports are not visible to you on this server.');
    expect(panelBlock(new ApiError(409, 'Conflict', { detail: 'Conflict', code: 'report_not_completed' }))).toBeNull();
    expect(panelBlock(new ApiError(503, 'Unavailable', { detail: 'Unavailable', code: 'paid_tier_required' }))).toBeNull();
    expect(panelBlock(new Error('The network is down.'))).toBeNull();
  });

  it('shows the heading and the text only: no button, list or view', () => {
    const html = panel({ off: 'Review commands are switched off on this server.', commands: READY, list: listOf(TWO), view: viewOf() }, { openReportId: 'rep-1' });
    expect(html).toBe(
      `<section data-testid="checks-panel" aria-labelledby="checks-panel-title" class="min-w-0 space-y-4 text-sm"><h3 id="checks-panel-title" class="text-base font-semibold text-white">${PANEL_HEADING}</h3><p role="status" class="max-w-prose rounded-lg border px-3 py-2 break-words ${toneBox.neutral}">Review commands are switched off on this server.</p></section>`,
    );
  });
});

describe('the policy disclosure lists every setting and its value, closed by default', () => {
  it('lists the thirteen settings in the server’s order, the empty value as (empty)', () => {
    const html = panel({ list: listOf([]), policy: normalizeReviewPolicy(POLICY) });
    expect(html).toMatch(new RegExp(`<details class="[^"]*"><summary class="[^"]*">.*${POLICY_SUMMARY}</summary>`));
    expect(html).not.toMatch(/<details[^>]* open/);
    const names = Object.keys(POLICY.policy);
    expect(names).toHaveLength(13);
    let at = -1;
    for (const name of names) {
      const value = POLICY.policy[name as keyof typeof POLICY.policy];
      const shown = value === '' ? '(empty)' : String(value);
      const next = html.indexOf(`>${name}</dt><dd class="min-w-0 break-words text-surface-100">${shown}</dd>`);
      expect({ name, after: next > at }).toEqual({ name, after: true });
      at = next;
    }
    // No policy read: no disclosure.
    expect(panel({ list: listOf([]) })).not.toContain(POLICY_SUMMARY);
  });
});

// ---------------------------------------------------------------- D-R116 item 3: the running line and focus

describe('D-R116 item 3 (review F2-1, F1-6): the running line under the Checks buttons, and focus back on the pressed one', () => {
  it('keeps a role="status" line under the buttons that is present and empty before a press, named by no button', () => {
    const html = panel({ commands: READY, list: listOf([]) });
    expect(html).toContain('</ul><p id="checks-running" role="status" class="sr-only"></p><div class="max-w-prose space-y-1">');
    expect(count(html, 'id="checks-running"')).toBe(1);
    expect(html).not.toMatch(/aria-describedby="[^"]*checks-running/);
    // The unavailable buttons still name only their reason.
    expect(commandButton(html, 'security')?.[0]).toContain('aria-describedby="checks-security-reason"');
    expect(commandButton(html, 'review')?.[0]).not.toContain('aria-describedby');
  });

  it('fills the line with A-18’s running text while a review command runs, and every button names it (source pins: a seed cannot set the runner’s busy state)', () => {
    const source = panelSource();
    expect(source).toContain("import { checkRunningLine, useCommandRunner, type RunMessage } from '../commands/useCommandRunner';");
    expect(source).toContain('  const runningLine = checkRunningLine(runner.busy);');
    expect(source).toContain(
      "describedBy={reasonId(item.name)} runningId={runningLine !== null ? RUNNING_ID : undefined} onRun={name => void runCheck(name)} />",
    );
    expect(source).toContain(
      "      <p id={RUNNING_ID} role=\"status\" className={runningLine !== null ? `max-w-prose break-words ${toneText.neutral}` : 'sr-only'}>{runningLine}</p>",
    );
    expect(source).toContain("const RUNNING_ID = 'checks-running';");
    // Right under the buttons, before the focus field.
    expect(source.indexOf('<p id={RUNNING_ID}')).toBeGreaterThan(source.indexOf('</ul>'));
    expect(source.indexOf('<p id={RUNNING_ID}')).toBeLessThan(source.indexOf('{FOCUS_LABEL}'));
  });

  it('gives focus back only while it fell to the page, and finds the pressed button by its data-command', () => {
    const body = { id: 'body' };
    const field = { id: 'focus-field' };
    expect(focusFellToPage({ activeElement: body, body } as unknown as Document)).toBe(true);
    expect(focusFellToPage({ activeElement: null, body } as unknown as Document)).toBe(true);
    expect(focusFellToPage({ activeElement: field, body } as unknown as Document)).toBe(false);
    const buttons = ['review', 'security', 'audit'].map((name) => ({ name, getAttribute: (key: string) => (key === 'data-command' ? name : null) }));
    const selectors: string[] = [];
    const root = {
      querySelectorAll: (selector: string) => {
        selectors.push(selector);
        return buttons;
      },
    } as unknown as ParentNode;
    expect(commandButtonIn(root, 'security')).toBe(buttons[1]);
    expect(commandButtonIn(root, 'triage')).toBeNull();
    // The name is compared, never put into a selector.
    expect(selectors).toEqual(['button[data-command]', 'button[data-command]']);
    expect(commandButtonIn(null, 'review')).toBeNull();
  });

  it('remembers the pressed button and focuses it once the runner is free again, while the panel is mounted (source pins)', () => {
    const source = panelSource();
    expect(source).toContain(
      [
        '  const panelRef = useRef<HTMLElement>(null);',
        '  const pressed = useRef<string | null>(null);',
        '  useEffect(() => {',
        '    if (runner.busy !== null || pressed.current === null) return;',
        '    const name = pressed.current;',
        '    pressed.current = null;',
        "    if (typeof document !== 'undefined' && focusFellToPage(document)) commandButtonIn(panelRef.current, name)?.focus();",
        '  }, [runner.busy]);',
      ].join('\n'),
    );
    expect(source).toContain('  const runCheck = async (name: string) => {\n    pressed.current = name;\n    await runner.run(name, focus, { kind: \'run\', id: run.id });');
    expect(source).toContain('<section ref={panelRef} data-testid="checks-panel"');
    expect(count(source, 'pressed.current = ')).toBe(2);
  });
});

// ---------------------------------------------------------------- D-R116 item 7: focus back after a decision

describe('D-R116 item 7 (review F2-5): after a decision’s re-read, or its failure, focus goes back to the pressed button', () => {
  it('passes the pressed button’s id from the view to the decision, and focuses it once no decision runs, if it is in the page (source pins)', () => {
    const source = panelSource();
    expect(source).toContain('onDecide={(findingId, decision, note, control) => void decide(view, findingId, decision, note, control)} />');
    expect(source).toContain(
      '  const decide = async (target: ReportViewData, findingId: string, decision: DecisionValue, note: string, control?: string) => {\n    const id = target.id;\n    if (!id) return;\n    decidedControl.current = control ?? null;\n    setDeciding({ reportId: id, findingId });',
    );
    expect(source).toContain(
      [
        '  const decidedControl = useRef<string | null>(null);',
        '  useEffect(() => {',
        '    if (deciding !== null || decidedControl.current === null) return;',
        '    const control = decidedControl.current;',
        '    decidedControl.current = null;',
        "    if (typeof document !== 'undefined' && focusFellToPage(document)) document.getElementById(control)?.focus();",
        '  }, [deciding]);',
      ].join('\n'),
    );
    // A refused decision clears `deciding` at once, and so does the re-read's finally: both give focus back
    // (each only while `deciding` still names that decision, D-R117 FR-F2).
    expect(source).toContain('        setDecisionError({ reportId: id, findingId, text: errorText(error) });\n        setDeciding(current => afterDecision(current, { reportId: id, findingId }));');
  });

  it('still sends the decision and reads the view again when the view hands over the pressed button’s id', async () => {
    const calls = server((method, path) => {
      if (method === 'POST' && path === '/agent/reports/rep-1/decisions') return json({ report_id: 'rep-1', finding_id: 'F-001', decision: 'dismissed' });
      if (method === 'GET' && path === '/agent/reports/rep-1') return json(VIEW);
      return json({ detail: 'unexpected' }, 500);
    });
    const [view] = elementsOf(capture({ list: listOf([summary('rep-1')]), view: viewOf() }), ReportView);
    (view.props as ReportViewProps).onDecide!('F-001', 'dismissed', '', 'report-finding-0-0-dismiss');
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    await flush();
    expect(calls.map((call) => `${call.method} ${call.url.slice(API.length)}`)).toEqual(['POST /agent/reports/rep-1/decisions', 'GET /agent/reports/rep-1']);
    // The id is the browser's own: it is never sent.
    expect(calls[0].raw).toBe('{"finding_id":"F-001","decision":"dismissed"}');
  });
});

// ---------------------------------------------------------------- D-R116 item 8: the decisions-final hint

describe('D-R116 item 8 (review F2-2): the panel tells the view whether decisions are final, from R5 only', () => {
  const policyWith = (value: unknown) => normalizeReviewPolicy({ ...POLICY, policy: { ...POLICY.policy, REVIEW_DECISION_CHANGES: value } });

  it('calls decisions final when R5 was read and REVIEW_DECISION_CHANGES is anything but owner_may_change', () => {
    expect(decisionsAreFinal(null)).toBe(false);
    expect(decisionsAreFinal(normalizeReviewPolicy(POLICY))).toBe(true);
    expect(decisionsAreFinal(policyWith('owner_may_change'))).toBe(false);
    for (const value of ['final', 'later', '', 0, true]) expect({ value, final: decisionsAreFinal(policyWith(value)) }).toEqual({ value, final: true });
    // A policy without the setting (an older server) counts as final too: only owner_may_change says otherwise.
    expect(decisionsAreFinal(normalizeReviewPolicy({ ...POLICY, policy: {} }))).toBe(true);
  });

  it('shows the hint under final, none under owner_may_change or without R5, and passes the rule to the view', () => {
    const list = listOf([summary('rep-1')]);
    const shown = (policy: ChecksSeed['policy']) => panel({ list, view: viewOf(), policy });
    expect(count(shown(normalizeReviewPolicy(POLICY)), DECISIONS_FINAL_HINT)).toBe(1);
    expect(shown(policyWith('owner_may_change'))).not.toContain(DECISIONS_FINAL_HINT);
    expect(shown(null)).not.toContain(DECISIONS_FINAL_HINT);
    // The reviewer is offered no decision, so no hint either.
    expect(panel({ list, view: viewOf(), policy: normalizeReviewPolicy(POLICY) }, { owner: false })).not.toContain(DECISIONS_FINAL_HINT);
    expect(panelSource()).toContain('<ReportView key={view.id ?? \'\'} view={view} owner={owner} decisionsFinal={decisionsAreFinal(policy)}');
  });
});

// ---------------------------------------------------------------- D-R116 item 12: D-R107's race guards

describe('D-R116 item 12 (review F3-1): D-R107’s race guards, pinned on the final code (a static render reaches no late answer)', () => {
  const source = panelSource();
  /** The source from `start` to the first `end` after it, both included. */
  const between = (start: string, end: string) => {
    const from = source.indexOf(start);
    expect(from, start).toBeGreaterThanOrEqual(0);
    const to = source.indexOf(end, from);
    expect(to, end).toBeGreaterThan(from);
    return source.slice(from, to + end.length);
  };

  it('keeps the prefill button disabled while its own R4 read runs, so a double press cannot add the findings twice', () => {
    expect(source).toContain('<Button type="button" size="sm" variant="outline" disabled={!view.revision_text_available || prefillBusy}');
    const prefill = between('  const prefill = async (target: ReportViewData) => {', '\n  };');
    expect(prefill).toContain('    setPrefillBusy(true);');
    expect(prefill).toContain('    } finally {\n      if (live.current) setPrefillBusy(false);\n    }');
  });

  it('applies a decision’s re-read only while that report is still the selected one, on its answer and on its failure', () => {
    expect(source).toContain('  const selectedRef = useRef(selectedId);\n  selectedRef.current = selectedId;\n');
    const decide = between('  const decide = async (', '\n  };');
    // Inside the re-read's inner try (D-R117 FR-F1 moved the read there).
    expect(decide).toContain('        if (live.current && request === viewSeq.current && selectedRef.current === id && next.id === id && next.run_id === run.id) {\n          setShown(next);\n          setViewError(null);\n        }');
    expect(decide).toContain('        if (live.current && request === viewSeq.current && selectedRef.current === id) setViewError({ id, text: errorText(error) });');
    expect(count(decide, 'selectedRef.current === id')).toBe(2);
  });

  it('numbers every R1 read and drops an answer or a failure that a newer read overtook', () => {
    const readFirst = between('  const readFirst = async (counted: boolean) => {', '\n  };');
    expect(readFirst).toContain('    const request = ++reads.current;\n    try {\n      const first = await reportsApi.list(run.id);\n      if (!live.current || request !== reads.current) return;');
    expect(readFirst).toContain('      if (counted || !live.current || request !== reads.current) return;');
    expect(count(source, 'request !== reads.current')).toBe(2);
  });

  it('drops a view answer after its selection changed or the panel unmounted, and never shows another run’s report (setForeign)', () => {
    const effect = between("  // The selected report's view:", '  }, [run.id, selectedId, viewReads]);');
    expect(effect).toContain('    let current = true;');
    expect(effect).toContain('        if (!current || request !== viewSeq.current) return;');
    expect(effect).toContain(
      '        if (next.id !== id || next.run_id !== run.id) {\n          setForeign(id);\n          setPicked(previous => (previous === id ? null : previous));\n          return;\n        }\n        setShown(next);',
    );
    expect(effect).toContain('        if (current && request === viewSeq.current) setViewError({ id, text: errorText(error) });');
    // The cleanup: a selection change or an unmount turns the read's answer away.
    expect(effect).toContain('    return () => {\n      current = false;\n    };\n');
    // A linked report of another run is never shown, and the shown view must be the selected report of this run.
    expect(source).toContain('  const linked = openReportId && openReportId !== foreign ? openReportId : null;');
    expect(source).toContain('  const view = shown && shown.id === selectedId && shown.run_id === run.id ? shown : null;');
  });
});

// ---------------------------------------------------------------- D-R116 item 11: the list names the double

describe('D-R116 item 11 (review F2-6): a list entry the offline review double answered says so after its kind', () => {
  it('adds the view’s model-line suffix after the kind of a double’s report only, in its own span', () => {
    const double = summary('rep-9', { model: { provider: 'gemini', model: 'fixture-model', profile_id: 'gemini', double: true } });
    const [doubled, provider] = listEntries(panel({ list: listOf([double, summary('rep-1')]) }));
    expect(DOUBLE_SUFFIX).toBe(' (offline test double)');
    // The kind keeps its own span (the browser check reads it as the entry's kind), then the suffix, then the verdict.
    expect(decode(doubled)).toContain(
      `<span class="font-semibold text-white">Review</span><span class="text-surface-300">${DOUBLE_SUFFIX}</span><span class="min-w-0 break-words text-surface-200">${VERDICT_TEXTS.minor_findings}</span>`,
    );
    expect(provider).not.toContain('offline test double');
    expect(decode(provider)).toContain(`<span class="font-semibold text-white">Review</span><span class="min-w-0 break-words text-surface-200">${VERDICT_TEXTS.minor_findings}</span>`);
    // The same suffix as the view's model line.
    expect(reportModelLine(viewOf({ model: { provider: 'gemini', model: 'fixture-model', origin: 'offline_test_double', double: 'offline-review-double' } }))).toBe(
      `gemini · fixture-model${DOUBLE_SUFFIX}`,
    );
  });
});

// ---------------------------------------------------------------- D-R116 item 4: one decision, the newest view

describe('D-R116 item 4 (review F1-5): one decision at a time, and only the newest read of the view is applied', () => {
  it('passes the view the finding being decided (ReportView then disables every decision button) and clears it in the decision’s finally', () => {
    const source = panelSource();
    // D-R117 FR-F2: to whichever view is shown, and cleared only while it still names this decision.
    expect(source).toContain('          deciding={deciding ? deciding.findingId : null}\n');
    expect(source).toContain('    } finally {\n      if (live.current) setDeciding(current => afterDecision(current, { reportId: id, findingId }));\n    }\n  };');
  });

  it('numbers every R2 read of the view, the selection effect’s and a decision’s re-read, and applies only the newest (source pins)', () => {
    const source = panelSource();
    expect(source).toContain('  const viewSeq = useRef(0);');
    expect(count(source, 'const request = ++viewSeq.current;')).toBe(2);
    // The selection effect: its answer and its failure.
    const effect = source.slice(source.indexOf("  // The selected report's view:"), source.indexOf('  }, [run.id, selectedId, viewReads]);'));
    expect(effect.startsWith("  // The selected report's view:")).toBe(true);
    expect(effect).toContain('    const request = ++viewSeq.current;\n    reportsApi.get(id).then(');
    expect(effect).toContain('        if (!current || request !== viewSeq.current) return;');
    expect(effect).toContain('        if (current && request === viewSeq.current) setViewError({ id, text: errorText(error) });');
    // A decision's re-read: numbered before the read, and checked on its answer and on its failure.
    const decide = source.slice(source.indexOf('  const decide = async ('), source.indexOf('  /** The prefill:'));
    expect(decide.indexOf('const request = ++viewSeq.current;')).toBeLessThan(decide.indexOf('const next = await reportsApi.get(id);'));
    expect(decide).toContain('if (live.current && request === viewSeq.current && selectedRef.current === id && next.id === id && next.run_id === run.id) {');
    expect(decide).toContain('if (live.current && request === viewSeq.current && selectedRef.current === id) setViewError({ id, text: errorText(error) });');
    expect(count(source, 'request === viewSeq.current')).toBe(3);
    expect(count(source, 'request !== viewSeq.current')).toBe(1);
  });
});

// ---------------------------------------------------------------- D-R116 item 5: the selected entry retries

describe('D-R116 item 5 (review F1-3): pressing the selected report’s list entry reads its view again', () => {
  it('re-reads the view for the selected entry and selects any other one (source pins: a static render runs no effect)', () => {
    const source = panelSource();
    expect(source).toContain('          const selected = report.id === selectedId;');
    expect(source).toContain(
      "<button type=\"button\" aria-current={selected ? 'true' : undefined} onClick={() => (selected ? setViewReads(value => value + 1) : setPicked(report.id))}",
    );
    // viewReads is a dependency of the view effect, so the press reads R2 again; B-6's rule stays: a
    // failed read shows its error where the view goes, and the list stays.
    expect(source).toContain('  }, [run.id, selectedId, viewReads]);');
    expect(source).toContain('    {viewFailed !== null\n      ? <p role="alert" className={`break-words ${toneText.warning}`}>{viewFailed}</p>');
  });

  it('still marks only the selected entry, whose button stays enabled so a failed read can be retried from it', () => {
    const entries = listEntries(panel({ list: listOf(TWO) }, { openReportId: 'rep-1' }));
    expect(entries.map((entry) => entry.includes('aria-current="true"'))).toEqual([false, true]);
    for (const entry of entries) expect(entry).not.toContain('disabled=""');
  });
});

// ---------------------------------------------------------------- D-R116 item 6: every list read compares

describe('D-R116 item 6 (review F1-4): every successful list read compares the selected report’s status with its view', () => {
  it('reads the view again whenever a read of R1, counted or not, lists the selected report with another status (source pins)', () => {
    const source = panelSource();
    const readFirst = source.slice(source.indexOf('  const readFirst = async (counted: boolean) => {'), source.indexOf('  // On mount and for each new report link'));
    expect(readFirst.startsWith('  const readFirst = async (counted: boolean) => {')).toBe(true);
    expect(readFirst).toContain(
      [
        '      setList(previous => withFirstPage(previous ?? EMPTY_LIST, first));',
        '      // Every read, a poll\'s or not (D-R116 item 6, review F1-4): a list that shows the selected report',
        '      // with another status than its view reads the view again.',
        '      const current = shownRef.current;',
        '      const listed = first.reports.find(report => report.id === selectedRef.current);',
        '      if (current && listed && listed.id === current.id && listed.status !== current.status) setViewReads(value => value + 1);',
        '    } catch (error) {',
      ].join('\n'),
    );
    // `counted` now decides only what a failure shows and whether the read counts as a poll.
    expect(count(readFirst, 'if (counted) {')).toBe(1);
    expect(readFirst).toContain('    } finally {\n      if (counted) {\n        polling.current = false;');
    expect(readFirst).toContain('      if (counted || !live.current || request !== reads.current) return;');
    // A command's answer reads R1 uncounted, so it is one of the reads that compare.
    expect(source).toContain("    await runner.run(name, focus, { kind: 'run', id: run.id });\n    if (!live.current) return;\n    setRefresh(value => value + 1);\n    void readFirst(false);");
  });
});

// ---------------------------------------------------------------- D-R117 FR-F1: the re-read's view number

describe('D-R117 FR-F1 (the fix round’s must-fix): a decision’s re-read takes a view number only while its report is still the selected one', () => {
  /** decide() as text: a static render cannot change the selection while R3 is in flight. */
  const decideSource = () => {
    const source = panelSource();
    const from = source.indexOf('  const decide = async (');
    const to = source.indexOf('  /** The prefill:');
    expect(from).toBeGreaterThanOrEqual(0);
    expect(to).toBeGreaterThan(from);
    return source.slice(from, to);
  };
  const GUARD = 'if (!live.current || selectedRef.current !== id) return;';

  it('returns before it takes the number, inside the try whose finally clears the in-flight state (source pins)', () => {
    const decide = decideSource();
    expect(count(decide, GUARD)).toBe(1);
    expect(count(decide, 'const request = ++viewSeq.current;')).toBe(1);
    // In this order, one line after the other: the re-read's try, the check, the number, then the read.
    expect(decide).toContain(
      [
        '    try {',
        `      ${GUARD}`,
        '      const request = ++viewSeq.current;',
        '      try {',
        '        const next = await reportsApi.get(id);',
      ].join('\n'),
    );
    // After R3's answer; and the try it sits in ends in the finally that clears the in-flight state.
    expect(decide.indexOf('await reportsApi.decide(')).toBeLessThan(decide.indexOf(GUARD));
    expect(decide.indexOf('    } finally {\n      if (live.current) setDeciding(')).toBeGreaterThan(decide.indexOf('const next = await reportsApi.get(id);'));
    expect(count(decide, '} finally {')).toBe(1);
  });

  it('still reads the view again after a decision on the selected report', async () => {
    const calls = server((method, path) => {
      if (method === 'POST' && path === '/agent/reports/rep-1/decisions') return json({ report_id: 'rep-1', finding_id: 'F-001', decision: 'dismissed' });
      if (method === 'GET' && path === '/agent/reports/rep-1') return json(VIEW);
      return json({ detail: 'unexpected' }, 500);
    });
    const [view] = elementsOf(capture({ list: listOf(TWO), view: viewOf() }, { openReportId: 'rep-1' }), ReportView);
    (view.props as ReportViewProps).onDecide!('F-001', 'dismissed', '');
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    await flush();
    expect(calls.map((call) => `${call.method} ${call.url.slice(API.length)}`)).toEqual(['POST /agent/reports/rep-1/decisions', 'GET /agent/reports/rep-1']);
  });
});

// ---------------------------------------------------------------- D-R117 FR-F2: one decision across the panel

describe('D-R117 FR-F2: one decision at a time across the panel, whichever report is shown', () => {
  /** The shown report rep-2 (the newest, so selected by default), with two findings the owner may decide. */
  const SECOND = { ...VIEW.findings[0], id: 'F-002', title: 'The parser drops the last token', severity: 'medium' };
  const rep2 = () => viewOf({ id: 'rep-2', kind: 'security', agent_identity: 'agent:security@report:rep-2', findings: [VIEW.findings[0], SECOND] });
  /** Each decision button of the markup with its attributes, in order. */
  const decisionButtons = (html: string) =>
    [APPROVE_BUTTON, DISMISS_BUTTON].flatMap((label) =>
      [...html.matchAll(new RegExp(`<button([^>]*)>${label}</button>`, 'g'))].map((match) => ({ label, attributes: match[1] })),
    );

  it('clears the in-flight decision only while it still names the decision that ended (afterDecision)', () => {
    const ended = { reportId: 'rep-1', findingId: 'F-001' };
    expect(afterDecision({ reportId: 'rep-1', findingId: 'F-001' }, ended)).toBeNull();
    // Another report's decision, or another finding's of the same report, stays in flight.
    const other = { reportId: 'rep-2', findingId: 'F-001' };
    expect(afterDecision(other, ended)).toBe(other);
    const sibling = { reportId: 'rep-1', findingId: 'F-002' };
    expect(afterDecision(sibling, ended)).toBe(sibling);
    expect(afterDecision(null, ended)).toBeNull();
  });

  it('disables both buttons of every finding in the shown view while a decision on another report is in flight', () => {
    const list = listOf(TWO);
    const busy = panel({ list, view: rep2(), deciding: { reportId: 'rep-1', findingId: 'F-001' } });
    expect(listEntries(busy).map((entry) => entry.includes('aria-current="true"'))).toEqual([true, false]);
    const buttons = decisionButtons(busy);
    expect(buttons).toHaveLength(4);
    for (const button of buttons) expect({ button: button.label, disabled: button.attributes.includes('disabled=""') }).toEqual({ button: button.label, disabled: true });
    // The decided report's own view too, and with no decision in flight none is disabled.
    const own = decisionButtons(panel({ list, view: viewOf(), deciding: { reportId: 'rep-1', findingId: 'F-001' } }, { openReportId: 'rep-1' }));
    expect(own).toHaveLength(2);
    for (const button of own) expect(button.attributes).toContain('disabled=""');
    const idle = decisionButtons(panel({ list, view: rep2() }));
    expect(idle).toHaveLength(4);
    for (const button of idle) expect(button.attributes).not.toContain('disabled=""');
  });

  it('passes the in-flight state to the shown view, and every place a decision ends clears it only while it still names that decision (source pins)', () => {
    const source = panelSource();
    expect(source).toContain('          deciding={deciding ? deciding.findingId : null}\n');
    expect(source).not.toContain('deciding.reportId === view.id');
    const decide = source.slice(source.indexOf('  const decide = async ('), source.indexOf('  /** The prefill:'));
    expect(count(decide, 'setDeciding(current => afterDecision(current, { reportId: id, findingId }));')).toBe(2);
    expect(decide).toContain('    } finally {\n      if (live.current) setDeciding(current => afterDecision(current, { reportId: id, findingId }));\n    }\n  };');
    expect(count(source, 'setDeciding(null)')).toBe(0);
    // Unchanged: the refusal text is keyed by the decided report and finding, and the focus return
    // remembers each decision's pressed button (D-R116 item 7).
    expect(source).toContain(
      'decisionError={decisionError && decisionError.reportId === view.id ? { findingId: decisionError.findingId, text: decisionError.text } : null}',
    );
    expect(decide).toContain('    decidedControl.current = control ?? null;\n    setDeciding({ reportId: id, findingId });');
  });
});
