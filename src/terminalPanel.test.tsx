// WS14 terminal v1, frontend S-3.2 and S-3.4 (architecture A-13, A-14, A-17; packet P3 Amendment B):
// static renders of the Terminal tab in each state (off, loading, no session, a source unavailable,
// active with commands, a stopped command, an ended session, cleanup_pending, the reviewer's
// read-only view), the field and heading rules, inert output and no green marker, plus source pins
// on the Coding page's tab wiring (effects do not run in a static render). No jsdom, no server, no
// container and no browser here; the real browser walk is tests/terminal_workflow.mjs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TerminalPanel, type TerminalSeed } from './components/terminal/TerminalPanel';
import {
  CHECK_AGAIN_LABEL,
  CLEANUP_PENDING_TEXT,
  CLOSE_LABEL,
  CLOSING_TEXT,
  EXIT_BADGE_CLASS,
  FIXED_LABEL,
  HEADING,
  LOADING_TEXT,
  POLICY_HEADING,
  POLICY_NOTE,
  READ_ONLY_TEXT,
  RUN_LABEL,
  SOURCE_HINTS,
  START_LABEL,
  STARTING_TEXT,
  TAB_LABEL,
  TESTS_TAB_LABEL,
  UNKNOWN_SOURCE_TEXT,
} from './components/terminal/terminal';
import { toneBox, toneText } from './components/coding/ui';
import { defaultTabFor } from './components/coding/runStages';
import { normalizeCommand, normalizeRunView, normalizeSession } from './services/terminal';
import type { CodingRun } from './types/coding';
import type { TerminalChunk } from './types/terminal';

const decode = (html: string) =>
  html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ''));
/** A source file under src/, read as text, with LF line ends (the pattern of src/specRuns.test.tsx). */
const source = (file: string) => readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), file), 'utf8').replace(/\r\n/g, '\n');
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
const GREEN = /success|emerald|green|#14532d|#bbf7d0/i;

