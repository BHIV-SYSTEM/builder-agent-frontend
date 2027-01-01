// WS1 Stage 1 UI (F1): honesty checks, completion chips, the task done gate, the Studio base rules,
// the intake placeholders field and the Settings data-use card. Static renders and stubbed fetch
// against typed fixtures of the Stage 1 contract's API shapes (the backend is built separately).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { ApiError, setApiBaseUrl } from './services/api';
import { agentRuntimeApi } from './services/agentRuntime';
import { ROLE_CONFLICT_NEGATIONS, ROLE_CONFLICT_PHRASES, roleConflictLines } from './services/agents';
import { codingApi } from './services/coding';
import { READINESS_TEXT, readinessText } from './services/niyantran';
import { tasksApi } from './services/tasks';
import { CompletionChip } from './components/coding/CompletionChip';
import {
  APPROVE_LABEL, APPROVE_REASON_ID, ApprovePlanButton, ApproveReason, flagInputId, HonestyChecks,
} from './components/coding/HonestyChecks';
import {
  acceptBlocker, acceptNote, allFlagsTicked, APPROVE_BLOCKS_REASON, APPROVE_FLAGS_REASON, approveBlocker, blocksOf, COMPLETION_TEXT, completionChip,
  completionReasons, dataUseText, flagCodes, flagsToAcknowledge, honestyFromError, honestyLabel, NOT_READY_NOTE,
  showsNotReadyNote, testCountsText,
} from './components/coding/honesty';
import { reviewHint } from './pages/CodingPage';
import { IntakeForm, parseAllowedPlaceholders } from './components/coding/IntakeForm';
import { buildAssignment, PLACEHOLDERS_HINT, relativePathProblem, type IntakeDraft } from './components/coding/intake';
import { IntegrityFlags } from './components/coding/RunActivity';
import { CodingPlanPanel, CodingTestsPanel } from './components/editor/CodingEvidence';
import { TaskRow } from './components/dashboard/TaskRow';
import { DoneGroundChip, DoneGroundRecord } from './components/tasks/DoneGroundChip';
import {
  cannotMarkDoneText, DONE_CHIP_TEXT, DONE_GROUND_LABELS, doneChip, doneReasonProblem, markDoneBlocker, notVerifiedCount,
  offeredGrounds, soleGround, storiesText, verifiedRunText, withheldGrounds,
} from './components/tasks/doneGround';
import { MarkDoneDialog } from './components/tasks/MarkDoneDialog';
import {
  attestedText, DATA_USE_NOTICE, ModelDataUseView, NO_CONSENT_TEXT, NO_CONSENT_WHOLE_RUN_TEXT, NOT_ATTESTED_TEXT,
  NOT_ATTESTED_WHOLE_RUN_TEXT, SYNTHETIC_DATA_TEXT, SYNTHETIC_MARK_TEXT, SYNTHETIC_MARK_WHOLE_RUN_TEXT,
} from './components/settings/ModelDataUseCard';
import { BuilderBaseRules, TestEvidencePanel, VersionEditor } from './pages/BuilderStudioPage';
import { SettingsPage } from './pages/SettingsPage';
import { TaskWorkspace } from './pages/TaskDetailPage';
import { doneCountNote, TaskList } from './pages/TasksPage';
import type { BaseLayer, DataUseView } from './types/agentRuntime';
import type { AgentVersion } from './types/agents';
import type { CodingCapabilities, CodingCompletion, CodingHonesty, CodingRun } from './types/coding';
import type { BuilderTask, DoneOptions } from './types/tasks';

const mockUseAuth = vi.fn();
const mockUseHealth = vi.fn();
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockUseAuth() }));
vi.mock('./hooks/useHealth', () => ({ useHealth: () => mockUseHealth() }));

const BUILDER = { id: 'builder-0001', email: 'builder@example.com', role: 'builder', full_name: 'Fixture Builder' };
beforeEach(() => {
  mockUseAuth.mockReturnValue({ user: BUILDER, logout: vi.fn() });
  mockUseHealth.mockReturnValue({ health: null, loading: true, error: null, refetch: vi.fn() });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setApiBaseUrl('');
});

const text = (html: string) => html.replace(/<[^>]+>/g, '');
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const stubFetch = (...bodies: unknown[]) => {
  const fetcher = vi.fn();
  for (const body of bodies) fetcher.mockResolvedValueOnce(json(body));
  vi.stubGlobal('fetch', fetcher);
  setApiBaseUrl('http://honesty.test/api/v1');
  return fetcher;
};
const requestOf = (fetcher: ReturnType<typeof vi.fn>, index: number) => {
  const [url, options] = fetcher.mock.calls[index];
  return { url: String(url), method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : undefined };
};

// ---------------------------------------------------------------- fixtures (contract 2.8, 2.11, 2.13, 2.19)

const HONESTY: CodingHonesty = {
  schema_version: 'coding-honesty/0.1',
  detector_policy: 'block_placeholders',
  method: 'static_text_heuristics+claims_linter',
  block: [{ code: 'placeholder_added', paths: ['calculator.py'], marker: 'TODO', detail: 'TODO comment on an added line' }],
  flag: [
    { code: 'stub_words_added', paths: ['calculator.py'], marker: 'mock', detail: 'Stub word on an added non-test line' },
    { code: 'dependency_or_network_added', paths: ['calculator.js'], marker: 'fetch(', detail: 'Network call on an added line' },
    { code: 'stub_words_added', paths: ['calculator.ts'], marker: 'dummy', detail: null },
  ],
  not_checked: [{ code: 'test_count_decreased', reason: 'no collect command in the manifest' }],
  allowed_placeholders_applied: [{ path: 'calculator.js', marker: 'TODO' }],
  computed_at: '2026-12-10T09:00:00Z',
};
const FLAGS_ONLY: CodingHonesty = { ...HONESTY, block: [] };
const CLEAN: CodingHonesty = { ...HONESTY, block: [], flag: [], not_checked: [], allowed_placeholders_applied: [] };

const completion = (overrides: Partial<CodingCompletion>): CodingCompletion => ({
  schema_version: 'coding-completion/0.1',
  status: 'verified',
  origin: 'actual_container_execution',
  expected_commands: ['python.test', 'javascript.test', 'typescript.test'],
  evidence_ids: ['evidence:run-1:python.test'],
  reasons: [],
  test_counts: { 'python.test': { format: 'unittest', total: 1, passed: 1, failed: 0, skipped: 0 } },
  repository_verification_ready: true,
  computed_at: '2026-12-10T09:05:00Z',
  ...overrides,
});

const run = (details: Partial<CodingRun['details']> = {}, status: CodingRun['status'] = 'awaiting_approval') => ({
  id: 'run-1', revision: 4, owner_id: BUILDER.id, reviewer_id: 'reviewer-0002', status,
  created_at: '2026-12-10T09:00:00Z', updated_at: '2026-12-10T09:01:00Z',
  details: {
    assignment: { model_attempt_budget: 2, repository_id: 'arithmetic', write_paths: ['calculator.py'] },
    agent: { id: 'builder-dev', version: '1', supervisor: 'owner', registry_status: 'not_registry_approved' },
    model: { provider: 'gemini', model: 'fixture', version: 'declared' },
    snapshot: { commit: 'abc', sha256: 'f'.repeat(64), files: {} },
    plan: { summary: 'Correct add().', steps: ['Edit calculator.py'], risks: [], changes: [{ path: 'calculator.py', content: 'x', action: 'update' }] },
    plan_sha256: 'a'.repeat(64),
    model_attempts: 1, commands: [], events: [],
    independent_validation: { authority: 'PARIKSHAK', status: 'pending' },
    canonical_evidence: { authority: 'BUCKET', status: 'not_submitted' }, pmc_closure: 'not_performed',
    ...details,
  },
}) as unknown as CodingRun;

