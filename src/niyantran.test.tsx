import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { ApiError, clearAuthToken, getAuthToken, setApiBaseUrl, setAuthToken } from './services/api';
import {
  IMPORT_MODULES_MAX,
  NiyantranActionFailed,
  OFF_STATUS,
  STAND_IN_LABEL,
  STATUS_POLL_INTERVAL_MS,
  STATUS_POLL_LIMIT_MS,
  emptyImportForm,
  importBlocker,
  importFormProblems,
  importRequestBody,
  importedTaskId,
  integrationFailure,
  isNiyantranRef,
  isStandInReview,
  linkUsable,
  niyantranApi,
  niyantranDate,
  niyantranErrorText,
  niyantranRef,
  niyantranTaskUrl,
  normalizeMyTasks,
  normalizePreview,
  normalizeStatus,
  normalizeTaskStatus,
  pollRetryable,
  progressGate,
  READINESS_TEXT,
  progressProblems,
  progressRequest,
  reviewFinished,
  startStatusPolling,
  submitGate,
  submitRequest,
  verdictSummary,
  writeOutcomeUncertain,
  type RunsView,
} from './services/niyantran';
import { downloadStatusSnapshot, statusSnapshotFilename, statusSnapshotPath } from './services/statusSnapshot';
import {
  LINK_WARNING,
  ConnectedAccountsView,
  connectionBadge,
} from './components/niyantran/ConnectedAccounts';
import {
  ImportTaskForm,
  MyTasksList,
  dueText,
  importMentorProblem,
  myTaskFacts,
  safeWebLink,
  submissionFacts,
  type ImportTaskFormProps,
} from './components/niyantran/ImportFromNiyantran';
import {
  NiyantranPanelView,
  ProgressPreviewDialog,
  SubmissionPreviewDialog,
  pollText,
  previewedLink,
  staleText,
  statusFailure,
  submittedText,
  verdictTone,
  writeFailureText,
  type NiyantranPanelViewProps,
} from './components/niyantran/NiyantranPanel';
import { Button } from './components/common/Button';
import { SettingsPage } from './pages/SettingsPage';
import type { NiyantranMyTask, NiyantranStatus, NiyantranSubmissionPreview } from './types/niyantran';
import type { Registry } from './types/tasks';

const mockUseAuth = vi.fn();
const mockUseHealth = vi.fn();
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockUseAuth() }));
vi.mock('./hooks/useHealth', () => ({ useHealth: () => mockUseHealth() }));

const base = 'http://fixture.invalid/api/v1';
const N = `${base}/integrations/niyantran`;
beforeEach(() => {
  setApiBaseUrl(base);
  mockUseAuth.mockReturnValue({ user: { id: 'builder-1', email: 'dev@example.com', role: 'builder' }, logout: vi.fn() });
  mockUseHealth.mockReturnValue({ health: null, loading: false, error: null, refetch: vi.fn() });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  clearAuthToken();
  setApiBaseUrl('');
});

const response = (data: unknown, status = 200) => ({
  ok: status < 400,
  status,
  statusText: '',
  json: async () => data,
});
const text = (html: string) => html.replace(/<!-- -->/g, '');
type Element = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}
const label = (element: Element) => ([] as unknown[]).concat(element.props.children).filter((c) => typeof c === 'string').join('');
const buttons = (tree: ReactNode) => elements(tree).filter((element) => element.type === Button || element.type === 'button');
const findButton = (tree: ReactNode, name: string) => buttons(tree).find((element) => label(element).includes(name));

// Fixtures shaped like the B2 routes (app/api/routes/niyantran.py) and the local stack's
// observed replies (.scratch/integration-research-2026-12-09/observed-niyantran-samples.json).
const SHA = 'a'.repeat(64);
const linkedStatus: NiyantranStatus = normalizeStatus({
  mode: 'local_test_account',
  provider: 'niyantran',
  base_url: 'http://127.0.0.1:5050',
  web_url: 'http://127.0.0.1:5174',
  configured: true,
  configuration_error: null,
  linked: true,
  account: {
    subject: '6b190cd5f6509e5e910625b2',
    email: 'niyantran.dev903@localhost.invalid',
    name: 'Demo Developer',
    role: 'User',
    linked_at: '2026-12-09T08:00:00Z',
    last_verified_at: '2026-12-09T08:00:00Z',
    token_expires_at: '2026-12-09T20:00:00Z',
    relink_required: false,
  },
  reachable: true,
  live_verified: false,
});
const STANDIN_REVIEW =
  "Parikshak Assessment: PASS (Score: 100/100) - Stand-in checks passed — not an independent review\nSummary:\nLOCAL PARIKSHAK STAND-IN — not an independent review. Deterministic packet-sections-v1 checks passed.";
const observation = (overrides: Record<string, unknown> = {}) => ({
  schema: 'niyantran-observation/1',
  fetched_at: '2026-12-09T08:12:14Z',
  external_id: '6b190cd6f6509e5e910625d1',
  display_id: 'T-TSK-MXH28Z2J-7Q2D',
  task_status: 'In Progress',
  progress: 40,
  due_date: '2026-12-17',
  submission: null,
  parikshak: { state: 'not_submitted', verdict: null, score: null, standin: false, label: null },
  ...overrides,
});
const statusView = (obs: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  builder_task_id: 'task-1',
  provider: 'niyantran',
  external_ref: 'niyantran:T-TSK-MXH28Z2J-7Q2D',
  external_id: obs.external_id,
  display_id: obs.display_id,
  source_sha256: SHA,
  imported_at: '2026-12-09T08:00:00Z',
  last_synced_at: '2026-12-09T08:12:14Z',
  web_link: 'http://127.0.0.1:5174/tasks/6b190cd6f6509e5e910625d1',
  live: true,
  reason: null,
  message: null,
  changed: false,
  observation: obs,
  submission_ready: {
    accepted_coding_run_id: 'run-1',
    next_action: 'submission',
    can_submit: true,
    can_resubmit: false,
    blockers: [],
  },
  last_action: null,
  poll: { interval_seconds: 3, timeout_seconds: 120 },
  ...extra,
});
const pendingObs = observation({
  task_status: 'Submitted for Review',
  submission: { id: 'sub-1', status: 'Pending', created_at: '2026-12-09T08:12:11Z', resubmitted_at: null },
  parikshak: { state: 'awaiting_review', verdict: null, score: null, summary: null, reviewed_at: null, standin: false, submission_status: 'Pending' },
});
const approvedObs = observation({
  task_status: 'Completed',
  progress: 100,
  submission: { id: 'sub-1', status: 'Approved', created_at: '2026-12-09T08:12:11Z', resubmitted_at: null },
  parikshak: {
    state: 'approved',
    verdict: 'PASS',
    score: 100,
    readiness: 'Stand-in checks passed — not an independent review',
    summary: STANDIN_REVIEW,
    reviewed_at: '2026-12-09T08:12:13.701Z',
    decided_by: 'parikshak',
    standin: true,
    label: STAND_IN_LABEL,
    submission_status: 'Approved',
  },
});
const rejectedObs = observation({
  submission: { id: 'sub-2', status: 'Rejected', created_at: '2026-12-09T08:12:13Z', resubmitted_at: null },
  parikshak: { state: 'revisions_requested', verdict: 'PARTIAL', score: 69, summary: 'Parikshak Assessment: PARTIAL', reviewed_at: '2026-12-09T08:12:16Z', decided_by: 'parikshak', standin: false },
});
const myTask = (overrides: Partial<NiyantranMyTask> = {}): NiyantranMyTask => ({
  external_id: '6b190cd6f6509e5e910625d1',
  display_id: 'T-TSK-MXH28Z2J-7Q2D',
  title: 'Fix arithmetic addition in the calculator module',
  status: 'Approved',
  priority: 'High',
  due_date: '2026-12-17',
  department: 'Builder Demo Engineering',
  assignee: { name: 'Demo Developer', email: 'niyantran.dev903@localhost.invalid' },
  latest_submission: null,
  already_imported_task_id: null,
  importable: true,
  source_sha256: SHA,
  web_link: 'http://127.0.0.1:5174/tasks/6b190cd6f6509e5e910625d1',
  ...overrides,
});
const accepted: RunsView = { status: 'ready', runs: [{ id: 'run-1', status: 'accepted_local_review', review_decision: 'accept' }] };

// ---------------------------------------------------------------- services

