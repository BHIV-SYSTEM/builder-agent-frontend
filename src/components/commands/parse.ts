import { UNKNOWN_COMMAND_TEXT } from '../../services/commands';
import { documentCommandRefusal, isDocumentCommand, type DocumentCommand } from '../docs/documentCommands';
import { handleSpecInput, isSpecCommand, type SpecCommand } from '../specs/specCommands';
import type { CommandContextRef, CommandInfo, ParsedInput } from '../../types/commands';

/**
 * Commands the browser handles itself, also before the registry has loaded: /help, from Stage 2
 * part 1b the document commands /docx, /pdf, /ocr and /html (deviation D1: no agent runtime yet),
 * and from WS15 step A the spec commands /triage, /spec and /stories (they open a task's Spec tab).
 */
const BROWSER_COMMANDS: ReadonlySet<string> = new Set(['help', 'docx', 'pdf', 'ocr', 'html', 'triage', 'spec', 'stories']);

/*
 * The command grammar (Stage 1 contract 2.16.4), mirrored from the server's `parse.py`, whose answer
 * is authoritative. A command is recognised only at the very start of the RAW input (before any
 * trim): "please /review" and " /review" are text, so a leading space sends a slash literally.
 * One command per message.
 */

export const COMMAND_GRAMMAR = /^\/([a-z][a-z0-9-]{0,31})(?:\s+([\s\S]*))?$/;

/**
 * Parses the raw input. `known` (the registry's names) turns an unlisted name into `unknown`;
 * without it, any name that fits the grammar is a command and the server decides.
 */
export function parseInput(raw: string, known?: Iterable<string> | null): ParsedInput {
  if (!raw.startsWith('/')) return { kind: 'text', text: raw };
  const match = COMMAND_GRAMMAR.exec(raw);
  const token = raw.slice(1).split(/\s/, 1)[0] ?? '';
  if (!match) return { kind: 'unknown', name: token };
  const name = match[1];
  if (known && !new Set(known).has(name)) return { kind: 'unknown', name };
  const prompt = (match[2] ?? '').trim();
  return { kind: 'command', name, prompt, args: prompt ? prompt.split(/\s+/) : [] };
}

/**
 * The server's argument expansion (2.16.4), for help previews: `$ARGUMENTS` is the prompt, `$0`…`$9`
 * the positional arguments, `$<name>` a declared argument by position; a body without any
 * placeholder gets "ARGUMENTS: <prompt>" appended when the prompt is not empty.
 */
export function expand(body: string, prompt: string, argumentNames: string[] = []): string {
  const args = prompt.trim() ? prompt.trim().split(/\s+/) : [];
  let used = false;
  const out = body.replace(/\$(ARGUMENTS|[0-9]|[A-Za-z_][A-Za-z0-9_-]*)/g, (whole, token: string) => {
    if (token === 'ARGUMENTS') {
      used = true;
      return prompt;
    }
    if (/^[0-9]$/.test(token)) {
      used = true;
      return args[Number(token)] ?? '';
    }
    const index = argumentNames.indexOf(token);
    if (index < 0) return whole;
    used = true;
    return args[index] ?? '';
  });
  return used || !prompt ? out : `${out}\n\nARGUMENTS: ${prompt}`;
}

/** The usage line help shows: "/start [focus]", or the line as typed when there is a prompt. */
export function expandPreview(command: Pick<CommandInfo, 'name' | 'argument_hint'>, prompt = ''): string {
  const text = prompt.trim();
  if (text) return `/${command.name} ${text}`;
  return command.argument_hint ? `/${command.name} ${command.argument_hint}` : `/${command.name}`;
}

/** "[focus]" → "Focus (optional)", "<question>" → "Question"; "" → "Prompt (optional)". */
export function argumentLabel(hint: string): string {
  const optional = /^\s*\[.*\]\s*$/.test(hint);
  const words = hint.replace(/[[\]<>]/g, '').trim();
  const name = words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Prompt';
  return optional || !words ? `${name} (optional)` : name;
}

/** The disabled reasons of a command in one line, in the server's words. */
export const reasonsText = (command: Pick<CommandInfo, 'unavailable_reasons'>) =>
  command.unavailable_reasons.map((reason) => reason.text).join('; ');