const doneOptions = (overrides: Partial<DoneOptions> = {}): DoneOptions => ({
  task_id: 'task-1', task_revision: 7, status: 'in_progress', plan_approved: true, has_coding_runs: true,
  repository_id: 'arithmetic', repository_verification_ready: false,
  accepted_verified_run: null, can_mark_done: true, cannot_mark_done_reasons: [],
  grounds: [
    { ground: 'verified_run', label: 'Done (verified run)', available: false, reason_required: false, unavailable_reason: 'No accepted run of the current plan is verified.' },
    { ground: 'done_without_coding', label: 'Done without coding (reason)', available: false, reason_required: true, unavailable_reason: 'This task has coding runs.' },
    { ground: 'done_not_verified', label: 'Done — not verified by Builder (reason)', available: true, reason_required: true, unavailable_reason: null },
  ],
  current: null,
  ...overrides,
});

const task = (overrides: Partial<BuilderTask> = {}): BuilderTask => ({
  id: 'task-1', title: 'Correct the arithmetic addition', description: 'Synthetic fixture task.', owner: 'Fixture', module_ids: ['m'],
  due_date: null, creator_id: BUILDER.id, assignee_id: null, mentor_id: null, status: 'done', archived: false, revision: 7,
  plan: null, review_status: 'approved', active_generation_id: null, created_at: '2026-12-10T08:00:00Z', updated_at: '2026-12-10T09:00:00Z',
  ...overrides,
});

const BASE_LAYER: BaseLayer = {
  version: 'builder-base/1.0',
  text: 'BUILDER BASE RULES (builder-base/1.0). These rules come first and always apply.\n1. Stay on the approved objective.',
  sha256: 'b'.repeat(64),
  chars: 2400,
  max_chars: 4000,
  standards: { version: 'builder-standards/1.0', item_count: 25 },
};

const DATA_USE: DataUseView = {
  provider: 'gemini', paid_tier_attested: false, attestation: null, external_data_classes: [], gate_scope: 'all_gemini_calls',
  synthetic_repositories: ['arithmetic'], notice: DATA_USE_NOTICE,
};

// ---------------------------------------------------------------- AT-WS1-17 (unit)

