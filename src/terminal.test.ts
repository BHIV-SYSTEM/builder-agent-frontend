// WS14 terminal v1, frontend S-3.1 and S-3.4 (architecture A-13, A-14, A-17): the terminal service
// over stubbed fetch (request keys on start and run, the 120 s and 30 s deadlines, the `after`
// query, the tolerant normalizers) and the pure rules of src/components/terminal/terminal.ts
// (texts, tones, history, polling, the server policy rows and the tab rule). No server, no
// container and no browser here; the panel's static renders are in src/terminalPanel.test.tsx.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, setApiBaseUrl } from './services/api';
import {
  CLOSE_TIMEOUT_MS,
  COMMAND_TIMEOUT_MS,
  START_TIMEOUT_MS,
  closeSession,
  commandIdentityText,
  getSession,
  listForRun,
  normalizeCommand,
  normalizeLimits,
  normalizePoll,
  normalizeRunView,
  normalizeSession,
  normalizeViewer,
  pollCommand,
  runCommand,
  startIdentityText,
  startSession,
} from './services/terminal';
import {
  CLEANUP_PENDING_TEXT,
  CLOSE_LABEL,
  CLOSING_TEXT,
  DIGEST_LABELS,
  END_REASON_TEXTS,
  ENDED_TEXT,
  EXIT_BADGE_CLASS,
  FACT_LABELS,
  FIXED_LABEL,
  HEADING,
  INPUT_LABEL,
  INVALID_COMMAND_TEXT,
  LIMIT_TEXTS,
  LOADING_TEXT,
  OPEN_STATUSES,
  ORIGIN_TEXTS,
  OVERDUE_CHECK_MS,
  POLICY_HEADING,
  POLICY_NOTE,
  POLICY_TEXTS,
  READ_ONLY_TEXT,
  REVIEWER_END_REASON_TEXTS,
  RUN_LABEL,
  SESSION_ENDING_STATUSES,
  SESSION_FOLLOW_UP_READS,
  SOURCE_HINTS,
  SOURCE_LABELS,
  START_LABEL,
  STARTING_TEXT,
  TAB_LABEL,
  TERMINAL_IDLE_POLL_MS,
  TERMINAL_POLL_MS,
  TESTS_TAB_LABEL,
  UNKNOWN_SOURCE_TEXT,
  bytesText,
  chosenLanguage,
  commandHistory,
  commandRetryText,
  commandStopText,
  commandTone,
  endReasonText,
  errorMessage,
  exitBadgeText,
  filesText,
  focusAfterClose,
  focusAfterStart,
  focusOnRender,
  highestKnownSeq,
  initialSource,
  inputAfterRun,
  instantMs,
  limitsText,
  mayEndSession,
  mergeChunks,
  mergeCommands,
  minutesText,
  newestKnownSessionId,
  nextSessionCheckMs,
  originText,
  outputCaption,
  policyRows,
  recall,
  recheckDelayMs,
  secondsText,
  sessionEndStatus,
  sessionOverdue,
  sessionStatusText,
  settleDelayMs,
  sourceNote,
  statusLine,
  terminalOff,
  terminalTabVisible,
  truncationText,
  validateCommand,
  watchCommand,
} from './components/terminal/terminal';
import type { TerminalCommandStatus, TerminalCommandView, TerminalLimits, TerminalPoll } from './types/terminal';

const API = 'http://terminal-api.test/api/v1';
const SHA = 'abcdef0123456789'.repeat(4);
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
type Init = RequestInit & { headers: Headers };
const fetchStub = (...answers: (() => Response | Promise<Response>)[]) => {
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
    body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
  };
};
const offline = () => Promise.reject(new TypeError('offline'));

/** The server's current limits with the default settings (app/terminal/container.py limits_record). */
const DEFAULT_LIMITS = {
  command_timeout_seconds: 300,
  output_max_bytes: 1048576,
  excerpt_bytes: 65536,
  tail_bytes: 8192,
  idle_seconds: 900,
  session_max_seconds: 3600,
  workspace_bytes: 67108864,
  workspace_files: 4096,
  tmp_bytes: 16777216,
  memory_mb: 256,
  cpus: 1.0,
  pids: 64,
  nofile: 128,
  commands_per_minute: 20,
  commands_per_session: 200,
  network: 'none',
  runtime_class: 'runc',
  end_session_on_timeout: true,
};
const limits = (overrides: Partial<TerminalLimits> = {}): TerminalLimits => ({ ...normalizeLimits(DEFAULT_LIMITS), ...overrides });
const sessionJson = (overrides: Record<string, unknown> = {}) => ({
  id: 'ses-1',
  run_id: 'run-1',
  owner_id: 'owner-1',
  status: 'active',
  end_reason: null,
  failure: null,
  source: 'candidate',
  language: 'python',
  image_ref: 'bhiv-coding-python@sha256:' + 'f'.repeat(64),
  image_id: 'sha256:' + 'f'.repeat(64),
  runtime_class: 'runc',
  runner_origin: 'offline_test_double',
  files_sha256: SHA,
  file_count: 6,
  limits: DEFAULT_LIMITS,
  container_removed: false,
  created_at: '2026-12-23T09:00:00.000000+00:00',
  started_at: '2026-12-23T09:00:01.000000+00:00',
  ended_at: null,
  last_activity_at: '2026-12-23T09:00:01.000000+00:00',
  idle_expires_at: '2026-12-23T09:15:01.000000+00:00',
  expires_at: '2026-12-23T10:00:01.000000+00:00',
  audit: { entries: 2, head_sha256: SHA, verified: true },
  viewer: { role: 'owner', can_use: true },
  label: 'sandbox terminal',
  official_evidence: false,
  ...overrides,
});
const commandJson = (overrides: Record<string, unknown> = {}) => ({
  id: 'cmd-1',
  session_id: 'ses-1',
  seq: 1,
  command: 'ls',
  cwd: '/workspace',
  status: 'queued',
  exit_code: null,
  termination_reason: null,
  runner_origin: null,
  stdout_sha256: null,
  stderr_sha256: null,
  stdout_bytes: null,
  stderr_bytes: null,
  excerpt_truncated: false,
  output_redacted: false,
  chunk_count: 0,
  duration_ms: null,
  actor: { kind: 'user', id: 'owner-1' },
  created_at: '2026-12-23T09:01:00.000000+00:00',
  started_at: null,
  finished_at: null,
  stopped_in_place: false,
  label: 'sandbox terminal',
  official_evidence: false,
  ...overrides,
});
const command = (overrides: Record<string, unknown> = {}): TerminalCommandView => normalizeCommand(commandJson(overrides));
const pollOf = (status: TerminalCommandStatus, seqs: number[], complete: boolean, nextAfter?: number): TerminalPoll => ({
  command: command({ status, exit_code: status === 'finished' ? 0 : null }),
  chunks: seqs.map((seq) => ({ seq, stream: 'stdout', text: `line ${seq}\n` })),
  next_after: nextAfter ?? (seqs.length ? seqs[seqs.length - 1] : 0),
  complete,
});

beforeEach(() => setApiBaseUrl(API));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setApiBaseUrl('');
});

// ---------------------------------------------------------------- AC-1: request keys and deadlines

