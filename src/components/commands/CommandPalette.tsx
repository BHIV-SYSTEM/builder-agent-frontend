import { useEffect, useId, useMemo, useReducer, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Play } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../common/Button';
import { CLOSED_COMBO, comboKey, comboReducer } from '../common/AccountSelect';
import { FIELD_CLASS, FIELD_HINT_CLASS, FIELD_LABEL_CLASS } from '../common/fieldStyles';
import { Modal } from '../common/Modal';
import { dailyApi } from '../../services/daily';
import { tasksApi } from '../../services/tasks';
import { AimPreviewDialog } from '../daily/AimPreviewDialog';
import {
  DOCUMENT_PROMPT_NOTE,
  documentCommandPlace,
  isDocumentCommand,
  runDocumentCommand,
  useDocumentTarget,
  type DocumentTargetKind,
} from '../docs/documentCommands';
import { isSpecCommand, runSpecCommand, SPEC_COMMAND_NOTE, SPEC_COMMAND_REFUSAL, useSpecTarget } from '../specs/specCommands';
import { COMMANDS_BUTTON_ID, isPaletteShortcut, onOpenCommandPalette } from './paletteEvents';
import {
  argumentLabel,
  contextFromLocation,
  expandPreview,
  filterCommands,
  readRecentCommands,
  reasonsText,
  rememberCommand,
  withRecentFirst,
} from './parse';
import { useCommandList, type CommandListState } from './useCommandList';
import { ATTENDANCE_NOTE, useCommandRunner, type RunMessage } from './useCommandRunner';
import type { CommandContextRef, CommandInfo } from '../../types/commands';
import type { BuilderTask } from '../../types/tasks';

export const PALETTE_ID = 'command-palette';
export const PALETTE_TITLE = 'Commands';
export const SEARCH_LABEL = 'Search commands';
export const NO_MATCH = 'No command matches.';

/** What the help view says before the list (the /help command, handled in the browser). */
export const HELP_TEXT =
  'Type a command at the very start of a message, for example /start focus on parsing. A leading space sends the text as it is. Every command takes an optional prompt. Commands whose workstream has not shipped are listed with the reason and cannot run yet.';

const CONTEXT_TEXT: Record<CommandContextRef['kind'], string> = {
  global: 'Everywhere',
  task: 'This task',
  run: 'This coding run',
  project: 'The active project',
  session: 'This agent session',
};

/** Where the palette is opened, in words. */
export const contextText = (context: CommandContextRef) => CONTEXT_TEXT[context.kind];

/**
 * The palette's matches for its search text: the whole text first (so a description search with
 * several words works); when that matches nothing and the text has words after the first one
 * ("/start focus on parsing", as the help says), the first word names the command and the rest is
 * its prompt (choose() carries it over).
 */
export function paletteMatches<T extends Pick<CommandInfo, 'name' | 'description'>>(commands: T[], query: string): T[] {
  const all = filterCommands(commands, query);
  if (all.length) return all;
  const [name, ...rest] = query.trim().replace(/^\//, '').split(/\s+/);
  return name && rest.length ? filterCommands(commands, name) : all;
}

/** Where focus goes when the palette closes and the element that opened it cannot take it back. */
export const paletteFocusFallback = (): (HTMLElement | null)[] =>
  typeof document === 'undefined' ? [] : [document.getElementById(COMMANDS_BUTTON_ID)];

/** The highlighted option, or the one the typed text names exactly, or the first match. */
export function chosenIndex(options: Pick<CommandInfo, 'name'>[], active: number, query: string): number {
  if (active >= 0 && active < options.length) return active;
  const typed = query.trim().replace(/^\//, '').split(/\s/, 1)[0];
  const exact = options.findIndex((option) => option.name === typed);
  return exact >= 0 ? exact : options.length ? 0 : -1;
}

/** The active-project id the Builder Workspace keeps for this tab (read when the palette opens). */
function activeProjectId(): string | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem('bhiv_active_project_id') : null;
  } catch {
    return null;
  }
}

type TasksState = { status: 'idle' | 'loading' } | { status: 'ready'; tasks: BuilderTask[] } | { status: 'error'; message: string };

/** Tasks the viewer may start: active ones they created or are assigned to. */
export function startableTasks(tasks: BuilderTask[], userId: string | undefined): BuilderTask[] {
  return tasks.filter((task) => !task.archived && !!userId && (task.creator_id === userId || task.assignee_id === userId));
}

type Navigate = (to: string, options?: { state?: unknown }) => void;