/** What to do with a submitted message (the Workspace box and the task bar input). */
export type InputPlan =
  | { kind: 'empty' }
  | { kind: 'text'; text: string }
  /** A `ui` command the browser handles itself: /help, the document commands (Stage 2 part 1b) and the spec commands (WS15). */
  | { kind: 'ui'; name: string; prompt: string }
  | { kind: 'invoke'; name: string; prompt: string }
  /** Refused here, never sent anywhere. */
  | { kind: 'refuse'; text: string };

/** The registry fields planInput reads; availability and reasons are optional (older callers). */
export type PlannedCommand = Pick<CommandInfo, 'name' | 'handler'> & Partial<Pick<CommandInfo, 'available' | 'unavailable_reasons'>>;

/**
 * Why a `ui` command the browser does not handle (or one that is unavailable) cannot run from a
 * message box, in the server's words where it gave them ("/skills: needs WS5.", "/pdf: Document
 * tools are switched off on this server.").
 */
export function uiCommandRefusal(command: PlannedCommand): string {
  const reasons = command.unavailable_reasons?.length ? reasonsText({ unavailable_reasons: command.unavailable_reasons }) : '';
  return reasons
    ? `/${command.name}: ${reasons.replace(/\.+$/, '')}. Nothing was sent.`
    : `/${command.name} runs in the browser, but not from this box yet. Nothing was sent.`;
}

/**
 * Decides what a raw message does. Unknown commands are refused locally and never sent (not to the
 * model, not to the command API). Known commands are sent to the command API, whose answer decides.
 * /help and the available document commands (/docx, /pdf, /ocr, /html) and spec commands (/triage,
 * /spec, /stories) are handled in the browser; any other `ui` command (/skills, /mcp, /context), or
 * a document or spec command the server lists as unavailable, is refused here with its own reason. `commands` is the registry as listed (null when
 * it has not loaded: then the grammar alone decides and the server refuses unknown names).
 */
export function planInput(raw: string, commands: PlannedCommand[] | null): InputPlan {
  if (!raw.trim()) return { kind: 'empty' };
  const parsed = parseInput(raw, commands ? commands.map((command) => command.name) : null);
  if (parsed.kind === 'text') return { kind: 'text', text: parsed.text };
  if (parsed.kind === 'unknown') return { kind: 'refuse', text: UNKNOWN_COMMAND_TEXT };
  const listed = commands?.find((command) => command.name === parsed.name);
  const handler = listed?.handler ?? (BROWSER_COMMANDS.has(parsed.name) ? 'ui' : 'server');
  if (handler !== 'ui') return { kind: 'invoke', name: parsed.name, prompt: parsed.prompt };
  if (parsed.name === 'help') return { kind: 'ui', name: parsed.name, prompt: parsed.prompt };
  if (isDocumentCommand(parsed.name) && listed?.available !== false) return { kind: 'ui', name: parsed.name, prompt: parsed.prompt };
  if (isSpecCommand(parsed.name) && listed?.available !== false) return { kind: 'ui', name: parsed.name, prompt: parsed.prompt };
  return { kind: 'refuse', text: uiCommandRefusal(listed ?? { name: parsed.name, handler }) };
}

export interface InputHandlers {
  /** Sends a known command to the command API; resolves whether the input may be cleared. */
  run: (name: string, prompt: string) => Promise<boolean>;
  /** Shows a refusal next to the box; nothing is sent anywhere. */
  refuse: (text: string) => void;
  /** Opens the palette's help view (/help is handled in the browser). */
  help: (query: string) => void;
  /**
   * A document command (/docx, /pdf, /ocr, /html) on a page that handles it (the task command bar):
   * resolves whether the input may be cleared. Without it the command is refused here with its
   * plain reason, and nothing is sent anywhere.
   */
  document?: (name: DocumentCommand, prompt: string) => boolean | Promise<boolean>;
  /**
   * A spec command (/triage, /spec, /stories): resolves whether the input may be cleared. Without it
   * the open task page shows its Spec tab (a prompt note or "Open a task first." goes to `refuse`).
   * Nothing is sent anywhere either way.
   */
  spec?: (name: SpecCommand, prompt: string) => boolean | Promise<boolean>;
  /** Plain text; without it plain text is refused with `textRefusal`. */
  text?: (text: string) => void | Promise<void>;
  textRefusal?: string;
}

/**
 * Acts on a submitted message with the plan above: unknown commands are refused locally (never sent
 * to the model or the command API), /help opens the palette, a document command goes to `document`
 * (or is refused where no page handles it), other commands go to `run`. Resolves whether the input
 * may be cleared. Shared by the Builder Workspace box and the task command bar.
 */