describe('Niyantran service contract (mocked fetch)', () => {
  it('reads the status, links once with the password in the body only, and unlinks', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(response({ mode: 'off', base_url: null, web_url: null, linked: false, account: null, reachable: null }))
      .mockResolvedValueOnce(response({ mode: 'local_test_account', base_url: 'http://127.0.0.1:5050', web_url: null, linked: true, account: { subject: 's1', email: 'dev@localhost.invalid', name: 'Demo Developer', role: 'User', relink_required: false } }))
      .mockResolvedValueOnce(response({ linked: false, account: null, removed: 1 }));
    vi.stubGlobal('fetch', fetcher);
    expect(await niyantranApi.status()).toEqual(OFF_STATUS);
    const linked = await niyantranApi.link('  dev@localhost.invalid ', 'secret pass ');
    expect(linked.linked).toBe(true);
    expect(linked.account?.name).toBe('Demo Developer');
    await niyantranApi.unlink();
    const calls = fetcher.mock.calls.map(([url, options]) => [String(url).replace(base, ''), options.method ?? 'GET']);
    expect(calls).toEqual([
      ['/integrations/niyantran/status', 'GET'],
      ['/integrations/niyantran/link', 'POST'],
      ['/integrations/niyantran/link', 'DELETE'],
    ]);
    // The email is trimmed; the password is sent exactly as typed (Niyantran compares it exactly).
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ email: 'dev@localhost.invalid', password: 'secret pass ' });
    expect(new Headers(fetcher.mock.calls[1][1].headers).get('Content-Type')).toBe('application/json');
  });

  it('keeps the Builder session on a coded external 401, ends it on Builder’s own 401', async () => {
    setAuthToken('builder-session');
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(response({ detail: 'Niyantran refused these credentials.', code: 'niyantran_invalid_credentials' }, 401))
      .mockResolvedValueOnce(response({ detail: 'Invalid or expired authentication token' }, 401));
    vi.stubGlobal('fetch', fetcher);
    const failure = await niyantranApi.link('dev@localhost.invalid', 'wrong').catch((error) => error);
    expect(failure).toBeInstanceOf(ApiError);
    expect(niyantranErrorText(failure)).toBe('Niyantran refused these credentials.');
    expect(getAuthToken()).toBe('builder-session');
    await niyantranApi.status().catch(() => undefined);
    expect(getAuthToken()).toBeNull();
  });

  it('shows the server’s own words for refusals, with fallbacks for bare codes', () => {
    const coded = (status: number, data: unknown) => new ApiError(status, 'HTTP Error', data);
    expect(niyantranErrorText(coded(400, { detail: 'The local Niyantran did not accept that email and password.', code: 'niyantran_invalid_credentials' }))).toBe(
      'The local Niyantran did not accept that email and password.',
    );
    expect(niyantranErrorText(coded(409, { code: 'niyantran_relink_required' }))).toContain('Link your local test account again');
    expect(niyantranErrorText(coded(409, { code: 'something_new' }))).toBe('HTTP Error (something_new)');
    expect(niyantranErrorText('nope')).toBe('Request failed. Refresh to check its outcome.');
  });

  it('maps a status failure: off is an answer, 404 means no integration, 403 a candidate', () => {
    expect(integrationFailure(new ApiError(503, 'off', { code: 'integration_disabled', detail: 'off' }))).toEqual({ status: 'ready', value: OFF_STATUS });
    expect(integrationFailure(new ApiError(404, 'Not Found', { detail: 'Not Found' }))).toMatchObject({ status: 'unavailable', reason: 'not_supported' });
    expect(integrationFailure(new ApiError(403, 'no', { detail: 'This action requires a builder account.' }))).toMatchObject({ status: 'unavailable', reason: 'forbidden' });
    expect(integrationFailure(new ApiError(0, 'Network failure.'))).toEqual({ status: 'error', message: 'Network failure.' });
  });

  it('normalises my tasks, keeping only valid digests and the server’s importable answer', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      response([
        { external_id: 'e1', display_id: 'T-1', title: 'One', status: 'Pending', priority: 'High', due_date: '2026-12-17', department: 'Eng', assignee: { name: 'Dev', email: 'dev@localhost.invalid' }, latest_submission: null, already_imported_task_id: null, importable: true, source_sha256: SHA, web_link: 'http://127.0.0.1:5174/tasks/e1' },
        { external_id: 'e2', title: 'Two', status: 'Completed', latest_submission: { id: 's2', status: 'Approved', parikshak_status: 'PASS', parikshak_state: 'approved' }, importable: false, source_sha256: 'not-a-digest' },
        { title: 'No id' },
      ]),
    );
    vi.stubGlobal('fetch', fetcher);
    const tasks = await niyantranApi.myTasks();
    expect(fetcher.mock.calls[0][0]).toBe(`${N}/my-tasks`);
    expect(tasks).toHaveLength(2);
    expect(tasks[0]).toMatchObject({ display_id: 'T-1', importable: true, source_sha256: SHA, department: 'Eng' });
    expect(tasks[1]).toMatchObject({ display_id: 'e2', importable: false, source_sha256: null, priority: null });
    expect(tasks[1].latest_submission).toEqual({
      id: 's2',
      status: 'Approved',
      parikshak_status: 'PASS',
      parikshak_state: 'approved',
      // No stand-in flag or label in the row: an independent verdict as far as Builder knows.
      parikshak_standin: false,
    });
    expect(normalizeMyTasks({ tasks: [{ external_id: 'x' }] })).toHaveLength(1);
    expect(normalizeMyTasks('garbage')).toEqual([]);
  });

  it('imports with an Idempotency-Key that survives a lost answer and changes after a definite one', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('network down'))
      .mockResolvedValueOnce(response({ detail: 'Bad Gateway' }, 502))
      .mockResolvedValueOnce(response({ already_imported: false, task_id: 'task-9', task: { id: 'task-9' }, import: {} }, 201))
      .mockResolvedValueOnce(response({ detail: 'Changed', code: 'niyantran_task_changed' }, 409))
      .mockResolvedValueOnce(response({ detail: 'Niyantran reported a server error.', code: 'niyantran_error' }, 502))
      .mockResolvedValueOnce(response({ already_imported: true, task_id: 'task-9' }));
    vi.stubGlobal('fetch', fetcher);
    const body = importRequestBody({ ...emptyImportForm(), module_ids: ['builder-workflow'] }, myTask());
    const send = () => niyantranApi.importTask('builder-import', 'e-key', body);
    await expect(send()).rejects.toMatchObject({ status: 0 });
    await expect(send()).rejects.toMatchObject({ status: 502 });
    expect(importedTaskId(await send())).toBe('task-9');
    await expect(send()).rejects.toMatchObject({ status: 409 });
    await expect(send()).rejects.toMatchObject({ status: 502 });
    await send();
    const keys = fetcher.mock.calls.map(([, options]) => new Headers(options.headers).get('Idempotency-Key'));
    expect(fetcher.mock.calls[0][0]).toBe(`${N}/tasks/e-key/import`);
    expect(keys.every((key) => key && /^[A-Za-z0-9_.:-]{8,60}$/.test(key))).toBe(true);
    // Lost answer and an uncoded 5xx: same request, same key. Success, a coded 4xx or a coded
    // 5xx (the server decided and recorded it): the next request gets a new key.
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).toBe(keys[0]);
    expect(keys[3]).not.toBe(keys[2]);
    expect(keys[4]).not.toBe(keys[3]);
    expect(keys[5]).not.toBe(keys[4]);
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({
      module_ids: ['builder-workflow'],
      project: null,
      expected_source_sha256: SHA,
    });
  });

  it('reads the B2 task status: observation, readiness, last action, live flag and web link', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      response(
        statusView(approvedObs, {
          last_action: { id: 'a1', action: 'submission', status: 'sent', external_submission_id: 'sub-1', trace_id: 'trace-1', created_at: '2026-12-09T08:12:11Z' },
          submission_ready: { accepted_coding_run_id: 'run-1', next_action: null, can_submit: false, can_resubmit: false, blockers: ['niyantran_already_approved'] },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetcher);
    const status = await niyantranApi.taskStatus('task/1');
    expect(fetcher.mock.calls[0][0]).toBe(`${N}/tasks/task%2F1/status`);
    expect(status).toMatchObject({
      external_id: '6b190cd6f6509e5e910625d1',
      display_id: 'T-TSK-MXH28Z2J-7Q2D',
      task_status: 'Completed',
      progress: 100,
      fetched_at: '2026-12-09T08:12:14Z',
      web_link: 'http://127.0.0.1:5174/tasks/6b190cd6f6509e5e910625d1',
      live: true,
      submission: { id: 'sub-1', status: 'Approved', resubmitted_at: null },
    });
    expect(status.parikshak).toMatchObject({ status: 'PASS', state: 'approved', score: 100, stand_in: true, decided_by: 'parikshak' });
    expect(status.parikshak?.review).toContain('LOCAL PARIKSHAK STAND-IN');
    expect(status.readiness).toEqual({ accepted_coding_run_id: 'run-1', next_action: null, can_submit: false, can_resubmit: false, blockers: ['niyantran_already_approved'] });
    expect(status.last_action).toMatchObject({ action: 'submission', status: 'sent', external_submission_id: 'sub-1', trace_id: 'trace-1', replayed: false });
    // A not-yet-submitted task has no Parikshak block to show.
    expect(normalizeTaskStatus(statusView(observation())).parikshak).toBeNull();
  });

  it('posts exactly the previewed progress note and treats a replayed failure as a failure', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(response({ action: { action: 'progress_note', status: 'sent', trace_id: 't' }, progress: { id: 'p1' }, replayed: false }))
      .mockResolvedValueOnce(response({ action: { action: 'progress_note', status: 'failed' }, replayed: true }));
    vi.stubGlobal('fetch', fetcher);
    const request = progressRequest({ progress_percentage: 40, notes: ' Plan approved; work started. ', achievements: 'Tests drafted', blockers: '  ' });
    const sent = await niyantranApi.postProgress('builder-progress', 'task-1', request);
    expect(sent).toMatchObject({ action: 'progress_note', status: 'sent', replayed: false });
    expect(fetcher.mock.calls[0][0]).toBe(`${N}/tasks/task-1/progress`);
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({
      progress_percentage: 40,
      notes: 'Plan approved; work started.',
      achievements: 'Tests drafted',
      blockers: 'None',
      confirm: true,
    });
    expect(new Headers(fetcher.mock.calls[0][1].headers).get('Idempotency-Key')).toBeTruthy();
    const replay = await niyantranApi.postProgress('builder-progress', 'task-1', request).catch((error) => error);
    expect(replay).toBeInstanceOf(NiyantranActionFailed);
    expect(writeOutcomeUncertain(replay)).toBe(false);
  });

  it('previews (optionally with a GitHub link) and submits what was previewed', async () => {
    const preview = {
      action: 'submission',
      method: 'POST',
      path: '/api/submissions',
      payload: { task: '6b190cd6f6509e5e910625d1', githubLink: 'https://github.com/demo/calc', notes: 'REVIEW_PACKET:\n- x\n\nCODE_PACKET:\n- y  ' },
      notes: 'REVIEW_PACKET:\n- x\n\nCODE_PACKET:\n- y  ',
      notes_sha256: SHA,
      word_count: 6,
      sections: ['REVIEW_PACKET:', 'CODE_PACKET:'],
      changed_files: [{ path: 'calculator.py', added: 3, removed: 1 }],
      tests: { total: 2, passed: 2, failed: 0 },
      coding_run_id: 'run-1',
      github_link: 'https://github.com/demo/calc',
      github_link_source: 'provided',
      niyantran_status: 'In Progress',
    };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(response(preview))
      .mockResolvedValueOnce(response({ action: { action: 'submission', status: 'sent', external_submission_id: 'sub-1', trace_id: 'tr' }, submission: { id: 'sub-1', status: 'Pending' }, notes_sha256: SHA, replayed: false }, 200));
    vi.stubGlobal('fetch', fetcher);
    const shown = await niyantranApi.previewSubmission('task-1', ' https://github.com/demo/calc ');
    expect(fetcher.mock.calls[0][0]).toBe(`${N}/tasks/task-1/preview-submission?github_link=https%3A%2F%2Fgithub.com%2Fdemo%2Fcalc`);
    // The notes are kept byte for byte, trailing spaces included.
    expect(shown.notes).toBe('REVIEW_PACKET:\n- x\n\nCODE_PACKET:\n- y  ');
    expect(shown).toMatchObject({ action: 'submission', notes_sha256: SHA, github_link_source: 'provided', coding_run_id: 'run-1', tests: { total: 2, passed: 2, failed: 0 } });
    expect(shown.changed_files).toEqual([{ path: 'calculator.py', added: 3, removed: 1 }]);
    const result = await niyantranApi.submit('builder-submit', 'task-1', shown);
    expect(result).toMatchObject({ external_submission_id: 'sub-1', status: 'sent' });
    expect(fetcher.mock.calls[1][0]).toBe(`${N}/tasks/task-1/submit`);
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({
      confirm: true,
      github_link: 'https://github.com/demo/calc',
      expected_notes_sha256: SHA,
    });
  });

  it('builds the submit body: the run link is never sent as a typed link; digests must be SHA-256', () => {
    const preview = normalizePreview({ action: 'resubmission', notes: 'n', notes_sha256: 'short', github_link: 'http://127.0.0.1:5173/#/coding?run=r', github_link_source: 'builder_run' });
    expect(preview.action).toBe('resubmission');
    expect(preview.notes_sha256).toBeNull();
    expect(submitRequest(preview)).toEqual({ confirm: true });
    expect(previewedLink(preview)).toBe('');
    expect(normalizePreview({ payload: { notes: 'from payload', githubLink: '' } })).toMatchObject({ notes: 'from payload', github_link: '', word_count: 2 });
  });

  it('downloads the proposed BIQOS snapshot bytes unchanged from /status/snapshot', async () => {
    const bytes = '{"schema_version":"builder-status-snapshot/0.1-proposed","sha256":"x"}';
    const fetcher = vi.fn().mockResolvedValue(new Response(bytes, { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);
    const anchor = { href: '', download: '', click: vi.fn() };
    vi.stubGlobal('document', { createElement: () => anchor });
    const created: Blob[] = [];
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      created.push(blob as Blob);
      return 'blob:snapshot';
    });
    vi.useFakeTimers();
    await downloadStatusSnapshot('task 1');
    expect(fetcher.mock.calls[0][0]).toBe(`${base}/status/snapshot?task_id=task%201`);
    expect(anchor).toMatchObject({ href: 'blob:snapshot', download: 'status-snapshot-task_1.json' });
    expect(anchor.click).toHaveBeenCalled();
    expect(await created[0].text()).toBe(bytes);
    createObjectURL.mockRestore();
    expect(statusSnapshotPath('a/b')).toBe('/status/snapshot?task_id=a%2Fb');
    expect(statusSnapshotFilename('abc-123')).toBe('status-snapshot-abc-123.json');
  });
});

