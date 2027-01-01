// Stage 2 part 3, frontend S-8.2 (ARCHITECTURE.md A-18, with A-26 CR-6 and Amendment B-8 to B-11): the
// review commands wait 5 minutes for their one model call (D-R42) and keep the ticket rule, so a retry
// after a lost answer reuses the Idempotency-Key; invokeMessage's review branch comes first, keyed on
// the command name (a running invocation has result: null), and says in words what the answer means;
// and the coding_run.checks placement lays out Review, Security and Audit while the registry loads
// (D-R23). Server-shaped answers, pure functions and a stubbed fetch; no server, no model and no
// browser here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { commandDescribedBy, placedCommands, PLACEMENT_DEFAULTS } from './components/commands/CommandButton';
import { closingNavigate } from './components/commands/CommandPalette';
import { TASK_BAR_RUNNING_ID, TaskCommandBarView } from './components/commands/TaskCommandBar';
import { LOADING_REASON, type CommandListState } from './components/commands/useCommandList';
import { checkRunningLine, checkRunningText, invokeMessage, isReviewCommand } from './components/commands/useCommandRunner';
import { BANNER, FAILURE_TEXTS, VERDICT_TEXTS } from './components/reports/reportText';
import { setApiBaseUrl } from './services/api';
import { commandsApi, invokeTimeoutMs } from './services/commands';
import type { CommandInfo, InvokeResponse } from './types/commands';

const API = 'http://review-commands-api.test/api/v1';
const REVIEW_COMMANDS = ['review', 'security', 'audit'] as const;
const REPLAY = 'This command already ran with the same request; showing its recorded result. ';
const READY =
  'Report ready: Changes recommended: there are critical, high or medium findings to look at. Advisory AI check. It does not replace the human reviewer or PARIKSHAK validation.';
const CHECK_FAILED =
  'The check failed: The AI provider did not answer in time. This check recorded no findings. Advisory AI check. It does not replace the human reviewer or PARIKSHAK validation.';
const OPENING = 'Opening the report on the run’s Checks tab.';
const running = (name: string) => `/${name} is running. Its report appears on the run’s Checks tab.`;
/** A source file under src/, read as text with LF line ends, for the wiring only a mounted component reaches. */
const source = (file: string) => readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), file), 'utf8').replace(/\r\n/g, '\n');
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

afterEach(() => {
  vi.unstubAllGlobals();
  setApiBaseUrl('');
});

/** A completed report's summary, as backend `service.summary` gives it in `data.report`. */
const summary = (overrides: Record<string, unknown> = {}) => ({
  id: 'rep-00000001',
  kind: 'review',
  status: 'completed',
  verdict: 'changes_recommended',
  verdict_text: 'Changes recommended: there are critical, high or medium findings to look at.',
  created_by: 'builder-0001',
  created_at: '2026-12-31T10:00:00.123456Z',
  completed_at: '2026-12-31T10:00:04.500000Z',
  stale: false,
  findings_count: 2,
  approved_count: 0,
  error_code: null,
  error_text: null,
  running_text: null,
  model: { provider: 'gemini', model: 'fixture-model', profile_id: 'gemini-review', double: true },
  agent_identity: 'agent:reviewer@report:rep-00000001',
  ...overrides,
});
/** A failed report's summary (the provider did not answer in time). */
const failedSummary = (overrides: Record<string, unknown> = {}) =>
  summary({
    status: 'failed',
    verdict: null,
    verdict_text: null,
    completed_at: '2026-12-31T10:04:00.000000Z',
    findings_count: 0,
    error_code: 'provider_timeout',
    error_text: 'The AI provider did not answer in time. This check recorded no findings.',
    ...overrides,
  });

/**
 * A whole InvokeResponse as the server sends it: a fresh completed answer carries the route and
 * `data.report`; anything else carries no result, route or data unless given.
 */