/**
 * The navigate the palette's runner is given (D-R116 item 1, review F1-1): a command whose answer opens
 * a route (/review, /security and /audit open the run's Checks tab, /stop opens Today) closes the
 * palette first, then opens the route with the same arguments, so the page behind it is usable again
 * and a second press cannot start a second check. A refusal, or an answer without a route, never
 * navigates, so the palette stays open with its message.
 */
export function closingNavigate(close: () => void, navigate: Navigate): Navigate {
  return (to, options) => {
    close();
    navigate(to, options);
  };
}

// ------------------------------------------------------------------ views (no hooks of their own)

export interface PaletteListProps {
  idBase: string;
  state: CommandListState;
  options: CommandInfo[];
  recent: string[];
  query: string;
  active: number;
  onQuery: (query: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onChoose: (index: number) => void;
  onHighlight: (index: number) => void;
}

/** The search field and the list of commands; unavailable ones are listed with their reason. */
export function PaletteList({ idBase, state, options, recent, query, active, onQuery, onKeyDown, onChoose, onHighlight }: PaletteListProps) {
  const listId = `${idBase}-listbox`;
  const labelId = `${idBase}-search-label`;
  const empty = state.status === 'ready' && !options.length;
  return (
    <div className="space-y-2">
      <label id={labelId} htmlFor={`${idBase}-search`} className={FIELD_LABEL_CLASS}>
        {SEARCH_LABEL}
      </label>
      <input
        id={`${idBase}-search`}
        data-autofocus=""
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        aria-expanded={options.length > 0}
        aria-controls={listId}
        aria-activedescendant={active >= 0 && active < options.length ? `${listId}-option-${active}` : undefined}
        placeholder="/start, review, help…"
        className={`${FIELD_CLASS} py-2.5`}
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {state.status === 'loading' && (
        <p role="status" className={FIELD_HINT_CLASS}>
          Loading commands…
        </p>
      )}
      {state.status === 'error' && (
        <p role="alert" className="text-sm text-rose-300">
          {state.message}
        </p>
      )}
      <ul
        id={listId}
        role="listbox"
        aria-labelledby={labelId}
        className="max-h-[min(24rem,55vh)] divide-y divide-surface-800 overflow-y-auto rounded-md border border-surface-800"
      >
        {options.map((command, index) => (
          <li
            key={command.name}
            id={`${listId}-option-${index}`}
            role="option"
            aria-selected={index === active}
            aria-disabled={command.available ? undefined : true}
            data-command={command.name}
            onMouseMove={() => {
              if (index !== active) onHighlight(index);
            }}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onChoose(index)}
            className={`cursor-pointer px-3 py-2.5 text-sm ${index === active ? 'bg-surface-800' : ''}`}
          >
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className={`font-semibold ${command.available ? 'text-white' : 'text-surface-300'}`}>{expandPreview(command)}</span>
              {recent.includes(command.name) && <span className="text-surface-400">used recently</span>}
            </span>
            <span className="block text-surface-300">{command.description}</span>
            {!command.available && (
              <span className="block text-surface-400">Unavailable: {reasonsText(command) || 'not available here'}</span>
            )}
          </li>
        ))}
      </ul>
      {empty && (
        <p role="status" className={FIELD_HINT_CLASS}>
          {NO_MATCH}
        </p>
      )}
    </div>
  );
}

export interface PaletteDetailProps {
  idBase: string;
  command: CommandInfo;
  context: CommandContextRef;
  prompt: string;
  /** /start outside a task: the task picker's state and choice. */
  needsTask: boolean;
  tasks: TasksState;
  taskId: string;
  busy: boolean;
  message: RunMessage | null;
  onPrompt: (prompt: string) => void;
  onTask: (taskId: string) => void;
  onRun: () => void;
  onBack: () => void;
  /**
   * The page that handles the document commands now (a task page or the Code Editor), or null:
   * they are browser commands and cannot run where no page handles them.
   */
  documentTarget?: DocumentTargetKind | null;
  /** Whether a task page handles the spec commands (/triage, /spec, /stories) now. */
  specTarget?: boolean;
}