const RUN = { id: 'run-1', owner_id: 'owner-1', reviewer_id: 'reviewer-1', status: 'approved' } as unknown as CodingRun;
const SHA = 'abcdef0123456789'.repeat(4);
const LIMITS = {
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
const NOT_APPROVED = "The run's plan is not approved, so its changes cannot run in the sandbox. Use the pinned commit instead.";
const OWNER = { role: 'owner', can_use: true };

const viewOf = (overrides: Record<string, unknown> = {}) =>
  normalizeRunView({
    run_id: 'run-1',
    eligibility: { candidate: { available: true, reason: null }, snapshot: { available: true, reason: null } },
    languages: ['python', 'javascript', 'typescript'],
    limits: LIMITS,
    policy: { snapshot_before_approval: true, end_session_on_timeout: true, reviewer_can_read: false },
    sessions: [],
    viewer: OWNER,
    label: 'sandbox terminal',
    official_evidence: false,
    ...overrides,
  });
const commandOf = (overrides: Record<string, unknown> = {}) =>
  normalizeCommand({
    id: 'cmd-1',
    session_id: 'ses-1',
    seq: 1,
    command: 'ls',
    status: 'finished',
    exit_code: 0,
    duration_ms: 120,
    stdout_sha256: SHA,
    stderr_sha256: SHA,
    excerpt_truncated: false,
    stopped_in_place: false,
    ...overrides,
  });
const sessionOf = (overrides: Record<string, unknown> = {}, commands: Record<string, unknown>[] = []) =>
  normalizeSession({
    id: 'ses-1',
    run_id: 'run-1',
    owner_id: 'owner-1',
    status: 'active',
    end_reason: null,
    failure: null,
    source: 'candidate',
    language: 'python',
    image_ref: 'bhiv-coding-python@sha256:' + 'f'.repeat(64),
    runner_origin: 'offline_test_double',
    files_sha256: SHA,
    file_count: 6,
    limits: LIMITS,
    // A started session (only a started sandbox has started_at; D-T54).
    started_at: '2026-12-23T09:00:01.000000Z',
    viewer: OWNER,
    commands: commands.map((item) => ({ ...commandOf(item), ...item })),
    ...overrides,
  });
const chunk = (seq: number, value: string, stream: TerminalChunk['stream'] = 'stdout'): TerminalChunk => ({ seq, stream, text: value });
const render = (seed: TerminalSeed) => renderToStaticMarkup(<TerminalPanel run={RUN} seed={seed} />);
/** The radio of a source (React writes `checked` and `value` after the other attributes). */
const radio = (html: string, value: string) => html.match(new RegExp(`<input type="radio" name="terminal-source"[^>]*value="${value}"/>`))?.[0] ?? '';
/** The opening tag's attributes of the button with this label, or null. */
const button = (html: string, label: string) => html.match(new RegExp(`<button([^>]*)>${label}</button>`))?.[1] ?? null;

/** Every <input>, <select> and <textarea> sits inside a <label>. */
const fieldsOutsideLabels = (html: string) => {
  const outside: string[] = [];
  const fields = /<(input|select|textarea)\b/g;
  for (let match = fields.exec(html); match; match = fields.exec(html)) {
    const before = html.slice(0, match.index);
    if (before.lastIndexOf('<label') < 0 || before.lastIndexOf('<label') < before.lastIndexOf('</label>')) outside.push(html.slice(match.index, match.index + 80));
  }
  return outside;
};
/** The rules every state keeps (S-3.2 AC-1, AC-3, AC-6). */
const expectPanelRules = (html: string) => {
  expect(count(text(html), FIXED_LABEL)).toBe(1);
  expect(html).toMatch(/^<section data-testid="terminal-panel" aria-labelledby="terminal-heading"/);
  expect(html).toMatch(/<h3[^>]*id="terminal-heading"[^>]*tabindex="-1"[^>]*>Sandbox terminal<\/h3>/i);
  expect(html).not.toMatch(/<h[12456][\s>]/);
  expect(count(html, 'role="status"')).toBe(1);
  expect(fieldsOutsideLabels(html)).toEqual([]);
  expect(html).not.toMatch(/<textarea[^>]*aria-label/);
  expect(html).not.toMatch(GREEN);
  expect(html).not.toMatch(/<script/i);
};

const ACTIVE_COMMANDS = [
  { id: 'cmd-1', seq: 1, command: 'ls', status: 'finished', exit_code: 0, duration_ms: 120 },
  { id: 'cmd-2', seq: 2, command: 'exit 3', status: 'finished', exit_code: 3, duration_ms: 4321 },
  { id: 'cmd-3', seq: 3, command: 'echo secret-fixture', status: 'running', exit_code: null, duration_ms: null, stdout_sha256: null, stderr_sha256: null },
];
const ACTIVE_CHUNKS = {
  'cmd-1': [chunk(1, 'sandbox terminal offline test double: no container ran; this is fixed test output.\n'), chunk(2, 'calculator.py\n')],
  'cmd-2': [chunk(1, 'offline test double: exit 3 requested\n', 'stderr')],
  'cmd-3': [chunk(1, '<script>window.terminalRan=true</script>\n'), chunk(2, '[REDACTED]\n')],
};

describe('the Terminal tab in each state (S-3.2 AC-1 to AC-4, AC-6)', () => {
  it('off: shows the server’s reason and nothing else', () => {
    const html = render({ off: 'The sandbox terminal is switched off on this server.' });
    expectPanelRules(html);
    expect(text(html)).toContain('The sandbox terminal is switched off on this server.');
    expect(html).toMatch(/<p role="status"[^>]*>The sandbox terminal is switched off on this server\.<\/p>/);
    expect(html).not.toMatch(/<form|<details|role="alert"|<button/);
  });

  it('loading: says so, with the fixed label', () => {
    const html = render({ loading: true });
    expectPanelRules(html);
    expect(text(html)).toContain(LOADING_TEXT);
    expect(html).not.toMatch(/<form|<button/);
  });

  it('no session: both sources with their hints, the Toolchain select, Start sandbox session and the limits', () => {
    const html = render({ view: viewOf() });
    expectPanelRules(html);
    const plain = text(html);
    expect(html).toMatch(/<legend[^>]*>Files<\/legend>/);
    expect(radio(html, 'candidate')).toContain('checked=""');
    expect(radio(html, 'snapshot')).not.toContain('checked=""');
    for (const value of ['candidate', 'snapshot']) expect(radio(html, value)).not.toContain('disabled=""');
    expect(plain).toContain(`Approved changes${SOURCE_HINTS.candidate}`);
    expect(plain).toContain(`Pinned commit${SOURCE_HINTS.snapshot}`);
    expect(html).toMatch(/<label[^>]*>Toolchain<select[^>]*><option value="python" selected="">python<\/option><option value="javascript">javascript<\/option><option value="typescript">typescript<\/option><\/select><\/label>/);
    expect(button(html, START_LABEL)).toContain('type="submit"');
    expect(button(html, START_LABEL)).not.toContain('disabled=""');
    expect(plain).toContain(
      'Each command: up to 300 s and 1 MB of output. The session closes after 15 minutes without a command, and after 60 minutes at most. No network.',
    );
    expect(html).not.toContain('aria-label="Commands"');
    expect(html).not.toContain('aria-label="Run a command"');
  });

  it('a single toolchain shows no select; none listed sends none', () => {
    expect(render({ view: viewOf({ languages: ['python'] }) })).not.toContain('Toolchain');
    expect(render({ view: viewOf({ languages: [] }) })).not.toContain('Toolchain');
  });

  it('a source unavailable: its radio is disabled with the server’s reason, and the other is chosen', () => {
    const html = render({ view: viewOf({ eligibility: { candidate: { available: false, reason: NOT_APPROVED }, snapshot: { available: true, reason: null } } }) });
    expectPanelRules(html);
    expect(radio(html, 'candidate')).toContain('disabled=""');
    expect(radio(html, 'candidate')).not.toContain('checked=""');
    expect(radio(html, 'snapshot')).toContain('checked=""');
    expect(text(html)).toContain(`Approved changes${NOT_APPROVED}`);
    expect(button(html, START_LABEL)).not.toContain('disabled=""');
  });

  it('both sources refused (the coding gate, or no reason sent): the reasons show and starting is disabled (AC-4)', () => {
    const refusal = 'The coding runtime is disabled on this server.';
    const html = render({ view: viewOf({ eligibility: { candidate: { available: false, reason: refusal }, snapshot: { available: false } } }) });
    expectPanelRules(html);
    expect(text(html)).toContain(`Approved changes${refusal}`);
    expect(text(html)).toContain(`Pinned commit${UNKNOWN_SOURCE_TEXT}`);
    for (const value of ['candidate', 'snapshot']) expect(radio(html, value)).toContain('disabled=""');
    expect(button(html, START_LABEL)).toContain('disabled=""');
  });

  it('active with commands: facts, history with neutral badges, inert output, the input and Close session', () => {
    const html = render({ view: viewOf(), session: sessionOf({}, ACTIVE_COMMANDS), chunks: ACTIVE_CHUNKS });
    expectPanelRules(html);
    const plain = text(html);
    expect(plain).toContain('SourceApproved changes');
    expect(plain).toContain(`Imagebhiv-coding-python@sha256:${'f'.repeat(64)}`);
    expect(plain).toContain('Filesabcdef012345 (6 files)');
    expect(plain).toContain('Ran in: offline test double (no container ran)');
    expect(plain).toContain('Statusactive');
    expect(plain).toContain('Limits' + 'Each command: up to 300 s and 1 MB of output.');
    // One <li> per command, $ <command>, a neutral badge (always EXIT_BADGE_CLASS) and the duration.
    expect(html).toContain('<ol aria-label="Commands"');
    expect(count(html, '<li>')).toBe(3);
    const badges = [...html.matchAll(/<span class="([^"]*)">(exit \d+|running|queued|timed out|output limit|cancelled|stopped|interrupted|unknown)<\/span>/g)];
    expect(badges.map((match) => match[2])).toEqual(['exit 0', 'exit 3', 'running']);
    for (const match of badges) expect(match[1]).toBe(EXIT_BADGE_CLASS);
    expect(plain).toContain('$ ls');
    expect(plain).toContain('0.1 s');
    expect(plain).toContain('4.3 s');
    // Output is text inside <pre>: a script in a chunk is escaped, never markup. Each <pre> sits in a
    // <figure> named by its visually hidden caption; the <pre> itself carries no name (FE-T7, D-T58).
    expect(html).toMatch(/<figure><figcaption class="sr-only">Sandbox terminal output of command 3<\/figcaption><pre class="ide-terminal[^"]*">/);
    expect(count(html, '<figure><figcaption class="sr-only">Sandbox terminal output of command ')).toBe(3);
    expect(html).not.toMatch(/<pre[^>]*aria-label/);
    expect(html).toContain('&lt;script&gt;window.terminalRan=true&lt;/script&gt;');
    expect(html).toContain('<span class="text-[#C1C8CF]">offline test double: exit 3 requested\n</span>');
    expect(plain).toContain('[REDACTED]');
    // The newest command is open; the others are folded.
    expect(count(html, '<details open=""')).toBe(1);
    expect(html.indexOf('<details open=""')).toBeGreaterThan(html.indexOf('$ exit 3'));
    // The input form, Run command off while a command runs, Close session, the status line.
    expect(html).toMatch(/<form aria-label="Run a command"/);
    // No maxLength: the browser would cut a longer paste silently; validateCommand shows the server's rule instead (FE-T5, D-T56).
    expect(html).toMatch(/<label[^>]*>Command<input type="text" autoComplete="off" spellCheck="false"/i);
    expect(html).not.toMatch(/maxLength/i);
    expect(button(html, RUN_LABEL)).toContain('type="submit"');
    expect(button(html, RUN_LABEL)).toContain('disabled=""');
    expect(button(html, CLOSE_LABEL)).not.toBeNull();
    expect(button(html, CLOSE_LABEL)).not.toContain('disabled=""');
    expect(html).toMatch(/<p role="status"[^>]*>Running: echo secret-fixture<\/p>/);
    expect(html).not.toContain(START_LABEL);
    expect(plain).toContain(`stdout sha256${SHA}`);
  });

  it('active and idle: Run command waits for a valid command (the server’s rule is the hint)', () => {
    const html = render({ view: viewOf(), session: sessionOf({}, [ACTIVE_COMMANDS[0]]), chunks: ACTIVE_CHUNKS });
    expectPanelRules(html);
    expect(html).toMatch(/<p role="status"[^>]*>Finished: exit code 0 in 0\.1 s\.<\/p>/);
    expect(text(html)).toContain(
      'A command is 1 to 2000 characters on one line, without control characters or invisible formatting characters.',
    );
    expect(html).toMatch(/aria-describedby="terminal-command-hint"/);
  });

  it('a stopped command that ended the session: the error tone, the end reason and a new start', () => {
    const html = render({
      view: viewOf(),
      session: sessionOf({ status: 'ended', end_reason: 'command_timed_out', container_removed: true }, [
        { id: 'cmd-1', seq: 1, command: 'sleep 999', status: 'timed_out', exit_code: null, duration_ms: 300004, stdout_sha256: SHA },
      ]),
    });
    expectPanelRules(html);
    // The end reason is announced in the status paragraph too (the R2 verifier's S4).
    expect(html).toContain(
      `<p role="status" class="break-words ${toneText.error}">Stopped: the command passed its 300 s limit. The sandbox was closed; start a new session. Closed because a command ran past its time limit.</p>`,
    );
    expect(text(html)).toContain('Closed because a command ran past its time limit.');
    expect(text(html)).toContain('timed out');
    expect(html).not.toContain('aria-label="Run a command"');
    expect(html).not.toContain(CLOSE_LABEL);
    // The ended session is shown above the start form.
    expect(html.indexOf('Closed because a command ran past its time limit.')).toBeLessThan(html.indexOf(START_LABEL));
  });

  it('an ended session closed by its owner, and a failed start with its failure text', () => {
    const closed = render({ view: viewOf(), session: sessionOf({ status: 'ended', end_reason: 'closed_by_owner' }, [ACTIVE_COMMANDS[0]]) });
    expectPanelRules(closed);
    expect(text(closed)).toContain('Closed by you.');
    expect(closed).toContain(START_LABEL);
    expect(closed).not.toContain('<input type="text"');
    const failed = render({
      view: viewOf(),
      session: sessionOf({ status: 'ended', end_reason: 'start_failed', started_at: null, failure: { code: 'seed_failed', text: 'The files could not be copied into the sandbox.' } }),
    });
    expectPanelRules(failed);
    expect(text(failed)).toContain('The sandbox did not start.The files could not be copied into the sandbox.');
  });

  it('a failed start with the real runner: "Ran in: not started", the status paragraph announces it, and Start is offered again (FE-T3, XC-2, FE-T4; D-T54, D-T55)', () => {
    const imageText = 'The sandbox could not run sh, tar and sleep in this toolchain image.';
    const html = render({
      view: viewOf(),
      session: sessionOf({
        status: 'ended',
        end_reason: 'start_failed',
        started_at: null,
        runner_origin: 'actual_container_execution',
        failure: { code: 'image_unsuitable', text: imageText },
      }),
    });
    expectPanelRules(html);
    expect(text(html)).toContain('Ran in: not started');
    expect(text(html)).not.toContain('Ran in: sandbox container');
    // The one status paragraph carries the end reason and the failure text.
    expect(html).toContain(`<p role="status" class="break-words text-surface-200">The sandbox did not start. ${imageText}</p>`);
    expect(count(html, 'role="status"')).toBe(1);
    expect(button(html, START_LABEL)).not.toContain('disabled=""');
    expect(html).not.toContain('aria-label="Commands"');
  });

  it('a failed start left cleanup_pending: the status paragraph adds the cleanup warning, and the warning box stays (FE-T4, D-T55)', () => {
    // The server's limits_not_applied failure text (R1, D-T44).
    const notApplied = 'Docker did not apply the sandbox limits, so the session was not started.';
    const html = render({
      view: viewOf(),
      session: sessionOf({ status: 'cleanup_pending', end_reason: 'start_failed', started_at: null, runner_origin: 'actual_container_execution', failure: { code: 'limits_not_applied', text: notApplied } }),
    });
    expectPanelRules(html);
    expect(html).toContain(`<p role="status" class="break-words text-surface-200">The sandbox did not start. ${notApplied} ${CLEANUP_PENDING_TEXT}</p>`);
    expect(html).toContain(`${toneBox.warning}">${CLEANUP_PENDING_TEXT}</p>`);
    expect(text(html)).toContain('Ran in: not started');
    expect(html).not.toContain(START_LABEL);
  });

  it('an ended session without commands: the status paragraph names the end, in the reviewer’s words for the reviewer (FE-T4)', () => {
    const owner = render({ view: viewOf(), session: sessionOf({ status: 'ended', end_reason: 'closed_by_owner' }) });
    expectPanelRules(owner);
    expect(owner).toMatch(/<p role="status"[^>]*>Closed by you\.<\/p>/);
    const reviewer = render({ view: reviewerView(), session: sessionOf({ status: 'ended', end_reason: 'closed_by_owner', viewer: { role: 'reviewer', can_use: false } }) });
    expectPanelRules(reviewer);
    expect(decode(reviewer)).toMatch(/<p role="status"[^>]*>Closed by the run's owner\.<\/p>/);
    // An active session without commands has an empty status paragraph, as before.
    expect(render({ view: viewOf(), session: sessionOf() })).toMatch(/<p role="status"[^>]*><\/p>/);
  });

  it('a session that ended after a command stopped in place no longer says it is still open (FE-T1)', () => {
    const html = render({
      view: viewOf(),
      session: sessionOf({ status: 'ended', end_reason: 'idle_timeout', limits: { ...LIMITS, end_session_on_timeout: false } }, [
        { id: 'cmd-1', seq: 1, command: 'timeout-fixture', status: 'timed_out', exit_code: null, duration_ms: 3, stopped_in_place: true },
      ]),
    });
    expectPanelRules(html);
    expect(html).toContain(
      `<p role="status" class="break-words ${toneText.error}">Stopped: the command passed its 300 s limit. The sandbox was closed; start a new session. Closed after 15 minutes without a command.</p>`,
    );
    expect(text(html)).not.toContain('The session is still open.');
    expect(text(html)).toContain('Closed after 15 minutes without a command.');
  });

  it('an end the server made after a clean finish is announced in the status paragraph, in the reviewer’s words for the reviewer (the R2 verifier’s S4)', () => {
    const owner = render({ view: viewOf(), session: sessionOf({ status: 'ended', end_reason: 'idle_timeout' }, [ACTIVE_COMMANDS[0]]) });
    expectPanelRules(owner);
    expect(owner).toMatch(/<p role="status"[^>]*>Finished: exit code 0 in 0\.1 s\. Closed after 15 minutes without a command\.<\/p>/);
    const reviewer = render({
      view: reviewerView(),
      session: sessionOf({ status: 'ended', end_reason: 'closed_by_owner', viewer: { role: 'reviewer', can_use: false } }, [ACTIVE_COMMANDS[0]]),
    });
    expectPanelRules(reviewer);
    expect(decode(reviewer)).toMatch(/<p role="status"[^>]*>Finished: exit code 0 in 0\.1 s\. Closed by the run's owner\.<\/p>/);
    // While the session is active the status paragraph is the command's line only.
    expect(render({ view: viewOf(), session: sessionOf({}, [ACTIVE_COMMANDS[0]]) })).toMatch(/<p role="status"[^>]*>Finished: exit code 0 in 0\.1 s\.<\/p>/);
  });

  it('cleanup_pending: the warning text, no start, no close and no input', () => {
    const html = render({ view: viewOf(), session: sessionOf({ status: 'cleanup_pending', end_reason: 'closed_by_owner' }, [ACTIVE_COMMANDS[0]]) });
    expectPanelRules(html);
    expect(html).toContain(`${toneBox.warning}">${CLEANUP_PENDING_TEXT}</p>`);
    // The status paragraph announces the end and the unconfirmed removal too (the R2 verifier's S4).
    expect(html).toContain(`<p role="status" class="break-words text-surface-200">Finished: exit code 0 in 0.1 s. Closed by you. ${CLEANUP_PENDING_TEXT}</p>`);
    expect(html).not.toContain(START_LABEL);
    expect(html).not.toContain(CLOSE_LABEL);
    expect(html).not.toContain('aria-label="Run a command"');
  });

  it('starting and closing: the status says so, with every panel rule', () => {
    const starting = render({ view: viewOf(), busy: 'start' });
    expectPanelRules(starting);
    expect(starting).toMatch(new RegExp(`<p role="status"[^>]*>${STARTING_TEXT}</p>`));
    const closing = render({ view: viewOf(), session: sessionOf({}, [ACTIVE_COMMANDS[0]]), busy: 'close' });
    expectPanelRules(closing);
    expect(closing).toMatch(new RegExp(`<p role="status"[^>]*>${CLOSING_TEXT}</p>`));
  });

  it('an error shows the server’s sentence in one alert', () => {
    const html = render({ view: viewOf(), error: 'You already have an open sandbox session. Close it before starting another.' });
    expectPanelRules(html);
    expect(count(html, 'role="alert"')).toBe(1);
    expect(html).toMatch(/<p id="terminal-alert" role="alert"[^>]*>You already have an open sandbox session\. Close it before starting another\.<\/p>/);
    // An error alone (a lost answer) leaves Start usable, so a retry is the same request.
    expect(button(html, START_LABEL)).not.toContain('disabled=""');
    expect(button(html, CHECK_AGAIN_LABEL)).toBeNull();
  });

  it('a refused start: the server’s sentence, Start disabled and Check again beside it (REQ-32, D-T38)', () => {
    const html = render({ view: viewOf(), error: 'Another sandbox session is open on this machine. Try again when it closes.', refused: true });
    expectPanelRules(html);
    expect(count(html, 'role="alert"')).toBe(1);
    expect(html).toMatch(/<p id="terminal-alert" role="alert"[^>]*>Another sandbox session is open on this machine\. Try again when it closes\.<\/p>/);
    expect(button(html, START_LABEL)).toContain('disabled=""');
    expect(button(html, START_LABEL)).toContain('id="terminal-start"');
    const check = button(html, CHECK_AGAIN_LABEL);
    expect(check).not.toBeNull();
    // Its id is where focus goes after the refusal (D-T55, amending D-T38).
    expect(check).toContain('id="terminal-check-again"');
    expect(check).toContain('type="button"');
    expect(check).toContain('aria-describedby="terminal-alert"');
    expect(check).not.toContain('disabled=""');
    expect(count(html, CHECK_AGAIN_LABEL)).toBe(1);
    // Without a refusal there is no Check again, and Start can be pressed.
    const plain = render({ view: viewOf() });
    expect(button(plain, CHECK_AGAIN_LABEL)).toBeNull();
    expect(button(plain, START_LABEL)).not.toContain('disabled=""');
  });

  it('sets the refusal only on a definite answer; Check again reads the run view again; the settle poll is a chain (source pins)', () => {
    const panel = source('components/terminal/TerminalPanel.tsx');
    expect(panel).toContain('if (answerDefinite(error)) setRefused(true);');
    expect(panel).toContain('const canStart = !!view && canUse && !sessionOpen && !busy && !refused && !checking && !!selected;');
    expect(panel).toMatch(/const checkAgain = async \(\) => \{[\s\S]*?await listForRun\(run\.id\);[\s\S]*?setRefused\(false\);[\s\S]*?focusNext\.current = 'start';/);
    // SF-2: no interval, so a slow answer is never superseded by the next tick. The follow-up
    // verifier's SF-C: the chain waits settleDelayMs(failures) (unit-tested in terminal.test.ts),
    // so it backs off after lost answers, and a definite refusal ends it, as for the re-read chain.
    expect(panel).not.toContain('setInterval(');
    const settle = panel.slice(panel.indexOf('  const settling = '), panel.indexOf('  const recheck = '));
    expect(settle).toContain("const settling = !!session && (session.status === 'starting' || session.status === 'closing');");
    expect(settle).toMatch(
      /void reloadSession\(id\)\.then\(\(outcome\) => \{\n\s+if \(stopped\) return;\n\s+if \(outcome === 'refused'\) \{\n\s+stopped = true;\n\s+return;\n\s+\}\n\s+if \(outcome === 'lost'\) failures \+= 1;\n\s+else if \(outcome === 'read'\) failures = 0;\n\s+next\(\);/,
    );
    expect(settle).toContain('}, settleDelayMs(failures));');
    expect(settle).not.toContain('TERMINAL_POLL_MS);');
    expect(settle).toContain('}, [session?.id, settling]);');
    // SF-3: where focus went is read once it has moved; a removed form keeps the last answer.
    expect(panel).toContain('if (commandFormRef.current) focusInForm.current = commandFormRef.current.contains(document.activeElement);');
  });

  it('a refused command shows the server’s sentence in the one alert, for example 409 run_cancelled (XC-1, D-T46)', () => {
    const cancelled = 'This run was cancelled, so its sandbox session cannot run commands.';
    const html = render({ view: viewOf(), session: sessionOf({}, [ACTIVE_COMMANDS[0]]), error: cancelled });
    expectPanelRules(html);
    expect(count(html, 'role="alert"')).toBe(1);
    expect(html).toContain(`role="alert" class="max-w-prose rounded-lg border px-3 py-2 break-words ${toneBox.error}">${cancelled}</p>`);
    // The submit path: the alert is errorMessage(error) (the server's detail), and a definite refusal reads the session again.
    const panel = source('components/terminal/TerminalPanel.tsx');
    const submit = panel.slice(panel.indexOf('  const submit = async'), panel.indexOf('  const close = async'));
    expect(submit).toMatch(/\} catch \(error\) \{\n\s+if \(!live\.current\) return;\n\s+setAlert\(\{ text: errorMessage\(error\), from: 'action' \}\);/);
    expect(submit).toContain('if (answerDefinite(error)) void reloadSession(sessionId);');
  });
});

describe('the R2 panel rules in the source (FE-T1, FE-T2, FE-T4, FE-T6; effects do not run in a static render)', () => {
  const panel = source('components/terminal/TerminalPanel.tsx');
  const block = (from: string, to: string) => panel.slice(panel.indexOf(from), panel.indexOf(to, panel.indexOf(from)));

  it('re-reads an active session on a chain of timeouts through the reload ticket, never an interval, also on focus and when visible (FE-T1, D-T52)', () => {
    const chain = block('  const recheck = ', '  // Focus (focusAfterStart');
    expect(chain).toContain("const recheck = active && busy !== 'start' && busy !== 'close';");
    expect(chain).toContain('timer = setTimeout(() => {');
    // The delay backs off after a passed deadline and after lost answers, and a definite refusal
    // ends the chain (the R2 verifier's S1; recheckDelayMs is unit-tested in terminal.test.ts).
    expect(chain).toContain('}, recheckDelayMs(shown, now, { quick, failures, overdue }));');
    expect(chain).toContain('const late = !quick && sessionOverdue(shown, now);');
    expect(chain).toContain('if (!late) overdue = 0;');
    expect(chain).toContain('if (late) overdue += 1;');
    expect(chain).toMatch(
      /void reloadSession\(id\)\.then\(\(outcome\) => \{\n\s+if \(stopped\) return;\n\s+if \(outcome === 'refused'\) \{\n\s+stopped = true;\n\s+return;\n\s+\}\n\s+if \(outcome === 'lost'\) failures \+= 1;\n\s+else if \(outcome === 'read'\) failures = 0;\n\s+next\(\);/,
    );
    expect(chain).not.toContain('nextSessionCheckMs(');
    expect(chain).not.toContain('setInterval');
    expect(chain).not.toContain('getSession(');
    // Never two reads at once.
    expect(chain).toContain('if (reading.current > 0) {');
    expect(chain).toContain("window.addEventListener('focus', readNow);");
    expect(chain).toContain("document.addEventListener('visibilitychange', onVisibility);");
    expect(chain).toContain("if (document.visibilityState === 'visible') readNow();");
    // Stops on a session change and unmount: the cleanup clears the timer and both listeners.
    expect(chain).toContain('if (timer !== null) clearTimeout(timer);');
    expect(chain).toContain("window.removeEventListener('focus', readNow);");
    expect(chain).toContain("document.removeEventListener('visibilitychange', onVisibility);");
    expect(chain).toContain('}, [session?.id, recheck, followSerial]);');
    // The reload ticket: every read is reloadSession's, which drops an older answer and counts reads in flight.
    const reload = block('  const reloadSession = async', '  /** Reads one command');
    expect(reload).toContain('const ticket = ++reloads.current;');
    expect(reload).toContain('reading.current += 1;');
    expect(reload).toContain('reading.current -= 1;');
    // A superseded or unmounted read changes nothing and says so; a refusal is told from a lost answer.
    expect(count(reload, "if (!live.current || ticket !== reloads.current) return 'stale';")).toBe(2);
    expect(reload).toContain("return 'read';");
    expect(reload).toContain("return answerDefinite(error) ? 'refused' : 'lost';");
  });

  it('follows up for up to 30 quick reads after a working command whose end may end the session (FE-T1, D-T52)', () => {
    const watch = block('  const watch = (sessionId', '  useEffect(() => {');
    expect(watch).toMatch(/if \(wasWorking\) \{\n\s+void reloadSession\(sessionId\);\n\s+if \(mayEndSession\(page\.command\)\) \{\n\s+followUp\.current = \{ sessionId, left: SESSION_FOLLOW_UP_READS \};\n\s+setFollowSerial\(\(serial\) => serial \+ 1\);/);
    expect(panel).toContain('const quick = followUp.current.sessionId === id && followUp.current.left > 0;');
    expect(panel).toContain('if (quick) followUp.current.left -= 1;');
  });

  it('keys a start by the newest known session and a command by the highest known seq (FE-T2, D-T53)', () => {
    expect(panel).toContain('newestSessionId: newestKnownSessionId(view, session)');
    expect(panel).toContain('await runCommand(sessionId, text, highestKnownSeq(session.commands ?? []));');
  });

  it('places focus with the pure helpers, Check again after a refusal, and clears the input only after a 2xx (FE-T4, FE-T6)', () => {
    expect(panel).toContain('focusNext.current = focusAfterStart({ session: next });');
    // The refusal's target is assigned, so focus reaches Check again (the R2 verifier's S2).
    expect(panel).toMatch(/const target = focusAfterStart\(\{ error \}\);\n\s+if \(target\) focusNext\.current = target;/);
    expect(panel).toContain('focusNext.current = focusAfterClose({ session: next });');
    expect(panel).toContain('focusNext.current = focusOnRender({ pending: focusNext.current, wasActive: wasActive.current, active, focusInForm: focusInForm.current });');
    expect(panel).toMatch(/\} else if \(focusNext\.current === 'check'\) \{\n\s+focusNext\.current = null;\n\s+const target = document\.getElementById\(CHECK_AGAIN_ID\);/);
    const submit = block('  const submit = async', '  const close = async');
    expect(count(submit, 'inputAfterRun(')).toBe(1);
    const accepted = submit.indexOf('setInput((current) => inputAfterRun(current, text, true));');
    expect(accepted).toBeGreaterThan(submit.indexOf('await runCommand('));
    expect(accepted).toBeLessThan(submit.indexOf('} catch (error) {'));
    expect(submit.slice(submit.indexOf('} catch (error) {'))).not.toContain('setInput');
  });
});

describe('the Coding page’s Terminal tab (S-3.2 AC-5)', () => {
  const page = source('pages/CodingPage.tsx');
  it('labels the tests tab Tests and adds Terminal last, from the constants', () => {
    expect(TESTS_TAB_LABEL).toBe('Tests');
    expect(TAB_LABEL).toBe('Terminal');
    expect(HEADING).toBe('Sandbox terminal');
    expect(page).toContain("  { id: 'tests', label: TESTS_TAB_LABEL, icon: SquareTerminal },");
    expect(page).toMatch(/ \{ id: 'evidence', label: 'Evidence', icon: ScrollText \},\n {2}\{ id: 'terminal', label: TAB_LABEL, icon: Terminal \},\n\];/);
    expect(page).not.toContain("'Tests & terminal'");
    expect(page).toContain('SquareTerminal, Terminal, X,');
    expect(page).toContain("import { TerminalPanel } from '../components/terminal/TerminalPanel';");
    expect(page).toContain('    const order = tabs.map(item => item.id);');
    expect(page).toContain('            {tabs.map(item => {');
  });

  it('keeps RunTab and never opens Terminal by default', () => {
    const stages = source('components/coding/runStages.ts');
    expect(stages).toContain("export type RunTab = 'plan' | 'diff' | 'tests' | 'files' | 'checks' | 'evidence' | 'terminal';");
    expect(stages).toContain(
      "export const defaultTabFor = (run: CodingRun): RunTab => (run.status === 'running' || run.details.execution ? 'tests' : 'plan');",
    );
    const run = (status: string, executed: boolean) =>
      ({ status, details: { execution: executed ? { commands: [] } : undefined } }) as unknown as CodingRun;
    for (const item of [run('running', false), run('test_failed', true), run('completed_pending_review', true), run('approved', false), run('awaiting_approval', false)])
      expect(defaultTabFor(item)).not.toBe('terminal');
    expect(defaultTabFor(run('running', false))).toBe('tests');
    expect(defaultTabFor(run('approved', false))).toBe('plan');
  });

  it('renames the Tests tab in the Plan tab’s note and the Tests panel comment', () => {
    const evidence = source('components/editor/CodingEvidence.tsx');
    expect(evidence).toContain('Exit codes and logs are in Tests.');
    expect(evidence).toContain('/** Tests tab: actual command results with exit codes, then the approved command scope. */');
    expect(evidence).not.toContain('Tests & terminal');
  });

  it('shows the Terminal tab to the owner, and to the reviewer only after the server granted reading (S-3.4 AC-4, AC-6; B-10)', () => {
    for (const line of [
      "import { TAB_LABEL, TESTS_TAB_LABEL, terminalTabVisible, type TerminalAccess } from '../components/terminal/terminal';",
      "import { listForRun } from '../services/terminal';",
      'const [terminalAccess, setTerminalAccess] = useState<{ runId: string; access: TerminalAccess } | null>(null);',
      "const reviewerAccess: TerminalAccess = run && terminalAccess?.runId === run.id ? terminalAccess.access : 'unknown';",
      'const terminalVisible = terminalTabVisible({ owner, reviewerAccess });',
      "const tabs = terminalVisible ? TABS : TABS.filter(item => item.id !== 'terminal');",
      "const chosenTab: RunTab = run ? (tabChoice?.stage === stage ? tabChoice.tab : defaultTabFor(run)) : 'plan';",
      "const tab: RunTab = run && chosenTab === 'terminal' && !terminalVisible ? defaultTabFor(run) : chosenTab;",
      'const order = tabs.map(item => item.id);',
      '{tabs.map(item => {',
      "{tab === 'terminal' && terminalVisible && <TerminalPanel key={run.id} run={run} />}",
    ])
      expect(page).toContain(line);
    // The one call for the run's reviewer (never the owner), once per run id, guarded by `active`.
    const effect = page.slice(page.indexOf('  useEffect(() => {\n    if (!run || !reviewer) return;'));
    const body = effect.slice(0, effect.indexOf('}, [run?.id, reviewer]);') + '}, [run?.id, reviewer]);'.length);
    expect(body).toContain('listForRun(id)');
    expect(body).toContain("view.viewer.role === 'reviewer' ? 'granted' : 'denied'");
    expect(body).toContain("setTerminalAccess({ runId: id, access: 'denied' })");
    expect(body).toContain('return () => { active = false; };');
    expect(page.match(/listForRun\(/g)).toHaveLength(1);
    // The panel follows the tab: no other route to it, and the Story link stays as pinned elsewhere.
    expect(page.match(/<TerminalPanel /g)).toHaveLength(1);
    expect(page).toMatch(/run\.details\.story_context\?\.story_key && <li[^\n]*\?tab=spec`\}/);
  });
});

// ---------------------------------------------------------------- S-3.4: the decision switches in the tab

const OWNER_ONLY = "Only the run's owner can use its sandbox terminal.";
/** The server's text (backend app/terminal/files.py TEXTS["snapshot_needs_approval"]), copied here, not into terminal.ts (B-2). */
const SNAPSHOT_NEEDS_APPROVAL = 'This server opens the pinned commit only after the plan is approved.';
const policyBlock = (html: string) => {
  const start = html.indexOf('<details class="group rounded-lg border border-surface-700 px-3 py-2">');
  return start < 0 ? '' : html.slice(start, html.indexOf('</details>', start) + '</details>'.length);
};
const reviewerView = () =>
  viewOf({
    eligibility: { candidate: { available: false, reason: OWNER_ONLY }, snapshot: { available: false, reason: OWNER_ONLY } },
    policy: { snapshot_before_approval: true, end_session_on_timeout: false, reviewer_can_read: true },
    viewer: { role: 'reviewer', can_use: false },
  });

describe('the Server policy disclosure (S-3.4 AC-1; D-T36)', () => {
  it('lists every switch and limit of the run view with its setting name, closed by default, then the note', () => {
    const html = render({ view: viewOf() });
    expectPanelRules(html);
    const block = policyBlock(html);
    expect(block).not.toBe('');
    expect(block).not.toContain('<details open');
    expect(block).toMatch(new RegExp(`<summary[^>]*>.*${POLICY_HEADING}</summary>`));
    expect(block).toMatch(/<dt[^>]*>A command that passes a limit ends the session<\/dt><dd[^>]*>yes \(TERMINAL_END_SESSION_ON_TIMEOUT\)<\/dd>/);
    expect(count(block, '<dt')).toBe(12);
    expect(count(block, '<dd')).toBe(12);
    const plain = text(block);
    for (const row of [
      'The pinned commit can be opened before the plan is approvedyes (TERMINAL_SNAPSHOT_BEFORE_APPROVAL)',
      'A command that passes a limit ends the sessionyes (TERMINAL_END_SESSION_ON_TIMEOUT)',
      "The run's reviewer can read this terminalno (TERMINAL_REVIEWER_CAN_READ)",
      'Time per command300 s (TERMINAL_COMMAND_TIMEOUT_SECONDS)',
      'Output per command1 MB (TERMINAL_OUTPUT_MAX_BYTES)',
      'Idle limit15 minutes (TERMINAL_IDLE_SECONDS)',
      'Session limit60 minutes (TERMINAL_SESSION_MAX_SECONDS)',
      'Commands per session200 (TERMINAL_COMMANDS_PER_SESSION)',
      'Workspace64 MB and 4096 files (TERMINAL_WORKSPACE_MAX_MB, TERMINAL_WORKSPACE_MAX_FILES)',
      'Memory256 MB (TERMINAL_MEMORY_MB)',
      'CPUs1 (TERMINAL_CPUS)',
      'Processes64 (TERMINAL_PIDS_LIMIT)',
    ])
      expect(plain).toContain(row);
    expect(plain).toContain(POLICY_NOTE);
    // The disclosure comes before the one status paragraph.
    expect(html.indexOf(POLICY_HEADING)).toBeLessThan(html.indexOf('role="status"'));
  });

  it('shows toggled switches as set, and "not reported" when the server sent none', () => {
    const toggled = text(policyBlock(render({ view: viewOf({ policy: { snapshot_before_approval: false, end_session_on_timeout: false, reviewer_can_read: true } }) })));
    expect(toggled).toContain('no (TERMINAL_SNAPSHOT_BEFORE_APPROVAL)');
    expect(toggled).toContain('no (TERMINAL_END_SESSION_ON_TIMEOUT)');
    expect(toggled).toContain('yes (TERMINAL_REVIEWER_CAN_READ)');
    const missing = text(policyBlock(render({ view: viewOf({ policy: undefined }) })));
    expect(missing).toContain('not reported (TERMINAL_END_SESSION_ON_TIMEOUT)');
  });

  it('is not shown while loading or off', () => {
    expect(render({ loading: true })).not.toContain(POLICY_HEADING);
    expect(render({ off: 'The sandbox terminal is switched off on this server.' })).not.toContain(POLICY_HEADING);
  });

  it('shows the run view’s current limits, and the session’s own record in its facts (N-2)', () => {
    const html = render({
      view: viewOf({ limits: { ...LIMITS, command_timeout_seconds: 600, output_max_bytes: 2097152 } }),
      session: sessionOf({ limits: { ...LIMITS, command_timeout_seconds: 300 } }, [ACTIVE_COMMANDS[0]]),
    });
    expectPanelRules(html);
    const block = text(policyBlock(html));
    expect(block).toContain('Time per command600 s (TERMINAL_COMMAND_TIMEOUT_SECONDS)');
    expect(block).toContain('Output per command2 MB (TERMINAL_OUTPUT_MAX_BYTES)');
    const facts = text(html.replace(policyBlock(html), ''));
    expect(facts).toContain('LimitsEach command: up to 300 s and 1 MB of output.');
    expect(facts).not.toContain('600 s');
  });
});

describe('a command stopped in place (S-3.4 AC-2)', () => {
  it('says the session is still open and keeps the input and Close session', () => {
    const html = render({
      view: viewOf({ policy: { snapshot_before_approval: true, end_session_on_timeout: false, reviewer_can_read: true } }),
      session: sessionOf({ limits: { ...LIMITS, end_session_on_timeout: false } }, [
        { id: 'cmd-1', seq: 1, command: 'timeout-fixture', status: 'timed_out', exit_code: null, duration_ms: 3, stopped_in_place: true },
      ]),
    });
    expectPanelRules(html);
    expect(html).toContain(`<p role="status" class="break-words ${toneText.error}">Stopped: the command passed its 300 s limit. The session is still open.</p>`);
    expect(html).toMatch(/<form aria-label="Run a command"/);
    expect(html).toMatch(/<label[^>]*>Command<input type="text"/);
    expect(button(html, CLOSE_LABEL)).not.toBeNull();
    expect(text(html)).toContain('$ timeout-fixture');
    expect(text(html)).toContain('timed out');
  });

  it('says so after an output limit too', () => {
    const html = render({
      view: viewOf(),
      session: sessionOf({}, [{ id: 'cmd-1', seq: 1, command: 'flood', status: 'output_limit', exit_code: null, stopped_in_place: true }]),
    });
    expect(text(html)).toContain('Stopped: the command passed the 1 MB output limit. The session is still open.');
    expect(html).toMatch(/<form aria-label="Run a command"/);
  });
});

describe('the reviewer’s read-only view (S-3.4 AC-3; B-7)', () => {
  it('shows the owner’s history and output with the read-only text, and no input, Start sandbox session or Close session', () => {
    const html = render({
      view: reviewerView(),
      session: sessionOf({ viewer: { role: 'reviewer', can_use: false } }, [
        ACTIVE_COMMANDS[0],
        { id: 'cmd-2', seq: 2, command: 'timeout-fixture', status: 'timed_out', exit_code: null, stopped_in_place: true },
      ]),
      chunks: ACTIVE_CHUNKS,
    });
    expectPanelRules(html);
    expect(decode(html)).toContain(`${toneBox.neutral}">${READ_ONLY_TEXT}</p>`);
    expect(text(html)).toContain('$ ls');
    expect(text(html)).toContain('$ timeout-fixture');
    expect(text(html)).toContain('calculator.py');
    expect(html).toContain('<figure><figcaption class="sr-only">Sandbox terminal output of command 1</figcaption><pre class="ide-terminal');
    expect(html).not.toMatch(/<pre[^>]*aria-label/);
    expect(html).not.toMatch(/<input|<select|<textarea|<form/);
    for (const label of [START_LABEL, CLOSE_LABEL, RUN_LABEL]) expect(html).not.toContain(label);
    expect(html).not.toContain('<button');
    expect(text(html)).toContain('Stopped: the command passed its 300 s limit. The session is still open.');
  });

  it('words an ended session and a closed sandbox for the reviewer, not the owner', () => {
    const html = render({
      view: reviewerView(),
      session: sessionOf({ status: 'ended', end_reason: 'closed_by_owner', viewer: { role: 'reviewer', can_use: false } }, [
        { id: 'cmd-1', seq: 1, command: 'sleep 999', status: 'timed_out', exit_code: null, stopped_in_place: false },
      ]),
    });
    expectPanelRules(html);
    expect(text(html)).toContain("Closed by the run's owner.");
    expect(text(html)).not.toContain('Closed by you.');
    expect(text(html)).toContain('Stopped: the command passed its 300 s limit. The sandbox was closed.');
    expect(text(html)).not.toContain('start a new session');
    expect(html).not.toContain(START_LABEL);
  });

  it('shows no controls when the session says reviewer, even if the run view says owner', () => {
    const html = render({ view: viewOf(), session: sessionOf({ viewer: { role: 'reviewer', can_use: true } }, [ACTIVE_COMMANDS[0]]) });
    expect(text(html)).toContain(READ_ONLY_TEXT);
    expect(html).not.toMatch(/<input|<form|<button/);
  });

  it('shows no controls and no reviewer text for an unknown viewer', () => {
    const html = render({ view: viewOf({ viewer: { role: 'admin', can_use: true } }), session: sessionOf({}, [ACTIVE_COMMANDS[0]]) });
    expectPanelRules(html);
    expect(text(html)).not.toContain(READ_ONLY_TEXT);
    expect(html).not.toMatch(/<input|<form|<button/);
  });
});

describe('the pinned commit before the plan approval (S-3.4 AC-5; B-2)', () => {
  it('shows the server’s reason on the Pinned commit option and disables it', () => {
    const html = render({
      view: viewOf({
        eligibility: { candidate: { available: false, reason: NOT_APPROVED }, snapshot: { available: false, reason: SNAPSHOT_NEEDS_APPROVAL } },
        policy: { snapshot_before_approval: false, end_session_on_timeout: true, reviewer_can_read: false },
      }),
    });
    expectPanelRules(html);
    expect(text(html)).toContain(`Pinned commit${SNAPSHOT_NEEDS_APPROVAL}`);
    expect(radio(html, 'snapshot')).toContain('disabled=""');
    expect(radio(html, 'candidate')).toContain('disabled=""');
    expect(button(html, START_LABEL)).toContain('disabled=""');
    expect(text(policyBlock(html))).toContain('The pinned commit can be opened before the plan is approvedno (TERMINAL_SNAPSHOT_BEFORE_APPROVAL)');
  });
});
