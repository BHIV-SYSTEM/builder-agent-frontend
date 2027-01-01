import { ApiError, apiRequest, getApiBaseUrl, getAuthToken } from './api';
import { definiteAnswer, dropTicket, ticketFor } from './niyantran';
import type {
  CommandContextKind,
  CommandContextRef,
  CommandInfo,
  CommandInvocation,
  CommandList,
  InvokeRequest,
  InvokeResponse,
  UnavailableReason,
} from '../types/commands';

/*
 * The command framework as the browser sees it (Stage 1 contract 2.16 and 2.19 E6–E10; backend
 * app/api/routes/agent_commands.py, mounted at /api/v1/agent). The server's registry and its answer
 * to an invocation are authoritative: the browser only lists, filters and asks. Lists are read
 * tolerantly, so a partial answer shows a command as unavailable instead of inventing anything.
 */

const BASE = '/agent/commands';
const enc = encodeURIComponent;
/** /start may read the linked Niyantran aim once (server side), like the other Niyantran reads. */
const INVOKE_TIMEOUT_MS = 45000;
/**
 * D-W76: /stop builds the end-of-day drafts (one model call per work-log task, each up to 120 s on
 * Claude or OpenAI), so it gets the end-of-day drafts' 5-minute window. Its Idempotency-Key makes a
 * retry after a lost answer safe.
 */
const STOP_INVOKE_TIMEOUT_MS = 300000;
/**
 * D-R42: /review, /security and /audit wait for one model call (a Claude or OpenAI review may take up
 * to 240 s), so they get 5 minutes too. Their Idempotency-Key makes a retry after a lost answer safe:
 * it is answered from the server's record.
 */
const REVIEW_INVOKE_TIMEOUT_MS = 300000;
const LIST_TIMEOUT_MS = 20000;
/** The browser's deadline for one invocation of a command (D-W76; the review commands D-R42). */
export const invokeTimeoutMs = (command: string) =>
  command === 'stop' ? STOP_INVOKE_TIMEOUT_MS : ['review', 'security', 'audit'].includes(command) ? REVIEW_INVOKE_TIMEOUT_MS : INVOKE_TIMEOUT_MS;

export const GLOBAL_CONTEXT: CommandContextRef = { kind: 'global', id: null };
const KINDS: CommandContextKind[] = ['global', 'task', 'run', 'project', 'session'];

/** The `context` query value: none for the global context, otherwise `task:<id>`, `run:<id>` and so on. */
export function contextParam(context?: CommandContextRef | null): string | null {
  if (!context || context.kind === 'global' || !context.id) return null;
  return `${context.kind}:${context.id}`;
}
/** A stable key for a context ("global" or `task:<id>` …), used for request keys and caching. */
export const contextKey = (context?: CommandContextRef | null) => contextParam(context) ?? 'global';

// ------------------------------------------------------------------ tolerant readers

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
const str = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);

/** Reasons a command is unavailable, as the server words them (`text` is shown as is). */
export function reasonsOf(value: unknown): UnavailableReason[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(record)
    .filter((item): item is Json => !!item && typeof item.text === 'string' && !!item.text.trim())
    .map((item) => ({
      code: str(item.code, 'unavailable'),
      ...(typeof item.workstream === 'string' ? { workstream: item.workstream } : {}),
      text: str(item.text).trim(),
    }));
}

function commandOf(value: unknown): CommandInfo | null {
  const item = record(value);
  const name = str(item?.name);
  if (!item || !/^[a-z][a-z0-9-]{0,31}$/.test(name)) return null;
  const button = record(item.button);
  const reasons = reasonsOf(item.unavailable_reasons);
  const handler = item.handler === 'ui' || item.handler === 'server' || item.handler === 'session' ? item.handler : 'session';
  const scope = KINDS.includes(item.scope as CommandContextKind) ? (item.scope as CommandContextKind) : 'global';
  return {
    name,
    description: str(item.description),
    argument_hint: str(item.argument_hint),
    owner_ws: str(item.owner_ws),
    scope,
    handler,
    busy: item.busy === 'queue' || item.busy === 'interrupt' ? item.busy : 'immediate',
    side_effects:
      item.side_effects === 'none' || item.side_effects === 'external_write' || item.side_effects === 'report'
        ? item.side_effects
        : 'builder_records',
    button:
      button && typeof button.label === 'string'
        ? {
            label: button.label,
            placements: Array.isArray(button.placements)
              ? button.placements.filter((p): p is string => typeof p === 'string')
              : [],
          }
        : null,
    prompt_max: typeof item.prompt_max === 'number' && item.prompt_max > 0 ? item.prompt_max : 4000,
    permission_summary: str(item.permission_summary),
    // Available only when the server says so; a missing flag is not a yes.
    available: item.available === true,
    unavailable_reasons: reasons,
    command_sha256: str(item.command_sha256),
  };
}

/** GET /agent/commands, normalised: commands without a valid name are dropped. */
export function normalizeCommandList(raw: unknown): CommandList {
  const value = record(raw) ?? {};
  const context = record(value.context);
  const kind = KINDS.includes(context?.kind as CommandContextKind) ? (context!.kind as CommandContextKind) : 'global';
  return {
    registry_sha256: str(value.registry_sha256),
    context: { kind, id: typeof context?.id === 'string' ? context.id : null },
    commands: Array.isArray(value.commands)
      ? value.commands.map(commandOf).filter((item): item is CommandInfo => item !== null)
      : [],
  };
}

// ------------------------------------------------------------------ errors

/** The server's machine-readable code (top level, or inside an object `detail`). */
export function commandErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const data = record(error.data);
  const code = data?.code ?? record(data?.detail)?.code;
  return typeof code === 'string' && code ? code : null;
}