describe('terminal service: start and run carry an Idempotency-Key (S-3.1 AC-1)', () => {
  it('sends a key on POST /terminal/sessions and POST .../commands, with the planned bodies', async () => {
    const fetcher = fetchStub(
      () => json(sessionJson(), 201),
      () => json(commandJson(), 202),
    );
    vi.stubGlobal('fetch', fetcher);
    const session = await startSession({ runId: 'run-keys', source: 'candidate', language: 'python' });
    expect(session.status).toBe('active');
    expect(session.commands).toBeUndefined();
    const queued = await runCommand('ses-keys', 'ls -la');
    expect(queued.status).toBe('queued');
    const [start, run] = [sent(fetcher, 0), sent(fetcher, 1)];
    expect(`${start.method} ${start.url}`).toBe(`POST ${API}/terminal/sessions`);
    expect(start.body).toEqual({ run_id: 'run-keys', source: 'candidate', language: 'python' });
    expect(`${run.method} ${run.url}`).toBe(`POST ${API}/terminal/sessions/ses-keys/commands`);
    expect(run.body).toEqual({ command: 'ls -la' });
    for (const request of [start, run]) expect(request.key).toMatch(/^[A-Za-z0-9-]{8,100}$/);
    expect(start.key).not.toBe(run.key);
  });

  it('leaves the language out when there is none', async () => {
    const fetcher = fetchStub(() => json(sessionJson(), 201));
    vi.stubGlobal('fetch', fetcher);
    await startSession({ runId: 'run-no-language', source: 'snapshot', language: null });
    expect(sent(fetcher).body).toEqual({ run_id: 'run-no-language', source: 'snapshot' });
  });

  it('reuses the key after a lost answer or a non-final 5xx, and drops it after a 2xx or a definite refusal', async () => {
    const fetcher = fetchStub(
      offline,
      () => json({ detail: 'Docker could not be reached.', code: 'runtime_unavailable' }, 503),
      () => json(sessionJson(), 201),
      () => json({ detail: 'You already have an open sandbox session. Close it before starting another.', code: 'session_active' }, 409),
      () => json(sessionJson(), 201),
    );
    vi.stubGlobal('fetch', fetcher);
    const request = { runId: 'run-retry', source: 'candidate' as const, language: 'python' };
    await expect(startSession(request)).rejects.toMatchObject({ status: 0 });
    await expect(startSession(request)).rejects.toMatchObject({ status: 503 });
    await startSession(request);
    await expect(startSession(request)).rejects.toMatchObject({ status: 409 });
    await startSession(request);
    const keys = fetcher.mock.calls.map((_, index) => sent(fetcher, index).key);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).toBe(keys[0]);
    // After the 201 the key is done; after the 409 too.
    expect(keys[3]).not.toBe(keys[2]);
    expect(keys[4]).not.toBe(keys[3]);
  });

  it('keeps a command key after a lost answer, drops it after 503 feature_disabled, and keys another command apart', async () => {
    const fetcher = fetchStub(
      offline,
      () => json(commandJson(), 202),
      () => json({ detail: 'The sandbox terminal is switched off on this server.', code: 'feature_disabled', feature: 'terminal' }, 503),
      () => json(commandJson(), 202),
      () => json(commandJson({ id: 'cmd-2', command: 'pwd' }), 202),
    );
    vi.stubGlobal('fetch', fetcher);
    await expect(runCommand('ses-retry', 'echo hi')).rejects.toMatchObject({ status: 0 });
    await runCommand('ses-retry', 'echo hi');
    await expect(runCommand('ses-retry', 'echo hi')).rejects.toMatchObject({ status: 503 });
    await runCommand('ses-retry', 'echo hi');
    await runCommand('ses-retry', 'pwd');
    const keys = fetcher.mock.calls.map((_, index) => sent(fetcher, index).key);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
    expect(keys[3]).not.toBe(keys[2]);
    expect(new Set(keys).size).toBe(4);
  });

  it('keys a start by run, source and language', async () => {
    const fetcher = vi.fn(offline);
    vi.stubGlobal('fetch', fetcher);
    await startSession({ runId: 'run-identity', source: 'candidate', language: 'python' }).catch(() => null);
    await startSession({ runId: 'run-identity', source: 'candidate', language: 'python' }).catch(() => null);
    await startSession({ runId: 'run-identity', source: 'snapshot', language: 'python' }).catch(() => null);
    await startSession({ runId: 'run-identity', source: 'candidate', language: 'typescript' }).catch(() => null);
    await startSession({ runId: 'run-identity-2', source: 'candidate', language: 'python' }).catch(() => null);
    const keys = fetcher.mock.calls.map((_, index) => sent(fetcher as never, index).key);
    expect(keys[1]).toBe(keys[0]);
    expect(new Set([keys[0], keys[2], keys[3], keys[4]]).size).toBe(4);
  });

  it('keys a start by the newest session the panel knows too: a retry reuses the key, a newer known session gets a new one (FE-T2, D-T53)', async () => {
    const fetcher = vi.fn(offline);
    vi.stubGlobal('fetch', fetcher);
    const request = { runId: 'run-newest', source: 'candidate' as const, language: 'python' };
    // Lost answers: the immediate retry with no newer state seen is the same request.
    await startSession({ ...request, newestSessionId: null }).catch(() => null);
    await startSession({ ...request, newestSessionId: null }).catch(() => null);
    // A reload then showed session ses-9: the next start is a new request with a new key.
    await startSession({ ...request, newestSessionId: 'ses-9' }).catch(() => null);
    await startSession({ ...request, newestSessionId: 'ses-9' }).catch(() => null);
    await startSession({ ...request, newestSessionId: 'ses-10' }).catch(() => null);
    // No known session reads as none, whichever way it is left out.
    await startSession(request).catch(() => null);
    const keys = fetcher.mock.calls.map((_, index) => sent(fetcher as never, index).key);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
    expect(keys[3]).toBe(keys[2]);
    expect(keys[4]).not.toBe(keys[3]);
    expect(keys[5]).toBe(keys[0]);
    expect(new Set(keys).size).toBe(3);
  });

  it('keys a command by the highest command seq the panel knows too (FE-T2, D-T53)', async () => {
    const fetcher = vi.fn(offline);
    vi.stubGlobal('fetch', fetcher);
    await runCommand('ses-seq', 'pytest', 4).catch(() => null);
    await runCommand('ses-seq', 'pytest', 4).catch(() => null);
    // A reload showed command 5 (the lost request's): the same text now is a new command.
    await runCommand('ses-seq', 'pytest', 5).catch(() => null);
    await runCommand('ses-seq', 'pytest', null).catch(() => null);
    await runCommand('ses-seq', 'pytest').catch(() => null);
    const keys = fetcher.mock.calls.map((_, index) => sent(fetcher as never, index).key);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
    expect(keys[3]).not.toBe(keys[0]);
    expect(keys[3]).not.toBe(keys[2]);
    expect(keys[4]).toBe(keys[3]);
    for (let index = 0; index < keys.length; index += 1) expect(sent(fetcher as never, index).body).toEqual({ command: 'pytest' });
  });

  it('builds the identities from the same inputs alike, and apart for a newer session or a higher seq (FE-T2, D-T53)', () => {
    const start = { runId: 'run-1', source: 'candidate' as const, language: 'python', newestSessionId: 'ses-1' };
    expect(startIdentityText(API, start)).toBe(`${API}\nsession\nrun-1\ncandidate\npython\nses-1`);
    expect(startIdentityText(API, { ...start })).toBe(startIdentityText(API, start));
    expect(startIdentityText(API, { ...start, newestSessionId: 'ses-2' })).not.toBe(startIdentityText(API, start));
    expect(startIdentityText(API, { ...start, newestSessionId: null })).toBe(`${API}\nsession\nrun-1\ncandidate\npython\nnone`);
    expect(startIdentityText(API, { runId: 'run-1', source: 'snapshot' })).toBe(`${API}\nsession\nrun-1\nsnapshot\n\nnone`);
    expect(commandIdentityText(API, 'ses-1', 'ls', 3)).toBe(`${API}\ncommand\nses-1\n3\nls`);
    expect(commandIdentityText(API, 'ses-1', 'ls', 3)).toBe(commandIdentityText(API, 'ses-1', 'ls', 3));
    expect(commandIdentityText(API, 'ses-1', 'ls', 4)).not.toBe(commandIdentityText(API, 'ses-1', 'ls', 3));
    expect(commandIdentityText(API, 'ses-1', 'ls')).toBe(`${API}\ncommand\nses-1\nnone\nls`);
  });

  it('shows the 409 run_cancelled refusal of a command with the server’s sentence (XC-1, D-T46)', async () => {
    const detail = 'This run was cancelled, so its sandbox session cannot run commands.';
    vi.stubGlobal('fetch', fetchStub(() => json({ detail, code: 'run_cancelled' }, 409)));
    const error = await runCommand('ses-cancelled', 'ls', 2).catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, message: detail, data: { code: 'run_cancelled' } });
    // The panel's alert shows errorMessage(error): exactly the server's text.
    expect(errorMessage(error)).toBe(detail);
  });

  it('closes with an empty body and no key', async () => {
    const fetcher = fetchStub(() => json(sessionJson({ status: 'ended', end_reason: 'closed_by_owner', container_removed: true })));
    vi.stubGlobal('fetch', fetcher);
    const closed = await closeSession('ses-close');
    expect(closed).toMatchObject({ status: 'ended', end_reason: 'closed_by_owner' });
    const request = sent(fetcher);
    expect(`${request.method} ${request.url}`).toBe(`POST ${API}/terminal/sessions/ses-close/close`);
    expect(request.body).toEqual({});
    expect(request.key).toBeNull();
  });

  const pending = () =>
    vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
  const signalOf = (fetcher: ReturnType<typeof pending>) => (fetcher.mock.calls[0][1] as RequestInit).signal as AbortSignal;
  // Waits on real macrotasks (setImmediate is not faked), so fake time does not move meanwhile;
  // vi.waitFor would advance it by its interval on every check.
  const called = async (fetcher: ReturnType<typeof pending>) => {
    for (let index = 0; index < 500 && !fetcher.mock.calls.length; index += 1) await new Promise((resolve) => setImmediate(resolve));
    expect(fetcher).toHaveBeenCalled();
  };

  it('gives a start and a close 120 s instead of the 15 s default', async () => {
    expect(START_TIMEOUT_MS).toBe(120000);
    expect(CLOSE_TIMEOUT_MS).toBe(120000);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    for (const call of [() => startSession({ runId: 'run-slow', source: 'candidate', language: null }), () => closeSession('ses-slow')]) {
      const fetcher = pending();
      vi.stubGlobal('fetch', fetcher);
      const outcome = call().catch((error) => error);
      await called(fetcher);
      vi.advanceTimersByTime(15001);
      expect(signalOf(fetcher).aborted).toBe(false);
      vi.advanceTimersByTime(120000 - 15001);
      expect(signalOf(fetcher).aborted).toBe(true);
      expect(await outcome).toMatchObject({ status: 0, message: expect.stringContaining('timed out') });
    }
  });

  it('gives a command 30 s', async () => {
    expect(COMMAND_TIMEOUT_MS).toBe(30000);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const fetcher = pending();
    vi.stubGlobal('fetch', fetcher);
    const outcome = runCommand('ses-slow', 'sleep 1').catch((error) => error);
    await called(fetcher);
    vi.advanceTimersByTime(29999);
    expect(signalOf(fetcher).aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(signalOf(fetcher).aborted).toBe(true);
    expect(await outcome).toMatchObject({ status: 0 });
  });
});

// ---------------------------------------------------------------- AC-2: reads and the `after` query