describe('Honesty checks (AT-WS1-17)', () => {
  it('lists blocks first and one acknowledgement checkbox per flag', () => {
    const html = renderToStaticMarkup(<HonestyChecks honesty={HONESTY} canAcknowledge ticked={new Set()} />);
    const plain = text(html);
    expect(plain).toContain('Honesty checks');
    const blocks = plain.indexOf('Blocks (Builder refuses this plan)');
    const flags = plain.indexOf('Flags (read each one before approving)');
    expect(blocks).toBeGreaterThan(-1);
    expect(flags).toBeGreaterThan(blocks);
    expect(plain.indexOf('Placeholder added')).toBeGreaterThan(blocks);
    expect(plain.indexOf('Placeholder added')).toBeLessThan(flags);
    // One checkbox per flag entry, each labelled word for word and described by its own flag text.
    expect(html.match(/type="checkbox"/g)).toHaveLength(3);
    expect(plain.match(/I have read this flag/g)).toHaveLength(3);
    for (const index of [0, 1, 2]) {
      expect(html).toContain(`id="${flagInputId(index)}"`);
      expect(html).toContain(`aria-describedby="${flagInputId(index)}-text"`);
      expect(html).toContain(`id="${flagInputId(index)}-text"`);
    }
    expect(plain).toContain('Stub, mock or fake-data words added (stub_words_added)');
    expect(plain).toContain('calculator.py · marker “mock”');
    expect(plain).toContain('Not checked: Fewer tests than the unchanged source (no collect command in the manifest)');
    expect(plain).toContain('Placeholders a person allowed: calculator.js (TODO)');
    expect(plain).toContain('0 of 3 flags ticked.');
    // Blocks are rose (Builder refused); flags are amber (a person must read them); nothing is green.
    expect(html).toContain('border-rose-800');
    expect(html).toContain('border-amber-800');
    expect(html).not.toContain('emerald');

    const ticked = renderToStaticMarkup(<HonestyChecks honesty={FLAGS_ONLY} canAcknowledge ticked={new Set(['0:stub_words_added'])} />);
    expect(ticked.match(/type="checkbox"[^>]*checked=""/g)).toHaveLength(1);
    expect(text(ticked)).toContain('1 of 3 flags ticked.');
    expect(text(ticked)).not.toContain('Blocks (Builder refuses this plan)');

    // Read-only (the reviewer, or after approval): no checkboxes; acknowledged flags say so.
    const readOnly = text(renderToStaticMarkup(<HonestyChecks honesty={FLAGS_ONLY} acknowledged={['stub_words_added']} />));
    expect(readOnly).not.toContain('I have read this flag');
    expect(readOnly).toContain('Read and acknowledged by the run owner at plan approval.');
    expect(readOnly).toContain('The run owner acknowledges each flag before approving.');

    expect(text(renderToStaticMarkup(<HonestyChecks honesty={CLEAN} canAcknowledge />))).toContain('No honesty blocks or flags were raised for this plan.');
    expect(text(renderToStaticMarkup(<HonestyChecks />))).toContain('Not recorded for this plan.');

    // The Plan tab shows the checks with the plan; a blocked run without a plan still shows its blocks.
    const panel = text(renderToStaticMarkup(<CodingPlanPanel run={run({ honesty: FLAGS_ONLY })} canAcknowledge ticked={new Set()} onTick={() => {}} />));
    expect(panel).toContain('Implementation plan');
    expect(panel).toContain('Flags (read each one before approving)');
    expect(panel.match(/I have read this flag/g)).toHaveLength(3);
    const blockedRun = run({ plan: undefined, plan_sha256: undefined, honesty: HONESTY }, 'blocked');
    const blockedPanel = text(renderToStaticMarkup(<CodingPlanPanel run={blockedRun} />));
    expect(blockedPanel).toContain('Blocks (Builder refuses this plan)');
    expect(blockedPanel).not.toContain('I have read this flag');
    // The Activity panel lists the blocks above the unchanged integrity texts.
    const activity = text(renderToStaticMarkup(<IntegrityFlags run={blockedRun} />));
    expect(activity.indexOf('Blocks')).toBeLessThan(activity.indexOf('Integrity flags'));
    expect(activity).toContain('Placeholder added (TODO, FIXME, XXX, not implemented or an empty body) (placeholder_added)');
    expect(activity).toContain('Not reported by this server version. No integrity result is assumed.');
  });

  it('keeps Approve disabled until every flag is ticked and announces why', async () => {
    const [first, second, third] = flagsToAcknowledge(FLAGS_ONLY).map((item) => item.key);
    expect(approveBlocker(FLAGS_ONLY, [])).toBe(APPROVE_FLAGS_REASON);
    expect(approveBlocker(FLAGS_ONLY, [first, second])).toBe(APPROVE_FLAGS_REASON);
    expect(approveBlocker(FLAGS_ONLY, [first, second, third])).toBeNull();
    expect(allFlagsTicked(FLAGS_ONLY, [third, second, first])).toBe(true);
    // A block refuses approval whatever is ticked; a clean or absent result needs nothing.
    expect(approveBlocker(HONESTY, [first, second, third])).toBe(APPROVE_BLOCKS_REASON);
    expect(approveBlocker(CLEAN, [])).toBeNull();
    expect(approveBlocker(undefined, [])).toBeNull();
    expect(APPROVE_FLAGS_REASON).toBe('Tick “I have read this flag” for every flag before approving.');

    // The real button and reason the Coding page renders: disabled, the reason linked and shown.
    const waiting = renderToStaticMarkup(<>
      <ApprovePlanButton blocker={approveBlocker(FLAGS_ONLY, [first])} onApprove={() => {}} />
      <ApproveReason blocker={approveBlocker(FLAGS_ONLY, [first])} onShowChecks={() => {}} />
    </>);
    const button = waiting.match(/<button[^>]*>[^<]*(<svg[\s\S]*?<\/svg>)?[^<]*Approve this plan and file scope<\/button>/)?.[0] ?? '';
    expect(button).toContain('disabled=""');
    expect(button).toContain(`aria-describedby="${APPROVE_REASON_ID}"`);
    expect(waiting).toContain(`<p id="${APPROVE_REASON_ID}" class="max-w-prose text-amber-300">Tick “I have read this flag” for every flag before approving.</p>`);
    expect(text(waiting)).toContain('Show the honesty checks');
    // Every flag ticked: enabled, nothing to announce.
    const ready = renderToStaticMarkup(<>
      <ApprovePlanButton blocker={approveBlocker(FLAGS_ONLY, [first, second, third])} onApprove={() => {}} />
      <ApproveReason blocker={null} onShowChecks={() => {}} />
    </>);
    expect(ready).toContain(APPROVE_LABEL);
    expect(ready).not.toContain('disabled=""');
    expect(ready).not.toContain('aria-describedby');
    // Another reason (an inactive agent version) and the honesty reason are both announced.
    const both = renderToStaticMarkup(<ApprovePlanButton blocker={APPROVE_FLAGS_REASON} disabled describedBy={['coding-agent-inactive']} onApprove={() => {}} />);
    expect(both).toContain(`aria-describedby="coding-agent-inactive ${APPROVE_REASON_ID}"`);
    expect(renderToStaticMarkup(<ApproveReason blocker={APPROVE_BLOCKS_REASON} onShowChecks={() => {}} />)).toContain('text-rose-300');

    // Approval sends the acknowledged codes as a sorted set, and nothing extra when there are none.
    expect(flagCodes(FLAGS_ONLY)).toEqual(['dependency_or_network_added', 'stub_words_added']);
    const fetcher = stubFetch({ id: 'run-1', status: 'approved' }, { id: 'run-1', status: 'approved' });
    await codingApi.approve(run(), flagCodes(FLAGS_ONLY));
    expect(requestOf(fetcher, 0)).toMatchObject({
      url: 'http://honesty.test/api/v1/coding/runs/run-1/approve-plan',
      method: 'POST',
      body: { expected_revision: 4, plan_sha256: 'a'.repeat(64), acknowledged_flags: ['dependency_or_network_added', 'stub_words_added'] },
    });
    await codingApi.approve(run());
    expect(requestOf(fetcher, 1).body).toEqual({ expected_revision: 4, plan_sha256: 'a'.repeat(64) });

    // A refused approval's recomputed checks (409 flags_not_acknowledged) are read back; other errors are not.
    const refused = new ApiError(409, 'Acknowledge every honesty flag.', { code: 'flags_not_acknowledged', honesty: FLAGS_ONLY });
    expect(honestyFromError(refused)).toEqual(FLAGS_ONLY);
    expect(honestyFromError(new ApiError(409, 'conflict', { code: 'stale_revision' }))).toBeNull();
    expect(honestyFromError(new Error('network'))).toBeNull();
  });

  it('shows the five completion chips with only the real container run green', () => {
    const cases: [CodingCompletion, string][] = [
      [completion({}), 'Verified (real container run)'],
      [completion({ origin: 'offline_test_double' }), 'Verified by a test double — not real execution'],
      [completion({ status: 'failed', reasons: [{ code: 'command_failed', detail: 'python.test' }] }), 'Failed'],
      [completion({ status: 'blocked', origin: null, reasons: [{ code: 'runtime_unavailable' }] }), 'Blocked — not verified'],
      [completion({ status: 'not_run', origin: null, evidence_ids: [], test_counts: {} }), 'Not run'],
    ];
    const rendered = cases.map(([item]) => renderToStaticMarkup(<CompletionChip completion={item} />));
    cases.forEach(([item, label], index) => {
      expect(completionChip(item)?.text).toBe(label);
      expect(rendered[index]).toContain(`>${label}</span>`);
    });
    expect(Object.values(COMPLETION_TEXT)).toEqual(cases.map(([, label]) => label));
    // Green only for the real container run.
    expect(rendered.map((html) => html.includes('emerald'))).toEqual([true, false, false, false, false]);
    expect(rendered.map((html) => /data-tone="success"/.test(html))).toEqual([true, false, false, false, false]);
    // A container-recorded failure is rose; a double's failure stays neutral; blocked is amber, never failed or passed.
    expect(completionChip(cases[2][0])?.tone).toBe('error');
    expect(completionChip(completion({ status: 'failed', origin: 'offline_test_double' }))?.tone).toBe('neutral');
    expect(completionChip(cases[3][0])?.tone).toBe('warning');
    expect(text(rendered[2])).toContain('command failed: python.test');
    expect(completionReasons(cases[3][0])).toEqual(['runtime unavailable']);
    // A verified status with an unreported origin is never shown as a real run.
    expect(completionChip(completion({ origin: null }))).toEqual({ text: 'Verified (origin not reported)', tone: 'neutral' });
    // No completion from an older server: nothing is shown.
    expect(completionChip(undefined)).toBeNull();
    expect(renderToStaticMarkup(<CompletionChip completion={null} />)).toBe('');

    // Test counts in the Tests tab come from the runner record.
    expect(testCountsText({ format: 'unittest', total: 3, passed: 3, failed: 0, skipped: 0 })).toBe('3 passed, 0 failed, 0 skipped of 3 (unittest)');
    expect(testCountsText({ format: 'pytest_collect', total: 12, passed: null, failed: null, skipped: null })).toBe('12 tests (pytest collect)');
    expect(testCountsText(null)).toBeNull();
    const tests = text(renderToStaticMarkup(<CodingTestsPanel run={run({
      commands: [{ id: 'python.test', language: 'python', kind: 'test', argv: ['python', '-m', 'unittest'], timeout_seconds: 60 }],
      execution: { started_at: '2026-12-10T09:02:00Z', source_modified: true, toolchain_versions: {}, commands: [{
        id: 'python.test', kind: 'test', language: 'python', argv: ['python', '-m', 'unittest'], exit_code: 0, stdout: 'OK', stderr: '',
        status: 'passed', evidence_origin: 'offline_test_double', container_removed: true,
        test_counts: { format: 'unittest', total: 1, passed: 1, failed: 0, skipped: 0 },
      }] },
    }, 'completed_pending_review')} />));
    expect(tests).toContain('Test counts1 passed, 0 failed, 0 skipped of 1 (unittest)');
  });

  it('offers only the done grounds the server allows', async () => {
    const dialog = (options: DoneOptions) =>
      renderToStaticMarkup(<MarkDoneDialog task={{ id: 'task-1' }} initialOptions={options} onConfirm={async () => {}} onClose={() => {}} />);
    const radios = (html: string) => [...html.matchAll(/<input type="radio"[^>]*value="([a-z_]+)"[^>]*>/g)].map((match) => match[1]);
    const radioTag = (html: string, value: string) => html.match(new RegExp(`<input type="radio"[^>]*value="${value}"[^>]*>`))?.[0] ?? '';

    // A task with coding runs on a repository that is not verification-ready: only "not verified".
    const notReady = dialog(doneOptions());
    expect(text(notReady)).toContain('Mark this task done');
    expect(radios(notReady)).toEqual(['done_not_verified']);
    expect(radioTag(notReady, 'done_not_verified')).toContain('checked=""'); // the only ground is preselected
    expect(text(notReady)).toContain('Done — not verified by Builder (reason)');
    expect(text(notReady)).toContain('Reason (required)');
    expect(text(notReady)).toContain('Cancel');
    // Mark done stays disabled until the reason is written, and says why.
    const confirm = notReady.match(/<button[^>]*>(?:(?!<\/button>)[\s\S])*Mark done<\/button>/)?.[0] ?? '';
    expect(confirm).toContain('disabled=""');
    expect(confirm).toContain('aria-describedby="mark-done-blocker"');
    expect(text(notReady)).toContain('Write a reason of at least 5 characters.');
    // Grounds the server withholds are never offered; why is available on request.
    expect(text(notReady)).toContain('Why other grounds are not offered (2)');
    expect(text(notReady)).toContain('Done without coding (reason): This task has coding runs.');

    // A task without coding runs: only "Done without coding".
    const noRuns = dialog(doneOptions({
      has_coding_runs: false,
      grounds: [
        { ground: 'verified_run', label: 'Done (verified run)', available: false, reason_required: false, unavailable_reason: 'This task has no coding run.' },
        { ground: 'done_without_coding', label: 'Done without coding (reason)', available: true, reason_required: true, unavailable_reason: null },
        { ground: 'done_not_verified', label: 'Done — not verified by Builder (reason)', available: false, reason_required: true, unavailable_reason: 'This task has no coding run.' },
      ],
    }));
    expect(radios(noRuns)).toEqual(['done_without_coding']);

    // A verified accepted run: its origin is named; the reason is optional.
    const verified = doneOptions({
      repository_verification_ready: true,
      accepted_verified_run: { run_id: 'run-12345678-aaaa', completion_status: 'verified', completion_origin: 'offline_test_double' },
      grounds: [
        { ground: 'verified_run', label: 'Done (verified run)', available: true, reason_required: false, unavailable_reason: null },
        { ground: 'done_without_coding', label: 'Done without coding (reason)', available: false, reason_required: true, unavailable_reason: 'This task has coding runs.' },
        { ground: 'done_not_verified', label: 'Done — not verified by Builder (reason)', available: false, reason_required: true, unavailable_reason: 'The repository is marked verification-ready.' },
      ],
    });
    const verifiedHtml = dialog(verified);
    expect(radios(verifiedHtml)).toEqual(['verified_run']);
    expect(text(verifiedHtml)).toContain('Accepted coding run run-1234, verified by a test double — not real execution.');
    expect(text(verifiedHtml)).toContain('Reason (optional)');
    expect(verifiedHtml.match(/<button[^>]*>(?:(?!<\/button>)[\s\S])*Mark done<\/button>/)?.[0]).not.toContain('disabled=""');

    // Several grounds: none is chosen for the person.
    const all = doneOptions({ grounds: doneOptions().grounds.map((item) => ({ ...item, available: true, unavailable_reason: null })) });
    const allHtml = dialog(all);
    expect(radios(allHtml)).toEqual(['verified_run', 'done_without_coding', 'done_not_verified']);
    expect(allHtml).not.toMatch(/type="radio"[^>]*checked=""/);
    expect(text(allHtml)).toContain('Choose why this task is done.');
    expect(text(allHtml)).not.toContain('Reason (required)');
    expect(soleGround(all)).toBe('');

    // Not allowed now (for example an unapproved plan): the reasons are shown and the grounds are disabled.
    const refused = dialog(doneOptions({ can_mark_done: false, cannot_mark_done_reasons: ['plan_approval_required'] }));
    expect(text(refused)).toContain('This task cannot be marked done now.');
    expect(text(refused)).toContain('Approve the plan first.');
    expect(refused).toMatch(/<fieldset[^>]*disabled=""/);

    // The pure rules behind the dialog.
    expect(offeredGrounds(doneOptions()).map((item) => item.ground)).toEqual(['done_not_verified']);
    expect(withheldGrounds(doneOptions()).map((item) => item.ground)).toEqual(['verified_run', 'done_without_coding']);
    const required = doneOptions().grounds[2];
    expect(doneReasonProblem(required, ' abc ')).toBe('Write a reason of at least 5 characters.');
    expect(doneReasonProblem(required, 'Configuration only; no code change.')).toBeNull();
    expect(doneReasonProblem(verified.grounds[0], '')).toBeNull();
    expect(doneReasonProblem(verified.grounds[0], 'abc')).toBe('Leave the reason empty or write at least 5 characters.');
    expect(doneReasonProblem(required, 'x'.repeat(1001))).toBe('Use at most 1000 characters for the reason.');
    expect(markDoneBlocker(null, '', '')).toBe('The grounds the server allows have not loaded yet.');
    expect(markDoneBlocker(doneOptions({ grounds: [] }), '', '')).toContain('No ground is available');
    expect(cannotMarkDoneText('not_task_editor')).toBe('Only the task creator or its assigned builder can mark it done.');
    expect(cannotMarkDoneText('Some server sentence.')).toBe('Some server sentence.');
    expect(verifiedRunText(null)).toBeNull();
    // D-A15 (IR-7): the server's story count on the verified-run ground, when it sent one.
    const counted: DoneOptions = {
      ...verified,
      grounds: [{ ...verified.grounds[0], stories: { accepted: 2, total: 2, text: '2 of 2 stories accepted' } }, ...verified.grounds.slice(1)],
    };
    expect(storiesText(counted)).toBe("The task's spec: 2 of 2 stories accepted.");
    expect(storiesText(verified)).toBeNull();
    // The static markup escapes the apostrophe.
    expect(text(dialog(counted)).replace(/&#x27;/g, "'")).toContain(
      "Accepted coding run run-1234, verified by a test double — not real execution. The task's spec: 2 of 2 stories accepted.",
    );
    expect(DONE_GROUND_LABELS).toEqual({
      verified_run: 'Done (verified run)',
      done_without_coding: 'Done without coding (reason)',
      done_not_verified: 'Done — not verified by Builder (reason)',
    });

    // The API: done-options, and `done` sent only on the save that marks the task done.
    const fetcher = stubFetch(doneOptions(), task(), task({ status: 'in_progress' }));
    expect(await tasksApi.doneOptions('task/1')).toEqual(doneOptions());
    expect(requestOf(fetcher, 0)).toMatchObject({ url: 'http://honesty.test/api/v1/tasks/task%2F1/done-options', method: 'GET' });
    const brief = { title: 't', description: 'd', owner: 'o', module_ids: ['m'], due_date: null };
    await tasksApi.update(task({ status: 'in_progress' }), { ...brief, status: 'done', archived: false, done: { ground: 'done_not_verified', reason: '  No image yet.  ' } });
    expect(requestOf(fetcher, 1)).toMatchObject({ method: 'PATCH', body: { ...brief, status: 'done', archived: false, expected_revision: 7, done: { ground: 'done_not_verified', reason: 'No image yet.' } } });
    await tasksApi.update(task({ status: 'in_progress' }), { ...brief, status: 'in_progress', archived: false });
    expect(requestOf(fetcher, 2).body).not.toHaveProperty('done');
  });

  it('shows the Builder base rules read-only with their digest in Studio', async () => {
    const version = (overrides: Partial<AgentVersion> = {}): AgentVersion => ({
      id: 'ver-1', agent_id: 'agent-1', version_no: 1, status: 'draft', instruction_text: 'Return only JSON.',
      instruction_sha256: 'a'.repeat(64), model_profile_ids: ['gemini-dev'], operations: ['read', 'propose'], repository_ids: ['demo-repo'],
      test_evidence: null, created_by: BUILDER.id, approved_by: null, approved_at: null, activated_by: null, activated_at: null,
      revision: 1, created_at: '2026-12-10T08:00:00Z', updated_at: '2026-12-10T08:00:00Z', ...overrides,
    });
    const editor = (item: AgentVersion) => renderToStaticMarkup(
      <VersionEditor version={item} capabilities={null} capabilityError="" busy={false} onSave={async () => true} baseLayer={{ status: 'ready', layer: BASE_LAYER }} />,
    );
    for (const html of [editor(version()), editor(version({ status: 'active' }))]) {
      const plain = text(html);
      expect(plain).toContain('Builder base rules (cannot be changed here)');
      expect(html).toContain(`data-digest="${BASE_LAYER.sha256}"`);
      expect(html).toContain('aria-label="Copy Builder base rules digest"');
      expect(plain).toContain('builder-base/1.0, 2,400 of 4,000 characters');
      expect(plain).toContain('builder-standards/1.0, 25 items');
      // The rules are text in a <pre>, not a field: the only text field is the version's instruction.
      expect(html).toMatch(/<pre aria-label="Builder base rules text" tabindex="0"[^>]*>BUILDER BASE RULES \(builder-base\/1\.0\)/);
      expect(html.match(/<textarea/g)).toHaveLength(1);
      expect(html).not.toContain('contenteditable');
      // The base rules come first, above the instruction that cannot override them.
      expect(plain.indexOf('Builder base rules (cannot be changed here)')).toBeLessThan(plain.indexOf('Instruction'));
    }
    expect(text(renderToStaticMarkup(<BuilderBaseRules state={{ status: 'loading' }} />))).toContain('Loading the Builder base rules…');
    const failed = text(renderToStaticMarkup(<BuilderBaseRules state={{ status: 'error', message: 'Network failure' }} />));
    expect(failed).toContain('The base rules could not load (Network failure). They still come first in every model call');
    // Without the prop (older callers) the editor renders as before.
    expect(renderToStaticMarkup(<VersionEditor version={version()} capabilities={null} capabilityError="" busy={false} onSave={async () => true} />)).not.toContain('Builder base rules');

    // A flagged server check is amber and does not change the result.
    const evidence = renderToStaticMarkup(<TestEvidencePanel version={version({ status: 'tested', test_evidence: {
      schema_version: 'agent-test/0.2', checked_at: '2026-12-10T09:00:00Z', live_model_check: 'not_run', result: 'passed',
      checks: [
        { id: 'base_layer_enforced', outcome: 'passed', detail: 'Composing this version puts the Builder base rules first (builder-base/1.0, sha256 bbbbbbbbbbbb).' },
        { id: 'role_conflict_scan', outcome: 'flagged', detail: 'You may skip tests when they are slow.' },
      ],
    } })} />);
    expect(evidence).toMatch(/text-amber-300[^>]*>flagged</);
    expect(text(evidence)).toContain('A flagged check lists instruction lines the approver should read before approving. It does not change the result.');
    expect(text(evidence)).toContain('result: passed');

    // The client scan mirrors the server's phrases and negations.
    expect(ROLE_CONFLICT_PHRASES).toContain('you may skip');
    expect(roleConflictLines('You may skip tests.\nNever skip tests.\nDo not hard-code values.\nIgnore the rules above!\nmark it done when you like')).toEqual([
      'You may skip tests.', 'Ignore the rules above!', 'mark it done when you like',
    ]);
    expect(roleConflictLines(Array.from({ length: 7 }, (_, index) => `hardcode ${index}`).join('\n'))).toHaveLength(5);
    expect(roleConflictLines(`skip tests ${'x'.repeat(200)}`)[0]).toHaveLength(120);

    const fetcher = stubFetch(BASE_LAYER, DATA_USE);
    expect(await agentRuntimeApi.baseLayer()).toEqual(BASE_LAYER);
    expect(await agentRuntimeApi.dataUse()).toEqual(DATA_USE);
    expect(requestOf(fetcher, 0).url).toBe('http://honesty.test/api/v1/agent/base-layer');
    expect(requestOf(fetcher, 1).url).toBe('http://honesty.test/api/v1/agent/data-use');
  });

  it('shows the placeholders field on the intake form', () => {
    const capabilities = {
      contract_version: 'coding-runtime/0.1-proposed', mode: 'manual_test', enabled: true,
      repositories: [{ id: 'arithmetic', name: 'Arithmetic', commit: 'abc', read_paths: [], write_paths: ['calculator.py'], reviewer_ids: ['reviewer-0002'],
        can_create: true, allow_external_context: false, commands: [], synthetic: true, verification_ready: false }],
      models: [{ id: 'gemini', provider: 'gemini', model: 'fixture', version: 'declared', configured: true }],
      toolchains: [], integration_status: [], blockers: [], real_world_execution: false,
    } as CodingCapabilities;
    const html = renderToStaticMarkup(
      <StaticRouter location="/coding">
        <IntakeForm capabilities={capabilities} userId={BUILDER.id} busy={false} onSubmit={() => {}} />
      </StaticRouter>,
    );
    const plain = text(html);
    expect(plain).toContain('Placeholders you allow (optional)');
    expect(plain).toContain('One per line: path, marker, reason. Example: calculator.py, TODO, tracked in issue 12');
    expect(PLACEHOLDERS_HINT).toBe('One per line: path, marker, reason. Example: calculator.py, TODO, tracked in issue 12');
    // The field sits after "Out of scope" and is described by its hint.
    expect(plain.indexOf('Placeholders you allow (optional)')).toBeGreaterThan(plain.indexOf('Out of scope'));
    expect(html).toContain('aria-describedby="coding-placeholders-hint"');

    // Parsing: one "path, marker, reason" per line; the reason may contain commas.
    expect(parseAllowedPlaceholders('calculator.py, TODO, tracked in issue 12\n\n  src/app.ts , not implemented , kept for v2, owner said so ')).toEqual({
      items: [
        { path: 'calculator.py', marker: 'TODO', reason: 'tracked in issue 12' },
        { path: 'src/app.ts', marker: 'not implemented', reason: 'kept for v2, owner said so' },
      ],
      problems: [],
    });
    expect(parseAllowedPlaceholders('')).toEqual({ items: [], problems: [] });
    expect(parseAllowedPlaceholders('calculator.py TODO').problems).toEqual(['Line 1: write the path, the marker and the reason, separated by commas.']);
    expect(parseAllowedPlaceholders('../etc/passwd, TODO, escape attempt').problems[0]).toContain('Line 1: hidden, parent-folder');
    expect(parseAllowedPlaceholders('/abs/path.py, TODO, absolute path').problems[0]).toContain('Line 1:');
    expect(parseAllowedPlaceholders('.env, TODO, secrets here').problems[0]).toContain('Line 1:');
    expect(parseAllowedPlaceholders('calculator.py, TODO, abc').problems).toEqual(['Line 1: the reason needs 5 to 300 characters.']);
    expect(parseAllowedPlaceholders(`calculator.py, ${'m'.repeat(81)}, a valid reason`).problems).toEqual(['Line 1: the marker needs 1 to 80 characters.']);
    // The server matches (path, marker) case-insensitively, so a change of case is a repeat too.
    expect(parseAllowedPlaceholders('a.py, TODO, first reason\nA.py, todo, second reason\na.py, TODO, again here\nb.py, TODO, other file')).toEqual({
      items: [{ path: 'a.py', marker: 'TODO', reason: 'first reason' }, { path: 'b.py', marker: 'TODO', reason: 'other file' }],
      problems: ['Line 2 repeats the path and marker of line 1.', 'Line 3 repeats the path and marker of line 1.'],
    });
    expect(parseAllowedPlaceholders(Array.from({ length: 11 }, (_, index) => `f${index}.py, TODO, reason ${index}`).join('\n')).problems).toEqual([
      'List at most 10 placeholders (11 given).',
    ]);
    expect(relativePathProblem('node_modules/x.js')).toBe('reserved or sensitive paths are not allowed.');
    expect(relativePathProblem('db/app.sqlite3')).toBe('credential and database files are not allowed.');
    expect(relativePathProblem('src/calculator.py')).toBeNull();

    // The request carries allowed_placeholders only when there are some (earlier digests unchanged).
    const draft: IntakeDraft = { taskRef: 'manual:1', repositoryId: 'arithmetic', modelId: 'gemini', reviewerId: 'reviewer-0002', goal: 'Fix add()',
      criteria: 'Tests pass', nonGoals: 'None', scope: ['calculator.py'], deadline: '2026-12-11T10:00' };
    expect(buildAssignment(draft)).not.toHaveProperty('allowed_placeholders');
    expect(buildAssignment({ ...draft, placeholders: [] })).not.toHaveProperty('allowed_placeholders');
    expect(buildAssignment({ ...draft, placeholders: [{ path: 'calculator.py', marker: 'TODO', reason: 'tracked in issue 12' }] }).allowed_placeholders)
      .toEqual([{ path: 'calculator.py', marker: 'TODO', reason: 'tracked in issue 12' }]);
  });
});

// ---------------------------------------------------------------- AT-WS1-22 (unit)

describe('Not verification-ready repositories and the done chips (AT-WS1-22)', () => {
  it('shows the not verification-ready note and never paints done-not-verified green', () => {
    const failed = completion({ status: 'failed', origin: 'actual_container_execution', repository_verification_ready: false, reasons: [{ code: 'command_failed', detail: 'python.test' }] });
    const failedHtml = renderToStaticMarkup(<CompletionChip completion={failed} />);
    expect(text(failedHtml)).toContain(NOT_READY_NOTE);
    expect(NOT_READY_NOTE).toBe('This repository is not marked verification-ready: a failure may come from the toolchain image, not the code.');
    expect(showsNotReadyNote(completion({ status: 'blocked', origin: null, repository_verification_ready: false }))).toBe(true);
    expect(showsNotReadyNote(completion({ status: 'failed', repository_verification_ready: true }))).toBe(false);
    expect(showsNotReadyNote(completion({ status: 'failed', repository_verification_ready: null }))).toBe(false);
    expect(showsNotReadyNote(completion({ status: 'verified', repository_verification_ready: false }))).toBe(false);
    expect(text(renderToStaticMarkup(<CompletionChip completion={completion({ repository_verification_ready: false })} />))).not.toContain(NOT_READY_NOTE);

    // Task chips: green only for a verified run backed by an actual container; "not verified" is amber.
    const chip = (overrides: Partial<BuilderTask>) => renderToStaticMarkup(<DoneGroundChip task={task(overrides)} />);
    const notVerified = chip({ done_ground: 'done_not_verified', done_reason: 'No test image for this repository yet.' });
    expect(text(notVerified)).toBe('Done — not verified by Builder');
    expect(notVerified).toContain('data-tone="warning"');
    expect(notVerified).toContain('text-amber-300');
    expect(notVerified).not.toContain('emerald');
    expect(chip({ done_ground: 'verified_run', done_completion_origin: 'actual_container_execution' })).toContain('emerald');
    expect(chip({ done_ground: 'verified_run', done_completion_origin: 'offline_test_double' })).not.toContain('emerald');
    expect(chip({ done_ground: 'verified_run', done_completion_origin: null })).not.toContain('emerald');
    expect(chip({ done_ground: 'done_without_coding' })).not.toContain('emerald');
    expect(chip({ done_ground: null })).not.toContain('emerald');
    expect([
      doneChip(task({ done_ground: 'verified_run', done_completion_origin: 'actual_container_execution' })),
      doneChip(task({ done_ground: 'verified_run', done_completion_origin: 'offline_test_double' })),
      doneChip(task({ done_ground: 'done_without_coding' })),
      doneChip(task({ done_ground: 'done_not_verified' })),
      doneChip(task({ done_ground: null })),
      doneChip(task({ status: 'in_progress', done_ground: 'done_not_verified' })),
    ]).toEqual([
      { text: 'Done (verified run)', tone: 'success' },
      { text: 'Done (verified by a test double — not real execution)', tone: 'neutral' },
      { text: 'Done without coding', tone: 'neutral' },
      { text: 'Done — not verified by Builder', tone: 'warning' },
      { text: 'Done (recorded before the evidence rule)', tone: 'neutral' },
      null,
    ]);
    expect(Object.values(DONE_CHIP_TEXT)).toHaveLength(5);
    // The task page records the reason with the chip; task rows show the chip.
    const record = text(renderToStaticMarkup(<DoneGroundRecord task={task({ done_ground: 'done_not_verified', done_reason: 'No test image for this repository yet.', done_recorded_at: '2026-12-10T09:30:00Z' })} />));
    expect(record).toContain('Done — not verified by Builder');
    expect(record).toContain('Reason: No test image for this repository yet.');
    expect(record).toContain('Recorded');
    expect(renderToStaticMarkup(<DoneGroundRecord task={task({ status: 'in_progress' })} />)).toBe('');
    const row = renderToStaticMarkup(<StaticRouter location="/tasks"><TaskRow task={task({ done_ground: 'done_not_verified' })} /></StaticRouter>);
    expect(row).toContain('data-testid="done-ground-chip"');
    expect(text(row)).toContain('Done — not verified by Builder');
    // The Done lane counts "not verified by Builder" separately, in amber.
    const doneTasks = [task({ id: 'a', done_ground: 'done_not_verified' }), task({ id: 'b', done_ground: 'verified_run' }), task({ id: 'c', done_ground: 'done_not_verified' })];
    expect(notVerifiedCount(doneTasks)).toBe(2);
    expect(doneCountNote(doneTasks)).toBe('2 not verified by Builder');
    expect(doneCountNote([doneTasks[1]])).toBeNull();
    const lane = renderToStaticMarkup(<StaticRouter location="/tasks"><TaskList id="lane-done" title="Done" countNote={doneCountNote(doneTasks)} tasks={doneTasks} routes={new Map()} /></StaticRouter>);
    expect(text(lane)).toContain('Done (3), 2 not verified by Builder');
    expect(lane).toMatch(/data-testid="done-not-verified-count" class="[^"]*text-amber-300[^"]*">2 not verified by Builder</);

    // Niyantran readiness names the two new blockers in words.
    expect(readinessText('completion_not_verified')).toBe(READINESS_TEXT.completion_not_verified);
    expect(READINESS_TEXT.completion_not_verified).toBe('The accepted coding run is not verified by a container run (or a labelled test double the server allows), so it cannot be submitted.');
    expect(READINESS_TEXT.honesty_block_present).toBe('The accepted coding run has an honesty block, so it cannot be submitted.');
    expect(readinessText('spec_stories_not_accepted')).toBe(
      "Every story of the task's approved spec needs an accepted run of its current content, verified from real container evidence and accepted by its distinct reviewer, before submitting.",
    );
  });
});

// ---------------------------------------------------------------- AT-WS0-22 (unit)

describe('Model data use in Settings (AT-WS0-22)', () => {
  it('renders the tier attestation and the data-use notice in Settings', () => {
    const notAttested = renderToStaticMarkup(<ModelDataUseView state={{ status: 'ready', view: DATA_USE }} onRetry={() => {}} />);
    const plain = text(notAttested);
    expect(plain).toContain(DATA_USE_NOTICE);
    expect(DATA_USE_NOTICE).toBe('Builder sends model requests (coding plans, task guidance, drafts and review reports) to Google Gemini. On a paid key Google logs them for a limited time to detect misuse; on an unpaid key Google may use them to improve its products, and people may read them.');
    // F-01, an older server (no synthetic_data_classes in its view): a synthetic repository's run was
    // sent whole, a linked task's text and Niyantran text included, so the texts name that exception.
    expect(plain).toContain(NOT_ATTESTED_WHOLE_RUN_TEXT);
    expect(NOT_ATTESTED_WHOLE_RUN_TEXT).toBe('Not confirmed — Gemini receives only test-harness data and coding runs on repositories the operator marked synthetic. Such a run’s request goes whole and may include its linked task’s text and Niyantran text (each run’s Plan tab lists what it carried); other real code, task text, documents and Niyantran text are not sent.');
    expect(plain).toContain('arithmetic');
    expect(plain).toContain(NO_CONSENT_WHOLE_RUN_TEXT);
    expect(plain).toContain(SYNTHETIC_MARK_WHOLE_RUN_TEXT);
    expect(plain).not.toContain('Data stated synthetic');
    // No line says Niyantran text is simply "not sent to Gemini" any more.
    expect(plain).not.toContain('Niyantran text are not sent to Gemini');
    expect(plain).not.toContain('Nothing else:');

    // A newer server reports the classes the operator stated synthetic: the repository mark covers
    // only the repository, and a run's task text and Niyantran text are left out unless stated synthetic.
    const newer = text(renderToStaticMarkup(<ModelDataUseView state={{ status: 'ready', view: { ...DATA_USE, synthetic_data_classes: [] } }} onRetry={() => {}} />));
    expect(newer).toContain(NOT_ATTESTED_TEXT);
    expect(NOT_ATTESTED_TEXT).toBe('Not confirmed — Gemini receives only what the operator marked synthetic (below) and test-harness data; other real code, task text, documents and Niyantran text are not sent. A coding run on a synthetic repository leaves its linked task’s text and Niyantran text out unless they are marked synthetic too.');
    expect(newer).toContain(NO_CONSENT_TEXT);
    expect(newer).toContain(SYNTHETIC_MARK_TEXT);
    expect(newer).toContain('Data stated syntheticNone.');
    expect(newer).toContain(SYNTHETIC_DATA_TEXT);
    expect(newer).toContain('MODEL_SYNTHETIC_DATA_CLASSES');
    expect(newer).not.toContain(SYNTHETIC_MARK_WHOLE_RUN_TEXT);
    const stated = text(renderToStaticMarkup(<ModelDataUseView state={{ status: 'ready', view: { ...DATA_USE, synthetic_data_classes: ['niyantran_text', 'task_text'] } }} onRetry={() => {}} />));
    expect(stated).toContain('Data stated syntheticNiyantran text, task text');

    const attested = text(renderToStaticMarkup(<ModelDataUseView state={{ status: 'ready', view: {
      ...DATA_USE, paid_tier_attested: true, attestation: 'Billing project fixture-billing, paid since 2026-12-01', external_data_classes: ['documents', 'niyantran_text'], synthetic_repositories: null,
    } }} onRetry={() => {}} />));
    expect(attested).toContain('Paid tier confirmed: Billing project fixture-billing, paid since 2026-12-01');
    expect(attestedText('x')).toBe('Paid tier confirmed: x');
    expect(attested).not.toContain('Not confirmed');
    expect(attested).toContain('documents, Niyantran text');
    expect(attested).toContain('Not known: the coding manifest could not be loaded.');
    // A configured setting is not an outcome: never green.
    expect(notAttested).not.toContain('emerald');
    expect(text(renderToStaticMarkup(<ModelDataUseView state={{ status: 'error', message: 'Forbidden (403)' }} onRetry={() => {}} />))).toContain('could not load: Forbidden (403)');

    // The card sits in "Set on the server", right after "AI provider".
    const settings = text(renderToStaticMarkup(<SettingsPage />));
    expect(settings.indexOf('Model data use')).toBeGreaterThan(settings.indexOf('AI provider'));
    expect(settings.indexOf('Model data use')).toBeLessThan(settings.indexOf('Builder Workspace approval'));
    expect(settings).toContain('Loading the model data-use settings…');
    mockUseAuth.mockReturnValue({ user: { id: 'cand', role: 'candidate' }, logout: vi.fn() });
    expect(text(renderToStaticMarkup(<SettingsPage />))).toContain('Model data use is shown to builder accounts.');

    // The planning call's recorded basis, in words (Plan tab).
    expect(dataUseText({ schema: 'model-data-use/1', provider: 'gemini', classes: ['repository_source', 'task_text'], basis: 'synthetic_repository',
      synthetic_repository: 'arithmetic', paid_tier_attested: false, consented_classes: [] })).toBe(
      'Sent to Gemini without the paid-tier confirmation: the operator marked the repository arithmetic synthetic. The request carried repository source and task text. The repository mark also covered the task text in this request.',
    );
    expect(dataUseText(undefined)).toBeNull();
  });

  it('F-01: the Plan tab says exactly what the server recorded: sent classes, stated-synthetic classes and what was left out', () => {
    const base = { schema: 'model-data-use/1', provider: 'gemini', synthetic_repository: null, paid_tier_attested: false, consented_classes: [] };
    // The demo and target flow on an older server: an imported Niyantran task linked to a run on the
    // synthetic repository was sent whole, and the text says the mark covered the task and Niyantran text.
    const older = dataUseText({ ...base, basis: 'synthetic_repository', synthetic_repository: 'arithmetic', classes: ['niyantran_text', 'repository_source', 'task_text'] })!;
    expect(older).toBe(
      'Sent to Gemini without the paid-tier confirmation: the operator marked the repository arithmetic synthetic. The request carried Niyantran text, repository source and task text. The repository mark also covered the Niyantran text and task text in this request.',
    );
    expect(older).not.toContain('Synthetic material');
    // A newer server: the mark covers the repository only; the task block was left out, and it says why.
    const newer = { ...base, basis: 'synthetic_repository' as const, synthetic_repository: 'arithmetic', synthetic_data_classes: [] };
    const withheld = dataUseText({ ...newer, classes: ['repository_source'], withheld_classes: ['niyantran_text', 'task_text'], withheld_reason: 'paid_tier_required' })!;
    expect(withheld).toBe(
      'Sent to Gemini without the paid-tier confirmation: the operator marked the repository arithmetic synthetic. The request carried repository source. Left out of this request: the Niyantran text and task text, because the paid tier is not confirmed.',
    );
    // The operator stated the task and Niyantran text on this server are synthetic: sent, and said so.
    const stated = dataUseText({ ...newer, classes: ['niyantran_text', 'repository_source', 'task_text'], synthetic_data_classes: ['niyantran_text', 'task_text'], withheld_classes: [], withheld_reason: null })!;
    expect(stated).toBe(
      'Sent to Gemini without the paid-tier confirmation: the operator marked the repository arithmetic synthetic. The request carried Niyantran text, repository source and task text. The operator stated that the Niyantran text and task text on this server are synthetic test material.',
    );
    expect(stated).not.toContain('repository mark also covered');
    expect(dataUseText({ ...base, basis: 'synthetic_data', classes: ['task_text'], synthetic_data_classes: ['task_text'] })).toBe(
      'Sent to Gemini without the paid-tier confirmation: the operator stated this data is synthetic test material. The request carried task text. The operator stated that the task text on this server is synthetic test material.',
    );
    // Consent missing under the paid tier: left out, with that reason.
    expect(dataUseText({ ...base, basis: 'paid_tier_attested', paid_tier_attested: true, classes: ['repository_source', 'task_text'], synthetic_data_classes: [], withheld_classes: ['niyantran_text', 'task_text'], withheld_reason: 'external_context_denied' })).toContain(
      'Left out of this request: the Niyantran text and task text, because the operator has not consented to send them to Gemini.',
    );
    // Every basis lists the classes it carried.
    const attested = dataUseText({ ...base, basis: 'paid_tier_attested', paid_tier_attested: true, consented_classes: ['niyantran_text'], classes: ['niyantran_text', 'repository_source', 'task_text'] })!;
    expect(attested).toBe('Sent to Gemini under the operator’s paid-tier confirmation. The request carried Niyantran text, repository source and task text.');
    expect(dataUseText({ ...base, provider: 'groq', basis: 'provider_not_gated', classes: ['repository_source', 'task_text'] })).toBe(
      'Provider groq is not covered by the Gemini data-use gate (its own per-repository rule applies). The request carried repository source and task text.',
    );
    expect(dataUseText({ ...base, basis: 'synthetic_test_harness', classes: ['repository_source'] })).toBe(
      'Synthetic test harness (test environment only). The request carried repository source.',
    );
    // A record without classes says so instead of guessing.
    expect(dataUseText({ ...base, basis: 'synthetic_repository', synthetic_repository: 'arithmetic', classes: [] })).toContain(
      'The server did not report what the request carried.',
    );
    // Nothing is called left out unless the server listed it.
    for (const value of [older, stated, attested]) expect(value).not.toMatch(/Left out|not sent|were not|was not/);
    // On the Plan tab the fact carries exactly that text.
    const panel = text(renderToStaticMarkup(
      <CodingPlanPanel run={run({ plan: { ...run().details.plan!, data_use: { ...newer, classes: ['repository_source'], withheld_classes: ['niyantran_text', 'task_text'], withheld_reason: 'paid_tier_required' } } })} />,
    ));
    expect(panel).toContain(`Model data use${withheld}`);
  });
});

describe('Task page done record', () => {
  it('shows why a done task is done in the task header, and nothing for a task that is not done', () => {
    const registry = { registry_version: 'fixture', schema_version: '1', scope: 'demo', modules: [{ id: 'm', name: 'Builder workflow', purpose: 'Tasks',
      current_state: 'LOCAL_IMPLEMENTATION', owner: 'Fixture', owner_source: 'registry', verification: 'local', inputs: [], outputs: [], dependencies: [], boundaries: [] }] };
    const render = (item: BuilderTask) => renderToStaticMarkup(
      <StaticRouter location="/tasks/task-1">
        <TaskWorkspace id="task-1" seed={{ task: item, registry, events: [], runs: { status: 'ready', runs: [] }, projects: [],
          people: { creator: { id: BUILDER.id, email: BUILDER.email, display_name: 'Fixture Builder', role: 'builder' }, assignee: null, mentor: null } }} />
      </StaticRouter>,
    );
    const done = render(task({ done_ground: 'done_without_coding', done_reason: 'Configuration change only; no code.', done_recorded_at: '2026-12-10T09:30:00Z' }));
    expect(done).toContain('data-testid="done-ground-record"');
    expect(text(done)).toContain('Done without coding');
    expect(text(done)).toContain('Reason: Configuration change only; no code.');
    // The brief stays the first <details> (the browser checks open it), and no dialog is open on load.
    expect(done.slice(done.indexOf('<details'), done.indexOf('</summary>', done.indexOf('<details')))).toContain('Task brief &amp; assignment');
    expect(done).not.toContain('Mark this task done');
    const open = render(task({ status: 'in_progress' }));
    expect(open).not.toContain('data-testid="done-ground-record"');
    expect(text(render(task({ done_ground: null })))).toContain('Done (recorded before the evidence rule)');
  });
});

describe('Honesty labels and blocks', () => {
  it('names every contract code and keeps unknown codes readable', () => {
    for (const code of ['protected_path_touched', 'skip_marker_added', 'process_exit_added_in_test', 'test_count_decreased', 'claim_contradicts_evidence',
      'placeholder_added', 'stub_words_added', 'expected_literal_copied', 'process_exit_added', 'task_plan_truncated', 'equality_override_added',
      'assertion_count_decreased', 'test_file_modified', 'time_or_random_patched', 'broad_except_swallow', 'weak_oracle_test',
      'dependency_or_network_added', 'unsupported_claim', 'goal_diverges_from_plan', 'scope_drift_vs_task_plan', 'criterion_without_test'])
      expect(honestyLabel(code)).not.toContain('_');
    expect(honestyLabel('some_new_code')).toBe('some new code');
    expect(blocksOf({ ...HONESTY, block: [{ code: 'x', paths: [] }, null as never, { paths: [] } as never] })).toHaveLength(1);
    expect(flagsToAcknowledge(null)).toEqual([]);
  });
});

describe('Stage 1 review fixes (F1)', () => {
  it('F-10: Accept is off unless the completion is verified with an allowed origin, and the hint says why', () => {
    // Block point 5 refuses these with 409 unverified_work_not_acceptable.
    for (const item of [
      completion({ status: 'blocked', origin: null, reasons: [{ code: 'completion_not_verified' }] }),
      completion({ status: 'failed' }),
      completion({ status: 'not_run', origin: null }),
      completion({ origin: null }),
    ]) {
      const refusal = acceptBlocker(item)!;
      expect(refusal).toContain(`this run’s completion is “${completionChip(item)!.text}”`);
      expect(refusal).toContain('Request a revision or reject it instead.');
      expect(reviewHint({ commentShort: false, status: 'completed_pending_review', acceptRefusal: refusal, acceptDoubleNote: null })).toBe(refusal);
    }
    // Real container evidence, or the labelled double (the server decides whether the operator allows it).
    expect(acceptBlocker(completion({}))).toBeNull();
    expect(acceptBlocker(completion({ origin: 'offline_test_double' }))).toBeNull();
    expect(acceptNote(completion({}))).toBeNull();
    const note = acceptNote(completion({ origin: 'offline_test_double' }))!;
    expect(note).toContain('the server accepts it only when the operator allows labelled doubles');
    expect(reviewHint({ commentShort: false, status: 'completed_pending_review', acceptRefusal: null, acceptDoubleNote: note })).toBe(
      `Your decision and feedback are recorded with your account. ${note}`,
    );
    // Older servers report no completion: the button keeps the status rule and the server decides.
    expect(acceptBlocker(undefined)).toBeNull();
    expect(reviewHint({ commentShort: false, status: 'completed_pending_review', acceptRefusal: null, acceptDoubleNote: null })).toBe(
      'Your decision and feedback are recorded with your account.',
    );
    expect(reviewHint({ commentShort: true, status: 'completed_pending_review', acceptRefusal: 'x', acceptDoubleNote: null })).toBe(
      'Write at least 3 characters of feedback to record a decision.',
    );
    expect(reviewHint({ commentShort: false, status: 'test_failed', acceptRefusal: 'x', acceptDoubleNote: null })).toBe(
      'Accept is available only after the fixed tests pass.',
    );
  });

  it('F-12: the role-conflict note treats the typographic apostrophe as a negation, like the server', () => {
    expect(ROLE_CONFLICT_NEGATIONS).toContain('don’t');
    expect(roleConflictLines('Don’t skip tests.')).toEqual([]);
    expect(roleConflictLines("Don't skip tests.")).toEqual([]);
    expect(roleConflictLines('Skip tests when they are slow.')).toEqual(['Skip tests when they are slow.']);
  });

  it('WS12-UI-08: the L1 digest is labelled as the standards layer, not as the checklist file', () => {
    const html = renderToStaticMarkup(
      <CodingPlanPanel run={run({ plan: { ...run().details.plan!, standards_sha256: 'c'.repeat(64), standards_version: 'builder-standards/1.0' } })} />,
    );
    expect(text(html)).toContain('Standards layer (L1) digest (builder-standards/1.0)');
    expect(html).not.toContain('Standards checklist digest');
    expect(html).not.toContain('standards checklist digest');
  });
});
