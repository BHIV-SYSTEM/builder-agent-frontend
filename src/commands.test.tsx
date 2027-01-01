// WS3 Stage 1 UI (F2): the command parser, the command service, the Ctrl+K palette, the task command
// bar and the registry buttons of later workstreams. Static renders and stubbed fetch against typed
// fixtures of the Stage 1 contract's API shapes (2.16, 2.19 E6–E8); the backend is built separately.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { ApiError, setApiBaseUrl } from './services/api';
import { commandFailure, commandsApi, contextKey, contextParam, GLOBAL_CONTEXT, invokeTimeoutMs, normalizeCommandList, UNKNOWN_COMMAND_TEXT } from './services/commands';
import {
  argumentLabel,
  contextFromLocation,
  expand,
  expandPreview,
  filterCommands,
  parseInput,
  planInput,
  readRecentCommands,
  rememberCommand,
  RECENT_COMMANDS_KEY,
  submitInput,
  typedCommandName,
  uiCommandRefusal,
  withRecentFirst,
} from './components/commands/parse';
import { isPaletteShortcut } from './components/commands/paletteEvents';
import { groupedReasons, PlacementButtonsView, placedCommands, PLACEMENT_DEFAULTS } from './components/commands/CommandButton';
import { CommandHints, commandSuggestions, COMMAND_INPUT_LABEL } from './components/commands/CommandInput';
import {
  chosenIndex,
  HELP_TEXT,
  NO_MATCH,
  PaletteDetail,
  PaletteDialog,
  PaletteHelp,
  PaletteList,
  paletteFocusFallback,
  paletteMatches,
  PALETTE_TITLE,
  SEARCH_LABEL,
  startableTasks,
} from './components/commands/CommandPalette';
import {
  PLAIN_TEXT_REFUSAL,
  startFocusTargets,
  TASK_BAR_ALL_COMMANDS_ID,
  TASK_BAR_ATTENDANCE_NOTE,
  TaskCommandBarView,
  taskDayView,
} from './components/commands/TaskCommandBar';
import { LOADING_REASON, listFailure, MISSING_REASON, type CommandListState } from './components/commands/useCommandList';
import { ATTENDANCE_NOTE, invokeMessage, previewAgain, startPreviewOf } from './components/commands/useCommandRunner';
import { DOCUMENT_PROMPT_NOTE, handleDocumentInput, registerDocumentTarget } from './components/docs/documentCommands';
import { AppShell, pageTitleFor } from './components/layout/AppShell';
import { Sidebar } from './components/layout/Sidebar';
import { TopNav } from './components/layout/TopNav';
import { WorkspacePage } from './pages/WorkspacePage';
import type { CommandInfo, CommandList, InvokeResponse } from './types/commands';
import type { DailyToday } from './types/daily';
import type { BuilderTask } from './types/tasks';

const mockUseAuth = vi.fn();
const mockUseHealth = vi.fn();
const mockUseProjects = vi.fn();
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockUseAuth() }));
vi.mock('./hooks/useHealth', () => ({ useHealth: () => mockUseHealth() }));
vi.mock('./hooks/useProjects', () => ({ useProjects: () => mockUseProjects() }));

const BUILDER = { id: 'builder-0001', email: 'builder@example.com', role: 'builder', full_name: 'Fixture Builder' };
beforeEach(() => {
  mockUseAuth.mockReturnValue({ user: BUILDER, logout: vi.fn() });
  mockUseHealth.mockReturnValue({ health: null, loading: true, error: null, refetch: vi.fn() });
  mockUseProjects.mockReturnValue({
    projects: [], activeProject: null, activeProjectId: null, currentFiles: [], loading: false, error: null,
    filesLoading: false, filesError: null, setActiveProjectId: vi.fn(), addFile: vi.fn(), deleteFile: vi.fn(), fetchProjectFiles: vi.fn(),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setApiBaseUrl('');
});

const decode = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ''));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const BASE = 'http://commands.test/api/v1';

// ---------------------------------------------------------------- fixtures (contract 2.16.1, 2.16.5, E6)

const WS0 = [{ code: 'needs_ws', workstream: 'WS0', text: 'needs the agent runtime (WS0)' }];
const needs = (ws: string) => [{ code: 'needs_ws', workstream: ws, text: `needs ${ws}` }];
const command = (overrides: Partial<CommandInfo> & Pick<CommandInfo, 'name'>): CommandInfo => ({
  description: `The ${overrides.name} command.`,
  argument_hint: '[prompt]',
  owner_ws: 'WS3',
  scope: 'global',
  handler: 'session',
  busy: 'queue',
  side_effects: 'builder_records',
  button: null,
  prompt_max: 4000,
  permission_summary: '',
  available: false,
  unavailable_reasons: [],
  command_sha256: 'c'.repeat(64),
  ...overrides,
});
const COMMANDS: CommandInfo[] = [
  command({ name: 'help', handler: 'ui', busy: 'immediate', side_effects: 'none', argument_hint: '[command]', prompt_max: 200, available: true, permission_summary: 'Shows the commands. Changes nothing.' }),
  command({
    name: 'start', handler: 'server', scope: 'task', busy: 'immediate', owner_ws: 'WS4', argument_hint: '[focus]', prompt_max: 300, available: true,
    button: { label: 'Start today', placements: ['task_bar.today'] },
    permission_summary: 'Records your work day in Builder. Sends nothing to Niyantran until you confirm.',
  }),
  command({
    name: 'stop', handler: 'server', busy: 'immediate', owner_ws: 'WS4', argument_hint: '[notes]', prompt_max: 2000, available: true,
    button: { label: 'Stop for today', placements: ['task_bar.today'] },
  }),
  command({ name: 'pause', busy: 'interrupt', prompt_max: 2000, button: { label: 'Pause', placements: ['task_bar.session'] }, unavailable_reasons: WS0 }),
  command({ name: 'resume', button: { label: 'Resume', placements: ['task_bar.session'] }, unavailable_reasons: WS0 }),
  command({ name: 'review', scope: 'run', side_effects: 'report', button: { label: 'Review', placements: ['task_bar.checks'] }, unavailable_reasons: WS0 }),
  command({ name: 'security', scope: 'run', side_effects: 'report', button: { label: 'Security', placements: ['task_bar.checks'] }, unavailable_reasons: WS0 }),
  command({ name: 'audit', scope: 'run', side_effects: 'report', button: { label: 'Audit', placements: ['task_bar.checks'] }, unavailable_reasons: WS0 }),
  command({ name: 'hld', scope: 'project', unavailable_reasons: needs('WS6') }),
  command({ name: 'uiux', scope: 'session', side_effects: 'none', button: { label: 'UI/UX mode', placements: ['intake.agent_version', 'workspace.toolbar'] }, unavailable_reasons: needs('WS5') }),
  command({ name: 'backend', scope: 'session', side_effects: 'none', button: { label: 'Backend mode', placements: ['intake.agent_version', 'workspace.toolbar'] }, unavailable_reasons: needs('WS5') }),
  // Stage 2 part 1b: browser commands behind the documents flag, with no registry button.
  ...['docx', 'pdf', 'ocr', 'html'].map((name) =>
    command({ name, scope: 'project', owner_ws: 'WS7', handler: 'ui', busy: 'immediate', button: null, available: true, unavailable_reasons: [] }),
  ),
  command({ name: 'context', handler: 'ui', scope: 'session', busy: 'immediate', side_effects: 'none', unavailable_reasons: WS0 }),
];
const DOCUMENTS_OFF = [{ code: 'feature_disabled', feature: 'documents', text: 'Document tools are switched off on this server.' }];
const LIST: CommandList = { registry_sha256: 'r'.repeat(64), context: { kind: 'task', id: 'task-1' }, commands: COMMANDS };
const READY: CommandListState = { status: 'ready', list: LIST };
const byName = (name: string) => COMMANDS.find((item) => item.name === name)!;