describe('terminal service: reads (S-3.1 AC-2)', () => {
  it('reads the run view, a session and a command page at their routes, the page with `after`', async () => {
    const fetcher = fetchStub(
      () => json({ run_id: 'run 1', sessions: [], viewer: { role: 'owner', can_use: true } }),
      () => json(sessionJson({ commands: [commandJson()] })),
      () => json({ command: commandJson({ status: 'running' }), chunks: [{ seq: 8, stream: 'stdout', text: 'x\n' }], next_after: 8, complete: false }),
    );
    vi.stubGlobal('fetch', fetcher);
    expect((await listForRun('run 1')).viewer).toEqual({ role: 'owner', can_use: true });
    expect((await getSession('ses-1')).commands).toHaveLength(1);
    const page = await pollCommand('ses-1', 'cmd-1', 7);
    expect(page).toMatchObject({ next_after: 8, complete: false, chunks: [{ seq: 8, stream: 'stdout', text: 'x\n' }] });
    expect(fetcher.mock.calls.map((_, index) => `${sent(fetcher, index).method} ${sent(fetcher, index).url}`)).toEqual([
      `GET ${API}/terminal/sessions?run_id=run%201`,
      `GET ${API}/terminal/sessions/ses-1`,
      `GET ${API}/terminal/sessions/ses-1/commands/cmd-1?after=7`,
    ]);
    for (let index = 0; index < 3; index += 1) expect(sent(fetcher, index).key).toBeNull();
  });
});

describe('watchCommand (S-3.1 AC-2; Amendment B-6)', () => {
  it('sends the first answer’s next_after on the second poll, and polls a running command again after 1000 ms', async () => {
    vi.useFakeTimers();
    const answers = [pollOf('running', [1, 2, 3], false), pollOf('running', [4], false), pollOf('finished', [5], true)];
    const poll = vi.fn(async (_session: string, _command: string, _after: number) => answers.shift()!);
    const seen: number[][] = [];
    watchCommand('ses-1', 'cmd-1', { onPoll: (page) => seen.push(page.chunks.map((chunk) => chunk.seq)), onError: vi.fn() }, { poll });
    await vi.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(1);
    expect(poll.mock.calls[0]).toEqual(['ses-1', 'cmd-1', 0]);
    await vi.advanceTimersByTimeAsync(TERMINAL_POLL_MS - 1);
    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(2);
    expect(poll.mock.calls[1][2]).toBe(3);
    await vi.advanceTimersByTimeAsync(TERMINAL_POLL_MS);
    expect(poll.mock.calls[2][2]).toBe(4);
    // Complete: the watch stops.
    await vi.advanceTimersByTimeAsync(TERMINAL_POLL_MS * 5);
    expect(poll).toHaveBeenCalledTimes(3);
    expect(seen).toEqual([[1, 2, 3], [4], [5]]);
    expect(TERMINAL_POLL_MS).toBe(1000);
  });

  it('polls a final command whose answer is not complete again at once, from its next_after', async () => {
    vi.useFakeTimers();
    const first = Array.from({ length: 200 }, (_, index) => index + 1);
    const answers = [pollOf('finished', first, false), pollOf('finished', [201, 202], true)];
    const poll = vi.fn(async (_session: string, _command: string, _after: number) => answers.shift()!);
    const onPoll = vi.fn();
    watchCommand('ses-1', 'cmd-1', { onPoll, onError: vi.fn() }, { poll, after: 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(2);
    expect(poll.mock.calls[1][2]).toBe(200);
    expect(onPoll).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(TERMINAL_POLL_MS * 3);
    expect(poll).toHaveBeenCalledTimes(2);
  });

  it('waits pollDelay(0), 1000 ms, after a final page that is not complete and brought no chunks: never a tight loop (D-T37; FE-T6)', async () => {
    vi.useFakeTimers();
    const answers = [pollOf('finished', [], false, 7), pollOf('finished', [], false, 7), pollOf('finished', [8], true)];
    const poll = vi.fn(async (_session: string, _command: string, _after: number) => answers.shift()!);
    watchCommand('ses-1', 'cmd-1', { onPoll: vi.fn(), onError: vi.fn() }, { poll, after: 7 });
    await vi.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(999);
    expect(poll).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(3);
    expect(poll.mock.calls.map((call) => call[2])).toEqual([7, 7, 7]);
    await vi.advanceTimersByTimeAsync(TERMINAL_POLL_MS * 3);
    expect(poll).toHaveBeenCalledTimes(3);
  });

  it('keeps `after` when an answer’s next_after is smaller: it never moves backwards (D-T37; FE-T6)', async () => {
    vi.useFakeTimers();
    const answers = [pollOf('running', [4, 5], false, 5), pollOf('running', [], false, 3), pollOf('running', [], false, 2), pollOf('finished', [6], true)];
    const poll = vi.fn(async (_session: string, _command: string, _after: number) => answers.shift()!);
    watchCommand('ses-1', 'cmd-1', { onPoll: vi.fn(), onError: vi.fn() }, { poll, after: 3 });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(TERMINAL_POLL_MS);
    await vi.advanceTimersByTimeAsync(TERMINAL_POLL_MS);
    await vi.advanceTimersByTimeAsync(TERMINAL_POLL_MS);
    expect(poll.mock.calls.map((call) => call[2])).toEqual([3, 5, 5, 5]);
  });

  it('starts from the given `after`', async () => {
    vi.useFakeTimers();
    const poll = vi.fn(async () => pollOf('finished', [], true, 12));
    watchCommand('ses-1', 'cmd-1', { onPoll: vi.fn(), onError: vi.fn() }, { poll, after: 12 });
    await vi.advanceTimersByTimeAsync(0);
    expect(poll.mock.calls[0]).toEqual(['ses-1', 'cmd-1', 12]);
  });

  it('stops on a 404 (a definite refusal) and reports it as final', async () => {
    vi.useFakeTimers();
    const poll = vi.fn().mockRejectedValue(new ApiError(404, 'Sandbox command not found.', { code: 'not_found' }));
    const errors: [string, boolean][] = [];
    watchCommand('ses-1', 'cmd-gone', { onPoll: vi.fn(), onError: (error, final) => errors.push([(error as Error).message, final]) }, { poll });
    await vi.advanceTimersByTimeAsync(TERMINAL_POLL_MS * 10);
    expect(poll).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([['Sandbox command not found.', true]]);
  });

  it('backs off 1000, 2000, then 4000 ms after lost answers, and an answer resets the count', async () => {
    vi.useFakeTimers();
    const poll = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, 'Network failure.'))
      .mockRejectedValueOnce(new ApiError(0, 'Network failure.'))
      .mockRejectedValueOnce(new ApiError(503, 'Storage is temporarily unavailable.', { code: 'storage_unavailable' }))
      .mockResolvedValueOnce(pollOf('running', [1], false))
      .mockRejectedValueOnce(new ApiError(0, 'Network failure.'))
      .mockResolvedValue(pollOf('finished', [2], true));
    const errors: boolean[] = [];
    watchCommand('ses-1', 'cmd-1', { onPoll: vi.fn(), onError: (_error, final) => errors.push(final) }, { poll });
    await vi.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1999);
    expect(poll).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(3999);
    expect(poll).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(4);
    // The answer reset the count: the next failure waits 1000 ms again.
    await vi.advanceTimersByTimeAsync(1000);
    expect(poll).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(1000);
    expect(poll).toHaveBeenCalledTimes(6);
    expect(errors).toEqual([false, false, false, false]);
  });

  it('stops when its stop function is called', async () => {
    vi.useFakeTimers();
    const poll = vi.fn(async () => pollOf('running', [1], false));
    const stop = watchCommand('ses-1', 'cmd-1', { onPoll: vi.fn(), onError: vi.fn() }, { poll });
    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(TERMINAL_POLL_MS * 5);
    expect(poll).toHaveBeenCalledTimes(1);
  });

  it('words a retry and a stop with the error’s message', () => {
    expect(commandRetryText(new ApiError(0, 'Network failure.'))).toBe('The command could not be checked just now (Network failure.). Trying again.');
    expect(commandRetryText('odd')).toBe('The command could not be checked just now (no answer). Trying again.');
    expect(commandStopText(new ApiError(404, 'Sandbox command not found.'))).toBe('The command could not be checked: Sandbox command not found.');
    expect(commandStopText(null)).toBe('The command could not be checked: no answer');
  });
});

// ---------------------------------------------------------------- AC-3: tones and the never-green scan

const ALL_STATUSES: TerminalCommandStatus[] = ['queued', 'running', 'finished', 'timed_out', 'output_limit', 'cancelled', 'failed', 'interrupted', 'unknown'];
const GREEN = /success|emerald|green|#14532d|#bbf7d0/i;

describe('tones and badges are never the pass colour (S-3.1 AC-3)', () => {
  it('gives the error tone only to stopped commands, and never another tone', () => {
    const tones = Object.fromEntries(ALL_STATUSES.map((status) => [status, commandTone(command({ status }))]));
    expect(tones).toEqual({
      queued: 'neutral',
      running: 'neutral',
      finished: 'neutral',
      timed_out: 'error',
      output_limit: 'error',
      cancelled: 'neutral',
      failed: 'error',
      interrupted: 'error',
      unknown: 'neutral',
    });
    for (const tone of Object.values(tones)) expect(['neutral', 'error']).toContain(tone);
  });

  it('writes every badge as an exit code or a status word, with one neutral class', () => {
    expect(ALL_STATUSES.map((status) => exitBadgeText(command({ status, exit_code: status === 'finished' ? 3 : null })))).toEqual([
      'queued',
      'running',
      'exit 3',
      'timed out',
      'output limit',
      'cancelled',
      'stopped',
      'interrupted',
      'unknown',
    ]);
    expect(exitBadgeText(command({ status: 'finished', exit_code: 0 }))).toBe('exit 0');
    expect(exitBadgeText(command({ status: 'finished', exit_code: null }))).toBe('finished');
    expect(EXIT_BADGE_CLASS).toBe('shrink-0 rounded bg-[#2B3138] px-1.5 py-0.5 font-semibold text-[#D9DEE3]');
    expect(EXIT_BADGE_CLASS).not.toMatch(GREEN);
  });

  it('keeps every file under src/components/terminal free of a green marker, comments included (B-11)', () => {
    const folder = fileURLToPath(new URL('./components/terminal/', import.meta.url));
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]));
    const found = files(folder);
    expect(found.length).toBeGreaterThan(0);
    const offenders = found.filter((file) => GREEN.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});