// ---------------------------------------------------------------- gates

describe('Panel gates', () => {
  const ready = normalizeTaskStatus(statusView(observation()));
  const input = (overrides: Record<string, unknown> = {}) => ({ integration: linkedStatus, status: ready, canAct: true, archived: false, ...overrides });

  it('allows a progress note only for a linked creator/assignee while Niyantran is not reviewing', () => {
    expect(progressGate(input())).toEqual({ enabled: true, reasons: [] });
    expect(progressGate(input({ integration: null })).reasons).toContain('The Niyantran connection status has not loaded; refresh it first.');
    expect(progressGate(input({ integration: OFF_STATUS })).reasons).toContain('The Niyantran integration is off on this server.');
    expect(progressGate(input({ integration: { ...linkedStatus, linked: false, account: null } })).reasons).toContain(
      'Link your Niyantran local test account in Settings → Connected accounts.',
    );
    expect(progressGate(input({ integration: { ...linkedStatus, account: { ...linkedStatus.account!, relink_required: true } } })).reasons[0]).toContain('link your local test account again');
    expect(progressGate(input({ integration: { ...linkedStatus, configured: false, configuration_error: 'niyantran_token_key_missing' } })).reasons[0]).toContain('NIYANTRAN_TOKEN_KEY');
    expect(progressGate(input({ canAct: false })).reasons).toContain('Only the task creator or its assigned builder can post progress notes.');
    expect(progressGate(input({ archived: true })).reasons).toContain('Restore the archived task first.');
    for (const taskStatus of ['Submitted for Review', 'Completed', 'Closed'])
      expect(progressGate(input({ status: { ...ready, task_status: taskStatus } })).enabled).toBe(false);
    const other = { ...ready, assignee: { name: 'Other', email: 'other@localhost.invalid' } };
    expect(progressGate(input({ status: other })).reasons[0]).toContain('is not this task’s Niyantran assignee'.replace('’', "'"));
    expect(linkUsable(linkedStatus)).toBe(true);
    expect(linkUsable(OFF_STATUS)).toBe(false);
  });

  it('without server readiness, submitting needs an accepted run and a submittable Niyantran state', () => {
    const plain = { ...ready, readiness: null };
    expect(submitGate({ ...input({ status: plain }), runs: accepted })).toEqual({ action: 'submission', enabled: true, reasons: [] });
    expect(submitGate({ ...input({ status: plain }), runs: { status: 'ready', runs: [{ id: 'r', status: 'completed_pending_review' }] } }).reasons).toEqual([
      'No coding run of this task has been accepted in local review yet. Submitting needs a run accepted by a different reviewer.',
    ]);
    expect(submitGate({ ...input({ status: plain }), runs: { status: 'loading' } }).reasons).toEqual(["Checking this task's coding runs…"]);
    expect(submitGate({ ...input({ status: plain }), runs: { status: 'unavailable', message: 'No Coding Runtime.' } }).reasons).toEqual([
      'An accepted coding run cannot be confirmed: No Coding Runtime.',
    ]);
    const pending = normalizeTaskStatus({ ...statusView(pendingObs), submission_ready: null });
    expect(submitGate({ ...input({ status: pending }), runs: accepted }).reasons).toContain('A submission is already waiting for review in Niyantran.');
    const done = normalizeTaskStatus({ ...statusView(approvedObs), submission_ready: null });
    expect(submitGate({ ...input({ status: done }), runs: accepted }).reasons[0]).toContain('there is nothing to submit');
    const rejected = normalizeTaskStatus({ ...statusView(rejectedObs), submission_ready: null });
    expect(submitGate({ ...input({ status: rejected }), runs: accepted })).toEqual({ action: 'resubmission', enabled: true, reasons: [] });
    const notSubmittable = { ...plain, task_status: 'Pending Validation' };
    expect(submitGate({ ...input({ status: notSubmittable }), runs: accepted }).enabled).toBe(false);
  });

  it('with server readiness, its next action and blockers decide (no duplicate link reasons)', () => {
    const blocked = normalizeTaskStatus(
      statusView(rejectedObs, {
        submission_ready: { accepted_coding_run_id: null, next_action: 'resubmission', can_submit: false, can_resubmit: false, blockers: ['accepted_coding_run_required', 'niyantran_link_required'] },
      }),
    );
    // The client's own run list says "accepted", but the server knows the run is for an older plan.
    const gate = submitGate({ ...input({ status: blocked }), runs: accepted });
    expect(gate.action).toBe('resubmission');
    expect(gate.enabled).toBe(false);
    expect(gate.reasons).toEqual([
      "No coding run of this task's current approved plan has been accepted in local review yet. Submitting needs a run accepted by a different reviewer.",
      'Link your Niyantran local test account in Settings → Connected accounts.',
    ]);
    const unlinked = submitGate({ ...input({ status: blocked, integration: { ...linkedStatus, linked: false, account: null } }), runs: accepted });
    expect(unlinked.reasons.filter((reason) => reason.includes('Link your Niyantran'))).toHaveLength(1);
    const readyToResubmit = normalizeTaskStatus(
      statusView(rejectedObs, { submission_ready: { accepted_coding_run_id: 'run-2', next_action: 'resubmission', can_submit: false, can_resubmit: true, blockers: [] } }),
    );
    expect(submitGate({ ...input({ status: readyToResubmit }), runs: { status: 'loading' } })).toEqual({ action: 'resubmission', enabled: true, reasons: [] });
    const unknown = normalizeTaskStatus(statusView(observation(), { submission_ready: { next_action: 'submission', can_submit: false, blockers: ['brand_new_rule'] } }));
    expect(submitGate({ ...input({ status: unknown }), runs: accepted }).reasons).toEqual(['Not ready: brand new rule.']);
  });

  it("names the spec's unaccepted stories with the server's count (D-A15, IR-7)", () => {
    const stories = { accepted: 1, total: 2, text: '1 of 2 stories accepted' };
    const gated = normalizeTaskStatus(
      statusView(observation(), {
        submission_ready: { accepted_coding_run_id: null, next_action: 'submission', can_submit: false, can_resubmit: false, blockers: ['spec_stories_not_accepted'], stories },
      }),
    );
    expect(gated.readiness?.stories).toEqual(stories);
    expect(submitGate({ ...input({ status: gated }), runs: accepted }).reasons).toEqual([
      `1 of 2 stories accepted. ${READINESS_TEXT.spec_stories_not_accepted}`,
    ]);
    // Without the count (or with a malformed one) the fixed text stands alone.
    const bare = normalizeTaskStatus(
      statusView(observation(), {
        submission_ready: { next_action: 'submission', can_submit: false, blockers: ['spec_stories_not_accepted'], stories: { accepted: '1', total: 2, text: 'x' } },
      }),
    );
    expect(bare.readiness?.stories).toBeUndefined();
    expect(submitGate({ ...input({ status: bare }), runs: accepted }).reasons).toEqual([READINESS_TEXT.spec_stories_not_accepted]);
  });
});