/** One command: what it does, what it may change, why it is unavailable, its prompt and Run. */
export function PaletteDetail({ idBase, command, context, prompt, needsTask, tasks, taskId, busy, message, onPrompt, onTask, onRun, onBack, documentTarget = null, specTarget = false }: PaletteDetailProps) {
  const reasons = reasonsText(command);
  // The document commands run in the browser, on the page that handles them; a prompt is never sent (D1).
  const documentCommand = command.handler === 'ui' && isDocumentCommand(command.name);
  // So do the spec commands (WS15 A-16): only an open task page handles them.
  const specCommand = command.handler === 'ui' && isSpecCommand(command.name);
  const runnable = command.available && (documentCommand ? !!documentTarget : specCommand ? specTarget : command.handler !== 'ui' && (!needsTask || !!taskId));
  const tooLong = !documentCommand && !specCommand && prompt.trim().length > command.prompt_max;
  const reasonId = `${idBase}-run-reason`;
  const blocked = !command.available
    ? reasons || 'Not available here.'
    : documentCommand && !documentTarget
      ? documentCommandPlace(command.name)
      : specCommand && !specTarget
        ? SPEC_COMMAND_REFUSAL
        : needsTask && !taskId
          ? 'Choose the task to start.'
          : tooLong
            ? `The prompt can have at most ${command.prompt_max} characters.`
            : '';
  const daily = command.name === 'start' || command.name === 'stop';
  return (
    <div className="space-y-4" data-testid="palette-detail">
      <div className="space-y-1">
        <h3 tabIndex={-1} id={`${idBase}-detail-title`} className="text-base font-semibold text-white">
          {expandPreview(command)}
        </h3>
        <p className="text-sm text-surface-200">{command.description}</p>
        {command.permission_summary && <p className="text-sm text-surface-300">{command.permission_summary}</p>}
        <p className="text-sm text-surface-400">Runs for: {contextText(context)}.</p>
        {daily && <p className="text-sm font-medium text-surface-200">{ATTENDANCE_NOTE}</p>}
        {documentCommand && <p className="text-sm font-medium text-surface-200">{DOCUMENT_PROMPT_NOTE}</p>}
        {specCommand && <p className="text-sm font-medium text-surface-200">{SPEC_COMMAND_NOTE}</p>}
      </div>
      {needsTask && (
        <div className="space-y-1.5">
          <label htmlFor={`${idBase}-task`} className={FIELD_LABEL_CLASS}>
            Task to start
          </label>
          {tasks.status === 'loading' && <p className={FIELD_HINT_CLASS}>Loading your tasks…</p>}
          {tasks.status === 'error' && (
            <p role="alert" className="text-sm text-rose-300">
              Your tasks could not load: {tasks.message}
            </p>
          )}
          {tasks.status === 'ready' && (
            <select id={`${idBase}-task`} className={`${FIELD_CLASS} py-2`} value={taskId} disabled={busy} onChange={(event) => onTask(event.target.value)}>
              <option value="">{tasks.tasks.length ? 'Choose a task' : 'No active task you can start'}</option>
              {tasks.tasks.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.title}
                </option>
              ))}
            </select>
          )}
          <p className={FIELD_HINT_CLASS}>/start needs a task: the AIM line is written per task. Tasks you created or are assigned to.</p>
        </div>
      )}
      {command.handler !== 'ui' && (
        <div className="space-y-1.5">
          <label htmlFor={`${idBase}-prompt`} className={FIELD_LABEL_CLASS}>
            {argumentLabel(command.argument_hint)}
          </label>
          <input
            id={`${idBase}-prompt`}
            type="text"
            autoComplete="off"
            className={`${FIELD_CLASS} py-2`}
            value={prompt}
            maxLength={command.prompt_max + 200}
            disabled={busy || !command.available}
            aria-invalid={tooLong || undefined}
            onChange={(event) => onPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && runnable && !tooLong && !busy) {
                event.preventDefault();
                onRun();
              }
            }}
          />
          <p className={FIELD_HINT_CLASS}>
            At most {command.prompt_max} characters. No passwords, keys or email addresses: the server refuses them.
          </p>
        </div>
      )}
      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={`text-sm ${message.kind === 'error' ? 'text-rose-300' : 'text-surface-100'}`}>
          {message.text}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {(command.handler !== 'ui' || documentCommand || specCommand) && (
          <Button
            loading={busy}
            disabled={!runnable || tooLong}
            aria-describedby={blocked ? reasonId : undefined}
            icon={<Play aria-hidden="true" className="h-4 w-4" />}
            onClick={onRun}
          >
            Run /{command.name}
          </Button>
        )}
        <Button variant="outline" disabled={busy} icon={<ArrowLeft aria-hidden="true" className="h-4 w-4" />} onClick={onBack}>
          Back to the list
        </Button>
        {blocked && (
          <span id={reasonId} className="text-sm text-surface-400">
            {blocked}
          </span>
        )}
      </div>
    </div>
  );
}