// ---------------------------------------------------------------- AC-4: recall

describe('recall walks the command history (S-3.1 AC-4)', () => {
  const history = ['ls', 'exit 3', 'echo secret-fixture'];
  it('walks back to the oldest and stops there', () => {
    let step = recall(history, null, 'ArrowUp');
    expect(step).toEqual({ cursor: 2, value: 'echo secret-fixture' });
    step = recall(history, step.cursor, 'ArrowUp');
    expect(step).toEqual({ cursor: 1, value: 'exit 3' });
    step = recall(history, step.cursor, 'ArrowUp');
    expect(step).toEqual({ cursor: 0, value: 'ls' });
    expect(recall(history, step.cursor, 'ArrowUp')).toEqual({ cursor: 0, value: 'ls' });
  });

  it('walks forward and returns an empty value past the newest', () => {
    expect(recall(history, 0, 'ArrowDown')).toEqual({ cursor: 1, value: 'exit 3' });
    expect(recall(history, 1, 'ArrowDown')).toEqual({ cursor: 2, value: 'echo secret-fixture' });
    expect(recall(history, 2, 'ArrowDown')).toEqual({ cursor: null, value: '' });
    expect(recall(history, null, 'ArrowDown')).toEqual({ cursor: null, value: '' });
    expect(recall([], null, 'ArrowUp')).toEqual({ cursor: null, value: '' });
  });

  it('builds the history from the shown commands in seq order', () => {
    const commands = [command({ id: 'c2', seq: 2, command: 'pwd' }), command({ id: 'c1', seq: 1, command: 'ls' }), command({ id: 'c3', seq: 3, command: null })];
    expect(commandHistory(commands)).toEqual(['ls', 'pwd']);
  });
});

// ---------------------------------------------------------------- AC-5: tolerant normalizers

describe('tolerant normalizers (S-3.1 AC-5; Amendment B-4)', () => {
  it('turns a missing run view into safe defaults, never official evidence', () => {
    const view = normalizeRunView(null);
    expect(view).toEqual({
      run_id: null,
      eligibility: { candidate: { available: false, reason: null }, snapshot: { available: false, reason: null } },
      languages: [],
      limits: normalizeLimits(undefined),
      policy: { snapshot_before_approval: null, end_session_on_timeout: null, reviewer_can_read: null },
      sessions: [],
      viewer: { role: 'unknown', can_use: false },
      label: 'sandbox terminal',
      official_evidence: false,
    });
    expect(Object.values(normalizeLimits('x')).every((value) => value === null)).toBe(true);
    expect(Object.keys(normalizeLimits({}))).toHaveLength(18);
  });

  it('keeps what the server sent and overrides any label or evidence claim', () => {
    const view = normalizeRunView({
      run_id: 'run-1',
      eligibility: { candidate: { available: 'yes', reason: 'x' }, snapshot: { available: true, reason: null } },
      languages: ['python', null, 'javascript', 7, ''],
      limits: DEFAULT_LIMITS,
      policy: { snapshot_before_approval: true, end_session_on_timeout: 'false', reviewer_can_read: false },
      sessions: [sessionJson(), { status: 'active' }, 'x', sessionJson({ id: 'ses-0', status: 'exploded' })],
      viewer: { role: 'owner', can_use: true },
      label: 'official result',
      official_evidence: true,
    });
    expect(view.eligibility).toEqual({ candidate: { available: false, reason: 'x' }, snapshot: { available: true, reason: null } });
    expect(view.languages).toEqual(['python', 'javascript']);
    expect(view.limits).toEqual(DEFAULT_LIMITS);
    expect(view.policy).toEqual({ snapshot_before_approval: true, end_session_on_timeout: null, reviewer_can_read: false });
    expect(view.sessions.map((session) => [session.id, session.status])).toEqual([
      ['ses-1', 'active'],
      ['ses-0', 'unknown'],
    ]);
    expect(view.label).toBe('sandbox terminal');
    expect(view.official_evidence).toBe(false);
  });

  it('never lets a reviewer or an unknown role use the terminal', () => {
    expect(normalizeViewer({ role: 'owner', can_use: true })).toEqual({ role: 'owner', can_use: true });
    expect(normalizeViewer({ role: 'owner', can_use: 'true' })).toEqual({ role: 'owner', can_use: false });
    expect(normalizeViewer({ role: 'reviewer', can_use: true })).toEqual({ role: 'reviewer', can_use: false });
    expect(normalizeViewer({ role: 'admin', can_use: true })).toEqual({ role: 'unknown', can_use: false });
    expect(normalizeViewer(undefined)).toEqual({ role: 'unknown', can_use: false });
  });

  it('reads a session view, its failure and its commands tolerantly', () => {
    const session = normalizeSession(
      sessionJson({
        status: 'ended',
        end_reason: 'start_failed',
        failure: { code: 'seed_failed', text: null },
        source: 'workspace',
        runner_origin: 'host',
        file_count: '6',
        viewer: null,
        official_evidence: true,
        commands: [commandJson(), { seq: 2 }, commandJson({ id: 'cmd-3', seq: 3, status: 'exploded', stopped_in_place: 'yes', exit_code: '3' })],
      }),
    );
    expect(session).toMatchObject({
      status: 'ended',
      end_reason: 'start_failed',
      failure: { code: 'seed_failed', text: null },
      source: null,
      runner_origin: null,
      file_count: null,
      viewer: { role: 'unknown', can_use: false },
      label: 'sandbox terminal',
      official_evidence: false,
    });
    expect(session.commands?.map((item) => [item.id, item.status, item.stopped_in_place, item.exit_code])).toEqual([
      ['cmd-1', 'queued', false, null],
      ['cmd-3', 'unknown', false, null],
    ]);
    expect(session.limits.cpus).toBe(1);
    expect(normalizeSession(sessionJson({ failure: { text: 'no code' } })).failure).toBeNull();
    expect(normalizeSession(sessionJson({ commands: 'x' })).commands).toEqual([]);
    expect(normalizeSession(sessionJson()).commands).toBeUndefined();
    expect(normalizeSession({}).status).toBe('unknown');
  });

  it('reads a command view and always marks it as not official evidence', () => {
    const view = normalizeCommand({ ...commandJson({ status: 'finished', exit_code: 0, stopped_in_place: undefined }), official_evidence: true, label: 'x' });
    expect(view).toMatchObject({ status: 'finished', exit_code: 0, stopped_in_place: false, label: 'sandbox terminal', official_evidence: false });
    expect(normalizeCommand(undefined)).toMatchObject({ id: '', status: 'unknown', command: null, seq: null, stopped_in_place: false, official_evidence: false });
  });

  it('drops malformed chunks, reads an unknown stream as system and repairs next_after', () => {
    const page = normalizePoll({
      command: commandJson({ status: 'running' }),
      chunks: [
        { seq: 0, stream: 'stdout', text: 'zero' },
        { seq: 1.5, stream: 'stdout', text: 'half' },
        { seq: 2, stream: 'stdout', text: 5 },
        { seq: 3, stream: 'tty', text: 'three\n' },
        { seq: 4, stream: 'stderr', text: 'four\n' },
        'x',
      ],
      next_after: -1,
      complete: 'true',
    });
    expect(page.chunks).toEqual([
      { seq: 3, stream: 'system', text: 'three\n' },
      { seq: 4, stream: 'stderr', text: 'four\n' },
    ]);
    expect(page.next_after).toBe(4);
    expect(page.complete).toBe(false);
    expect(normalizePoll({ chunks: [], next_after: 2.5 }).next_after).toBe(0);
    expect(normalizePoll({ chunks: [], next_after: 9, complete: true })).toMatchObject({ next_after: 9, complete: true, chunks: [] });
  });
});

// ---------------------------------------------------------------- the exact strings