// ---------------------------------------------------------------- progress preview / confirm

describe('Progress note preview and confirm', () => {
  const draft = { progress_percentage: 40 as number | '', notes: 'Plan approved.', achievements: 'Tests drafted.', blockers: 'None' };

  it('checks the form before any preview', () => {
    expect(progressProblems(draft)).toEqual([]);
    expect(progressProblems({ ...draft, progress_percentage: 0 })).toEqual([]);
    for (const value of ['', 91, 100, -1, 12.5] as (number | '')[])
      expect(progressProblems({ ...draft, progress_percentage: value })[0]).toContain('whole number from 0 to 90');
    expect(progressProblems({ ...draft, notes: '  ', achievements: '' })).toEqual(['Write the progress notes.', 'Write what was achieved.']);
    expect(progressProblems({ ...draft, notes: 'x'.repeat(2001) })).toEqual(['Notes can have at most 2000 characters.']);
    expect(progressProblems({ ...draft, blockers: 'Waiting on lead@example.com' })).toEqual(['Remove email addresses from blockers.']);
  });

  it('shows exactly the request it sends and confirms with one action', () => {
    const request = progressRequest({ ...draft, notes: '  Plan approved.\nWork started. ' });
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    const tree = ProgressPreviewDialog({ request, displayId: 'T-TSK-1', busy: false, onConfirm, onClose });
    const html = text(renderToStaticMarkup(tree));
    expect(html).toMatch(/role="dialog" aria-modal="true" aria-labelledby="niyantran-progress-preview-title"/);
    expect(html).toContain('Confirm progress note');
    expect(html).toContain('>T-TSK-1<');
    expect(html).toContain('>40%<');
    expect(html).toContain('Plan approved.\nWork started.');
    expect(html).toContain('Builder never sends 100%');
    (findButton(tree, 'Confirm and post')?.props.onClick as () => void)();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    (findButton(tree, 'Back to edit')?.props.onClick as () => void)();
    expect(onClose).toHaveBeenCalled();
    expect(text(renderToStaticMarkup(ProgressPreviewDialog({ request, displayId: null, busy: true, onConfirm, onClose })))).toMatch(
      /disabled=""[^>]*>.*Confirm and post/,
    );
  });
});

// ---------------------------------------------------------------- submission preview / confirm