/** The /help view: how commands work, then every command with its prompt, effect and status. */
export function PaletteHelp({ commands, focus }: { commands: CommandInfo[]; focus: string }) {
  const shown = focus ? filterCommands(commands, focus) : commands;
  return (
    <div className="space-y-3" data-testid="palette-help">
      <p className="text-sm text-surface-200">{HELP_TEXT}</p>
      <dl className="max-h-[min(24rem,55vh)] divide-y divide-surface-800 overflow-y-auto rounded-md border border-surface-800">
        {shown.map((command) => (
          <div key={command.name} className="space-y-0.5 px-3 py-2.5 text-sm">
            <dt className="font-semibold text-white">{expandPreview(command)}</dt>
            <dd className="text-surface-200">{command.description}</dd>
            {command.permission_summary && <dd className="text-surface-300">{command.permission_summary}</dd>}
            <dd className={command.available ? 'text-surface-300' : 'text-surface-400'}>
              {command.available ? 'Available here.' : `Unavailable: ${reasonsText(command) || 'not available here'}`}
            </dd>
          </div>
        ))}
        {!shown.length && <p className="px-3 py-2.5 text-sm text-surface-300">{NO_MATCH}</p>}
      </dl>
    </div>
  );
}

// ------------------------------------------------------------------ the dialog

export interface PaletteRequest {
  query: string;
  help: boolean;
}