describe('the exact terminal texts (A-13, A-17, Amendment B)', () => {
  it('keeps the tab, button, heading and fixed labels', () => {
    expect([TAB_LABEL, TESTS_TAB_LABEL, HEADING, START_LABEL, RUN_LABEL, CLOSE_LABEL, INPUT_LABEL]).toEqual([
      'Terminal',
      'Tests',
      'Sandbox terminal',
      'Start sandbox session',
      'Run command',
      'Close session',
      'Command',
    ]);
    // D-T51: with a local Docker Desktop the container runs on this computer, so the label never says otherwise.
    expect(FIXED_LABEL).toBe(
      'Runs in an isolated container with no network, on a copy of the files — not in your folders, not in the repository. Results here are not official evidence.',
    );
    expect(FIXED_LABEL).toContain('—');
    expect(FIXED_LABEL).not.toContain('computer');
    expect(SOURCE_LABELS).toEqual({ candidate: 'Approved changes', snapshot: 'Pinned commit' });
    expect(SOURCE_HINTS).toEqual({
      candidate: "The run's approved plan applied to the pinned files.",
      snapshot: "The operator-approved files at the run's pinned commit, without the model's changes.",
    });
    expect(ORIGIN_TEXTS).toEqual({
      actual_container_execution: 'Ran in: sandbox container (no network)',
      offline_test_double: 'Ran in: offline test double (no container ran)',
      not_started: 'Ran in: not started',
      not_reported: 'Ran in: not reported',
    });
    expect(outputCaption(3)).toBe('Sandbox terminal output of command 3');
    expect(CLEANUP_PENDING_TEXT).toBe(
      'The sandbox container could not be confirmed removed yet. Builder keeps trying; the operator may need to check Docker.',
    );
    expect([LOADING_TEXT, STARTING_TEXT, CLOSING_TEXT, ENDED_TEXT, UNKNOWN_SOURCE_TEXT]).toEqual([
      'Loading the sandbox terminal…',
      'Starting the sandbox…',
      'Closing the sandbox…',
      'The session ended.',
      'The server did not report whether these files can be used.',
    ]);
    expect(LOADING_TEXT.endsWith('…')).toBe(true);
    expect(FACT_LABELS).toEqual({ source: 'Source', image: 'Image', files: 'Files', status: 'Status', limits: 'Limits' });
    expect(DIGEST_LABELS).toEqual({ stdout: 'stdout sha256', stderr: 'stderr sha256' });
    expect(OPEN_STATUSES).toEqual(['starting', 'active', 'closing', 'cleanup_pending']);
    // The server's invalid_command text after R1 (D-T47), exactly.
    expect(INVALID_COMMAND_TEXT).toBe(
      'A command is 1 to 2000 characters on one line, without control characters or invisible formatting characters.',
    );
  });

  it('says where a session ran only once it started: not started, its origin, or not reported (FE-T3, XC-2; D-T54)', () => {
    const at = '2026-12-23T09:00:01.000000Z';
    expect(originText({ runner_origin: 'actual_container_execution', started_at: null })).toBe('Ran in: not started');
    expect(originText({ runner_origin: 'offline_test_double', started_at: null })).toBe('Ran in: not started');
    expect(originText({ runner_origin: null, started_at: null })).toBe('Ran in: not started');
    expect(originText({ runner_origin: 'actual_container_execution', started_at: '' })).toBe('Ran in: not started');
    expect(originText({ runner_origin: 'actual_container_execution', started_at: at })).toBe('Ran in: sandbox container (no network)');
    expect(originText({ runner_origin: 'offline_test_double', started_at: at })).toBe('Ran in: offline test double (no container ran)');
    expect(originText({ runner_origin: null, started_at: at })).toBe('Ran in: not reported');
    // An origin the normalizer does not know reads as null: not reported once started.
    expect(originText(normalizeSession(sessionJson({ runner_origin: 'host', started_at: at })))).toBe('Ran in: not reported');
    expect(originText(normalizeSession(sessionJson({ status: 'ended', end_reason: 'start_failed', runner_origin: 'actual_container_execution', started_at: null })))).toBe(
      'Ran in: not started',
    );
  });

  it('words every end reason for the owner, the two owner-addressed ones for the reviewer, and ENDED_TEXT otherwise', () => {
    const ended = (end_reason: string | null, sessionLimits: TerminalLimits = limits()) => ({ end_reason, limits: sessionLimits });
    const owner = Object.keys(END_REASON_TEXTS).map((reason) => endReasonText(ended(reason)));
    expect(owner).toEqual([
      'Closed by you.',
      'Closed after 15 minutes without a command.',
      'Closed at its 60-minute limit.',
      'Closed because a command ran past its time limit.',
      'Closed because a command passed the output limit.',
      'Closed because the sandbox container stopped.',
      'The sandbox did not start.',
      'Closed because the Builder server stopped or restarted.',
      'Closed because the Builder server stopped or restarted.',
      'Closed because the Builder server stopped or restarted.',
      'Closed because the Builder server stopped or restarted.',
      "Closed by the operator's kill switch.",
      'Closed because your access changed.',
      'Closed because the coding run was cancelled.',
      'Closed after a Docker error.',
    ]);
    // The backend's END_REASONS order after R1: run_cancelled follows access_revoked (XC-1, D-T46).
    expect(Object.keys(END_REASON_TEXTS)).toEqual([
      'closed_by_owner',
      'idle_timeout',
      'max_lifetime',
      'command_timed_out',
      'output_limit',
      'sandbox_stopped',
      'start_failed',
      'start_interrupted',
      'close_interrupted',
      'api_restarted',
      'worker_lost',
      'kill_switch',
      'access_revoked',
      'run_cancelled',
      'runtime_error',
    ]);
    expect(endReasonText(ended('run_cancelled'), true)).toBe('Closed because the coding run was cancelled.');
    expect(REVIEWER_END_REASON_TEXTS).toEqual({
      closed_by_owner: "Closed by the run's owner.",
      access_revoked: "Closed because the run owner's access changed.",
    });
    expect(endReasonText(ended('closed_by_owner'), true)).toBe("Closed by the run's owner.");
    expect(endReasonText(ended('access_revoked'), true)).toBe("Closed because the run owner's access changed.");
    expect(endReasonText(ended('kill_switch'), true)).toBe("Closed by the operator's kill switch.");
    expect(endReasonText(ended('idle_timeout', limits({ idle_seconds: 90 })))).toBe('Closed after 1.5 minutes without a command.');
    expect(endReasonText(ended(null))).toBe(ENDED_TEXT);
    expect(endReasonText(ended('constructor'))).toBe(ENDED_TEXT);
    expect(endReasonText(ended('vanished'))).toBe(ENDED_TEXT);
    expect(endReasonText(ended('idle_timeout', limits({ idle_seconds: null })))).toBe(ENDED_TEXT);
    expect(endReasonText(ended('max_lifetime', limits({ session_max_seconds: null })))).toBe(ENDED_TEXT);
  });
});

// ---------------------------------------------------------------- numbers, limits and the status line

describe('number formats, the limits line and the status line (Amendment B-8, B-9)', () => {
  it('formats bytes, minutes and seconds with at most one decimal', () => {
    expect([bytesText(1048576), bytesText(65536), bytesText(1572864), bytesText(67108864), bytesText(4096)]).toEqual(['1 MB', '64 KB', '1.5 MB', '64 MB', '4 KB']);
    expect([minutesText(900), minutesText(3600), minutesText(90)]).toEqual(['15', '60', '1.5']);
    expect([secondsText(4321), secondsText(12), secondsText(1000)]).toEqual(['4.3', '0', '1']);
  });

  it('writes the limits line, or nothing while a number is missing', () => {
    expect(limitsText(limits())).toBe(
      'Each command: up to 300 s and 1 MB of output. The session closes after 15 minutes without a command, and after 60 minutes at most. No network.',
    );
    expect(limitsText(limits({ output_max_bytes: 65536, command_timeout_seconds: 5 }))).toBe(
      'Each command: up to 5 s and 64 KB of output. The session closes after 15 minutes without a command, and after 60 minutes at most. No network.',
    );
    expect(limitsText(limits({ idle_seconds: null }))).toBeNull();
    expect(limitsText(null)).toBeNull();
    // XC-8: like the server's stored note, the digests are over the redacted text, not the raw bytes.
    expect(truncationText(limits())).toBe(
      'Output over 64 KB is not stored in full; the sha256 values cover all captured output as redacted text, not the raw bytes.',
    );
    expect(truncationText(limits({ excerpt_bytes: null }))).toBe(
      'Output is not stored in full; the sha256 values cover all captured output as redacted text, not the raw bytes.',
    );
    for (const note of [truncationText(limits()), truncationText(null)])
      expect(note.endsWith('the sha256 values cover all captured output as redacted text, not the raw bytes.')).toBe(true);
  });

  it('writes the status line of every status, for the owner and for the reviewer', () => {
    const line = (overrides: Record<string, unknown>, readOnly = false) => statusLine(command(overrides), limits(), readOnly);
    expect(line({ status: 'queued', command: 'ls' })).toBe('Queued: ls');
    expect(line({ status: 'running', command: 'ls' })).toBe('Running: ls');
    expect(line({ status: 'finished', exit_code: 3, duration_ms: 4321 })).toBe('Finished: exit code 3 in 4.3 s.');
    expect(line({ status: 'finished', exit_code: 0, duration_ms: null })).toBe('Finished: exit code 0.');
    expect(line({ status: 'timed_out' })).toBe('Stopped: the command passed its 300 s limit. The sandbox was closed; start a new session.');
    expect(line({ status: 'output_limit' })).toBe('Stopped: the command passed the 1 MB output limit. The sandbox was closed; start a new session.');
    expect(line({ status: 'timed_out' }, true)).toBe('Stopped: the command passed its 300 s limit. The sandbox was closed.');
    expect(line({ status: 'output_limit' }, true)).toBe('Stopped: the command passed the 1 MB output limit. The sandbox was closed.');
    expect(line({ status: 'cancelled' })).toBe('Stopped: the session was closed.');
    expect(line({ status: 'failed' })).toBe('Stopped: the sandbox container stopped or Docker failed. The sandbox was closed.');
    expect(line({ status: 'interrupted' })).toBe('Stopped: the Builder server lost this command.');
    expect(line({ status: 'unknown' })).toBe('');
    // The shown session's own limits give the numbers.
    expect(statusLine(command({ status: 'timed_out' }), limits({ command_timeout_seconds: 5 }))).toBe(
      'Stopped: the command passed its 5 s limit. The sandbox was closed; start a new session.',
    );
  });

  it('says the session is still open after a command stopped in place, for both roles (S-3.4 AC-2)', () => {
    for (const readOnly of [false, true]) {
      expect(statusLine(command({ status: 'timed_out', stopped_in_place: true }), limits(), readOnly)).toBe(
        'Stopped: the command passed its 300 s limit. The session is still open.',
      );
      expect(statusLine(command({ status: 'output_limit', stopped_in_place: true }), limits(), readOnly)).toBe(
        'Stopped: the command passed the 1 MB output limit. The session is still open.',
      );
    }
  });

  it('never says the session is still open once the shown session is no longer active (FE-T1)', () => {
    const stopped = command({ status: 'timed_out', stopped_in_place: true });
    expect(statusLine(stopped, limits(), false, true)).toBe('Stopped: the command passed its 300 s limit. The session is still open.');
    expect(statusLine(stopped, limits(), false, false)).toBe('Stopped: the command passed its 300 s limit. The sandbox was closed; start a new session.');
    expect(statusLine(stopped, limits(), true, false)).toBe('Stopped: the command passed its 300 s limit. The sandbox was closed.');
    // A command that was not stopped in place reads the same either way.
    expect(statusLine(command({ status: 'timed_out' }), limits(), false, false)).toBe(statusLine(command({ status: 'timed_out' }), limits()));
    expect(statusLine(command({ status: 'finished', exit_code: 0, duration_ms: 100 }), limits(), false, false)).toBe('Finished: exit code 0 in 0.1 s.');
  });

  it('shows the files as the first 12 digest characters and the count', () => {
    expect(filesText({ files_sha256: SHA, file_count: 6 })).toBe('abcdef012345 (6 files)');
    expect(filesText({ files_sha256: SHA, file_count: 1 })).toBe('abcdef012345 (1 file)');
    expect(filesText({ files_sha256: null, file_count: null })).toBe('not reported');
  });
});