describe('Submission preview dialog', () => {
  const preview = (overrides: Partial<NiyantranSubmissionPreview> = {}): NiyantranSubmissionPreview => ({
    ...normalizePreview({
      action: 'submission',
      method: 'POST',
      path: '/api/submissions',
      notes: 'Builder submission for Niyantran task T-1.\n\nREVIEW_PACKET:\n- Plan: approved.\n\nCODE_PACKET:\n- Tests: 2 passed, 0 failed.',
      notes_sha256: SHA,
      word_count: 17,
      tests: { total: 2, passed: 2, failed: 0 },
      coding_run_id: 'run-1',
      github_link: 'http://127.0.0.1:5173/#/coding?run=run-1',
      github_link_source: 'builder_run',
      payload: { task: 'e1', githubLink: 'http://127.0.0.1:5173/#/coding?run=run-1', notes: '…' },
    }),
    ...overrides,
  });
  const props = (overrides: Record<string, unknown> = {}) => ({
    preview: preview(),
    link: '',
    linkProblem: null,
    busy: false,
    repreviewing: false,
    onLink: vi.fn(),
    onRepreview: vi.fn(),
    onConfirm: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  });

  it('shows the exact notes, link, digest and payload, then confirms', () => {
    const p = props();
    const tree = SubmissionPreviewDialog(p);
    const html = text(renderToStaticMarkup(tree));
    expect(html).toContain('Confirm submission to Niyantran');
    expect(html).toContain('POST /api/submissions');
    expect(html).toContain('REVIEW_PACKET:\n- Plan: approved.\n\nCODE_PACKET:');
    expect(html).toContain('http://127.0.0.1:5173/#/coding?run=run-1');
    expect(html).toContain('The Builder coding run link.');
    expect(html).toContain(SHA);
    expect(html).toContain('2 passed, 0 failed (of 2)');
    expect(html).toContain('Full request payload (JSON)');
    const confirm = findButton(tree, 'Confirm and submit');
    expect(confirm?.props.disabled).toBe(false);
    (confirm?.props.onClick as () => void)();
    expect(p.onConfirm).toHaveBeenCalledTimes(1);
  });

  it('refuses to confirm a changed link until it is previewed again', () => {
    const p = props({ link: 'https://github.com/demo/calc' });
    const tree = SubmissionPreviewDialog(p);
    expect(findButton(tree, 'Confirm and submit')?.props.disabled).toBe(true);
    expect(findButton(tree, 'Preview with this link')?.props.disabled).toBe(false);
    expect(text(renderToStaticMarkup(tree))).toContain('Preview the changed link before confirming.');
    const provided = preview({ github_link: 'https://github.com/demo/calc', github_link_source: 'provided' });
    expect(findButton(SubmissionPreviewDialog(props({ preview: provided, link: 'https://github.com/demo/calc' })), 'Confirm and submit')?.props.disabled).toBe(false);
    const invalid = text(renderToStaticMarkup(SubmissionPreviewDialog(props({ link: 'x', linkProblem: 'Use an https://github.com link.' }))));
    expect(invalid).toMatch(/role="alert"[^>]*>Use an https:\/\/github.com link\./);
  });

  it('labels a resubmission and blocks empty notes', () => {
    const html = text(renderToStaticMarkup(SubmissionPreviewDialog(props({ preview: preview({ action: 'resubmission' }) }))));
    expect(html).toContain('Confirm resubmission to Niyantran');
    expect(html).toContain('Confirm and resubmit');
    const empty = SubmissionPreviewDialog(props({ preview: preview({ notes: '  ' }) }));
    expect(findButton(empty, 'Confirm and submit')?.props.disabled).toBe(true);
    expect(text(renderToStaticMarkup(empty))).toContain('The server returned no notes to send.');
  });

  it('reports the outcome of a submission and of failures', () => {
    expect(submittedText({ action: 'submission' }, { action: 'submission', status: 'sent', external_submission_id: 'sub-1', trace_id: 't', created_at: null, replayed: false })).toBe(
      'Submitted to Niyantran (submission sub-1). Niyantran now runs its Parikshak review.',
    );
    expect(submittedText({ action: 'resubmission' }, { action: 'resubmission', status: 'sent', external_submission_id: null, trace_id: null, created_at: null, replayed: true })).toContain(
      'nothing new was sent',
    );
    const lost = writeFailureText('Not submitted', new ApiError(0, 'Network failure.'));
    expect(lost).toContain('The outcome is uncertain');
    const unreachable = new ApiError(503, 'x', { detail: 'Niyantran did not answer in time.', code: 'niyantran_unreachable' });
    expect(writeFailureText('Not submitted', unreachable)).toContain('uncertain');
    const refused = new ApiError(409, 'x', { detail: 'Niyantran already has a submission for this task.', code: 'niyantran_duplicate_submission' });
    expect(writeFailureText('Not submitted', refused)).toBe('Not submitted: Niyantran already has a submission for this task.');
  });
});

// ---------------------------------------------------------------- polling