export function PaletteDialog({
  request,
  context,
  userId,
  busy,
  message,
  onRun,
  onClose,
}: {
  request: PaletteRequest;
  context: CommandContextRef;
  userId: string | undefined;
  busy: boolean;
  message: RunMessage | null;
  onRun: (name: string, prompt: string, context: CommandContextRef) => void;
  onClose: () => void;
}) {
  const idBase = `palette-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const state = useCommandList(context);
  const documentTarget = useDocumentTarget();
  const specTarget = useSpecTarget();
  const [recent] = useState(readRecentCommands);
  const [query, setQuery] = useState(request.help ? '' : request.query);
  const [combo, dispatch] = useReducer(comboReducer, { ...CLOSED_COMBO, open: true });
  const [selected, setSelected] = useState<string | null>(request.help ? 'help' : null);
  const [helpFocus] = useState(request.help ? request.query.replace(/^\//, '').trim() : '');
  const [prompt, setPrompt] = useState('');
  const [tasks, setTasks] = useState<TasksState>({ status: 'idle' });
  const [taskId, setTaskId] = useState('');
  const commands = state.status === 'ready' ? state.list.commands : [];
  const options = useMemo(() => paletteMatches(withRecentFirst(commands, recent), query), [commands, recent, query]);
  const active = combo.active < options.length ? combo.active : -1;
  const command = selected ? (commands.find((item) => item.name === selected) ?? null) : null;
  const needsTask = command?.name === 'start' && context.kind !== 'task';

  useEffect(() => {
    if (!needsTask || tasks.status !== 'idle') return;
    let live = true;
    setTasks({ status: 'loading' });
    tasksApi.list(false, 0).then(
      (list) => {
        if (live) setTasks({ status: 'ready', tasks: startableTasks(list, userId) });
      },
      (error: unknown) => {
        if (live) setTasks({ status: 'error', message: error instanceof Error ? error.message : 'Request failed.' });
      },
    );
    return () => {
      live = false;
    };
  }, [needsTask, tasks.status, userId]);
  // The detail heading takes focus when a command is chosen, so its name is announced; "Back to the
  // list" removes the focused button, so the search field takes focus again (never the page itself).
  const shownDetail = useRef(selected !== null);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (selected) {
      shownDetail.current = true;
      document.getElementById(`${idBase}-detail-title`)?.focus();
    } else if (shownDetail.current) {
      shownDetail.current = false;
      document.getElementById(`${idBase}-search`)?.focus();
    }
  }, [selected, idBase]);

  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    setSelected(option.name);
    // Text typed after the name ("/start focus on parsing") becomes the prompt.
    const typed = query.trim().replace(/^\//, '');
    setPrompt(typed.startsWith(`${option.name} `) ? typed.slice(option.name.length + 1).trim() : '');
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      const index = chosenIndex(options, active, query);
      if (index >= 0) choose(index);
      return;
    }
    // Escape closes the palette (the dialog handles it); Down/Up move through the list.
    if (event.key === 'Escape' || event.key === 'Tab') return;
    const result = comboKey({ ...combo, active }, event.key, options.map(() => ({ reason: null })), event.altKey);
    if (result.prevent) event.preventDefault();
    if (result.action && result.action.type !== 'close') dispatch(result.action);
  };

  return (
    <Modal
      id={PALETTE_ID}
      title={PALETTE_TITLE}
      description={`Ctrl+K or Cmd+K opens this list (the Commands button too). For: ${contextText(context).toLowerCase()}. Commands that cannot run yet say why.`}
      busy={busy}
      onClose={onClose}
      returnFocus={paletteFocusFallback}
    >
      {command?.name === 'help' ? (
        <div className="space-y-3">
          <PaletteHelp commands={commands} focus={helpFocus} />
          <Button variant="outline" icon={<ArrowLeft aria-hidden="true" className="h-4 w-4" />} onClick={() => setSelected(null)}>
            Back to the list
          </Button>
        </div>
      ) : command ? (
        <PaletteDetail
          idBase={idBase}
          command={command}
          context={context}
          prompt={prompt}
          needsTask={needsTask}
          tasks={tasks}
          taskId={taskId}
          busy={busy}
          message={message}
          onPrompt={setPrompt}
          onTask={setTaskId}
          onRun={() => onRun(command.name, prompt, needsTask ? { kind: 'task', id: taskId } : context)}
          onBack={() => setSelected(null)}
          documentTarget={documentTarget}
          specTarget={specTarget}
        />
      ) : (
        <PaletteList
          idBase={idBase}
          state={state}
          options={options}
          recent={recent}
          query={query}
          active={active}
          onQuery={(value) => {
            setQuery(value);
            dispatch({ type: 'type', query: value });
          }}
          onKeyDown={onKeyDown}
          onChoose={choose}
          onHighlight={(index) => dispatch({ type: 'activate', index })}
        />
      )}
    </Modal>
  );
}

/**
 * The command palette, mounted once in AppShell and closed by default (it renders nothing then).
 * Opened by Ctrl+K or Cmd+K while focus is in the page (the browser may claim the chord in its own
 * address bar; the TopNav "Commands" button always works) and by /help. The context comes from the
 * route: a task page, a coding run, or the active project on the project tools.
 */
export function CommandPalette() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [request, setRequest] = useState<PaletteRequest | null>(null);
  const [session, setSession] = useState(0);
  const runner = useCommandRunner({ actorId: user?.id ?? 'me', navigate: closingNavigate(() => setRequest(null), navigate) });
  const openRef = useRef(false);
  openRef.current = request !== null;

  useEffect(
    () =>
      onOpenCommandPalette((detail) => {
        runner.setMessage(null);
        setSession((value) => value + 1);
        setRequest({ query: detail.query ?? '', help: !!detail.help });
      }),
    // Subscribed once: the setters used are stable.
    [],
  );
  useEffect(() => {
    if (!user) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!isPaletteShortcut(event)) return;
      if (openRef.current) {
        event.preventDefault();
        (document.querySelector(`#${PALETTE_ID} input[role="combobox"]`) as HTMLInputElement | null)?.focus();
        return;
      }
      // Another dialog is open: the shortcut does not stack the palette on top of it.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      runner.setMessage(null);
      setSession((value) => value + 1);
      setRequest({ query: '', help: false });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [user]);

  if (!user) return null;
  const context = contextFromLocation(location.pathname, location.search, request ? activeProjectId() : null);
  return (
    <>
      {request && (
        <PaletteDialog
          key={session}
          request={request}
          context={context}
          userId={user.id}
          busy={runner.busy !== null}
          message={runner.message}
          onRun={(name, prompt, target) => {
            if (isDocumentCommand(name)) {
              // A browser command (D1): the palette closes first (its focus returns), then the page
              // that handles it acts, so focus can move to that page's document tools. Nothing is sent.
              flushSync(() => setRequest(null));
              rememberCommand(name);
              runDocumentCommand(name);
              return;
            }
            if (isSpecCommand(name)) {
              // So is a spec command (WS15 A-16): the palette closes, then the task page opens its
              // Spec tab and focuses its heading. Nothing is sent.
              flushSync(() => setRequest(null));
              rememberCommand(name);
              runSpecCommand(name);
              return;
            }
            void runner.run(name, prompt, target).then((ok) => {
              // A started day continues in the AIM preview. An answer with a route (/stop, /review,
              // /security, /audit) closed the palette already (closingNavigate); any other answer
              // keeps it open with its message.
              if (ok && name === 'start') setRequest(null);
            });
          }}
          onClose={() => setRequest(null)}
        />
      )}
      {runner.aim && (
        <AimPreviewDialog
          preview={runner.aim.preview}
          intro={runner.aim.intro}
          actorId={user.id}
          onClose={runner.closeAim}
          onPosted={() => undefined}
          returnFocus={() => [document.getElementById(COMMANDS_BUTTON_ID)]}
          onRepreview={() => dailyApi.aimPreview({ task_ids: runner.aim?.preview.lines.map((line) => line.task_id) ?? null })}
        />
      )}
    </>
  );
}