export async function submitInput(
  raw: string,
  commands: PlannedCommand[] | null,
  handlers: InputHandlers,
): Promise<boolean> {
  const plan = planInput(raw, commands);
  switch (plan.kind) {
    case 'empty':
      return false;
    case 'refuse':
      handlers.refuse(plan.text);
      return false;
    case 'ui':
      if (plan.name === 'help') {
        handlers.help(plan.prompt);
        return true;
      }
      if (isDocumentCommand(plan.name) && handlers.document) return handlers.document(plan.name, plan.prompt);
      if (isSpecCommand(plan.name)) {
        if (handlers.spec) return handlers.spec(plan.name, plan.prompt);
        return handleSpecInput(plan.name, plan.prompt, (message) => {
          if (message) handlers.refuse(message.text);
        });
      }
      handlers.refuse(documentCommandRefusal(plan.name, plan.prompt));
      return false;
    case 'invoke':
      return handlers.run(plan.name, plan.prompt);
    case 'text':
      if (handlers.text) {
        await handlers.text(plan.text);
        return true;
      }
      handlers.refuse(handlers.textRefusal ?? UNKNOWN_COMMAND_TEXT);
      return false;
  }
}

/** While a slash name is being typed (no space yet), the text after the slash; otherwise null. */
export function typedCommandName(raw: string): string | null {
  const match = /^\/([^\s]*)$/.exec(raw);
  return match ? match[1] : null;
}

/**
 * Commands matching a filter (a leading slash is ignored): names that start with it first, then
 * names that contain it, then descriptions that do. The server's order is kept within each group.
 */
export function filterCommands<T extends Pick<CommandInfo, 'name' | 'description'>>(commands: T[], query: string): T[] {
  const text = query.trim().replace(/^\//, '').toLowerCase();
  if (!text) return commands;
  const starts = commands.filter((command) => command.name.startsWith(text));
  const contains = commands.filter((command) => !command.name.startsWith(text) && command.name.includes(text));
  const described = commands.filter(
    (command) => !command.name.includes(text) && command.description.toLowerCase().includes(text),
  );
  return [...starts, ...contains, ...described];
}

/** Routes whose commands act on the active project (the Builder Workspace and its tools). */
const PROJECT_ROUTES = ['/workspace', '/editor', '/preview', '/sandbox', '/testing', '/history'];

/**
 * The command context of a page: a task page is `task:<id>`, the Coding page with `?run=` or
 * `?task=` is that run or task, the project tools use the active project, anything else is global.
 */
export function contextFromLocation(pathname: string, search = '', activeProjectId: string | null = null): CommandContextRef {
  const task = /^\/tasks\/([^/]+)$/.exec(pathname);
  if (task && task[1] !== 'new') return { kind: 'task', id: decodeURIComponent(task[1]) };
  if (pathname === '/coding') {
    const query = new URLSearchParams(search);
    const run = query.get('run');
    if (run) return { kind: 'run', id: run };
    const linked = query.get('task');
    if (linked) return { kind: 'task', id: linked };
  }
  if (PROJECT_ROUTES.includes(pathname) && activeProjectId) return { kind: 'project', id: activeProjectId };
  return { kind: 'global', id: null };
}

// ------------------------------------------------------------------ recent commands

/** Per-viewer convenience only (this browser); never needed for anything to work. */
export const RECENT_COMMANDS_KEY = 'bhiv_recent_commands';
const RECENT_MAX = 5;
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const local = (): Store | null => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

export function readRecentCommands(store: Store | null = local()): string[] {
  try {
    const value = JSON.parse(store?.getItem(RECENT_COMMANDS_KEY) || '[]');
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(item)).slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}

export function rememberCommand(name: string, store: Store | null = local()): string[] {
  const next = [name, ...readRecentCommands(store).filter((item) => item !== name)].slice(0, RECENT_MAX);
  try {
    store?.setItem(RECENT_COMMANDS_KEY, JSON.stringify(next));
  } catch {
    /* storage can be unavailable; the list is only a convenience */
  }
  return next;
}

/** Recent commands first (most recent first), then the rest in the server's order. */
export function withRecentFirst<T extends Pick<CommandInfo, 'name'>>(commands: T[], recent: string[]): T[] {
  const byName = new Map(commands.map((command) => [command.name, command]));
  const first = recent.map((name) => byName.get(name)).filter((item): item is T => !!item);
  return [...first, ...commands.filter((command) => !recent.includes(command.name))];
}