/** The exact refusal for a `/word` that is not a command (contract 3.5). */
export const UNKNOWN_COMMAND_TEXT = 'Unknown command. Start with a space to send this as text.';
/** `ui` commands run in the browser and are never sent (E7 answers them with `ui_command`). */
export const UI_COMMAND_TEXT = 'This command runs in the browser.';

export interface CommandFailure {
  code: string | null;
  /** One line for the person, built from the server's own words where it gave them. */
  text: string;
  reasons: UnavailableReason[];
  /** The outcome is not known (no answer, or a server error without a code): a retry reuses the key. */
  uncertain: boolean;
}

/** What a failed list or invocation means, in words. */
export function commandFailure(error: unknown): CommandFailure {
  const code = commandErrorCode(error);
  const data = error instanceof ApiError ? record(error.data) : null;
  const reasons = reasonsOf(data?.reasons);
  const detail = typeof data?.detail === 'string' && data.detail.trim() ? data.detail.trim() : null;
  const reasonText = reasons.map((reason) => reason.text).join('; ');
  if (code === 'unknown_command') return { code, text: UNKNOWN_COMMAND_TEXT, reasons, uncertain: false };
  if (code === 'feature_disabled' || code === 'command_unavailable')
    return { code, text: reasonText || detail || 'This command is not available here.', reasons, uncertain: false };
  if (code === 'command_not_allowed')
    return { code, text: detail ?? 'Your account cannot use this command.', reasons, uncertain: false };
  if (!(error instanceof ApiError) || error.status === 0)
    return {
      code,
      text: `${error instanceof Error ? error.message : 'Request failed.'} Running it again reuses the same request key, so it is not recorded twice.`,
      reasons,
      uncertain: true,
    };
  if (error.status === 404 && !code)
    return {
      code: null,
      text: detail && detail !== 'Not Found'
        ? detail
        : 'This Builder server did not answer for commands here (404): the task, run or project is not visible to you, or the server has no command routes yet.',
      reasons,
      uncertain: false,
    };
  if (error.status >= 500 && !code)
    return {
      code,
      text: `${error.message} The outcome is not known; running it again reuses the same request key.`,
      reasons,
      uncertain: true,
    };
  return { code, text: detail || reasonText || error.message, reasons, uncertain: false };
}

// ------------------------------------------------------------------ list cache

/** The controls of one page (task bar, export buttons) share one list request per context. */
const LIST_TTL_MS = 30000;
const listCache = new Map<string, { at: number; promise: Promise<CommandList> }>();
let cacheOwner = { base: '', token: '' as string | null };

function cachedEntry(context: CommandContextRef | null | undefined) {
  const base = getApiBaseUrl();
  const token = getAuthToken();
  // Another API address or account: nothing cached belongs to it.
  if (cacheOwner.base !== base || cacheOwner.token !== token) {
    listCache.clear();
    cacheOwner = { base, token };
  }
  return contextKey(context);
}

/** Forgets the cached lists (for example after an account change, or a Refresh). */
export function clearCommandListCache() {
  listCache.clear();
}

// ------------------------------------------------------------------ API

export const commandsApi = {
  /** GET /agent/commands?context= (E6): every command with its availability in this context. */
  list: async (context?: CommandContextRef | null, signal?: AbortSignal) => {
    const param = contextParam(context);
    return normalizeCommandList(
      await apiRequest<unknown>(`${BASE}${param ? `?context=${enc(param)}` : ''}`, { timeoutMs: LIST_TIMEOUT_MS, signal }),
    );
  },
  /** The same list, shared for 30 s by the controls of a page; a failed read is not cached. */
  cachedList: (context?: CommandContextRef | null, { refresh = false }: { refresh?: boolean } = {}) => {
    const key = cachedEntry(context);
    const saved = listCache.get(key);
    if (saved && !refresh && Date.now() - saved.at < LIST_TTL_MS) return saved.promise;
    const promise = commandsApi.list(context);
    listCache.set(key, { at: Date.now(), promise });
    promise.catch(() => {
      if (listCache.get(key)?.promise === promise) listCache.delete(key);
    });
    return promise;
  },
  /**
   * POST /agent/commands/invoke (E7). The Idempotency-Key is reused for the same command, context
   * and prompt until the server answers definitely, so a retry after a lost answer is answered from
   * the server's record (`replayed: true`) instead of recording the command twice.
   */
  invoke: async (body: InvokeRequest, key?: string, actor = 'me'): Promise<InvokeResponse> => {
    const request: InvokeRequest = { command: body.command, context: body.context };
    if (body.prompt) request.prompt = body.prompt;
    const scope = `${actor}:command:${body.command}:${contextKey(body.context)}`;
    const ticket = key ? null : ticketFor(scope, request);
    try {
      const result = await apiRequest<InvokeResponse>(`${BASE}/invoke`, {
        method: 'POST',
        body: JSON.stringify(request),
        headers: { 'Idempotency-Key': key ?? ticket!.key },
        timeoutMs: invokeTimeoutMs(request.command),
        externalAuth: true,
      });
      if (ticket) dropTicket(scope, ticket.key);
      return result;
    } catch (error) {
      if (ticket && definiteAnswer(error)) dropTicket(scope, ticket.key);
      throw error;
    }
  },
  /** GET /agent/commands/invocations/{id} (E8): only the invoking user can read it. */
  invocation: (id: string) => apiRequest<CommandInvocation>(`${BASE}/invocations/${enc(id)}`),
  /** POST /agent/commands/invocations/{id}/cancel (E10): only queued invocations (none in Stage 1). */
  cancel: (id: string) =>
    apiRequest<CommandInvocation>(`${BASE}/invocations/${enc(id)}/cancel`, { method: 'POST' }),
};