// ---------------------------------------------------------------- the start form and the command rule

describe('the start form and the command rule', () => {
  const eligibility = (candidate: boolean, snapshot: boolean, reason: string | null = 'Not approved.') => ({
    candidate: { available: candidate, reason: candidate ? null : reason },
    snapshot: { available: snapshot, reason: snapshot ? null : reason },
  });
  it('selects the first available source and shows a hint or the server’s reason', () => {
    expect(initialSource(eligibility(true, true))).toBe('candidate');
    expect(initialSource(eligibility(false, true))).toBe('snapshot');
    expect(initialSource(eligibility(false, false))).toBeNull();
    expect(initialSource(null)).toBeNull();
    expect(sourceNote(eligibility(false, true), 'candidate')).toBe('Not approved.');
    expect(sourceNote(eligibility(false, true), 'snapshot')).toBe(SOURCE_HINTS.snapshot);
    expect(sourceNote(eligibility(false, false, null), 'candidate')).toBe(UNKNOWN_SOURCE_TEXT);
  });

  it('sends the selected language, the only one, or none', () => {
    expect(chosenLanguage(['python', 'javascript', 'typescript'], 'javascript')).toBe('javascript');
    expect(chosenLanguage(['python', 'javascript'], null)).toBe('python');
    expect(chosenLanguage(['python', 'javascript'], 'cobol')).toBe('python');
    expect(chosenLanguage(['python'], 'javascript')).toBe('python');
    expect(chosenLanguage([], 'python')).toBeNull();
  });

  it('mirrors the server’s command rule: 1 to 2000 characters, not blank, no control character but a tab', () => {
    expect(validateCommand('ls -la')).toBeNull();
    expect(validateCommand('printf "a\tb"')).toBeNull();
    expect(validateCommand('x'.repeat(2000))).toBeNull();
    for (const bad of ['', '   ', 'x'.repeat(2001), 'ls\nrm', 'ls\r', 'echo \u0007', 'echo \u009b', 'echo \ud800']) {
      expect(validateCommand(bad)).toBe(INVALID_COMMAND_TEXT);
    }
    // Characters, not UTF-16 units, as the server counts them.
    expect(validateCommand('\u{1F600}'.repeat(2000))).toBeNull();
    expect(validateCommand('\u{1F600}'.repeat(2001))).toBe(INVALID_COMMAND_TEXT);
  });

  it('refuses every invisible formatting character (Unicode Cf), as the server does (XC-5, D-T47)', () => {
    // RIGHT-TO-LEFT OVERRIDE, LEFT-TO-RIGHT ISOLATE, ZERO WIDTH SPACE, ZERO WIDTH JOINER, the BOM and the SOFT HYPHEN.
    for (const character of ['‮', '⁦', '​', '‍', '﻿', '­']) {
      expect(validateCommand(`echo a${character}b`)).toBe(INVALID_COMMAND_TEXT);
      expect(validateCommand(character)).toBe(INVALID_COMMAND_TEXT);
    }
    // Ordinary letters of any script and a tab stay allowed.
    for (const allowed of ['echo é', 'echo 中', 'printf "a\tb"', 'é', '中']) expect(validateCommand(allowed)).toBeNull();
  });
});