// ---------------------------------------------------------------- AT-WS3-03: the parser

describe('Command parser (AT-WS3-03)', () => {
  it('recognises commands only at the start of the message', () => {
    expect(parseInput('/review focus on parsing')).toEqual({ kind: 'command', name: 'review', prompt: 'focus on parsing', args: ['focus', 'on', 'parsing'] });
    expect(parseInput('/review')).toEqual({ kind: 'command', name: 'review', prompt: '', args: [] });
    expect(parseInput('/review   ')).toEqual({ kind: 'command', name: 'review', prompt: '', args: [] });
    expect(parseInput('/stop blocked on\nreview')).toEqual({ kind: 'command', name: 'stop', prompt: 'blocked on\nreview', args: ['blocked', 'on', 'review'] });
    // Text: anything not starting with "/" on the RAW input, including a leading space.
    expect(parseInput('please /review')).toEqual({ kind: 'text', text: 'please /review' });
    expect(parseInput(' /review')).toEqual({ kind: 'text', text: ' /review' });
    expect(parseInput('\t/review')).toEqual({ kind: 'text', text: '\t/review' });
    // The registry decides which names exist.
    expect(parseInput('/start focus', ['start'])).toMatchObject({ kind: 'command', name: 'start' });
    expect(parseInput('/stat focus', ['start'])).toEqual({ kind: 'unknown', name: 'stat' });
    expect(planInput('please /review', COMMANDS)).toEqual({ kind: 'text', text: 'please /review' });
    expect(planInput(' /review', COMMANDS)).toEqual({ kind: 'text', text: ' /review' });
    expect(planInput('/review focus on parsing', COMMANDS)).toEqual({ kind: 'invoke', name: 'review', prompt: 'focus on parsing' });
    expect(planInput('/help start', COMMANDS)).toEqual({ kind: 'ui', name: 'help', prompt: 'start' });
    expect(planInput('   ', COMMANDS)).toEqual({ kind: 'empty' });
    expect(typedCommandName('/sta')).toBe('sta');
    expect(typedCommandName('/start ')).toBeNull();
    expect(typedCommandName('start')).toBeNull();
  });

  it('refuses unknown commands and never sends them', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    setApiBaseUrl(BASE);
    for (const raw of ['/unknown', '/unknown with words', '/Review x', '/rev!ew x', '/', '/review/x', '/reviewx now']) {
      const handlers = { run: vi.fn(async () => true), refuse: vi.fn(), help: vi.fn(), text: vi.fn() };
      expect(planInput(raw, COMMANDS)).toEqual({ kind: 'refuse', text: UNKNOWN_COMMAND_TEXT });
      expect(await submitInput(raw, COMMANDS, handlers)).toBe(false);
      expect(handlers.refuse).toHaveBeenCalledWith('Unknown command. Start with a space to send this as text.');
      expect(handlers.run).not.toHaveBeenCalled();
      expect(handlers.text).not.toHaveBeenCalled();
    }
    // Nothing reached the network: not the model's prompt route, not the command API.
    expect(fetcher).not.toHaveBeenCalled();

    // A known command goes to the command API with its prompt, never to the model.
    const handlers = { run: vi.fn(async () => true), refuse: vi.fn(), help: vi.fn(), text: vi.fn() };
    expect(await submitInput('/review focus on parsing', COMMANDS, handlers)).toBe(true);
    expect(handlers.run).toHaveBeenCalledWith('review', 'focus on parsing');
    expect(handlers.text).not.toHaveBeenCalled();
    // /help is answered in the browser; plain text in the task bar is refused with its reason.
    expect(await submitInput('/help start', COMMANDS, handlers)).toBe(true);
    expect(handlers.help).toHaveBeenCalledWith('start');
    const bar = { run: vi.fn(async () => true), refuse: vi.fn(), help: vi.fn(), textRefusal: PLAIN_TEXT_REFUSAL };
    expect(await submitInput('focus on parsing', COMMANDS, bar)).toBe(false);
    expect(bar.refuse).toHaveBeenCalledWith(PLAIN_TEXT_REFUSAL);
    // Before the registry has loaded the grammar decides and the server refuses unknown names.
    const early = { run: vi.fn(async () => false), refuse: vi.fn(), help: vi.fn() };
    await submitInput('/whatever x', null, early);
    expect(early.run).toHaveBeenCalledWith('whatever', 'x');
    const unknown = new ApiError(404, 'No such command.', { detail: 'No such command.', code: 'unknown_command' });
    expect(commandFailure(unknown).text).toBe(UNKNOWN_COMMAND_TEXT);
  });

  it('mirrors the server argument expansion for help previews', () => {
    expect(expand('Review the change. $ARGUMENTS', 'focus on parsing')).toBe('Review the change. focus on parsing');
    expect(expand('First $0, then $1, then $2', 'a b')).toBe('First a, then b, then ');
    expect(expand('Area $area for $who', 'parser alice', ['area', 'who'])).toBe('Area parser for alice');
    expect(expand('Review the change.', 'focus on parsing')).toBe('Review the change.\n\nARGUMENTS: focus on parsing');
    expect(expand('Review the change.', '')).toBe('Review the change.');
    expect(expand('Cost $5 stays', '')).toBe('Cost  stays');
    expect(expandPreview(byName('start'))).toBe('/start [focus]');
    expect(expandPreview(byName('start'), ' focus on parsing ')).toBe('/start focus on parsing');
    expect(argumentLabel('[focus]')).toBe('Focus (optional)');
    expect(argumentLabel('<question>')).toBe('Question');
    expect(argumentLabel('')).toBe('Prompt (optional)');
  });

  it('filters by name first, keeps recent commands first and reads the context from the route', () => {
    expect(filterCommands(COMMANDS, '/re').map((item) => item.name)).toEqual(['resume', 'review']);
    expect(filterCommands(COMMANDS, 'u').map((item) => item.name)).toEqual(['uiux', 'pause', 'resume', 'security', 'audit']);
    expect(filterCommands(COMMANDS, 'The stop').map((item) => item.name)).toEqual(['stop']);
    expect(filterCommands(COMMANDS, 'zzz')).toEqual([]);
    expect(withRecentFirst(COMMANDS, ['stop', 'missing']).map((item) => item.name).slice(0, 3)).toEqual(['stop', 'help', 'start']);
    expect(commandSuggestions(COMMANDS, '/st').map((item) => item.name)).toEqual(['start', 'stop']);
    expect(commandSuggestions(COMMANDS, '/start x')).toEqual([]);
    expect(contextFromLocation('/tasks/task%201')).toEqual({ kind: 'task', id: 'task 1' });
    expect(contextFromLocation('/tasks/new')).toEqual(GLOBAL_CONTEXT);
    expect(contextFromLocation('/coding', '?run=run-9&task=task-1')).toEqual({ kind: 'run', id: 'run-9' });
    expect(contextFromLocation('/coding', '?task=task-1')).toEqual({ kind: 'task', id: 'task-1' });
    expect(contextFromLocation('/workspace', '', 'p1')).toEqual({ kind: 'project', id: 'p1' });
    expect(contextFromLocation('/workspace')).toEqual(GLOBAL_CONTEXT);
    expect(contextFromLocation('/settings', '', 'p1')).toEqual(GLOBAL_CONTEXT);
    expect(contextParam({ kind: 'task', id: 't' })).toBe('task:t');
    expect(contextParam(GLOBAL_CONTEXT)).toBeNull();
    expect(contextKey(null)).toBe('global');
  });

  it('keeps recent commands per browser and survives blocked storage', () => {
    const values = new Map<string, string>();
    const store = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) };
    rememberCommand('start', store);
    rememberCommand('stop', store);
    rememberCommand('start', store);
    expect(readRecentCommands(store)).toEqual(['start', 'stop']);
    expect(JSON.parse(values.get(RECENT_COMMANDS_KEY)!)).toEqual(['start', 'stop']);
    values.set(RECENT_COMMANDS_KEY, '{not json');
    expect(readRecentCommands(store)).toEqual([]);
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(readRecentCommands(blocked)).toEqual([]);
    expect(rememberCommand('help', blocked)).toEqual(['help']);
  });
});