describe('Status polling after a submission', () => {
  const pending = normalizeTaskStatus(statusView(pendingObs));
  const approved = normalizeTaskStatus(statusView(approvedObs));

  it('checks every 3 s, one at a time, and stops at a final result', async () => {
    vi.useFakeTimers();
    let resolveSecond: (value: typeof pending) => void = () => {};
    const load = vi
      .fn()
      .mockResolvedValueOnce(pending)
      .mockImplementationOnce(() => new Promise((resolve) => (resolveSecond = resolve)));
    const onStatus = vi.fn();
    const onEnd = vi.fn();
    startStatusPolling({ load, onStatus, onEnd });
    expect(STATUS_POLL_INTERVAL_MS).toBe(3000);
    await vi.advanceTimersByTimeAsync(2999);
    expect(load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(onStatus).toHaveBeenLastCalledWith(pending, 1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(load).toHaveBeenCalledTimes(2);
    // A slow check is never overlapped by the next one.
    await vi.advanceTimersByTimeAsync(9000);
    expect(load).toHaveBeenCalledTimes(2);
    resolveSecond(approved);
    await vi.advanceTimersByTimeAsync(0);
    expect(onEnd).toHaveBeenCalledWith('final', undefined);
    await vi.advanceTimersByTimeAsync(60000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('gives up after 120 s (40 checks) and reports the timeout', async () => {
    vi.useFakeTimers();
    const load = vi.fn().mockResolvedValue(pending);
    const onEnd = vi.fn();
    startStatusPolling({ load, onStatus: vi.fn(), onEnd });
    expect(STATUS_POLL_LIMIT_MS).toBe(120000);
    await vi.advanceTimersByTimeAsync(119999);
    expect(onEnd).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(40);
    expect(onEnd).toHaveBeenCalledWith('timeout', undefined);
    await vi.advanceTimersByTimeAsync(30000);
    expect(load).toHaveBeenCalledTimes(40);
  });

  it('retries lost or server-side failures, stops for good on refusals and when stopped', async () => {
    vi.useFakeTimers();
    const load = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, 'Network failure.'))
      .mockRejectedValueOnce(new ApiError(502, 'x', { code: 'niyantran_error' }))
      .mockRejectedValueOnce(new ApiError(409, 'x', { code: 'niyantran_relink_required' }));
    const onRetry = vi.fn();
    const onEnd = vi.fn();
    startStatusPolling({ load, onStatus: vi.fn(), onEnd, onRetry });
    await vi.advanceTimersByTimeAsync(9000);
    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(onEnd).toHaveBeenCalledWith('failed', expect.objectContaining({ status: 409 }));
    await vi.advanceTimersByTimeAsync(9000);
    expect(load).toHaveBeenCalledTimes(3);

    const quiet = vi.fn().mockResolvedValue(pending);
    const ended = vi.fn();
    const stop = startStatusPolling({ load: quiet, onStatus: vi.fn(), onEnd: ended });
    await vi.advanceTimersByTimeAsync(3000);
    stop();
    await vi.advanceTimersByTimeAsync(60000);
    expect(quiet).toHaveBeenCalledTimes(1);
    expect(ended).not.toHaveBeenCalled();
    expect(pollRetryable(new ApiError(503, 'off', { code: 'integration_disabled' }))).toBe(false);
    expect(pollRetryable(new ApiError(429, 'slow down'))).toBe(true);
    expect(pollRetryable(new TypeError('x'))).toBe(true);
  });

  it('decides "finished" from the submission, offline review, and stale verdicts', () => {
    expect(reviewFinished(pending)).toBe(false);
    expect(reviewFinished(approved)).toBe(true);
    expect(reviewFinished(normalizeTaskStatus(statusView(rejectedObs)))).toBe(true);
    const offline = normalizeTaskStatus(
      statusView(observation({ task_status: 'Submitted for Review', submission: { id: 's', status: 'Pending' }, parikshak: { state: 'manual_review_pending', verdict: 'OFFLINE' } })),
    );
    expect(reviewFinished(offline)).toBe(true);
    // Niyantran's raw shape while a resubmission is reviewed: Pending next to the previous verdict.
    const resubmitted = normalizeTaskStatus({
      status: 'Submitted for Review',
      latest_submission: { id: 's', status: 'Pending', resubmitted_at: '2026-12-09T08:12:16.511Z', parikshak: { status: 'PARTIAL', score: 69, reviewed_at: '2026-12-09T08:12:16.419Z' } },
    });
    expect(resubmitted.task_status).toBe('Submitted for Review');
    expect(reviewFinished(resubmitted)).toBe(false);
    const rawOffline = normalizeTaskStatus({ latest_submission: { id: 's', status: 'Pending', parikshak: { status: 'PENDING', result: 'OFFLINE' } } });
    expect(reviewFinished(rawOffline)).toBe(true);
    // A verdict recorded well before the submit time is stale.
    const old = normalizeTaskStatus({ latest_submission: { id: 's', status: 'In Review', parikshak: { status: 'PASS', reviewed_at: '2026-12-09T08:00:00Z' } } });
    expect(reviewFinished(old, Date.parse('2026-12-09T08:10:00Z'))).toBe(false);
    expect(reviewFinished(old, Date.parse('2026-12-09T08:00:02Z'))).toBe(true);
  });
});

// ---------------------------------------------------------------- import modal mapping

describe('Import from Niyantran: mapping and list', () => {
  it('maps the form to the request body', () => {
    const form = { module_ids: ['builder-workflow', 'builder-workflow', 'coding'], mentor_email: ' lead@example.com ', project: { mode: 'none' as const } };
    expect(importRequestBody(form, myTask())).toEqual({
      module_ids: ['builder-workflow', 'coding'],
      mentor_email: 'lead@example.com',
      project: null,
      expected_source_sha256: SHA,
    });
    expect(importRequestBody({ ...form, mentor_email: '', project: { mode: 'link', id: 'proj-1' } }, myTask({ source_sha256: null }))).toEqual({
      module_ids: ['builder-workflow', 'coding'],
      project: { id: 'proj-1' },
    });
    expect(
      importRequestBody({ ...form, project: { mode: 'create', name: '  Calculator ', description: ' ', language: 'python', framework: 'fastapi' } }).project,
    ).toEqual({ create: { name: 'Calculator', description: null, language: 'python', framework: 'fastapi' } });
  });

  it('lists what the form still needs', () => {
    expect(importFormProblems(emptyImportForm())).toEqual(['Select at least one module context.']);
    expect(importFormProblems({ ...emptyImportForm(), module_ids: Array.from({ length: IMPORT_MODULES_MAX + 1 }, (_, i) => `m${i}`) })).toEqual([
      'Select at most 8 module contexts.',
    ]);
    expect(importFormProblems({ module_ids: ['m'], mentor_email: '', project: { mode: 'link', id: '' } })[0]).toContain('Choose one of your projects');
    expect(importFormProblems({ module_ids: ['m'], mentor_email: '', project: { mode: 'create', name: ' ', description: '', language: 'python', framework: 'fastapi' } })).toEqual([
      'Name the new project.',
    ]);
  });

  it('finds the imported task in the answer and explains tasks that cannot be imported', () => {
    expect(importedTaskId({ already_imported: true, task_id: 't1', task: { id: 't1' } })).toBe('t1');
    expect(importedTaskId({ task: { id: 't2' } })).toBe('t2');
    expect(importedTaskId({ id: 't3', title: 'A Builder task', module_ids: [] })).toBe('t3');
    expect(importedTaskId({ id: 'import-row' })).toBeNull();
    expect(importedTaskId(null)).toBeNull();
    expect(importBlocker(myTask())).toBeNull();
    expect(importBlocker(myTask({ already_imported_task_id: 'b1' }))).toBe('Already imported into Builder.');
    expect(importBlocker(myTask({ importable: false, status: 'Completed' }))).toContain('Not importable while its Niyantran status is Completed');
    expect(importBlocker(myTask({ importable: null, status: 'In Progress' }))).toBeNull();
    expect(importBlocker(myTask({ importable: null, status: 'Submitted for Review' }))).toContain('Submitted for Review');
  });

  it('formats references, dates and facts as Niyantran stored them', () => {
    expect(niyantranRef(myTask())).toBe('niyantran:T-TSK-MXH28Z2J-7Q2D');
    expect(niyantranRef(myTask({ display_id: 'has space' }))).toBe('niyantran:6b190cd6f6509e5e910625d1');
    expect(isNiyantranRef('niyantran:T-1')).toBe(true);
    expect(isNiyantranRef(' PMC-1')).toBe(false);
    expect(isNiyantranRef('niyantran:')).toBe(false);
    expect(niyantranDate('2026-12-17T00:00:00.000Z')).toBe('2026-12-17');
    expect(dueText(null)).toBe('No due date');
    expect(myTaskFacts(myTask())).toEqual([
      ['Status', 'Approved'],
      ['Priority', 'High'],
      ['Due', '2026-12-17'],
      ['Department', 'Builder Demo Engineering'],
    ]);
    expect(myTaskFacts(myTask({ priority: null, department: null, due_date: null }))).toEqual([
      ['Status', 'Approved'],
      ['Due', 'No due date'],
    ]);
    expect(submissionFacts(myTask())).toBeNull();
    expect(submissionFacts(myTask({ latest_submission: { id: 's', status: 'Rejected', parikshak_status: 'PARTIAL', parikshak_state: 'revisions_requested' } }))).toBe(
      'Latest submission: Rejected. Review: Parikshak PARTIAL.',
    );
    expect(safeWebLink('http://127.0.0.1:5174/tasks/x')).toBe('http://127.0.0.1:5174/tasks/x');
    expect(safeWebLink('javascript:alert(1)')).toBeNull();
    expect(importMentorProblem({ id: 'builder-1', email: 'me@example.com', display_name: 'Me', role: 'builder' }, 'builder-1')).toBe('you (task creator)');
    expect(importMentorProblem({ id: 'c', email: 'c@example.com', display_name: 'C', role: 'candidate' }, 'builder-1')).toBe('not a builder');
    expect(importMentorProblem({ id: 'b2', email: 'b@example.com', display_name: 'B', role: 'builder' }, 'builder-1')).toBeNull();
  });

  it('lists my tasks with status, due date, Import or the already imported Builder task', () => {
    const onChoose = vi.fn();
    const tasks = [
      myTask(),
      myTask({ external_id: 'e2', display_id: 'T-2', title: 'Already here', already_imported_task_id: 'builder-task-2' }),
      myTask({ external_id: 'e3', display_id: 'T-3', title: 'Done task', status: 'Completed', importable: false }),
    ];
    const state = { status: 'ready' as const, tasks };
    const html = text(
      renderToStaticMarkup(
        <StaticRouter location="/tasks">
          <MyTasksList state={state} onChoose={onChoose} onRetry={vi.fn()} />
        </StaticRouter>,
      ),
    );
    expect(html).toContain('aria-label="Your Niyantran tasks"');
    expect(html).toContain('Fix arithmetic addition in the calculator module');
    // Labelled facts instead of "Status Approved · Priority High · Due …".
    expect(html).toMatch(/<dt[^>]*>Status<\/dt><dd[^>]*>Approved<\/dd>/);
    expect(html).toMatch(/<dt[^>]*>Priority<\/dt><dd[^>]*>High<\/dd>/);
    expect(html).toMatch(/<dt[^>]*>Due<\/dt><dd[^>]*>2026-12-17<\/dd>/);
    expect(html).not.toContain(' · ');
    expect(html).toContain('aria-label="Import T-TSK-MXH28Z2J-7Q2D: Fix arithmetic addition in the calculator module"');
    expect(html).toContain('href="/tasks/builder-task-2"');
    expect(html).toContain('Already imported');
    expect(html).toContain('Not importable while its Niyantran status is Completed');
    expect(html).toMatch(/href="http:\/\/127.0.0.1:5174\/tasks\/6b190cd6f6509e5e910625d1" target="_blank" rel="noopener noreferrer"/);
    const tree = MyTasksList({ state, onChoose, onRetry: vi.fn() });
    (findButton(tree, 'Import')?.props.onClick as () => void)();
    expect(onChoose).toHaveBeenCalledWith(tasks[0]);
    expect(text(renderToStaticMarkup(<MyTasksList state={{ status: 'loading' }} onChoose={onChoose} onRetry={vi.fn()} />))).toContain('Loading your Niyantran tasks…');
    expect(text(renderToStaticMarkup(<MyTasksList state={{ status: 'ready', tasks: [] }} onChoose={onChoose} onRetry={vi.fn()} />))).toContain(
      'No Niyantran tasks are assigned to your linked account.',
    );
    const failed = text(renderToStaticMarkup(<MyTasksList state={{ status: 'error', message: 'Link your local Niyantran account in Settings first.' }} onChoose={onChoose} onRetry={vi.fn()} />));
    expect(failed).toMatch(/role="alert"[^>]*>Your Niyantran tasks could not load: Link your local Niyantran account/);
  });

  it('renders the import form with the shared module picker, mentor picker and project choice', () => {
    const registry = {
      registry_version: 'r1',
      schema_version: '1',
      scope: 'demo',
      modules: [{ id: 'builder-workflow', name: 'Builder workflow', purpose: 'Tasks', current_state: 'VERIFIED', owner: 'Builder', owner_source: '', verification: '', inputs: [], outputs: [], dependencies: [], boundaries: [] }],
    } as Registry;
    const props: ImportTaskFormProps = {
      task: myTask(),
      form: { module_ids: ['builder-workflow'], mentor_email: '', project: { mode: 'create', name: 'Calc', description: '', language: 'python', framework: 'fastapi' } },
      registry: { status: 'ready', value: registry },
      projects: { status: 'ready', value: [] },
      viewerId: 'builder-1',
      busy: false,
      problems: ['Name the new project.'],
      onForm: vi.fn(),
      onSubmit: vi.fn(),
      onBack: vi.fn(),
      onRetryRegistry: vi.fn(),
      onRetryProjects: vi.fn(),
    };
    const html = text(renderToStaticMarkup(<ImportTaskForm {...props} />));
    expect(html).toContain('aria-label="Import T-TSK-MXH28Z2J-7Q2D"');
    expect(html).toContain('niyantran:T-TSK-MXH28Z2J-7Q2D');
    expect(html).toContain('the due date 2026-12-17');
    expect(html).toContain('Importing does not change anything in Niyantran.');
    expect(html).toContain('Module context · select at least one');
    expect(html).toMatch(/<input type="checkbox"[^>]*checked=""/);
    expect(html).toContain('Mentor (optional)');
    expect(html).toContain('role="combobox"');
    expect(html).toContain('Delivery project (optional)');
    expect(html).toMatch(/name="niyantran-import-project"[^>]*checked=""[^>]*\/>Create a new project/);
    expect(html).toContain('value="Calc"');
    expect(html).toMatch(/role="alert"[^>]*><li>Name the new project\.<\/li>/);
    expect(html).toMatch(/<button [^>]*type="submit">Import task<\/button>/);
    const linkHtml = text(renderToStaticMarkup(<ImportTaskForm {...props} form={{ ...props.form, project: { mode: 'link', id: '' } }} projects={{ status: 'ready', value: [] }} problems={[]} />));
    expect(linkHtml).toContain('You have no projects yet. Create one instead.');
    const loading = text(renderToStaticMarkup(<ImportTaskForm {...props} registry={{ status: 'loading' }} />));
    expect(loading).toContain('Loading module registry…');
    expect(loading).toMatch(/<button [^>]*disabled="" type="submit">Import task<\/button>/);
  });
});

// ---------------------------------------------------------------- the TaskDetail panel

describe('TaskDetail Niyantran panel view', () => {
  const ready = (raw: Record<string, unknown>) => ({ status: 'ready' as const, value: normalizeTaskStatus(raw) });
  const viewProps = (overrides: Partial<NiyantranPanelViewProps> = {}): NiyantranPanelViewProps => {
    const status = overrides.status ?? ready(statusView(observation()));
    const value = status.status === 'ready' ? status.value : null;
    const gateInput = { integration: linkedStatus, status: value, canAct: true };
    return {
      externalRef: 'niyantran:T-TSK-MXH28Z2J-7Q2D',
      integration: { status: 'ready', value: linkedStatus },
      status,
      readOnly: false,
      progress: progressGate(gateInput),
      submit: submitGate({ ...gateInput, runs: accepted }),
      busy: '',
      message: null,
      poll: { state: 'idle' },
      progressOpen: false,
      progressForm: { draft: { progress_percentage: '', notes: '', achievements: '', blockers: 'None' }, problems: [], onDraft: vi.fn(), onPreview: vi.fn(), onCancel: vi.fn() },
      onRefresh: vi.fn(),
      onOpenProgress: vi.fn(),
      onPreviewSubmission: vi.fn(),
      onStopPolling: vi.fn(),
      ...overrides,
    };
  };
  const render = (overrides: Partial<NiyantranPanelViewProps> = {}) => text(renderToStaticMarkup(<NiyantranPanelView {...viewProps(overrides)} />));

  it('shows the Niyantran ID with a link to the local Niyantran, the observed status and the actions', () => {
    const props = viewProps();
    const html = text(renderToStaticMarkup(<NiyantranPanelView {...props} />));
    // An h3: the panel sits under the task page's "Hand-over" station heading (h2).
    expect(html).toContain('<h3 id="niyantran-panel-title"');
    expect(html).toContain('T-TSK-MXH28Z2J-7Q2D');
    expect(html).toMatch(/href="http:\/\/127.0.0.1:5174\/tasks\/6b190cd6f6509e5e910625d1" target="_blank" rel="noopener noreferrer"[^>]*>Open in local Niyantran/);
    // Labelled facts instead of a middle-dot string.
    expect(html).toMatch(/<dt[^>]*>Niyantran status \(last observed\)<\/dt><dd[^>]*>In Progress<\/dd>/);
    expect(html).toMatch(/<dt[^>]*>Progress in Niyantran<\/dt><dd[^>]*>40%<\/dd>/);
    expect(html).not.toContain(' · ');
    expect(html).toContain('Not submitted to Niyantran yet.');
    expect(html).toMatch(/>Refresh status<\/button>/);
    expect(html).toMatch(/<button[^>]*>Post progress note<\/button>/);
    const tree = NiyantranPanelView(props);
    const submit = findButton(tree, 'Submit to Niyantran for review');
    expect(submit?.props.disabled).toBe(false);
    (submit?.props.onClick as () => void)();
    expect(props.onPreviewSubmission).toHaveBeenCalled();
    (findButton(tree, 'Refresh status')?.props.onClick as () => void)();
    expect(props.onRefresh).toHaveBeenCalled();
  });

  it('labels a stand-in verdict as not an independent review, and only then', () => {
    const html = render({ status: ready(statusView(approvedObs)) });
    // The review line itself names the stand-in, not only the detail row below it.
    expect(html).toContain('Approved in Niyantran: local Parikshak stand-in PASS (score 100/100) — not an independent review.');
    expect(html).toContain(`>${STAND_IN_LABEL}</span>`);
    expect(html).toContain('LOCAL PARIKSHAK STAND-IN — not an independent review.');
    // A stand-in PASS is not a verdict: neutral ink, never the success green, and a graphite badge.
    expect(html).toMatch(/data-testid="niyantran-verdict" class="[^"]*text-surface-100"/);
    expect(html).not.toContain('emerald');
    expect(html).toMatch(new RegExp(`<span data-badge="" class="[^"]*bg-surface-800[^"]*">${STAND_IN_LABEL}</span>`));
    expect(verdictTone('success', true)).toBe('neutral');
    expect(verdictTone('error', true)).toBe('neutral');
    expect(verdictTone('success', false)).toBe('success');
    const independent = render({ status: ready(statusView(rejectedObs)) });
    expect(independent).not.toContain(STAND_IN_LABEL);
    expect(independent).toContain('as reported by Niyantran');
    expect(independent).toContain('Rejected in Niyantran: Parikshak PARTIAL (score 69/100). Rework, then resubmit.');
    // A real Parikshak outcome keeps its colour.
    expect(independent).toMatch(/data-testid="niyantran-verdict" class="[^"]*text-rose-300"/);
    expect(isStandInReview('Parikshak Assessment: PASS\nSummary:\nLOCAL PARIKSHAK STAND-IN — not an independent review.')).toBe(true);
    expect(isStandInReview('Parikshak Assessment: PASS', false, 'Production Ready')).toBe(false);
    expect(isStandInReview(null, true)).toBe(true);
  });

  it('explains why Submit is unavailable, and offers Resubmit after a rejection', () => {
    const blockedStatus = ready({ ...statusView(observation()), submission_ready: { next_action: 'submission', can_submit: false, blockers: ['accepted_coding_run_required'] } });
    const noRun = viewProps({ status: blockedStatus });
    noRun.submit = submitGate({ integration: linkedStatus, status: blockedStatus.value, canAct: true, runs: accepted });
    const html = text(renderToStaticMarkup(<NiyantranPanelView {...noRun} />));
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="niyantran-submit-blockers"[^>]*>.*Submit to Niyantran for review/);
    expect(html).toContain('<ul id="niyantran-submit-blockers"');
    expect(html).toContain('No coding run of this task&#x27;s current approved plan has been accepted in local review yet.');
    const rejectedStatus = ready(statusView(rejectedObs, { submission_ready: { next_action: 'resubmission', can_resubmit: true, can_submit: false, blockers: [] } }));
    const rejected = viewProps({ status: rejectedStatus });
    rejected.submit = submitGate({ integration: linkedStatus, status: rejectedStatus.value, canAct: true, runs: accepted });
    expect(text(renderToStaticMarkup(<NiyantranPanelView {...rejected} />))).toMatch(/<button[^>]*>.*Resubmit to Niyantran<\/button>/);
  });

  it('shows polling progress with Stop checking, and the timeout and failure endings', () => {
    const props = viewProps({ poll: { state: 'running', checks: 2 } });
    const html = text(renderToStaticMarkup(<NiyantranPanelView {...props} />));
    expect(html).toContain('checking Niyantran every 3 s for up to 2 minutes (check 2).');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*Submit to Niyantran for review/);
    (findButton(NiyantranPanelView(props), 'Stop checking')?.props.onClick as () => void)();
    expect(props.onStopPolling).toHaveBeenCalled();
    expect(pollText({ state: 'running', checks: 3, warning: 'Network failure.' })).toContain('The last check failed (Network failure.); retrying.');
    expect(pollText({ state: 'ended', end: 'timeout', checks: 40 })).toBe(
      'No final review result after 2 minutes. Niyantran may still be reviewing: use Refresh status to check again.',
    );
    expect(pollText({ state: 'ended', end: 'failed', checks: 1, message: 'Link again.' })).toContain('Automatic checking stopped: Link again.');
    expect(pollText({ state: 'idle' })).toBeNull();
  });

  it('opens the progress form and shows its warning; candidates only read', () => {
    const open = render({ progressOpen: true });
    expect(open).toContain('aria-label="Progress note for Niyantran"');
    expect(open).toContain('Do not include source code, secrets or email addresses.');
    expect(open).toMatch(/type="number" min="0" max="90" step="1"/);
    expect(open).toMatch(/>Preview progress note<\/button>/);
    const readOnly = render({ readOnly: true });
    expect(readOnly).not.toContain('Post progress note');
    expect(readOnly).not.toContain('Submit to Niyantran for review');
    expect(readOnly).toContain('T-TSK-MXH28Z2J-7Q2D');
  });

  it('says when the values are not live, and handles off, loading and failed reads', () => {
    const stale = normalizeTaskStatus(statusView(observation(), { live: false, reason: 'niyantran_not_linked', message: 'Link your local Niyantran account in Settings first.' }));
    expect(staleText(stale, false)).toContain('Link your local Niyantran account in Settings first.');
    expect(staleText(stale, true)).toContain('recorded when a linked builder checked Niyantran');
    expect(staleText(normalizeTaskStatus(statusView(observation())), false)).toBeNull();
    expect(render({ status: { status: 'ready', value: stale } })).toContain('data-testid="niyantran-stale"');
    const off = render({ status: { status: 'off' } });
    expect(off).toContain('The Niyantran integration is off on this server');
    expect(off).not.toContain('Refresh status');
    expect(render({ status: { status: 'loading' } })).toContain('Loading the Niyantran status…');
    const failed = render({ status: { status: 'error', message: 'Niyantran did not answer in time.', value: normalizeTaskStatus(statusView(observation())) } });
    expect(failed).toContain('The Niyantran status could not load: Niyantran did not answer in time. The values below were observed earlier.');
    expect(statusFailure(new ApiError(404, 'x', { code: 'niyantran_import_not_found' }), { status: 'loading' })).toEqual({ status: 'not_imported' });
    expect(statusFailure(new ApiError(404, 'x', { detail: 'Not Found' }), { status: 'loading' })).toEqual({ status: 'not_imported' });
    expect(statusFailure(new ApiError(404, 'x', { code: 'niyantran_not_found', detail: 'Niyantran did not find that record.' }), { status: 'loading' })).toMatchObject({ status: 'error' });
    expect(statusFailure(new ApiError(503, 'x', { code: 'integration_disabled' }), { status: 'loading' })).toEqual({ status: 'off' });
  });

  it('builds only safe links into the local Niyantran web UI', () => {
    expect(niyantranTaskUrl('http://127.0.0.1:5174/', 'abc')).toBe('http://127.0.0.1:5174/tasks/abc');
    expect(niyantranTaskUrl('http://127.0.0.1:5174', null, 'http://127.0.0.1:5174/tasks/x')).toBe('http://127.0.0.1:5174/tasks/x');
    expect(niyantranTaskUrl('javascript:alert(1)', 'abc')).toBeNull();
    expect(niyantranTaskUrl('http://user:pw@127.0.0.1:5174', 'abc')).toBeNull();
    expect(niyantranTaskUrl(null, 'abc', 'data:text/html,x')).toBeNull();
    const html = render({ integration: { status: 'ready', value: { ...linkedStatus, web_url: 'javascript:alert(1)' } }, status: ready({ ...statusView(observation()), web_link: null }) });
    expect(html).not.toContain('Open in local Niyantran');
    expect(verdictSummary(normalizeTaskStatus(statusView(observation({ submission: { id: 's', status: 'Approved' }, parikshak: { state: 'approved', verdict: 'PASS', decided_by: 'niyantran_human_review' } }))))).toEqual({
      tone: 'success',
      text: 'Approved in Niyantran by a reviewer (Parikshak PASS).',
    });
  });
});

// ---------------------------------------------------------------- Settings → Connected accounts

describe('Settings: Connected accounts', () => {
  const view = (overrides: Partial<Parameters<typeof ConnectedAccountsView>[0]> = {}) => {
    const props = {
      state: { status: 'ready' as const, value: { ...linkedStatus, linked: false, account: null } },
      form: { email: '', password: '' },
      busy: false,
      message: null,
      onForm: vi.fn(),
      onLink: vi.fn(),
      onUnlink: vi.fn(),
      onRetry: vi.fn(),
      ...overrides,
    };
    const tree = ConnectedAccountsView(props);
    return { props, tree, html: text(renderToStaticMarkup(tree)) };
  };

  it('shows the link form with the exact local-test-accounts warning', () => {
    const { html, tree, props } = view({ form: { email: 'dev@localhost.invalid', password: 'pw' } });
    expect(LINK_WARNING).toBe(
      'Local test accounts only — your password is sent once to the local Niyantran by the Builder server and never stored',
    );
    expect(html).toContain(`>${LINK_WARNING}</p>`);
    expect(html).toContain('aria-label="Link a Niyantran account"');
    expect(html).toMatch(/Niyantran email<input type="email" required="" autoComplete="off"/);
    expect(html).toMatch(/Niyantran password<input type="password" required="" autoComplete="off"/);
    expect(html).toContain('http://127.0.0.1:5050');
    expect(html).toContain('Reachable');
    expect(html).toContain('>Not linked</span>');
    const form = elements(tree).find((element) => element.type === 'form');
    (form?.props.onSubmit as (event: { preventDefault: () => void }) => void)({ preventDefault: vi.fn() });
    expect(props.onLink).toHaveBeenCalled();
    const password = elements(tree).find((element) => element.props.type === 'password');
    (password?.props.onChange as (event: { target: { value: string } }) => void)({ target: { value: 'new' } });
    expect(props.onForm).toHaveBeenCalledWith({ email: 'dev@localhost.invalid', password: 'new' });
  });

  it('shows the linked account with Unlink, and asks to link again when the token expired', () => {
    const linked = view({ state: { status: 'ready', value: linkedStatus } });
    expect(linked.html).toContain('Demo Developer &lt;niyantran.dev903@localhost.invalid&gt;');
    // Labelled facts instead of "Role User · Niyantran user ID …".
    expect(linked.html).toMatch(/<dt[^>]*>Role<\/dt><dd[^>]*>User<\/dd>/);
    expect(linked.html).toMatch(/<dt[^>]*>Niyantran user ID<\/dt><dd class="[^"]*font-mono[^"]*">/);
    expect(linked.html).toContain('Builder uses this link until');
    expect(linked.html).not.toContain(LINK_WARNING);
    expect(linked.html).toContain('>Linked</span>');
    // A link is a configured state, not an outcome: never the success green.
    expect(connectionBadge({ status: 'ready', value: linkedStatus })).toEqual({ label: 'Linked', variant: 'neutral' });
    expect(linked.html).not.toContain('emerald');
    (findButton(linked.tree, 'Unlink')?.props.onClick as () => void)();
    expect(linked.props.onUnlink).toHaveBeenCalled();
    const expired = view({ state: { status: 'ready', value: { ...linkedStatus, account: { ...linkedStatus.account!, relink_required: true } } } });
    expect(expired.html).toContain('expired or was refused');
    expect(expired.html).toContain(LINK_WARNING);
    expect(expired.html).toContain('Link Niyantran account again');
    expect(expired.html).toContain('>Link again</span>');
  });

  it('explains off, not configured, loading, unavailable and failed states', () => {
    const off = view({ state: { status: 'ready', value: OFF_STATUS } }).html;
    expect(off).toContain('The Niyantran integration is off on this server, so nothing is sent to Niyantran.');
    // The server setting is operator detail, behind a disclosure.
    expect(off).toMatch(/<details><summary[^>]*>For operators<\/summary><p[^>]*>The operator turns it on for a local test stack with <code[^>]*>NIYANTRAN_MODE=local_test_account<\/code>/);
    const unconfigured = view({ state: { status: 'ready', value: { ...linkedStatus, linked: false, account: null, configured: false, configuration_error: 'niyantran_token_key_missing' } } }).html;
    expect(unconfigured).toContain('NIYANTRAN_TOKEN_KEY (a Fernet key) is not set.');
    expect(unconfigured).not.toContain(LINK_WARNING);
    expect(view({ state: { status: 'loading' } }).html).toContain('Checking the Niyantran connection…');
    expect(view({ state: { status: 'unavailable', reason: 'not_supported', message: 'This Builder server has no Niyantran integration.' } }).html).toContain(
      'This Builder server has no Niyantran integration.',
    );
    const failed = view({ state: { status: 'error', message: 'Network failure.' } });
    expect(failed.html).toMatch(/role="alert"[^>]*>The Niyantran status could not load: Network failure\./);
    (findButton(failed.tree, 'Retry')?.props.onClick as () => void)();
    expect(failed.props.onRetry).toHaveBeenCalled();
    expect(connectionBadge({ status: 'ready', value: OFF_STATUS })).toEqual({ label: 'Off', variant: 'neutral' });
  });

  it('is a card on the Settings page, for builders; candidates are told it is for builders', () => {
    const html = text(renderToStaticMarkup(<SettingsPage />));
    expect(html).toContain('Connected accounts');
    expect(html).toContain('Link a local Niyantran test account to import tasks and submit reviewed work.');
    expect(html).toContain('Checking the Niyantran connection…');
    mockUseAuth.mockReturnValue({ user: { id: 'cand', role: 'candidate' }, logout: vi.fn() });
    expect(text(renderToStaticMarkup(<SettingsPage />))).toContain('Connected accounts are available to builder accounts.');
  });
});