const answer = (command: string, status: InvokeResponse['status'], overrides: Partial<InvokeResponse> = {}): InvokeResponse => ({
  invocation_id: 'inv-00000001',
  command,
  status,
  replayed: false,
  queue_position: null,
  session_id: null,
  interrupt_id: null,
  result: status === 'completed' ? { kind: 'agent_report', id: 'rep-00000001' } : null,
  open: status === 'completed' ? { kind: 'route', to: '/coding?run=run-1&tab=checks&report=rep-00000001' } : null,
  data: null,
  ...overrides,
});

// ---------------------------------------------------------------- AC-1: the deadline

describe('S-8.2 AC-1: the review commands wait 5 minutes (D-R42)', () => {
  it('gives review, security and audit 300 s, /stop its own 300 s and every other name 45 s', () => {
    for (const name of [...REVIEW_COMMANDS, 'stop']) expect({ name, ms: invokeTimeoutMs(name) }).toEqual({ name, ms: 300000 });
    for (const name of ['start', 'help', 'pause', 'resume', 'reviews', 'Review', 'audits', 'security ', ''])
      expect({ name, ms: invokeTimeoutMs(name) }).toEqual({ name, ms: 45000 });
  });

  it('keeps a /review request open past 45 s and ends it at 300 s', async () => {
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
      setApiBaseUrl(API);
      const context = { kind: 'run' as const, id: 'run-1' };
      const review = commandsApi.invoke({ command: 'review', context }, 'review-key-0001', 'review-deadline-actor').catch((error: unknown) => error);
      const help = commandsApi.invoke({ command: 'help', context }, 'help-key-0001', 'review-deadline-actor').catch((error: unknown) => error);
      // Both calls reach fetch at once (vi.waitFor is not used: it advances fake timers itself).
      expect(fetcher).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(45000);
      expect(signals.map((signal) => signal.aborted)).toEqual([false, true]);
      vi.advanceTimersByTime(300000 - 45000 - 1);
      expect(signals[0].aborted).toBe(false);
      vi.advanceTimersByTime(1);
      expect(signals[0].aborted).toBe(true);
      expect(await review).toMatchObject({ status: 0, message: expect.stringContaining('timed out') });
      expect(await help).toMatchObject({ status: 0 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('reuses the Idempotency-Key of a /security request after a lost answer (the ticket rule)', async () => {
    const done = answer('security', 'completed', { data: { report: summary({ kind: 'security' }) } });
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response(JSON.stringify(done), { status: 202, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);
    setApiBaseUrl(API);
    const body = { command: 'security', prompt: 'the item routes', context: { kind: 'run' as const, id: 'run-1' } };
    await expect(commandsApi.invoke(body, undefined, 'review-ticket-actor')).rejects.toMatchObject({ status: 0 });
    await expect(commandsApi.invoke(body, undefined, 'review-ticket-actor')).resolves.toMatchObject({ invocation_id: 'inv-00000001' });
    const keyOf = (index: number) => new Headers(fetcher.mock.calls[index][1].headers).get('Idempotency-Key');
    expect(keyOf(0)).toBeTruthy();
    expect(keyOf(1)).toBe(keyOf(0));
  });
});

// ---------------------------------------------------------------- AC-2: the answer's message

describe('S-8.2 AC-2: invokeMessage says what a review answer means (A-18, A-26 CR-6, B-8)', () => {
  it('says a queued or running review is running, for each review command', () => {
    for (const name of REVIEW_COMMANDS)
      for (const status of ['queued', 'running'] as const) {
        expect(invokeMessage(answer(name, status))).toEqual({ kind: 'notice', text: running(name) });
        expect(invokeMessage(answer(name, status, { replayed: true }))).toEqual({ kind: 'notice', text: `${REPLAY}${running(name)}` });
      }
  });

  it('gives a completed report its verdict text and the banner, with one period after the verdict', () => {
    const ready = invokeMessage(answer('review', 'completed', { data: { report: summary() } }));
    expect(ready).toEqual({ kind: 'notice', text: READY });
    expect(ready.text).not.toContain('..');
    for (const name of REVIEW_COMMANDS)
      for (const [verdict, text] of Object.entries(VERDICT_TEXTS)) {
        const said = invokeMessage(answer(name, 'completed', { data: { report: summary({ kind: name, verdict, verdict_text: text }) } }));
        expect(said).toEqual({ kind: 'notice', text: `Report ready: ${text} ${BANNER}` });
        expect(said.text).not.toContain('..');
      }
    // The server's own words: a recorded result read again keeps the replay prefix.
    expect(invokeMessage(answer('audit', 'completed', { replayed: true, data: { report: summary({ kind: 'audit' }) } })).text).toBe(`${REPLAY}${READY}`);
  });

  it('gives a failed report its failure text and the banner, as an error', () => {
    expect(invokeMessage(answer('review', 'completed', { data: { report: failedSummary() } }))).toEqual({ kind: 'error', text: CHECK_FAILED });
    for (const [code, text] of Object.entries(FAILURE_TEXTS))
      expect(invokeMessage(answer('security', 'completed', { data: { report: failedSummary({ error_code: code, error_text: text }) } }))).toEqual({
        kind: 'error',
        text: `The check failed: ${text} ${BANNER}`,
      });
  });

  it('opens the run’s Checks tab for a replay without data and for any answer without a usable report', () => {
    expect(invokeMessage(answer('review', 'completed', { replayed: true, data: null }))).toEqual({ kind: 'notice', text: `${REPLAY}${OPENING}` });
    expect(invokeMessage(answer('review', 'completed', { data: null }))).toEqual({ kind: 'notice', text: OPENING });
    const unusable: unknown[] = [
      { report: summary({ verdict_text: null }) },
      { report: summary({ verdict_text: '' }) },
      { report: failedSummary({ error_text: null }) },
      // A verdict_text or error_text that is not a string is no text: data.report is read through
      // normalizeReportSummary (A-18; D-R102).
      { report: summary({ verdict_text: 42 }) },
      { report: summary({ verdict_text: ['Report ready.'] }) },
      { report: failedSummary({ error_text: {} }) },
      { report: summary({ status: 'running', running_text: 'The check is running. Its report appears here when the model answers.' }) },
      { report: summary({ status: 'done' }) },
      { report: 'rep-00000001' },
      { report: [summary()] },
      { report: null },
      {},
      'report',
      [summary()],
    ];
    for (const data of unusable) expect(invokeMessage(answer('audit', 'completed', { data }))).toEqual({ kind: 'notice', text: OPENING });
  });

  it('leaves failed, refused, cancelled and waiting_input review answers to the existing lines', () => {
    expect(invokeMessage(answer('review', 'failed'))).toEqual({ kind: 'error', text: '/review was failed by the server.' });
    expect(invokeMessage(answer('security', 'refused'))).toEqual({ kind: 'error', text: '/security was refused by the server.' });
    expect(invokeMessage(answer('audit', 'cancelled'))).toEqual({ kind: 'error', text: '/audit was cancelled by the server.' });
    // A replayed refusal (the server answers failed with data: null) keeps the line, with no replay prefix.
    expect(invokeMessage(answer('review', 'failed', { replayed: true }))).toEqual({ kind: 'error', text: '/review was failed by the server.' });
    expect(invokeMessage(answer('security', 'refused', { replayed: true }))).toEqual({ kind: 'error', text: '/security was refused by the server.' });
    expect(invokeMessage(answer('audit', 'cancelled', { replayed: true }))).toEqual({ kind: 'error', text: '/audit was cancelled by the server.' });
    expect(invokeMessage(answer('review', 'waiting_input'))).toEqual({ kind: 'notice', text: '/review is waiting input.' });
  });

  it('keeps every other command’s messages as they were', () => {
    expect(invokeMessage(answer('help', 'completed', { data: { report: summary() } }))).toEqual({ kind: 'notice', text: '/help finished.' });
    expect(invokeMessage(answer('pause', 'queued'))).toEqual({ kind: 'notice', text: '/pause is queued.' });
    expect(invokeMessage(answer('reviews', 'running'))).toEqual({ kind: 'notice', text: '/reviews is running.' });
    expect(invokeMessage(answer('Review', 'completed', { data: { report: summary() } }))).toEqual({ kind: 'notice', text: '/Review finished.' });
    expect(invokeMessage(answer('resume', 'failed'))).toEqual({ kind: 'error', text: '/resume was failed by the server.' });
  });
});

// ---------------------------------------------------------------- AC-3: the placement

describe('S-8.2 AC-3: the Checks tab’s buttons are laid out while the registry loads (D-R23, B-10)', () => {
  const CHECKS = [
    { name: 'review', label: 'Review' },
    { name: 'security', label: 'Security' },
    { name: 'audit', label: 'Audit' },
  ];

  it('lists Review, Security and Audit for coding_run.checks', () => {
    expect(PLACEMENT_DEFAULTS['coding_run.checks']).toEqual(CHECKS);
  });

  it('shows them disabled, with the loading reason or the list’s failure, until the registry answers', () => {
    expect(placedCommands({ status: 'loading' }, 'coding_run.checks')).toEqual(
      CHECKS.map((item) => ({ ...item, available: false, reason: LOADING_REASON, command: null })),
    );
    expect(placedCommands({ status: 'error', missing: false, message: 'Commands could not load: x' }, 'coding_run.checks')).toEqual(
      CHECKS.map((item) => ({ ...item, available: false, reason: 'Commands could not load: x', command: null })),
    );
  });
});

// ---------------------------------------------------------------- D-R116 item 1: the palette closes on a route

describe('D-R116 item 1 (review F1-1): the palette closes when its command opens a route', () => {
  it('closingNavigate closes the palette first, then navigates with the same arguments', () => {
    const calls: unknown[][] = [];
    const navigate = closingNavigate(
      () => calls.push(['close']),
      (to, options) => calls.push(['navigate', to, options]),
    );
    // Nothing happens until the runner navigates.
    expect(calls).toEqual([]);
    const state = { state: { notice: 'Report ready.', link: null } };
    navigate('/coding?run=run-1&tab=checks&report=rep-1', state);
    expect(calls).toEqual([['close'], ['navigate', '/coding?run=run-1&tab=checks&report=rep-1', state]]);
    expect(calls[1][2]).toBe(state);
    // Without options too (the runner's type allows it).
    navigate('/today');
    expect(calls.slice(2)).toEqual([['close'], ['navigate', '/today', undefined]]);
  });

  it('gives the palette’s runner that navigate, and keeps only /start’s own close rule (a source pin: the palette is mounted by AppShell)', () => {
    const palette = source('components/commands/CommandPalette.tsx');
    expect(palette).toContain("  const runner = useCommandRunner({ actorId: user?.id ?? 'me', navigate: closingNavigate(() => setRequest(null), navigate) });");
    expect(count(palette, 'useCommandRunner(')).toBe(1);
    // Every route answer closes through the wrapper, /stop's included; a refusal or an answer without a
    // route keeps the palette open with its message.
    expect(palette).toContain("              if (ok && name === 'start') setRequest(null);");
    expect(palette).not.toContain("if (ok && (name === 'start' || name === 'stop')) setRequest(null);");
    expect(count(palette, 'setRequest(null)')).toBe(5);
  });
});

// ---------------------------------------------------------------- D-R116 item 2: a late answer after unmount

describe('D-R116 item 2 (review F2-3, B-6): the runner drops an answer that arrives after its surface unmounted', () => {
  // A static render runs no effect and never unmounts, so the hook's wiring is pinned as source text
  // (D-R108's pattern); tests/review_workflow.mjs runs the mounted path in a real browser.
  const runner = source('components/commands/useCommandRunner.ts');

  it('keeps its own mounted flag: true while mounted, false once the surface unmounts', () => {
    expect(runner).toContain("import { useEffect, useRef, useState } from 'react';");
    expect(runner).toContain(
      [
        '  const mounted = useRef(true);',
        '  useEffect(() => {',
        '    mounted.current = true;',
        '    return () => {',
        '      mounted.current = false;',
        '    };',
        '  }, []);',
      ].join('\n'),
    );
  });

  it('checks it as soon as the answer arrives, before the route opens or any state is set', () => {
    const answered = [
      '      rememberCommand(name);',
      '      if (!mounted.current) return false;',
      '      const said = invokeMessage(response);',
      "      if (response.open?.kind === 'route') {",
      '        navigate(response.open.to, { state: { notice: said.text, link: said.link ?? null } });',
    ].join('\n');
    expect(runner).toContain(answered);
    // The only navigate, and the check comes right after the invoke.
    expect(count(runner, 'navigate(response.open.to')).toBe(1);
    expect(runner.indexOf('const response = await commandsApi.invoke(')).toBeLessThan(runner.indexOf(answered));
    // A replayed /start reads its preview again: that answer is checked too.
    expect(runner).toContain('          const again = await previewAgain(response.open.task_ids);\n          if (!mounted.current) return false;\n');
    expect(count(runner, 'if (!mounted.current) return false;')).toBe(2);
  });

  it('sets no message and no busy state after unmount, and always frees the runner', () => {
    expect(runner).toContain('      if (mounted.current) setMessage({ kind: \'error\', text: commandFailure(error).text });');
    expect(runner).toContain('    } finally {\n      running.current = false;\n      if (mounted.current) setBusy(null);\n    }');
    expect(count(runner, 'mounted.current')).toBe(6);
  });
});

// ---------------------------------------------------------------- D-R116 item 3: the running line

describe('D-R116 item 3 (review F2-1, F1-6): a check that waits for its answer shows A-18’s running text', () => {
  it('has the running text as one function of the command name, with the typographic apostrophe (U+2019)', () => {
    for (const name of REVIEW_COMMANDS) expect(checkRunningText(name)).toBe(running(name));
    expect(checkRunningText('review')).toBe('/review is running. Its report appears on the run\u2019s Checks tab.');
    expect(checkRunningText('audit').split('\u2019')).toHaveLength(2);
    expect(checkRunningText('audit')).not.toContain("'");
  });

  it('gives the running line only while busy names a review command', () => {
    for (const name of REVIEW_COMMANDS) {
      expect(isReviewCommand(name)).toBe(true);
      expect(checkRunningLine(name)).toBe(running(name));
    }
    for (const name of [null, 'start', 'stop', 'pause', 'triage', 'reviews', 'Review', 'security ', '']) {
      expect({ name, line: checkRunningLine(name) }).toEqual({ name, line: null });
      expect(isReviewCommand(name)).toBe(false);
    }
  });

  it('is the text of invokeMessage’s running branch: one literal in the runner, used by that branch (source pin)', () => {
    const runner = source('components/commands/useCommandRunner.ts');
    expect(count(runner, 'is running. Its report appears on the run’s Checks tab.')).toBe(1);
    expect(runner).toContain("      return { kind: 'notice', text: `${replay}${checkRunningText(response.command)}` };");
  });

  it('names the running line in a button’s description beside its reason, whether the button is available or not', () => {
    expect(commandDescribedBy(true)).toBeUndefined();
    expect(commandDescribedBy(true, 'reason')).toBeUndefined();
    expect(commandDescribedBy(false)).toBeUndefined();
    expect(commandDescribedBy(false, 'reason')).toBe('reason');
    expect(commandDescribedBy(true, 'reason', 'line')).toBe('line');
    expect(commandDescribedBy(false, 'reason', 'line')).toBe('reason line');
    expect(commandDescribedBy(false, undefined, 'line')).toBe('line');
  });

  describe('the task bar’s Checks group (TaskCommandBarView, rendered statically with the bar’s busy state)', () => {
    const MODEL_OFF = "Model reviews are off on this server: the operator's review budget (REVIEW_MODEL_CALL_BUDGET) is 0.";
    const info = (name: string, label: string, placement: string, available: boolean): CommandInfo => ({
      name,
      description: `The /${name} command.`,
      argument_hint: '[focus]',
      owner_ws: 'WS3',
      scope: 'run',
      handler: name === 'triage' ? 'ui' : 'server',
      busy: 'immediate',
      side_effects: 'report',
      button: { label, placements: [placement] },
      prompt_max: 4000,
      permission_summary: '',
      available,
      unavailable_reasons: available ? [] : [{ code: 'review_model_off', text: MODEL_OFF }],
      command_sha256: 'f'.repeat(64),
    });
    const LIST: CommandListState = {
      status: 'ready',
      list: {
        registry_sha256: 'e'.repeat(64),
        context: { kind: 'task', id: 'task-1' },
        commands: [
          info('start', 'Start today', 'task_bar.today', true),
          info('stop', 'Stop for today', 'task_bar.today', true),
          info('review', 'Review', 'task_bar.checks', true),
          info('security', 'Security', 'task_bar.checks', false),
          info('audit', 'Audit', 'task_bar.checks', true),
          // A command on the Checks group that is not a review command: it never names the line.
          info('triage', 'Triage', 'task_bar.checks', true),
        ],
      },
    };
    const bar = (busy: string | null) =>
      renderToStaticMarkup(
        createElement(
          StaticRouter,
          { location: '/tasks/task-1' },
          createElement(TaskCommandBarView, { list: LIST, busy, message: null, day: { started: null, dashboardUrl: null }, onRun: () => undefined, onSubmit: () => true }),
        ),
      );
    const describedBy = (html: string, name: string) => {
      const tag = new RegExp(`<button[^>]*data-command="${name}"[^>]*>`).exec(html)?.[0];
      expect(tag, name).toBeDefined();
      return /aria-describedby="([^"]*)"/.exec(tag as string)?.[1] ?? null;
    };
    const LINE = (text: string, shown: boolean) =>
      `<p id="${TASK_BAR_RUNNING_ID}" role="status" class="${shown ? 'max-w-prose break-words text-sm text-surface-300' : 'sr-only'}">${text}</p>`;

    it('keeps the line present and empty before a press, in the Checks group only, right under its buttons', () => {
      const html = bar(null);
      expect(TASK_BAR_RUNNING_ID).toBe('task-bar-checks-running');
      expect(html).toContain(`</ul>${LINE('', false)}</div>`);
      expect(count(html, '-running"')).toBe(1);
      expect(html.indexOf('>Checks</h3>')).toBeGreaterThan(0);
      expect(html.indexOf('>Checks</h3>')).toBeLessThan(html.indexOf(TASK_BAR_RUNNING_ID));
      expect(html.indexOf('data-command="triage"')).toBeLessThan(html.indexOf(TASK_BAR_RUNNING_ID));
      for (const name of ['start', 'stop', 'review', 'audit', 'triage']) expect({ name, ids: describedBy(html, name) }).toEqual({ name, ids: null });
      expect(describedBy(html, 'security')).toBe('task-bar-checks-security-reason');
    });

    it('holds the running text while a review command waits, and every review button names it beside its reason', () => {
      for (const name of REVIEW_COMMANDS) {
        const html = bar(name);
        expect(html).toContain(`</ul>${LINE(running(name), true)}</div>`);
        expect(describedBy(html, 'review')).toBe(TASK_BAR_RUNNING_ID);
        expect(describedBy(html, 'audit')).toBe(TASK_BAR_RUNNING_ID);
        expect(describedBy(html, 'security')).toBe(`task-bar-checks-security-reason ${TASK_BAR_RUNNING_ID}`);
        // /start, /stop and the other command of the group do not name it.
        for (const other of ['start', 'stop', 'triage']) expect({ other, ids: describedBy(html, other) }).toEqual({ other, ids: null });
        // Every button of the bar is disabled meanwhile, as before.
        expect(html.match(/<button[^>]*data-command="[a-z]+"[^>]*>/g)?.every((tag) => tag.includes('disabled=""'))).toBe(true);
      }
    });

    it('shows nothing there while /start or /stop runs (their answers keep their own messages)', () => {
      for (const name of ['start', 'stop']) {
        const html = bar(name);
        expect(html).toContain(`</ul>${LINE('', false)}</div>`);
        expect(html).not.toContain('is running. Its report appears');
        expect(describedBy(html, 'review')).toBeNull();
      }
    });
  });
});