// ---------------------------------------------------------------- the service (E6, E7)

describe('Command service', () => {
  it('lists the commands of a context and reads them tolerantly', async () => {
    const fetcher = vi.fn().mockImplementation(async () =>
      json({
        registry_sha256: 'r'.repeat(64),
        context: { kind: 'task', id: 'task 1' },
        commands: [{ name: 'start', handler: 'server', available: true, unavailable_reasons: [] }, { name: 'Bad Name' }, { name: 'pause', unavailable_reasons: WS0 }],
      }),
    );
    vi.stubGlobal('fetch', fetcher);
    setApiBaseUrl(BASE);
    const list = await commandsApi.list({ kind: 'task', id: 'task 1' });
    expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/agent/commands?context=task%3Atask%201`);
    expect(list.commands.map((item) => item.name)).toEqual(['start', 'pause']);
    expect(list.commands[1]).toMatchObject({ available: false, unavailable_reasons: WS0, handler: 'session', prompt_max: 4000 });
    await commandsApi.list(null);
    expect(fetcher.mock.calls[1][0]).toBe(`${BASE}/agent/commands`);
    expect(normalizeCommandList(null)).toEqual({ registry_sha256: '', context: { kind: 'global', id: null }, commands: [] });
  });

  it('invokes with an Idempotency-Key it reuses until the server answers definitely', async () => {
    const ok: InvokeResponse = {
      invocation_id: 'inv-1', command: 'stop', status: 'completed', replayed: false, queue_position: null, session_id: null,
      interrupt_id: null, result: { kind: 'daily_stop', id: 'log-1' }, open: { kind: 'route', to: '/today#end-of-day' }, data: null,
    };
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(json(ok, 202))
      .mockResolvedValueOnce(json({ detail: 'This feature is not built yet.', code: 'feature_disabled', feature: 'WS0', reasons: WS0 }, 503))
      .mockResolvedValueOnce(json(ok, 202));
    vi.stubGlobal('fetch', fetcher);
    setApiBaseUrl(BASE);
    const body = { command: 'stop', prompt: 'blocked on review', context: { kind: 'global' as const, id: null } };
    const keyOf = (index: number) => new Headers(fetcher.mock.calls[index][1].headers).get('Idempotency-Key');
    await expect(commandsApi.invoke(body, undefined, BUILDER.id)).rejects.toMatchObject({ status: 0 });
    await expect(commandsApi.invoke(body, undefined, BUILDER.id)).resolves.toMatchObject({ invocation_id: 'inv-1' });
    // A lost answer keeps the key, so the retry is answered from the server's record.
    expect(keyOf(1)).toBe(keyOf(0));
    expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/agent/commands/invoke`);
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual(body);
    // After a definite answer the next request gets a new key.
    await expect(commandsApi.invoke(body, undefined, BUILDER.id)).rejects.toMatchObject({ status: 503 });
    expect(keyOf(2)).not.toBe(keyOf(1));
    await commandsApi.invoke(body, undefined, BUILDER.id);
    expect(keyOf(3)).not.toBe(keyOf(2));
    // An empty prompt is not sent at all.
    const bare = vi.fn().mockResolvedValue(json(ok, 202));
    vi.stubGlobal('fetch', bare);
    await commandsApi.invoke({ command: 'stop', prompt: '', context: GLOBAL_CONTEXT }, 'fixed-key-123', BUILDER.id);
    expect(JSON.parse(bare.mock.calls[0][1].body)).toEqual({ command: 'stop', context: GLOBAL_CONTEXT });
    expect(new Headers(bare.mock.calls[0][1].headers).get('Idempotency-Key')).toBe('fixed-key-123');
  });

  it('gives /stop the end-of-day drafts’ 5-minute window and every other command except /review, /security and /audit 45 s (D-W76)', async () => {
    expect(invokeTimeoutMs('stop')).toBe(300000);
    expect(invokeTimeoutMs('start')).toBe(45000);
    expect(invokeTimeoutMs('help')).toBe(45000);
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
      setApiBaseUrl(BASE);
      const stop = commandsApi.invoke({ command: 'stop', context: GLOBAL_CONTEXT }, 'stop-key-0001', BUILDER.id).catch((error: unknown) => error);
      const start = commandsApi.invoke({ command: 'start', context: GLOBAL_CONTEXT }, 'start-key-0001', BUILDER.id).catch((error: unknown) => error);
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
      vi.advanceTimersByTime(45001);
      expect(signals.map((signal) => signal.aborted)).toEqual([false, true]);
      vi.advanceTimersByTime(300000 - 45001);
      expect(signals[0].aborted).toBe(true);
      // A timed-out /stop keeps its Idempotency-Key advice: a retry is answered from the server's record.
      expect(await stop).toMatchObject({ status: 0, message: expect.stringContaining('timed out') });
      expect(await start).toMatchObject({ status: 0 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('words refusals with the server reasons and says when the outcome is unknown', () => {
    const disabled = new ApiError(503, 'Not built yet.', { detail: 'Not built yet.', code: 'feature_disabled', feature: 'WS0', reasons: WS0 });
    expect(commandFailure(disabled)).toMatchObject({ code: 'feature_disabled', text: 'needs the agent runtime (WS0)', uncertain: false });
    const context = new ApiError(409, 'Unavailable.', { detail: 'Unavailable.', code: 'command_unavailable', reasons: [{ code: 'context_required', text: 'Open a task to use /start.' }] });
    expect(commandFailure(context).text).toBe('Open a task to use /start.');
    const refused = new ApiError(422, 'The prompt holds an email address.', { detail: 'The prompt holds an email address.', code: 'prompt_refused', field: 'prompt' });
    expect(commandFailure(refused).text).toBe('The prompt holds an email address.');
    const role = new ApiError(403, 'Candidates can use /help only.', { detail: 'Candidates can use /help only.', code: 'command_not_allowed' });
    expect(commandFailure(role).text).toBe('Candidates can use /help only.');
    const lost = new ApiError(0, 'Network failure. Its outcome may still be pending; reload or retry the same instruction to check it.');
    expect(commandFailure(lost)).toMatchObject({ uncertain: true });
    expect(commandFailure(lost).text).toContain('reuses the same request key');
    expect(listFailure(new ApiError(404, 'Not Found', { detail: 'Not Found' }))).toEqual({ status: 'error', missing: true, message: MISSING_REASON });
  });

  it('says what /start and /stop did, with the attendance label', () => {
    const start = (data: unknown, replayed = false): InvokeResponse => ({
      invocation_id: 'inv-2', command: 'start', status: 'completed', replayed, queue_position: null, session_id: null, interrupt_id: null,
      result: { kind: 'daily_start', id: 'log-1' }, open: { kind: 'aim_preview', task_ids: ['task-1'] }, data,
    });
    const created = invokeMessage(start({ created: true, attendance_note: ATTENDANCE_NOTE, aim_preview: null, aim_preview_error: null }));
    expect(created.text).toBe(`Started today: Builder recorded this task in your work day. ${ATTENDANCE_NOTE}`);
    expect(invokeMessage(start({ created: false })).text).toContain('Already started today');
    expect(invokeMessage(start({ created: true }, true)).text).toMatch(/^This command already ran with the same request/);
    const relink = invokeMessage(start({ created: true, aim_preview: null, aim_preview_error: { code: 'niyantran_relink_required', message: 'Link Niyantran again.', action: { kind: 'relink', to: '/settings' } } }));
    expect(relink.text).toContain('Link Niyantran again.');
    expect(relink.link).toEqual({ to: '/settings', label: 'Open Settings to link Niyantran again' });
    expect(startPreviewOf(start({ aim_preview: { lines: [] } }))).toEqual({ lines: [] });
    expect(startPreviewOf(start({ aim_preview: null }))).toBeNull();
    const stop = invokeMessage({
      invocation_id: 'inv-3', command: 'stop', status: 'completed', replayed: false, queue_position: null, session_id: null, interrupt_id: null,
      result: { kind: 'daily_stop', id: 'log-1' }, open: { kind: 'route', to: '/today#end-of-day' },
      data: { drafts: { tasks: [{}, {}] }, relink: null, attendance_note: ATTENDANCE_NOTE },
    });
    expect(stop.text).toBe(`Stopped for today. End-of-day drafts for 2 tasks are ready on Today; nothing was sent to Niyantran. ${ATTENDANCE_NOTE}`);
  });
});

// ---------------------------------------------------------------- AT-WS3-07: the palette

describe('Command palette (AT-WS3-07)', () => {
  const list = (overrides: Partial<Parameters<typeof PaletteList>[0]> = {}) =>
    renderToStaticMarkup(
      <PaletteList idBase="p" state={READY} options={COMMANDS} recent={['start']} query="" active={1} onQuery={vi.fn()} onKeyDown={vi.fn()} onChoose={vi.fn()} onHighlight={vi.fn()} {...overrides} />,
    );

  it('renders the palette with disabled reasons', () => {
    const html = list();
    expect(html).toMatch(new RegExp(`<label id="p-search-label" for="p-search"[^>]*>${SEARCH_LABEL}</label>`));
    expect(html).toMatch(/<input id="p-search" data-autofocus="" type="text" role="combobox"[^>]*aria-controls="p-listbox"[^>]*aria-activedescendant="p-listbox-option-1"/);
    expect(html).toContain('role="listbox" aria-labelledby="p-search-label"');
    // Every command is listed; unavailable ones are marked and say why (never hidden).
    expect(html.match(/role="option"/g)).toHaveLength(COMMANDS.length);
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(COMMANDS.filter((item) => !item.available).length);
    for (const reason of ['needs the agent runtime (WS0)', 'needs WS5', 'needs WS6'])
      expect(text(html)).toContain(`Unavailable: ${reason}`);
    // The document commands are available browser commands from step 1b.
    expect(html).not.toContain('needs WS7');
    expect(html).toMatch(/<li id="p-listbox-option-\d+" role="option" aria-selected="false" data-command="pdf"/);
    expect(text(html)).toContain('/start [focus]');
    expect(text(html)).toContain('used recently');
    expect(html).not.toMatch(/text-\[1[01]px\]|text-emerald-/);
    // Filtered to nothing.
    expect(text(list({ options: [], query: 'zzz' }))).toContain(NO_MATCH);
    expect(text(list({ state: { status: 'loading' }, options: [] }))).toContain('Loading commands…');
    // Enter picks the highlighted command, else the exact name typed, else the first match.
    expect(chosenIndex(COMMANDS, 2, '')).toBe(2);
    expect(chosenIndex(COMMANDS, -1, '/stop now')).toBe(2);
    expect(chosenIndex(COMMANDS, -1, 'xyz')).toBe(0);
    expect(chosenIndex([], -1, 'x')).toBe(-1);
  });

  it('is a dialog titled Commands that loads the registry for its context', () => {
    const html = renderToStaticMarkup(
      <PaletteDialog request={{ query: '', help: false }} context={{ kind: 'task', id: 'task-1' }} userId={BUILDER.id} busy={false} message={null} onRun={vi.fn()} onClose={vi.fn()} />,
    );
    expect(html).toMatch(new RegExp(`role="dialog" aria-modal="true" aria-labelledby="command-palette-title"`));
    expect(html).toContain(`<h2 id="command-palette-title" class="text-lg font-semibold text-white break-words">${PALETTE_TITLE}</h2>`);
    expect(text(html)).toContain('Ctrl+K or Cmd+K opens this list');
    expect(text(html)).toContain('Loading commands…');
  });

  it('shows one command with its effect, reason, prompt and the attendance label', () => {
    const detail = (name: string, overrides: Partial<Parameters<typeof PaletteDetail>[0]> = {}) =>
      renderToStaticMarkup(
        <PaletteDetail idBase="d" command={byName(name)} context={{ kind: 'task', id: 'task-1' }} prompt="" needsTask={false} tasks={{ status: 'idle' }} taskId="" busy={false} message={null} onPrompt={vi.fn()} onTask={vi.fn()} onRun={vi.fn()} onBack={vi.fn()} {...overrides} />,
      );
    const review = detail('review');
    expect(review).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="d-run-reason"[^>]*>.*Run \/review<\/button>/);
    expect(review).toContain('<span id="d-run-reason" class="text-sm text-surface-400">needs the agent runtime (WS0)</span>');
    const start = detail('start');
    expect(text(start)).toContain('Records your work day in Builder. Sends nothing to Niyantran until you confirm.');
    expect(text(start)).toContain(ATTENDANCE_NOTE);
    expect(start).toMatch(/<label for="d-prompt"[^>]*>Focus \(optional\)<\/label>/);
    expect(start).not.toMatch(/<button[^>]*disabled=""[^>]*>.*Run \/start/);
    // /start outside a task asks which task (the AIM line is per task).
    const tasks: BuilderTask[] = [{ id: 't1', title: 'Fix parsing', creator_id: BUILDER.id, archived: false } as BuilderTask];
    const picker = detail('start', { needsTask: true, tasks: { status: 'ready', tasks } });
    expect(picker).toMatch(/<label for="d-task"[^>]*>Task to start<\/label>/);
    expect(picker).toContain('<option value="t1">Fix parsing</option>');
    expect(text(picker)).toContain('Choose the task to start.');
    expect(startableTasks([
      { id: 'a', creator_id: BUILDER.id, assignee_id: null, archived: false },
      { id: 'b', creator_id: 'x', assignee_id: BUILDER.id, archived: false },
      { id: 'c', creator_id: BUILDER.id, assignee_id: null, archived: true },
      { id: 'd', creator_id: 'x', assignee_id: 'y', archived: false },
    ] as BuilderTask[], BUILDER.id).map((task) => task.id)).toEqual(['a', 'b']);
    // /help: how commands work, then every command with its status.
    const help = text(renderToStaticMarkup(<PaletteHelp commands={COMMANDS} focus="" />));
    expect(help).toContain(HELP_TEXT);
    expect(help).toContain('Available here.');
    expect(help).toContain('Unavailable: needs WS6');
  });

  it('opens with Ctrl+K or Cmd+K only when the key is not already handled', () => {
    const key = { key: 'k', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, repeat: false, defaultPrevented: false };
    expect(isPaletteShortcut(key)).toBe(true);
    expect(isPaletteShortcut({ ...key, ctrlKey: false, metaKey: true })).toBe(true);
    expect(isPaletteShortcut({ ...key, key: 'K' })).toBe(true);
    // CodeMirror's macOS Ctrl+K (delete to line end) handles the key first.
    expect(isPaletteShortcut({ ...key, defaultPrevented: true })).toBe(false);
    expect(isPaletteShortcut({ ...key, shiftKey: true })).toBe(false);
    expect(isPaletteShortcut({ ...key, altKey: true })).toBe(false);
    expect(isPaletteShortcut({ ...key, repeat: true })).toBe(false);
    expect(isPaletteShortcut({ ...key, ctrlKey: false })).toBe(false);
    expect(isPaletteShortcut({ ...key, key: 'j' })).toBe(false);
  });

  it('puts a Commands button in the top bar, before the theme toggle and never inside a link', () => {
    const html = renderToStaticMarkup(<TopNav pageTitle="Today" health={null} healthLoading={false} healthError={null} onOpenMobileSidebar={vi.fn()} />);
    expect(html).toMatch(/<button id="topnav-commands" type="button" aria-haspopup="dialog" aria-keyshortcuts="Control\+K Meta\+K" title="Commands \(Ctrl\+K or Cmd\+K\)"/);
    expect(html).toContain('>Commands</span></button>');
    expect(html.indexOf('id="topnav-commands"')).toBeLessThan(html.indexOf('aria-label="Switch to'));
    expect(html).not.toMatch(/<a [^>]*>(?:(?!<\/a>).)*<button/);
    mockUseAuth.mockReturnValue({ user: null, logout: vi.fn() });
    expect(renderToStaticMarkup(<TopNav pageTitle="Sign in" health={null} healthLoading={false} healthError={null} onOpenMobileSidebar={vi.fn()} />)).not.toContain('topnav-commands');
  });

  it('mounts the palette closed in the shell and adds Today after Dashboard', () => {
    expect(pageTitleFor('/today')).toBe('Today');
    const shell = renderToStaticMarkup(
      <StaticRouter location="/today">
        <AppShell />
      </StaticRouter>,
    );
    expect(shell.match(/<h1[ >]/g)).toHaveLength(1);
    expect(shell).toMatch(/<h1[^>]*>Today<\/h1>/);
    expect(shell).not.toContain('role="dialog"');
    const sidebar = renderToStaticMarkup(
      <StaticRouter location="/today">
        <Sidebar collapsed={false} onToggleCollapse={vi.fn()} mobileOpen={false} onCloseMobile={vi.fn()} />
      </StaticRouter>,
    );
    const links = [...sidebar.matchAll(/<a [^>]*href="([^"]+)"[^>]*>.*?<span class="truncate">([^<]+)<\/span><\/a>/g)].map(([, href, name]) => `${name} ${href}`);
    expect(links.slice(0, 8)).toEqual([
      'Task Workspace /tasks', 'Projects /projects', 'Builder Workspace /workspace', 'Coding Runtime /coding', 'Builder Studio /studio',
      'Dashboard /', 'Today /today', 'Code Editor /editor',
    ]);
    mockUseAuth.mockReturnValue({ user: { id: 'cand', role: 'candidate' }, logout: vi.fn() });
    const candidate = renderToStaticMarkup(
      <StaticRouter location="/tasks">
        <Sidebar collapsed={false} onToggleCollapse={vi.fn()} mobileOpen={false} onCloseMobile={vi.fn()} />
      </StaticRouter>,
    );
    expect(candidate).not.toContain('href="/today"');
  });
});

// ---------------------------------------------------------------- AT-WS3-09: the task command bar

describe('Task command bar (AT-WS3-09)', () => {
  const day = { started: 'Started today at 09:12 IST = 07:42 on this computer.', dashboardUrl: 'http://127.0.0.1:5174/dashboard' };
  const bar = (list: CommandListState, overrides: Partial<Parameters<typeof TaskCommandBarView>[0]> = {}) =>
    renderToStaticMarkup(
      <StaticRouter location="/tasks/task-1">
        <TaskCommandBarView list={list} busy={null} message={null} day={day} onRun={vi.fn()} onSubmit={vi.fn()} {...overrides} />
      </StaticRouter>,
    );
  const button = (html: string, label: string) => html.match(new RegExp(`<button[^>]*data-command="[a-z]+"[^>]*>${label}</button>`))?.[0] ?? '';

  it('renders the task command bar with the attendance note and disabled reasons', () => {
    const html = bar(READY);
    for (const group of ['Today', 'Session', 'Checks']) expect(html).toMatch(new RegExp(`<h3 id="task-bar-[a-z]+-title"[^>]*>${group}</h3>`));
    // Start today and Stop for today run; the later workstreams are disabled with their reason.
    expect(button(html, 'Start today')).toMatch(/^<button/);
    expect(button(html, 'Start today')).not.toContain('disabled=""');
    expect(button(html, 'Stop for today')).not.toContain('disabled=""');
    for (const label of ['Pause', 'Resume', 'Review', 'Security', 'Audit']) {
      const tag = button(html, label);
      expect(tag).toContain('disabled=""');
      const describedBy = tag.match(/aria-describedby="([^"]+)"/)![1];
      expect(html).toContain(`<span id="${describedBy}" class="text-sm text-surface-400">needs the agent runtime (WS0)</span>`);
    }
    expect(text(html)).toContain(TASK_BAR_ATTENDANCE_NOTE);
    expect(html).toMatch(/<a href="http:\/\/127\.0\.0\.1:5174\/dashboard" target="_blank" rel="noopener noreferrer"[^>]*>Open Niyantran/);
    expect(text(html)).toContain('Started today at 09:12 IST = 07:42 on this computer.');
    expect(html).toMatch(new RegExp(`<label id="[^"]+" for="[^"]+-input"[^>]*>${COMMAND_INPUT_LABEL}</label>`));
    expect(html).toMatch(/role="combobox"/);
    expect(html).not.toMatch(/<a [^>]*>(?:(?!<\/a>).)*<button/);
    // Before the registry answers, the labels stay and every button waits, saying why.
    const loading = bar({ status: 'loading' }, { day: { started: null, dashboardUrl: null } });
    for (const label of ['Start today', 'Stop for today', 'Pause', 'Resume', 'Review', 'Security', 'Audit'])
      expect(button(loading, label)).toContain('disabled=""');
    expect(text(loading)).toContain(LOADING_REASON);
    expect(text(loading)).toContain(`${TASK_BAR_ATTENDANCE_NOTE}.`);
    expect(loading).not.toContain('Open Niyantran');
    // A refusal is announced next to the bar.
    const refused = bar(READY, { message: { kind: 'error', text: UNKNOWN_COMMAND_TEXT } });
    expect(refused).toMatch(/role="alert"[^>]*><p>Unknown command\. Start with a space to send this as text\.<\/p>/);
  });

  it('says when the task was started today, in both clocks', () => {
    const today = {
      work_day: '2026-12-10', timezone: 'Asia/Kolkata',
      niyantran: { mode: 'local_test_account', linked: true, relink_required: false, web_url: 'http://127.0.0.1:5174', dashboard_url: 'http://127.0.0.1:5174/dashboard' },
      tasks: [{ task_id: 'task-1', first_started_at: '2026-12-10T03:42:00Z', first_trigger: 'start_command' }],
    } as unknown as DailyToday;
    expect(taskDayView(today, 'task-1', 'Asia/Dubai')).toEqual({ started: 'Started today at 09:12 IST = 07:42 on this computer.', dashboardUrl: 'http://127.0.0.1:5174/dashboard' });
    expect(taskDayView(today, 'other', 'Asia/Dubai').started).toBeNull();
    expect(taskDayView(null, 'task-1')).toEqual({ started: null, dashboardUrl: null });
  });
});

// ---------------------------------------------------------------- AT-WS3-22: later workstreams' buttons

describe('Registry buttons of later workstreams (AT-WS3-22)', () => {
  const view = (placement: string, state: CommandListState = READY) =>
    renderToStaticMarkup(<PlacementButtonsView items={placedCommands(state, placement)} idBase={`b-${placement.replace('.', '-')}`} label="Tools" />);

  it('renders future workstream buttons disabled with needs WS<n>', () => {
    for (const placement of ['intake.agent_version', 'workspace.toolbar']) {
      const html = view(placement);
      for (const label of ['UI/UX mode', 'Backend mode']) expect(html).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${label}</button>`));
      expect(html).toMatch(/<span id="b-[a-z-_]+-reason" class="text-sm text-surface-400">needs WS5<\/span>/);
    }
    // Stage 2 part 1b: the document commands place no registry buttons (button: null); Brief as PDF
    // and the Editor's document actions replace them, so those placements render nothing.
    for (const placement of ['handover.exports', 'editor.top_bar']) {
      expect(view(placement)).toBe('');
      expect(view(placement, { status: 'loading' })).toBe('');
    }
    expect(Object.keys(PLACEMENT_DEFAULTS)).toEqual(['task_bar.today', 'task_bar.session', 'task_bar.checks', 'intake.agent_version', 'workspace.toolbar', 'coding_run.checks']);
    // Before the registry answers: the same labels, disabled, saying the check is running.
    const loading = view('workspace.toolbar', { status: 'loading' });
    expect(text(loading)).toContain(LOADING_REASON);
    expect(loading.match(/disabled=""/g)).toHaveLength(2);
    expect(PLACEMENT_DEFAULTS['workspace.toolbar'].map((item) => item.label)).toEqual(['UI/UX mode', 'Backend mode']);
    // An older server without the command routes.
    expect(text(view('workspace.toolbar', { status: 'error', missing: true, message: MISSING_REASON }))).toContain(MISSING_REASON);
    // Reasons shared by only some buttons name them.
    expect(groupedReasons([
      { name: 'a', label: 'A', available: false, reason: 'needs WS5', command: null },
      { name: 'b', label: 'B', available: true, reason: '', command: null },
    ])).toEqual(['needs WS5 (A)']);
  });

  it('shows the modes in the Builder Workspace toolbar and completes typed command names', () => {
    const demo = { id: 'p1', user_id: BUILDER.id, name: 'demo-app', language: 'python', framework: 'fastapi', status: 'active', created_at: '2026-12-09T00:00:00Z', updated_at: '2026-12-09T00:00:00Z' };
    mockUseProjects.mockReturnValue({
      projects: [demo], activeProject: demo, activeProjectId: 'p1', currentFiles: [], loading: false, error: null, filesLoading: false,
      filesError: null, setActiveProjectId: vi.fn(), addFile: vi.fn(), deleteFile: vi.fn(), fetchProjectFiles: vi.fn(),
    });
    const html = renderToStaticMarkup(<WorkspacePage />);
    expect(html).toMatch(/role="group" aria-label="Agent modes"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>UI\/UX mode<\/button>/);
    // The instruction box and Submit are unchanged.
    expect(html).toMatch(/<textarea[^>]*aria-label="Build instruction"[^>]*rows="2"/);
    expect(html).toMatch(/<\/span>Submit<\/button>/);
    const hints = renderToStaticMarkup(<CommandHints commands={COMMANDS} raw="/re" onComplete={vi.fn()} />);
    expect(text(hints)).toContain('Commands matching “/re”. Start with a space to send a slash as text.');
    expect(text(hints)).toContain('/review [prompt] (unavailable: needs the agent runtime (WS0))');
    expect(renderToStaticMarkup(<CommandHints commands={COMMANDS} raw="plain text" onComplete={vi.fn()} />)).toBe('');
  });
});

// ---------------------------------------------------------------- Stage 1 review fixes (F2)

describe('Stage 1 review fixes (commands)', () => {
  it('F-07: "/start focus on parsing" in the palette search lists /start, and Enter can choose it', () => {
    const options = paletteMatches(COMMANDS, '/start focus on parsing');
    expect(options[0].name).toBe('start');
    expect(chosenIndex(options, -1, '/start focus on parsing')).toBe(0);
    expect(paletteMatches(COMMANDS, 'stop blocked on review')[0].name).toBe('stop');
    // A several-word search that matches a description still filters on the whole text.
    expect(paletteMatches(COMMANDS, 'The stop').map((item) => item.name)).toEqual(['stop']);
    // Nothing named by the first word either: no match.
    expect(paletteMatches(COMMANDS, '/zzz focus on parsing')).toEqual([]);
    expect(paletteMatches(COMMANDS, 'zzz')).toEqual([]);
  });

  it('F-08: only /help opens help; another browser-run command is refused with its reason and keeps the text', async () => {
    expect(planInput('/help start', COMMANDS)).toEqual({ kind: 'ui', name: 'help', prompt: 'start' });
    expect(planInput('/context now', COMMANDS)).toEqual({ kind: 'refuse', text: '/context: needs the agent runtime (WS0). Nothing was sent.' });
    const handlers = { run: vi.fn(async () => true), refuse: vi.fn(), help: vi.fn(), text: vi.fn() };
    expect(await submitInput('/context now', COMMANDS, handlers)).toBe(false);
    expect(handlers.help).not.toHaveBeenCalled();
    expect(handlers.run).not.toHaveBeenCalled();
    expect(handlers.refuse).toHaveBeenCalledWith('/context: needs the agent runtime (WS0). Nothing was sent.');
    // A browser-run command without a reason (none exists in Stage 1) is still not sent anywhere.
    expect(uiCommandRefusal({ name: 'skills', handler: 'ui' })).toBe('/skills runs in the browser, but not from this box yet. Nothing was sent.');
    expect(uiCommandRefusal({ name: 'skills', handler: 'ui', unavailable_reasons: needs('WS5') })).toBe('/skills: needs WS5. Nothing was sent.');
    // Before the registry loads, /help is still the browser's and other names go to the server.
    expect(planInput('/help', null)).toEqual({ kind: 'ui', name: 'help', prompt: '' });
    expect(planInput('/skills x', null)).toEqual({ kind: 'invoke', name: 'skills', prompt: 'x' });
  });

  it('F-09: a replayed /start (no body) reads its AIM preview again, or says why it cannot', async () => {
    const preview = { work_day: '2026-12-10', lines: [], copy_only: false, can_post: true };
    const fetcher = vi.fn().mockResolvedValueOnce(json(preview));
    vi.stubGlobal('fetch', fetcher);
    setApiBaseUrl(BASE);
    expect(await previewAgain(['task-1'])).toEqual(preview);
    expect(String(fetcher.mock.calls[0][0])).toBe(`${BASE}/integrations/niyantran/aim/preview`);
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ task_ids: ['task-1'] });
    // Niyantran off: E17 answers 503 integration_disabled, so nothing opens and the reason is given.
    fetcher.mockResolvedValueOnce(json({ detail: 'Off.', code: 'integration_disabled' }, 503));
    expect(await previewAgain(['task-1'])).toEqual({
      error: 'The AIM preview could not be shown again: The Niyantran integration is off on this server; Today shows the line to copy.',
    });
    // The replay itself still reads as the recorded result.
    expect(startPreviewOf({ data: null })).toBeNull();
  });

  it('BR-01 and F-06: focus falls back to the Commands button and to the task bar after the AIM preview', () => {
    const elements = new Map<string, { id: string }>([['topnav-commands', { id: 'topnav-commands' }], [TASK_BAR_ALL_COMMANDS_ID, { id: TASK_BAR_ALL_COMMANDS_ID }]]);
    const start = { id: 'start-button' };
    vi.stubGlobal('document', {
      getElementById: (id: string) => elements.get(id) ?? null,
      querySelector: (selector: string) => (selector === '[data-testid="task-command-bar"] button[data-command="start"]' ? start : null),
    });
    // The palette: the element that opened it (the page itself after a scripted click) cannot take
    // focus back, so the Commands button does.
    expect(paletteFocusFallback()).toEqual([elements.get('topnav-commands')]);
    // Start today was disabled while /start ran: Start today again, then All commands.
    expect(startFocusTargets()).toEqual([start, elements.get(TASK_BAR_ALL_COMMANDS_ID)]);
    vi.unstubAllGlobals();
    // The bar renders the All commands button with that id.
    const bar = renderToStaticMarkup(
      <StaticRouter location="/tasks/task-1">
        <TaskCommandBarView list={READY} busy={null} message={null} day={{ started: null, dashboardUrl: null }} onRun={vi.fn()} onSubmit={vi.fn()} />
      </StaticRouter>,
    );
    expect(bar).toMatch(new RegExp(`<button id="${TASK_BAR_ALL_COMMANDS_ID}" type="button"[^>]*>All commands \\(Ctrl\\+K\\)</button>`));
  });
});

// ---------------------------------------------------------------- Stage 2 part 1b: the document commands (D1)

describe('Document commands /docx, /pdf, /ocr, /html (D1; AT-WS7-11 replaced)', () => {
  const NOTE = 'Document prompts need the agent runtime (WS0). Use the buttons for now.';
  const handlers = () => ({ run: vi.fn(async () => true), refuse: vi.fn(), help: vi.fn(), text: vi.fn() });

  it('plans them as browser commands, with or without a prompt, and before the registry loads', () => {
    expect(DOCUMENT_PROMPT_NOTE).toBe(NOTE);
    for (const name of ['docx', 'pdf', 'ocr', 'html']) {
      expect(planInput(`/${name}`, COMMANDS)).toEqual({ kind: 'ui', name, prompt: '' });
      expect(planInput(`/${name} export the plan`, COMMANDS)).toEqual({ kind: 'ui', name, prompt: 'export the plan' });
      expect(planInput(`/${name}`, null)).toEqual({ kind: 'ui', name, prompt: '' });
    }
    // Other browser commands keep their refusal; server commands still go to the server.
    expect(planInput('/context now', COMMANDS)).toEqual({ kind: 'refuse', text: '/context: needs the agent runtime (WS0). Nothing was sent.' });
    expect(planInput('/review x', COMMANDS)).toEqual({ kind: 'invoke', name: 'review', prompt: 'x' });
  });

  it('refuses them with the server reason while the document tools are off (no double full stop)', async () => {
    const off = COMMANDS.map((item) => (item.name === 'pdf' ? { ...item, available: false, unavailable_reasons: DOCUMENTS_OFF } : item));
    expect(planInput('/pdf', off)).toEqual({ kind: 'refuse', text: '/pdf: Document tools are switched off on this server. Nothing was sent.' });
    const box = { ...handlers(), document: vi.fn(() => true) };
    expect(await submitInput('/pdf', off, box)).toBe(false);
    expect(box.document).not.toHaveBeenCalled();
    expect(box.refuse).toHaveBeenCalledWith('/pdf: Document tools are switched off on this server. Nothing was sent.');
  });

  it('on a task page (the task bar), opens the Documents tab with the filter, keeps a prompt and sends nothing', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const opened = vi.fn();
    const off = registerDocumentTarget('task', opened);
    const messages: unknown[] = [];
    const bar = { ...handlers(), document: (name: 'docx' | 'pdf' | 'ocr' | 'html', prompt: string) => handleDocumentInput(name, prompt, (message) => messages.push(message)) };
    expect(await submitInput('/ocr', COMMANDS, bar)).toBe(true);
    expect(opened).toHaveBeenLastCalledWith('ocr');
    expect(messages.at(-1)).toBeNull();
    expect(await submitInput('/pdf export the plan', COMMANDS, bar)).toBe(false);
    expect(opened).toHaveBeenLastCalledWith('pdf');
    expect(messages.at(-1)).toEqual({ kind: 'notice', text: NOTE });
    expect(bar.run).not.toHaveBeenCalled();
    expect(bar.text).not.toHaveBeenCalled();
    expect(bar.refuse).not.toHaveBeenCalled();
    off();
    // The task bar on a page that has unmounted its Documents tab: refused, nothing sent.
    expect(await submitInput('/docx', COMMANDS, bar)).toBe(false);
    expect(messages.at(-1)).toEqual({ kind: 'error', text: '/docx works on a task page (its Documents tab) or in the Code Editor. Nothing was sent.' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('elsewhere (the Builder Workspace box), refuses them locally with a plain reason and the note after a prompt', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const box = handlers();
    expect(await submitInput('/html', COMMANDS, box)).toBe(false);
    expect(box.refuse).toHaveBeenLastCalledWith('/html works on a task page (its Documents tab) or in the Code Editor. Nothing was sent.');
    expect(await submitInput('/pdf export the plan', COMMANDS, box)).toBe(false);
    expect(box.refuse).toHaveBeenLastCalledWith(`/pdf works on a task page (its Documents tab) or in the Code Editor. Nothing was sent. ${NOTE}`);
    expect(box.run).not.toHaveBeenCalled();
    expect(box.text).not.toHaveBeenCalled();
    expect(box.help).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('in the palette, shows the note and runs on the page that handles them, or says where they work', () => {
    const detail = (target: 'task' | 'editor' | null, command = byName('pdf')) =>
      renderToStaticMarkup(
        <PaletteDetail idBase="d" command={command} context={{ kind: 'task', id: 'task-1' }} prompt="export the plan" needsTask={false} tasks={{ status: 'idle' }} taskId="" busy={false} message={null} onPrompt={vi.fn()} onTask={vi.fn()} onRun={vi.fn()} onBack={vi.fn()} documentTarget={target} />,
      );
    for (const target of ['task', 'editor'] as const) {
      const html = detail(target);
      expect(text(html)).toContain(NOTE);
      expect(html).toMatch(/<button[^>]*>.*Run \/pdf<\/button>/);
      expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>.*Run \/pdf<\/button>/);
      // No prompt field: a prompt is never sent before the agent runtime exists.
      expect(html).not.toContain('id="d-prompt"');
    }
    const nowhere = detail(null);
    expect(nowhere).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="d-run-reason"[^>]*>.*Run \/pdf<\/button>/);
    expect(nowhere).toContain('<span id="d-run-reason" class="text-sm text-surface-400">/pdf works on a task page (its Documents tab) or in the Code Editor.</span>');
    const off = detail('task', { ...byName('pdf'), available: false, unavailable_reasons: DOCUMENTS_OFF });
    expect(off).toContain('<span id="d-run-reason" class="text-sm text-surface-400">Document tools are switched off on this server.</span>');
    // /help and the other browser commands are unchanged: no Run button.
    expect(detail('task', byName('context'))).not.toContain('Run /context');
  });
});