describe('merging chunks and commands', () => {
  it('merges chunks by seq without duplicates, in order', () => {
    const a = { seq: 1, stream: 'stdout' as const, text: 'a\n' };
    const b = { seq: 2, stream: 'stderr' as const, text: 'b\n' };
    const c = { seq: 3, stream: 'system' as const, text: 'c\n' };
    expect(mergeChunks([a, c], [b, c])).toEqual([a, b, c]);
    expect(mergeChunks([], [c, a])).toEqual([a, c]);
  });

  it('replaces a command by id in seq order, and never takes an older stage from a slower answer', () => {
    const one = command({ id: 'c1', seq: 1, status: 'finished', exit_code: 0 });
    const two = command({ id: 'c2', seq: 2, status: 'running' });
    const merged = mergeCommands([two], [one]);
    expect(merged.map((item) => item.id)).toEqual(['c1', 'c2']);
    expect(mergeCommands(merged, [command({ id: 'c2', seq: 2, status: 'finished', exit_code: 3 })]).map((item) => item.status)).toEqual(['finished', 'finished']);
    // A slower answer from before the command finished does not undo its final status.
    expect(mergeCommands([one], [command({ id: 'c1', seq: 1, status: 'running' })])[0].status).toBe('finished');
    expect(mergeCommands([two], [command({ id: 'c2', seq: 2, status: 'queued' })])[0].status).toBe('running');
    expect(mergeCommands([one, one], [one])).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- S-3.4: the server policy and the tab rule

describe('the server policy rows and texts (S-3.4 AC-1, AC-6; Amendment B-8)', () => {
  const POLICY = { snapshot_before_approval: true, end_session_on_timeout: true, reviewer_can_read: false };
  it('keeps the policy texts and their setting names', () => {
    expect(POLICY_HEADING).toBe('Server policy');
    expect(POLICY_TEXTS).toEqual({
      snapshot_before_approval: { text: 'The pinned commit can be opened before the plan is approved', setting: 'TERMINAL_SNAPSHOT_BEFORE_APPROVAL' },
      end_session_on_timeout: { text: 'A command that passes a limit ends the session', setting: 'TERMINAL_END_SESSION_ON_TIMEOUT' },
      reviewer_can_read: { text: "The run's reviewer can read this terminal", setting: 'TERMINAL_REVIEWER_CAN_READ' },
    });
    expect(LIMIT_TEXTS.map((item) => [item.text, item.setting])).toEqual([
      ['Time per command', 'TERMINAL_COMMAND_TIMEOUT_SECONDS'],
      ['Output per command', 'TERMINAL_OUTPUT_MAX_BYTES'],
      ['Idle limit', 'TERMINAL_IDLE_SECONDS'],
      ['Session limit', 'TERMINAL_SESSION_MAX_SECONDS'],
      ['Commands per session', 'TERMINAL_COMMANDS_PER_SESSION'],
      ['Workspace', 'TERMINAL_WORKSPACE_MAX_MB, TERMINAL_WORKSPACE_MAX_FILES'],
      ['Memory', 'TERMINAL_MEMORY_MB'],
      ['CPUs', 'TERMINAL_CPUS'],
      ['Processes', 'TERMINAL_PIDS_LIMIT'],
    ]);
    expect(POLICY_NOTE).toBe('The operator changes these in the backend .env. A change applies to new sessions; reviewer access changes at once.');
    expect(READ_ONLY_TEXT).toBe("Read-only: you are this run's reviewer. Only the run's owner can run commands.");
  });

  it('lists the 12 rows with the defaults, row 2 as the acceptance example', () => {
    const rows = policyRows(POLICY, limits());
    expect(rows.map((row) => `${row.term}: ${row.value}`)).toEqual([
      'The pinned commit can be opened before the plan is approved: yes (TERMINAL_SNAPSHOT_BEFORE_APPROVAL)',
      'A command that passes a limit ends the session: yes (TERMINAL_END_SESSION_ON_TIMEOUT)',
      "The run's reviewer can read this terminal: no (TERMINAL_REVIEWER_CAN_READ)",
      'Time per command: 300 s (TERMINAL_COMMAND_TIMEOUT_SECONDS)',
      'Output per command: 1 MB (TERMINAL_OUTPUT_MAX_BYTES)',
      'Idle limit: 15 minutes (TERMINAL_IDLE_SECONDS)',
      'Session limit: 60 minutes (TERMINAL_SESSION_MAX_SECONDS)',
      'Commands per session: 200 (TERMINAL_COMMANDS_PER_SESSION)',
      'Workspace: 64 MB and 4096 files (TERMINAL_WORKSPACE_MAX_MB, TERMINAL_WORKSPACE_MAX_FILES)',
      'Memory: 256 MB (TERMINAL_MEMORY_MB)',
      'CPUs: 1 (TERMINAL_CPUS)',
      'Processes: 64 (TERMINAL_PIDS_LIMIT)',
    ]);
  });

  it('shows "not reported" for a missing switch or number, and toggled values as set', () => {
    const missing = policyRows(null, normalizeLimits(null));
    expect(missing).toHaveLength(12);
    expect(missing.every((row) => row.value.startsWith('not reported ('))).toBe(true);
    const toggled = policyRows(
      { snapshot_before_approval: false, end_session_on_timeout: false, reviewer_can_read: true },
      limits({ cpus: 0.25, workspace_files: null, command_timeout_seconds: 5 }),
    );
    expect(toggled.map((row) => row.value)).toEqual([
      'no (TERMINAL_SNAPSHOT_BEFORE_APPROVAL)',
      'no (TERMINAL_END_SESSION_ON_TIMEOUT)',
      'yes (TERMINAL_REVIEWER_CAN_READ)',
      '5 s (TERMINAL_COMMAND_TIMEOUT_SECONDS)',
      '1 MB (TERMINAL_OUTPUT_MAX_BYTES)',
      '15 minutes (TERMINAL_IDLE_SECONDS)',
      '60 minutes (TERMINAL_SESSION_MAX_SECONDS)',
      '200 (TERMINAL_COMMANDS_PER_SESSION)',
      'not reported (TERMINAL_WORKSPACE_MAX_MB, TERMINAL_WORKSPACE_MAX_FILES)',
      '256 MB (TERMINAL_MEMORY_MB)',
      '0.25 (TERMINAL_CPUS)',
      '64 (TERMINAL_PIDS_LIMIT)',
    ]);
  });
});

describe('the Terminal tab rule (S-3.4 AC-4)', () => {
  it('shows the tab to the owner, and to anyone else only once reading was granted', () => {
    expect(terminalTabVisible({ owner: true, reviewerAccess: 'unknown' })).toBe(true);
    expect(terminalTabVisible({ owner: true, reviewerAccess: 'denied' })).toBe(true);
    expect(terminalTabVisible({ owner: false, reviewerAccess: 'granted' })).toBe(true);
    expect(terminalTabVisible({ owner: false, reviewerAccess: 'unknown' })).toBe(false);
    expect(terminalTabVisible({ owner: false, reviewerAccess: 'denied' })).toBe(false);
  });

  it('knows the off answer and shows only an error’s message', () => {
    const off = new ApiError(503, 'The sandbox terminal is switched off on this server.', { code: 'feature_disabled', feature: 'terminal' });
    expect(terminalOff(off)).toBe(true);
    expect(terminalOff(new ApiError(503, 'Docker is unavailable.', { code: 'runtime_unavailable' }))).toBe(false);
    expect(terminalOff(new ApiError(404, 'Coding run not found.', { code: 'not_found' }))).toBe(false);
    expect(errorMessage(new ApiError(422, 'Terminal request failed schema validation.', { code: 'invalid_request', fields: [['body', 'command']] }))).toBe(
      'Terminal request failed schema validation.',
    );
    expect(errorMessage({ detail: 'x' })).toBe('no answer');
  });
});

// ---------------------------------------------------------------- R2: the panel's rules as pure helpers (FE-T6, D-T57)

describe('reading an active session again (FE-T1, D-T52)', () => {
  const NOW = Date.parse('2026-12-23T09:00:00.000Z');
  const at = (ms: number) => new Date(NOW + ms).toISOString();
  const deadlines = (idleMs: number | null, lifetimeMs: number | null) => ({
    idle_expires_at: idleMs === null ? null : at(idleMs),
    expires_at: lifetimeMs === null ? null : at(lifetimeMs),
  });

  it('waits 30 s by default, or until the nearer deadline plus 1000 ms when that comes sooner, never under 1000 ms', () => {
    expect(TERMINAL_IDLE_POLL_MS).toBe(30000);
    // Both deadlines far away (15 and 60 minutes): the default.
    expect(nextSessionCheckMs(deadlines(900000, 3600000), NOW)).toBe(30000);
    // The idle deadline in 10 s: 11 s. The session limit sooner than the idle one: it wins.
    expect(nextSessionCheckMs(deadlines(10000, 3600000), NOW)).toBe(11000);
    expect(nextSessionCheckMs(deadlines(900000, 5000), NOW)).toBe(6000);
    // Exactly at the default, and just under it.
    expect(nextSessionCheckMs(deadlines(29000, 3600000), NOW)).toBe(30000);
    expect(nextSessionCheckMs(deadlines(28999, 3600000), NOW)).toBe(29999);
    // A deadline now or already passed: 1000 ms (the server's reaper may not have acted yet).
    expect(nextSessionCheckMs(deadlines(0, 3600000), NOW)).toBe(1000);
    expect(nextSessionCheckMs(deadlines(-60000, 3600000), NOW)).toBe(1000);
    expect(nextSessionCheckMs(deadlines(-500, 3600000), NOW)).toBe(1000);
  });

  it('gives the default when a deadline is missing or cannot be parsed', () => {
    expect(nextSessionCheckMs(deadlines(null, 5000), NOW)).toBe(30000);
    expect(nextSessionCheckMs(deadlines(5000, null), NOW)).toBe(30000);
    expect(nextSessionCheckMs({ idle_expires_at: 'soon', expires_at: at(5000) }, NOW)).toBe(30000);
    // Without an offset a time would be read as local time: not read.
    expect(nextSessionCheckMs({ idle_expires_at: '2026-12-23T09:00:05', expires_at: at(3600000) }, NOW)).toBe(30000);
    expect(nextSessionCheckMs({ idle_expires_at: '2026-13-45T09:00:05Z', expires_at: at(3600000) }, NOW)).toBe(30000);
  });

  it('backs off after a passed deadline the server has not acted on yet, and after lost answers (the R2 verifier’s S1)', () => {
    expect(OVERDUE_CHECK_MS).toBe(5000);
    // Overdue only once the nearer deadline plus 1000 ms has passed; a missing or unreadable deadline never is.
    expect(sessionOverdue(deadlines(-1000, 3600000), NOW)).toBe(true);
    expect(sessionOverdue(deadlines(-999, 3600000), NOW)).toBe(false);
    expect(sessionOverdue(deadlines(900000, -60000), NOW)).toBe(true);
    expect(sessionOverdue(deadlines(null, -60000), NOW)).toBe(false);
    expect(sessionOverdue({ idle_expires_at: 'soon', expires_at: at(-60000) }, NOW)).toBe(false);
    const calm = { quick: false, failures: 0, overdue: 0 };
    // Before the deadline: exactly nextSessionCheckMs.
    expect(recheckDelayMs(deadlines(900000, 3600000), NOW, calm)).toBe(30000);
    expect(recheckDelayMs(deadlines(10000, 3600000), NOW, calm)).toBe(11000);
    // After it: 5 s, doubled for each read made since, at most 30 s; never one read a second.
    const late = deadlines(-60000, 3600000);
    expect([0, 1, 2, 3, 4, 50].map((overdue) => recheckDelayMs(late, NOW, { ...calm, overdue }))).toEqual([5000, 10000, 20000, 30000, 30000, 30000]);
    // Lost answers: at least pollDelay(failures) from 1 s, at most 15 s; the 30 s idle delay is never shortened.
    const soon = deadlines(500, 3600000);
    expect([0, 1, 2, 3, 4, 5, 9].map((failures) => recheckDelayMs(soon, NOW, { ...calm, failures }))).toEqual([1500, 1500, 2000, 4000, 8000, 15000, 15000]);
    expect(recheckDelayMs(deadlines(900000, 3600000), NOW, { ...calm, failures: 9 })).toBe(30000);
    // The quick follow-up reads every second, later only after lost answers.
    expect(recheckDelayMs(late, NOW, { quick: true, failures: 0, overdue: 3 })).toBe(TERMINAL_POLL_MS);
    expect(recheckDelayMs(late, NOW, { quick: true, failures: 3, overdue: 0 })).toBe(4000);
    expect(recheckDelayMs(deadlines(null, null), NOW, { ...calm, failures: 2, overdue: 4 })).toBe(30000);
  });

  it('reads a starting or closing session every second, later after lost answers in a row (the follow-up verifier’s SF-C)', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((failures) => settleDelayMs(failures))).toEqual([1000, 1000, 2000, 4000, 8000, 15000, 15000]);
    expect(settleDelayMs(0)).toBe(TERMINAL_POLL_MS);
  });

  it('reads the server’s instants: microseconds, Z or an offset', () => {
    expect(instantMs('2026-12-23T09:00:05.123456Z')).toBe(NOW + 5123);
    expect(instantMs('2026-12-23T09:00:05Z')).toBe(NOW + 5000);
    expect(instantMs('2026-12-23T09:00:05.000000+00:00')).toBe(NOW + 5000);
    expect(instantMs('2026-12-23T13:00:05.5+04:00')).toBe(NOW + 5500);
    for (const bad of [null, undefined, '', 'soon', '2026-12-23', '2026-12-23T09:00:05', '2026-12-23 09:00:05Z']) expect(instantMs(bad)).toBeNull();
    // The session fixture's own deadlines (+00:00 with microseconds).
    expect(nextSessionCheckMs(normalizeSession(sessionJson()), Date.parse('2026-12-23T09:14:51.000Z'))).toBe(11000);
  });

  it('follows up after a command whose end may still end the session: not after a clean finish or a stop in place', () => {
    expect(SESSION_FOLLOW_UP_READS).toBe(30);
    expect(SESSION_ENDING_STATUSES).toEqual(['timed_out', 'output_limit', 'cancelled', 'failed', 'interrupted']);
    const ends = Object.fromEntries(ALL_STATUSES.map((status) => [status, mayEndSession({ status, stopped_in_place: false })]));
    expect(ends).toEqual({
      queued: false,
      running: false,
      finished: false,
      timed_out: true,
      output_limit: true,
      cancelled: true,
      failed: true,
      interrupted: true,
      unknown: false,
    });
    expect(mayEndSession({ status: 'timed_out', stopped_in_place: true })).toBe(false);
    expect(mayEndSession({ status: 'output_limit', stopped_in_place: true })).toBe(false);
  });
});

describe('the focus target after a start, a close, or the session leaving active (FE-T4, D-T55; FE-T6)', () => {
  const view = (status: string, role = 'owner', can_use = true) => normalizeSession(sessionJson({ status, viewer: { role, can_use } }));

  it('moves to the input after an active start, else to the heading', () => {
    expect(focusAfterStart({ session: view('active') })).toBe('input');
    for (const status of ['ended', 'cleanup_pending', 'starting', 'closing', 'exploded']) expect(focusAfterStart({ session: view(status) })).toBe('heading');
    // An active session the viewer cannot use has no input: the heading.
    expect(focusAfterStart({ session: view('active', 'reviewer', true) })).toBe('heading');
  });

  it('moves to Check again after a definite refusal, and nowhere new after a lost answer (amends D-T38)', () => {
    expect(focusAfterStart({ error: new ApiError(409, 'You already have an open sandbox session.', { code: 'session_active' }) })).toBe('check');
    expect(focusAfterStart({ error: new ApiError(503, 'Off.', { code: 'feature_disabled' }) })).toBe('check');
    expect(focusAfterStart({ error: new ApiError(0, 'Request timed out.') })).toBeNull();
    expect(focusAfterStart({ error: new ApiError(503, 'Docker could not be reached.', { code: 'runtime_unavailable' }) })).toBeNull();
    expect(focusAfterStart({ error: new TypeError('offline') })).toBeNull();
  });

  it('moves to the heading after a close answer, and nowhere new after a failed close', () => {
    expect(focusAfterClose({ session: view('ended') })).toBe('heading');
    expect(focusAfterClose({ session: view('cleanup_pending') })).toBe('heading');
    expect(focusAfterClose({ error: new ApiError(0, 'Network failure.') })).toBeNull();
  });

  it('moves to the heading when the session leaves active while focus was in its form; a waiting target wins', () => {
    expect(focusOnRender({ pending: null, wasActive: true, active: false, focusInForm: true })).toBe('heading');
    expect(focusOnRender({ pending: null, wasActive: true, active: false, focusInForm: false })).toBeNull();
    expect(focusOnRender({ pending: null, wasActive: false, active: false, focusInForm: true })).toBeNull();
    expect(focusOnRender({ pending: null, wasActive: true, active: true, focusInForm: true })).toBeNull();
    expect(focusOnRender({ pending: 'input', wasActive: true, active: false, focusInForm: true })).toBe('input');
    expect(focusOnRender({ pending: 'check', wasActive: false, active: false, focusInForm: false })).toBe('check');
  });
});

describe('the input, the request identities and the end status (FE-T2, FE-T4, FE-T6)', () => {
  it('empties the command field only after a 2xx, and only while it still holds the sent text', () => {
    expect(inputAfterRun('ls -la', 'ls -la', true)).toBe('');
    expect(inputAfterRun('pwd', 'ls -la', true)).toBe('pwd');
    // A refusal or a lost answer keeps the text, so a retry is the same request with the same key.
    expect(inputAfterRun('ls -la', 'ls -la', false)).toBe('ls -la');
    expect(inputAfterRun('pwd', 'ls -la', false)).toBe('pwd');
  });

  it('knows the newest session of the run and the highest command seq of the session', () => {
    const runView = normalizeRunView({ sessions: [sessionJson({ id: 'ses-3' }), sessionJson({ id: 'ses-2' })] });
    expect(newestKnownSessionId(runView, normalizeSession(sessionJson({ id: 'ses-4' })))).toBe('ses-4');
    expect(newestKnownSessionId(runView, null)).toBe('ses-3');
    expect(newestKnownSessionId(normalizeRunView({ sessions: [] }), null)).toBeNull();
    expect(newestKnownSessionId(null, null)).toBeNull();
    expect(highestKnownSeq([command({ id: 'c2', seq: 2 }), command({ id: 'c7', seq: 7 }), command({ id: 'c5', seq: 5 }), command({ id: 'cx', seq: null })])).toBe(7);
    expect(highestKnownSeq([command({ id: 'cx', seq: null })])).toBeNull();
    expect(highestKnownSeq([])).toBeNull();
  });

  it('announces an ended or cleanup_pending session without commands: the end reason, the failure text and the cleanup warning (FE-T4, D-T55)', () => {
    const failed = normalizeSession(
      sessionJson({ status: 'ended', end_reason: 'start_failed', failure: { code: 'limits_not_applied', text: 'Docker did not apply the sandbox limits, so the session was not started.' }, started_at: null }),
    );
    expect(sessionEndStatus(failed)).toBe('The sandbox did not start. Docker did not apply the sandbox limits, so the session was not started.');
    expect(sessionEndStatus({ ...failed, commands: [] })).toBe(sessionEndStatus(failed));
    const pending = normalizeSession(sessionJson({ status: 'cleanup_pending', end_reason: 'start_failed', failure: { code: 'seed_failed', text: 'The files could not be copied into the sandbox.' } }));
    expect(sessionEndStatus(pending)).toBe(`The sandbox did not start. The files could not be copied into the sandbox. ${CLEANUP_PENDING_TEXT}`);
    const closed = normalizeSession(sessionJson({ status: 'ended', end_reason: 'closed_by_owner' }));
    expect(sessionEndStatus(closed)).toBe('Closed by you.');
    expect(sessionEndStatus(closed, true)).toBe("Closed by the run's owner.");
    // A failure without text adds nothing; an open session or one with commands has no end status.
    expect(sessionEndStatus(normalizeSession(sessionJson({ status: 'ended', end_reason: 'start_failed', failure: { code: 'seed_failed', text: null } })))).toBe('The sandbox did not start.');
    expect(sessionEndStatus(normalizeSession(sessionJson({ status: 'ended', end_reason: 'closed_by_owner', commands: [commandJson()] })))).toBeNull();
    for (const status of ['active', 'starting', 'closing', 'exploded']) expect(sessionEndStatus(normalizeSession(sessionJson({ status })))).toBeNull();
  });

  it('the status paragraph of a shown session: the newest command, then the end reason and the cleanup warning once it ended (the R2 verifier’s S4)', () => {
    const finished = commandJson({ status: 'finished', exit_code: 0, duration_ms: 120 });
    const timedOut = commandJson({ id: 'cmd-2', seq: 2, command: 'sleep 999', status: 'timed_out', duration_ms: 300004 });
    const shown = (overrides: Record<string, unknown>, commands: unknown[]) => normalizeSession(sessionJson({ ...overrides, commands }));
    // Active: the newest command's line only.
    expect(sessionStatusText(shown({}, [finished]))).toBe('Finished: exit code 0 in 0.1 s.');
    expect(sessionStatusText(shown({}, [finished, timedOut]))).toBe('Stopped: the command passed its 300 s limit. The sandbox was closed; start a new session.');
    // Ended by the server after a clean finish: the end reason follows, in the reviewer's words for the reviewer.
    expect(sessionStatusText(shown({ status: 'ended', end_reason: 'idle_timeout' }, [finished]))).toBe('Finished: exit code 0 in 0.1 s. Closed after 15 minutes without a command.');
    expect(sessionStatusText(shown({ status: 'ended', end_reason: 'closed_by_owner' }, [finished]), true)).toBe("Finished: exit code 0 in 0.1 s. Closed by the run's owner.");
    expect(sessionStatusText(shown({ status: 'ended', end_reason: 'command_timed_out' }, [finished, timedOut]))).toBe(
      'Stopped: the command passed its 300 s limit. The sandbox was closed; start a new session. Closed because a command ran past its time limit.',
    );
    // cleanup_pending adds the warning; an unknown end reason reads as ENDED_TEXT.
    expect(sessionStatusText(shown({ status: 'cleanup_pending', end_reason: 'closed_by_owner' }, [finished]))).toBe(`Finished: exit code 0 in 0.1 s. Closed by you. ${CLEANUP_PENDING_TEXT}`);
    expect(sessionStatusText(shown({ status: 'ended', end_reason: 'exploded' }, [finished]))).toBe(`Finished: exit code 0 in 0.1 s. ${ENDED_TEXT}`);
    // Without commands: sessionEndStatus, else nothing.
    expect(sessionStatusText(shown({ status: 'ended', end_reason: 'closed_by_owner' }, []))).toBe('Closed by you.');
    expect(sessionStatusText(shown({}, []))).toBe('');
  });

  it('leaves out a newest command that still reads queued or running once the session has ended: only the end shows (the follow-up verifier’s SF-D)', () => {
    const finished = commandJson({ status: 'finished', exit_code: 0, duration_ms: 120 });
    const running = commandJson({ id: 'cmd-2', seq: 2, command: 'sleep 30', status: 'running' });
    const queued = commandJson({ id: 'cmd-3', seq: 3, command: 'sleep 30', status: 'queued' });
    const shown = (overrides: Record<string, unknown>, commands: unknown[]) => normalizeSession(sessionJson({ ...overrides, commands }));
    // While the session is open, the working command's line is the status, as before.
    expect(sessionStatusText(shown({}, [finished, running]))).toBe('Running: sleep 30');
    expect(sessionStatusText(shown({}, [queued]))).toBe('Queued: sleep 30');
    // A close answer keeps the old command list: never "Running: sleep 30 Closed by you.".
    expect(sessionStatusText(shown({ status: 'ended', end_reason: 'closed_by_owner' }, [finished, running]))).toBe('Closed by you.');
    expect(sessionStatusText(shown({ status: 'ended', end_reason: 'closed_by_owner' }, [running]), true)).toBe("Closed by the run's owner.");
    expect(sessionStatusText(shown({ status: 'cleanup_pending', end_reason: 'closed_by_owner' }, [queued]))).toBe(`Closed by you. ${CLEANUP_PENDING_TEXT}`);
    expect(sessionStatusText(shown({ status: 'ended', end_reason: 'exploded' }, [running]))).toBe(ENDED_TEXT);
    // Once the next read settles it (cancelled), its line comes back before the end reason.
    const cancelled = commandJson({ id: 'cmd-2', seq: 2, command: 'sleep 30', status: 'cancelled', duration_ms: 900 });
    expect(sessionStatusText(shown({ status: 'ended', end_reason: 'closed_by_owner' }, [finished, cancelled]))).toBe('Stopped: the session was closed. Closed by you.');
  });
});
