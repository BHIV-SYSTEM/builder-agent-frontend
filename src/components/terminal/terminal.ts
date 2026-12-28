import { ApiError } from '../../services/api';
import { answerDefinite } from '../../services/artifacts';
import { isFinalCommand, pollCommand } from '../../services/terminal';
import { pollDelay } from '../docs/jobs';
import type {
  TerminalChunk,
  TerminalCommandStatus,
  TerminalCommandView,
  TerminalEligibility,
  TerminalLimits,
  TerminalOrigin,
  TerminalPolicy,
  TerminalPoll,
  TerminalRunView,
  TerminalSessionStatus,
  TerminalSessionView,
  TerminalSource,
} from '../../types/terminal';
import type { CodingRun } from '../../types/coding';

/*
 * The Terminal tab's wording and rules (WS14 terminal v1; architecture A-13 and A-17). Pure: no
 * React, no state. The texts are exact and asserted by tests: do not reword them. Nothing here
 * ever uses the pass colour: a sandbox terminal result is never official evidence, so exit badges
 * stay neutral and stopped commands use the error tone only.
 */

// ------------------------------------------------------------------ labels

export const TAB_LABEL = 'Terminal';
/** The Coding page's tests tab, renamed from "Tests & terminal" next to the real terminal (D-T14). */
export const TESTS_TAB_LABEL = 'Tests';
export const HEADING = 'Sandbox terminal';
export const START_LABEL = 'Start sandbox session';
export const RUN_LABEL = 'Run command';
export const CLOSE_LABEL = 'Close session';
/** Beside a refused start (REQ-32, D-T38): reads the server's view again, then Start can be used again. */
export const CHECK_AGAIN_LABEL = 'Check again';
export const INPUT_LABEL = 'Command';
export const SOURCE_LEGEND = 'Files';
export const TOOLCHAIN_LABEL = 'Toolchain';
/**
 * Shown once in every state of the tab (REQ-27, REQ-29), with the em dash. It never says "not on
 * your computer": with a local Docker Desktop the container runs on this computer, inside
 * Docker's VM (D-T51).
 */
export const FIXED_LABEL =
  'Runs in an isolated container with no network, on a copy of the files — not in your folders, not in the repository. Results here are not official evidence.';

export const SOURCE_LABELS: Record<TerminalSource, string> = {
  candidate: 'Approved changes',
  snapshot: 'Pinned commit',
};
export const SOURCE_HINTS: Record<TerminalSource, string> = {
  candidate: "The run's approved plan applied to the pinned files.",
  snapshot: "The operator-approved files at the run's pinned commit, without the model's changes.",
};
/** An unavailable source whose reason the server did not send. */
export const UNKNOWN_SOURCE_TEXT = 'The server did not report whether these files can be used.';
export const SOURCES: readonly TerminalSource[] = ['candidate', 'snapshot'];

/*
 * A stacked story run (WS15 step B, A-20, A-26 CR-28 b): its pinned files are the pinned commit plus
 * Builder's own copy of the accepted changes of the stories it depends on (`details.snapshot.stack`),
 * so the tab names that base honestly. SOURCE_LABELS and SOURCE_HINTS stay as they are.
 */
export const STACKED_SOURCE_LABEL = 'Pinned commit plus stacked stories';
export const STACKED_SOURCE_HINT =
  "The run's base: the pinned commit plus the accepted changes of the stories it depends on, without this run's changes.";
export const STACKED_CANDIDATE_HINT =
  "The run's approved plan applied to the pinned commit plus the accepted changes of the stories it depends on.";
/**
 * The server's two pinned-commit reasons (backend app/terminal/files.py, `plan_not_approved` and
 * `snapshot_needs_approval`, never edited), as a stacked run reads them. Exact matches only: any
 * other reason is shown as the server sent it.
 */
export const STACKED_REASONS: Record<string, string> = {
  "The run's plan is not approved, so its changes cannot run in the sandbox. Use the pinned commit instead.":
    "The run's plan is not approved, so its changes cannot run in the sandbox. Use the pinned commit plus stacked stories instead.",
  'This server opens the pinned commit only after the plan is approved.':
    'This server opens the pinned commit plus stacked stories only after the plan is approved.',
};

/** A run is stacked when `details.snapshot.stack.runs` is a non-empty list (read defensively: callers may pass a partial run). */
function stackedRun(run: Pick<CodingRun, 'details'> | null | undefined): boolean {
  const runs = run?.details?.snapshot?.stack?.runs;
  return Array.isArray(runs) && runs.length > 0;
}

/** A source's name: the stacked base for a stacked run's pinned files, else SOURCE_LABELS. */
export function sourceLabel(source: TerminalSource, run?: Pick<CodingRun, 'details'> | null): string {
  return source === 'snapshot' && stackedRun(run) ? STACKED_SOURCE_LABEL : SOURCE_LABELS[source];
}

/** Where a session ran: by its runner origin once it started, else not started (D-T54). */
export const ORIGIN_TEXTS: Record<Exclude<TerminalOrigin, null> | 'not_started' | 'not_reported', string> = {
  actual_container_execution: 'Ran in: sandbox container (no network)',
  offline_test_double: 'Ran in: offline test double (no container ran)',
  not_started: 'Ran in: not started',
  not_reported: 'Ran in: not reported',
};

/**
 * The "Ran in" fact (FE-T3, XC-2; D-T54). The server records `runner_origin` when it creates the
 * session row, before any container exists, and a failed start keeps it, so the origin counts only
 * once `started_at` is set (only a started sandbox sets it). An unknown or missing origin of a
 * started session is "not reported", never "not started".
 */
export function originText(session: Pick<TerminalSessionView, 'runner_origin' | 'started_at'>): string {
  if (!session.started_at) return ORIGIN_TEXTS.not_started;
  return session.runner_origin ? ORIGIN_TEXTS[session.runner_origin] : ORIGIN_TEXTS.not_reported;
}

export const LOADING_TEXT = 'Loading the sandbox terminal…';
export const STARTING_TEXT = 'Starting the sandbox…';
export const CLOSING_TEXT = 'Closing the sandbox…';
export const ENDED_TEXT = 'The session ended.';
/** Warning tone: a named person (the operator) may need to act. */
export const CLEANUP_PENDING_TEXT =
  'The sandbox container could not be confirmed removed yet. Builder keeps trying; the operator may need to check Docker.';
export const READ_ONLY_TEXT = "Read-only: you are this run's reviewer. Only the run's owner can run commands.";
export const FACT_LABELS = { source: 'Source', image: 'Image', files: 'Files', status: 'Status', limits: 'Limits' } as const;
export const DIGEST_LABELS = { stdout: 'stdout sha256', stderr: 'stderr sha256' } as const;
export const NOT_REPORTED = 'not reported';
/** The visually hidden caption that names a command's output figure (FE-T7, D-T58). */
export const outputCaption = (number: number) => `Sandbox terminal output of command ${number}`;

/** The server's own rule for a command (its invalid_command text, exactly; D-T47). */
export const INVALID_COMMAND_TEXT =
  'A command is 1 to 2000 characters on one line, without control characters or invisible formatting characters.';
export const COMMAND_MAX_CHARS = 2000;

// ------------------------------------------------------------------ statuses

/** Every status but 'ended' (and 'unknown', which is never open). */
export const OPEN_STATUSES: readonly TerminalSessionStatus[] = ['starting', 'active', 'closing', 'cleanup_pending'];
export const isOpenSession = (status: TerminalSessionStatus) => OPEN_STATUSES.includes(status);
export const isWorking = (status: TerminalCommandStatus) => status === 'queued' || status === 'running';
export const statusWord = (status: string) => status.replace(/_/g, ' ');

/** A neutral badge for every exit code and status (never the pass or fail colours). */
export const EXIT_BADGE_CLASS = 'shrink-0 rounded bg-[#2B3138] px-1.5 py-0.5 font-semibold text-[#D9DEE3]';

const BADGE_WORDS: Record<Exclude<TerminalCommandStatus, 'finished'>, string> = {
  queued: 'queued',
  running: 'running',
  timed_out: 'timed out',
  output_limit: 'output limit',
  cancelled: 'cancelled',
  failed: 'stopped',
  interrupted: 'interrupted',
  unknown: 'unknown',
};

/** "exit N" for a finished command, otherwise its status in words. */
export function exitBadgeText(command: Pick<TerminalCommandView, 'status' | 'exit_code'>): string {
  if (command.status === 'finished') return command.exit_code === null ? 'finished' : `exit ${command.exit_code}`;
  return BADGE_WORDS[command.status];
}

/** 'error' only for a command that was stopped by a limit, the sandbox or the server. */
export function commandTone(command: Pick<TerminalCommandView, 'status'>): 'neutral' | 'error' {
  return ['timed_out', 'output_limit', 'failed', 'interrupted'].includes(command.status) ? 'error' : 'neutral';
}

// ------------------------------------------------------------------ numbers

const oneDecimal = (value: number) => String(Number(value.toFixed(1)));
/** 1024-based, at most one decimal: "1 MB", "64 KB", "1.5 MB". */
export const bytesText = (bytes: number) => (bytes >= 1048576 ? `${oneDecimal(bytes / 1048576)} MB` : `${oneDecimal(bytes / 1024)} KB`);
export const minutesText = (seconds: number) => oneDecimal(seconds / 60);
export const secondsText = (ms: number) => oneDecimal(ms / 1000);

/** "Each command: up to 300 s and 1 MB of output. ...", or null while one of its four numbers is missing. */
export function limitsText(limits: TerminalLimits | null | undefined): string | null {
  const t = limits?.command_timeout_seconds;
  const output = limits?.output_max_bytes;
  const idle = limits?.idle_seconds;
  const max = limits?.session_max_seconds;
  if (t == null || output == null || idle == null || max == null) return null;
  return `Each command: up to ${t} s and ${bytesText(output)} of output. The session closes after ${minutesText(idle)} minutes without a command, and after ${minutesText(max)} minutes at most. No network.`;
}

/**
 * The note under a command whose stored output was cut at the excerpt limit. Like the server's
 * stored note (output.SYSTEM_NOTE), it says the digests are over the redacted display text, not
 * the raw bytes the command printed (XC-8).
 */
export function truncationText(limits: TerminalLimits | null | undefined): string {
  const excerpt = limits?.excerpt_bytes;
  const digests = 'the sha256 values cover all captured output as redacted text, not the raw bytes.';
  return excerpt == null ? `Output is not stored in full; ${digests}` : `Output over ${bytesText(excerpt)} is not stored in full; ${digests}`;
}

/** "0123456789ab (3 files)" from the session's file digest and count. */
export function filesText(session: Pick<TerminalSessionView, 'files_sha256' | 'file_count'>): string {
  const digest = session.files_sha256 ? session.files_sha256.slice(0, 12) : NOT_REPORTED;
  if (session.file_count === null) return digest;
  return `${digest} (${session.file_count === 1 ? '1 file' : `${session.file_count} files`})`;
}

// ------------------------------------------------------------------ the status line and end reasons

const own = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key);

/**
 * The status paragraph for the newest command. Read by the reviewer (`readOnly`), a closed
 * sandbox does not ask for a new session, which only the owner can start. "The session is still
 * open." holds only while the shown session is active (`open`): once the panel has seen it end
 * (FE-T1), a command stopped in place reads like any stopped command.
 */
export function statusLine(command: TerminalCommandView, limits: TerminalLimits | null | undefined, readOnly = false, open = true): string {
  const name = command.command ?? '';
  const closed = command.stopped_in_place && open
    ? 'The session is still open.'
    : readOnly
      ? 'The sandbox was closed.'
      : 'The sandbox was closed; start a new session.';
  switch (command.status) {
    case 'queued':
      return `Queued: ${name}`;
    case 'running':
      return `Running: ${name}`;
    case 'finished':
      if (command.exit_code === null) return 'Finished: exit code not reported.';
      return command.duration_ms === null
        ? `Finished: exit code ${command.exit_code}.`
        : `Finished: exit code ${command.exit_code} in ${secondsText(command.duration_ms)} s.`;
    case 'timed_out': {
      const t = limits?.command_timeout_seconds;
      return `Stopped: the command passed ${t == null ? 'its time limit' : `its ${t} s limit`}. ${closed}`;
    }
    case 'output_limit': {
      const output = limits?.output_max_bytes;
      return `Stopped: the command passed ${output == null ? 'the output limit' : `the ${bytesText(output)} output limit`}. ${closed}`;
    }
    case 'cancelled':
      return 'Stopped: the session was closed.';
    case 'failed':
      return 'Stopped: the sandbox container stopped or Docker failed. The sandbox was closed.';
    case 'interrupted':
      return 'Stopped: the Builder server lost this command.';
    default:
      return '';
  }
}

const RESTARTED = 'Closed because the Builder server stopped or restarted.';
/** Why a session ended, in the owner's words ({idle} and {max} are minutes from the session's limits). */
export const END_REASON_TEXTS: Record<string, string> = {
  closed_by_owner: 'Closed by you.',
  idle_timeout: 'Closed after {idle} minutes without a command.',
  max_lifetime: 'Closed at its {max}-minute limit.',
  command_timed_out: 'Closed because a command ran past its time limit.',
  output_limit: 'Closed because a command passed the output limit.',
  sandbox_stopped: 'Closed because the sandbox container stopped.',
  start_failed: 'The sandbox did not start.',
  start_interrupted: RESTARTED,
  close_interrupted: RESTARTED,
  api_restarted: RESTARTED,
  worker_lost: RESTARTED,
  kill_switch: "Closed by the operator's kill switch.",
  access_revoked: 'Closed because your access changed.',
  // "Cancel and revoke run" also closes the run's sandbox session (XC-1, D-T46).
  run_cancelled: 'Closed because the coding run was cancelled.',
  runtime_error: 'Closed after a Docker error.',
};
/** The two texts that name the owner, as the run's reviewer reads them (N-1). */
export const REVIEWER_END_REASON_TEXTS: Record<string, string> = {
  closed_by_owner: "Closed by the run's owner.",
  access_revoked: "Closed because the run owner's access changed.",
};

/** The end reason in words; ENDED_TEXT when it is missing, unknown or needs a missing number. */
export function endReasonText(session: Pick<TerminalSessionView, 'end_reason' | 'limits'>, readOnly = false): string {
  const reason = session.end_reason;
  if (!reason) return ENDED_TEXT;
  const table = readOnly && own(REVIEWER_END_REASON_TEXTS, reason) ? REVIEWER_END_REASON_TEXTS : END_REASON_TEXTS;
  if (!own(table, reason)) return ENDED_TEXT;
  let words = table[reason];
  const idle = session.limits?.idle_seconds;
  const max = session.limits?.session_max_seconds;
  if (words.includes('{idle}')) {
    if (idle == null) return ENDED_TEXT;
    words = words.replace('{idle}', minutesText(idle));
  }
  if (words.includes('{max}')) {
    if (max == null) return ENDED_TEXT;
    words = words.replace('{max}', minutesText(max));
  }
  return words;
}

/**
 * The status paragraph of a shown session that is ended or cleanup_pending and has no commands (a
 * failed start, or a session closed before any command): the end reason, the server's failure
 * text, and CLEANUP_PENDING_TEXT while its removal is unconfirmed, so a failed start is announced
 * (FE-T4, D-T55). Null for any other session (its newest command's line is the status then).
 */
export function sessionEndStatus(
  session: Pick<TerminalSessionView, 'status' | 'end_reason' | 'limits' | 'failure' | 'commands'>,
  readOnly = false,
): string | null {
  if ((session.status !== 'ended' && session.status !== 'cleanup_pending') || (session.commands?.length ?? 0) > 0) return null;
  const parts = [endReasonText(session, readOnly)];
  if (typeof session.failure?.text === 'string' && session.failure.text.trim()) parts.push(session.failure.text);
  if (session.status === 'cleanup_pending') parts.push(CLEANUP_PENDING_TEXT);
  return parts.join(' ');
}

/**
 * The single status paragraph for a shown session (REQ-31). With commands: the newest command's
 * line (statusLine, "still open" only while active) and, once the session is ended or
 * cleanup_pending, its end reason and the cleanup warning too, so an end the server made by
 * itself after a command is announced (the R2 verifier's S4). Once the session has ended, a newest
 * command that still reads queued or running is an older answer (a close answer keeps the command
 * list until the next read settles it), so its line is left out and only the end shows, never
 * "Running: …" beside it (the follow-up verifier's SF-D). Without commands: sessionEndStatus, else
 * nothing. `commands` are in seq order, as the panel keeps them.
 */
export function sessionStatusText(
  session: Pick<TerminalSessionView, 'status' | 'end_reason' | 'limits' | 'failure' | 'commands'>,
  readOnly = false,
): string {
  const commands = session.commands ?? [];
  if (!commands.length) return sessionEndStatus(session, readOnly) ?? '';
  const newestCommand = commands[commands.length - 1];
  if (session.status !== 'ended' && session.status !== 'cleanup_pending') {
    return statusLine(newestCommand, session.limits, readOnly, session.status === 'active');
  }
  const line = isWorking(newestCommand.status) ? '' : statusLine(newestCommand, session.limits, readOnly, false);
  const parts = [line, endReasonText(session, readOnly)];
  if (session.status === 'cleanup_pending') parts.push(CLEANUP_PENDING_TEXT);
  return parts.filter((part) => part).join(' ');
}

// ------------------------------------------------------------------ the server policy (A-17)

export const POLICY_HEADING = 'Server policy';
export const POLICY_NOTE = 'The operator changes these in the backend .env. A change applies to new sessions; reviewer access changes at once.';
/** The three decision switches, each with its setting name. */
export const POLICY_TEXTS: Record<keyof TerminalPolicy, { text: string; setting: string }> = {
  snapshot_before_approval: {
    text: 'The pinned commit can be opened before the plan is approved',
    setting: 'TERMINAL_SNAPSHOT_BEFORE_APPROVAL',
  },
  end_session_on_timeout: { text: 'A command that passes a limit ends the session', setting: 'TERMINAL_END_SESSION_ON_TIMEOUT' },
  reviewer_can_read: { text: "The run's reviewer can read this terminal", setting: 'TERMINAL_REVIEWER_CAN_READ' },
};
const POLICY_ORDER: readonly (keyof TerminalPolicy)[] = ['snapshot_before_approval', 'end_session_on_timeout', 'reviewer_can_read'];

/** A number in words, or null when the server did not report it. */
const shown = (value: number | null | undefined, words: (value: number) => string) => (value == null ? null : words(value));
/** The limits the disclosure lists, each with its setting names and its value in words. */
export const LIMIT_TEXTS: readonly { text: string; setting: string; value: (limits: TerminalLimits | null) => string | null }[] = [
  { text: 'Time per command', setting: 'TERMINAL_COMMAND_TIMEOUT_SECONDS', value: (l) => shown(l?.command_timeout_seconds, (n) => `${n} s`) },
  { text: 'Output per command', setting: 'TERMINAL_OUTPUT_MAX_BYTES', value: (l) => shown(l?.output_max_bytes, bytesText) },
  { text: 'Idle limit', setting: 'TERMINAL_IDLE_SECONDS', value: (l) => shown(l?.idle_seconds, (n) => `${minutesText(n)} minutes`) },
  { text: 'Session limit', setting: 'TERMINAL_SESSION_MAX_SECONDS', value: (l) => shown(l?.session_max_seconds, (n) => `${minutesText(n)} minutes`) },
  { text: 'Commands per session', setting: 'TERMINAL_COMMANDS_PER_SESSION', value: (l) => shown(l?.commands_per_session, String) },
  {
    text: 'Workspace',
    setting: 'TERMINAL_WORKSPACE_MAX_MB, TERMINAL_WORKSPACE_MAX_FILES',
    value: (l) => {
      const bytes = l?.workspace_bytes;
      const files = l?.workspace_files;
      return bytes == null || files == null ? null : `${bytesText(bytes)} and ${files} files`;
    },
  },
  { text: 'Memory', setting: 'TERMINAL_MEMORY_MB', value: (l) => shown(l?.memory_mb, (n) => `${n} MB`) },
  { text: 'CPUs', setting: 'TERMINAL_CPUS', value: (l) => shown(l?.cpus, String) },
  { text: 'Processes', setting: 'TERMINAL_PIDS_LIMIT', value: (l) => shown(l?.pids, String) },
];

/**
 * The 12 rows of the "Server policy" disclosure: the three switches, then the nine limits, each
 * value followed by its setting name. Always called with the run view's policy and limits: the
 * server's current settings (D-T36), never an ended session's older record.
 */
export function policyRows(policy: TerminalPolicy | null, limits: TerminalLimits | null): { term: string; value: string }[] {
  const switches = POLICY_ORDER.map((key) => {
    const value = policy ? policy[key] : null;
    const word = value === true ? 'yes' : value === false ? 'no' : NOT_REPORTED;
    return { term: POLICY_TEXTS[key].text, value: `${word} (${POLICY_TEXTS[key].setting})` };
  });
  const numbers = LIMIT_TEXTS.map((item) => ({ term: item.text, value: `${item.value(limits) ?? NOT_REPORTED} (${item.setting})` }));
  return [...switches, ...numbers];
}

// ------------------------------------------------------------------ the start form

/** The first available source, in the order candidate, snapshot; null when neither is. */
export function initialSource(eligibility: TerminalEligibility | null | undefined): TerminalSource | null {
  return SOURCES.find((source) => eligibility?.[source].available === true) ?? null;
}

/**
 * The text under a source: its hint when it can be used, else the server's reason. For a stacked
 * run (A-26 CR-28 b) the hints name the stacked base, and the server's two pinned-commit reasons
 * read "the pinned commit plus stacked stories" (STACKED_REASONS, exact matches only).
 */
export function sourceNote(eligibility: TerminalEligibility | null | undefined, source: TerminalSource, run?: Pick<CodingRun, 'details'> | null): string {
  const state = eligibility?.[source];
  const stacked = stackedRun(run);
  if (state?.available) return stacked ? (source === 'snapshot' ? STACKED_SOURCE_HINT : STACKED_CANDIDATE_HINT) : SOURCE_HINTS[source];
  const reason = state?.reason;
  if (stacked && typeof reason === 'string' && own(STACKED_REASONS, reason)) return STACKED_REASONS[reason];
  return reason ?? UNKNOWN_SOURCE_TEXT;
}

/** The language a start sends: the select's value (more than one), the only one, or null (none). */
export function chosenLanguage(languages: readonly string[], selected: string | null | undefined): string | null {
  if (languages.length > 1) return selected && languages.includes(selected) ? selected : languages[0];
  return languages.length === 1 ? languages[0] : null;
}

/** Unicode general category Cf: bidi controls, zero-width characters, the BOM, the soft hyphen and the rest. */
const FORMAT_CHARACTER = /\p{Cf}/u;

/**
 * The client mirror of the server's rule (`valid_command`): 1 to 2000 characters (code points),
 * not blank, no control character but a tab (Cc), no lone surrogate (Cs) and no invisible
 * formatting character (Cf, D-T47), which would make the shown command read differently from the
 * one that ran. The message is the server's invalid_command text; the server's 422 stays the
 * authority.
 */
export function validateCommand(text: string): string | null {
  const characters = Array.from(text);
  if (!characters.length || characters.length > COMMAND_MAX_CHARS || !text.trim()) return INVALID_COMMAND_TEXT;
  for (const character of characters) {
    const code = character.codePointAt(0) ?? 0;
    const control = (code < 0x20 && character !== '\t') || (code >= 0x7f && code <= 0x9f);
    const loneSurrogate = code >= 0xd800 && code <= 0xdfff;
    if (control || loneSurrogate || FORMAT_CHARACTER.test(character)) return INVALID_COMMAND_TEXT;
  }
  return null;
}

// ------------------------------------------------------------------ history

/**
 * ArrowUp walks back to older commands and stops at the oldest; ArrowDown walks forward, and past
 * the newest gives an empty value with no cursor.
 */
export function recall(history: readonly string[], cursor: number | null, key: 'ArrowUp' | 'ArrowDown'): { cursor: number | null; value: string } {
  if (!history.length) return { cursor: null, value: '' };
  if (key === 'ArrowUp') {
    const next = cursor === null ? history.length - 1 : Math.max(0, Math.min(cursor, history.length) - 1);
    return { cursor: next, value: history[next] };
  }
  if (cursor === null || cursor >= history.length - 1) return { cursor: null, value: '' };
  const next = Math.max(0, cursor + 1);
  return { cursor: next, value: history[next] };
}

/** Chunks by seq, without duplicates, in order. */
export function mergeChunks(existing: readonly TerminalChunk[], incoming: readonly TerminalChunk[]): TerminalChunk[] {
  const bySeq = new Map<number, TerminalChunk>();
  for (const chunk of existing) bySeq.set(chunk.seq, chunk);
  for (const chunk of incoming) bySeq.set(chunk.seq, chunk);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

const stage = (status: TerminalCommandStatus) => (status === 'queued' ? 0 : status === 'running' ? 1 : status === 'unknown' ? -1 : 2);
const bySeq = (a: TerminalCommandView, b: TerminalCommandView) => (a.seq ?? Number.MAX_SAFE_INTEGER) - (b.seq ?? Number.MAX_SAFE_INTEGER);

/**
 * Command views merged by id, in seq order: an incoming view replaces the one with its id (never a
 * second copy), unless it is from an earlier stage (a slower, older answer: queued after running,
 * or running after a final status), because a command's status only moves forward on the server.
 */
export function mergeCommands(existing: readonly TerminalCommandView[], incoming: readonly TerminalCommandView[]): TerminalCommandView[] {
  const byId = new Map<string, TerminalCommandView>();
  for (const command of existing) if (command.id) byId.set(command.id, command);
  for (const command of incoming) {
    if (!command.id) continue;
    const current = byId.get(command.id);
    if (!current || stage(command.status) >= stage(current.status)) byId.set(command.id, command);
  }
  return [...byId.values()].sort(bySeq);
}

/** The shown session's command texts in seq order (what ArrowUp recalls). */
export const commandHistory = (commands: readonly TerminalCommandView[]) =>
  [...commands].sort(bySeq).flatMap((command) => (command.command ? [command.command] : []));

// ------------------------------------------------------------------ polling

/** Poll a working command (and a starting or closing session) this often. */
export const TERMINAL_POLL_MS = 1000;

/** An active session is read again this often while nothing else reads it, unless a deadline comes sooner (FE-T1, D-T52). */
export const TERMINAL_IDLE_POLL_MS = 30000;
/** A deadline is read this long after it passes, and no re-read comes sooner than this. */
const DEADLINE_MARGIN_MS = 1000;
const SESSION_CHECK_MIN_MS = 1000;
/** After a command that may have ended its session: at most this many reads at TERMINAL_POLL_MS, then the idle check again. */
export const SESSION_FOLLOW_UP_READS = 30;

/** An ISO 8601 instant with its offset (Z or ±hh:mm), as the server writes it; anything else is not read. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Milliseconds since the epoch of an ISO 8601 instant with an offset; null when missing, without an offset or not a date. */
export function instantMs(value: string | null | undefined): number | null {
  if (typeof value !== 'string' || !INSTANT.test(value)) return null;
  // Date.parse reads exactly three fraction digits (milliseconds); the server sends microseconds.
  const ms = Date.parse(value.replace(/\.(\d+)/, (_match, fraction: string) => `.${fraction.padEnd(3, '0').slice(0, 3)}`));
  return Number.isFinite(ms) ? ms : null;
}

/**
 * The delay before the panel reads an active session again (FE-T1, D-T52): TERMINAL_IDLE_POLL_MS,
 * or the nearer deadline (`idle_expires_at` or `expires_at`) plus 1000 ms when that comes sooner,
 * but never under 1000 ms. A deadline that is missing or cannot be parsed gives the default.
 */
export function nextSessionCheckMs(session: Pick<TerminalSessionView, 'idle_expires_at' | 'expires_at'>, nowMs: number): number {
  const idle = instantMs(session.idle_expires_at);
  const lifetime = instantMs(session.expires_at);
  if (idle === null || lifetime === null) return TERMINAL_IDLE_POLL_MS;
  const due = Math.min(idle, lifetime) + DEADLINE_MARGIN_MS - nowMs;
  return due < TERMINAL_IDLE_POLL_MS ? Math.max(SESSION_CHECK_MIN_MS, due) : TERMINAL_IDLE_POLL_MS;
}

/**
 * Once the nearer deadline has passed and the session still reads active (the server ends it on
 * its reaper's next sweep), the next re-read waits this long, doubling for each such read up to
 * TERMINAL_IDLE_POLL_MS, instead of one read a second (the R2 verifier's S1).
 */
export const OVERDUE_CHECK_MS = 5000;

/** True when the nearer deadline plus 1000 ms has passed at `nowMs`; false when a deadline is missing or cannot be parsed. */
export function sessionOverdue(session: Pick<TerminalSessionView, 'idle_expires_at' | 'expires_at'>, nowMs: number): boolean {
  const idle = instantMs(session.idle_expires_at);
  const lifetime = instantMs(session.expires_at);
  if (idle === null || lifetime === null) return false;
  return Math.min(idle, lifetime) + DEADLINE_MARGIN_MS <= nowMs;
}

/** The re-read chain's own count: the quick follow-up, failed reads in a row, re-reads after a passed deadline. */
export interface RecheckState {
  quick: boolean;
  /** Reads in a row that got a lost answer or a 5xx that is not final. */
  failures: number;
  /** Re-reads already made after the deadline passed (0 for the first). */
  overdue: number;
}

/**
 * The delay before the re-read chain's next read (FE-T1, D-T52, with the R2 verifier's S1): the
 * quick follow-up's TERMINAL_POLL_MS, else nextSessionCheckMs; after a passed deadline,
 * OVERDUE_CHECK_MS doubled per earlier overdue read, at most TERMINAL_IDLE_POLL_MS; and after lost
 * answers that delay or pollDelay(failures) (1 s, doubling up to 15 s), whichever is longer, as a
 * command watch backs off. 15 s caps only the back-off: a longer regular delay (up to 30 s) stays.
 * A definite refusal ends the chain instead (the panel's rule), so a server that keeps refusing is
 * not read every second.
 */
export function recheckDelayMs(session: Pick<TerminalSessionView, 'idle_expires_at' | 'expires_at'>, nowMs: number, state: RecheckState): number {
  let delay = state.quick ? TERMINAL_POLL_MS : nextSessionCheckMs(session, nowMs);
  if (!state.quick && sessionOverdue(session, nowMs)) delay = Math.min(TERMINAL_IDLE_POLL_MS, OVERDUE_CHECK_MS * 2 ** Math.max(0, state.overdue));
  if (state.failures > 0) delay = Math.max(delay, pollDelay(state.failures, TERMINAL_POLL_MS));
  return delay;
}

/**
 * The delay before a starting or closing session is read again (the follow-up verifier's SF-C):
 * TERMINAL_POLL_MS, and after lost answers in a row pollDelay(failures) (1 s, doubling up to
 * 15 s), as a command watch backs off. A definite refusal ends that chain instead (the panel's
 * rule, as for the re-read chain).
 */
export const settleDelayMs = (failures: number): number => pollDelay(failures, TERMINAL_POLL_MS);

/**
 * Final command statuses after which the server may still end the session, in a later transaction
 * than the command's settle (the backend worker's A-10 outcomes and its recovery): a passed limit
 * (timed_out, output_limit), a stopped sandbox or a Docker error (failed), a lost worker
 * (interrupted, then worker_lost) and the kill switch (cancelled, then kill_switch). A clean finish
 * never ends it.
 */
export const SESSION_ENDING_STATUSES: readonly TerminalCommandStatus[] = ['timed_out', 'output_limit', 'cancelled', 'failed', 'interrupted'];

/** True when a command that just completed may still end its session: such a status, and not stopped in place (FE-T1, D-T52). */
export const mayEndSession = (command: Pick<TerminalCommandView, 'status' | 'stopped_in_place'>): boolean =>
  SESSION_ENDING_STATUSES.includes(command.status) && !command.stopped_in_place;

/** A poll that did not answer is reported, and polling goes on; nothing is claimed meanwhile. */
export const commandRetryText = (error: unknown) =>
  `The command could not be checked just now (${error instanceof Error ? error.message : 'no answer'}). Trying again.`;
/** A definite refusal (for example the command is no longer visible) ends polling. */
export const commandStopText = (error: unknown) => `The command could not be checked: ${error instanceof Error ? error.message : 'no answer'}`;

export interface CommandWatchHandlers {
  onPoll: (poll: TerminalPoll) => void;
  /** `final`: a definite refusal (a 4xx or 503 feature_disabled) that ended the watch. */
  onError: (error: unknown, final: boolean) => void;
}

/**
 * Reads a command's output page by page (GET .../commands/{id}?after=n) until the server says it
 * is complete: at once, then again at once while a final command still has stored pages, else every
 * `intervalMs` while it runs. A lost answer or a 5xx that is not final is reported and the watch
 * goes on, later after each consecutive failure (pollDelay); a definite refusal ends it. The
 * returned function stops it (on unmount, or when the shown session changes).
 */
export function watchCommand(
  sessionId: string,
  commandId: string,
  handlers: CommandWatchHandlers,
  options: { poll?: (sessionId: string, commandId: string, after: number) => Promise<TerminalPoll>; intervalMs?: number; after?: number } = {},
): () => void {
  const poll = options.poll ?? ((session: string, command: string, after: number) => pollCommand(session, command, after));
  const interval = options.intervalMs ?? TERMINAL_POLL_MS;
  let after = options.after ?? 0;
  let stopped = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const tick = async (): Promise<void> => {
    timer = null;
    if (stopped) return;
    let delay: number;
    try {
      const answer = await poll(sessionId, commandId, after);
      if (stopped) return;
      failures = 0;
      handlers.onPoll(answer);
      after = Math.max(after, answer.next_after);
      if (answer.complete) {
        stopped = true;
        return;
      }
      // A final command with more stored pages is read on at once (while each page brings output).
      if (isFinalCommand(answer.command.status) && answer.chunks.length > 0) {
        void tick();
        return;
      }
      delay = pollDelay(0, interval);
    } catch (error) {
      if (stopped) return;
      const final = answerDefinite(error);
      handlers.onError(error, final);
      if (final) {
        stopped = true;
        return;
      }
      failures += 1;
      delay = pollDelay(failures, interval);
    }
    if (!stopped) timer = setTimeout(() => void tick(), delay);
  };
  void tick();
  return () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
}

// ------------------------------------------------------------------ the panel's rules (FE-T6, D-T57)

/** Where the panel moves keyboard focus after an answer (REQ-31, REQ-32). */
export type FocusTarget = 'input' | 'heading' | 'start' | 'check';

/**
 * The focus target after a start (FE-T4, D-T55): the command input for an active session the
 * viewer can use, else the heading (a failed start, or any other answer that is not active); after
 * a definite refusal, Check again (amends D-T38, where focus stayed on the disabled Start button);
 * after a lost answer or a 5xx that is not final, null: Start stays usable for the retry.
 */
export function focusAfterStart(answer: { session: Pick<TerminalSessionView, 'status' | 'viewer'> } | { error: unknown }): FocusTarget | null {
  if ('session' in answer) return answer.session.status === 'active' && answer.session.viewer.can_use ? 'input' : 'heading';
  return answerDefinite(answer.error) ? 'check' : null;
}

/** The focus target after Close session: the heading once the server answered (the command form is gone); null after an error, where Close session stays. */
export function focusAfterClose(answer: { session: unknown } | { error: unknown }): FocusTarget | null {
  return 'session' in answer ? 'heading' : null;
}

/**
 * The focus target on each render (SF-3): the one already waiting, else the heading when the shown
 * session has just stopped being active while focus was in its command form (a timeout, an end by
 * the server, a close elsewhere), because that form is gone; else null.
 */
export function focusOnRender(state: { pending: FocusTarget | null; wasActive: boolean; active: boolean; focusInForm: boolean }): FocusTarget | null {
  if (state.pending !== null) return state.pending;
  return state.wasActive && !state.active && state.focusInForm ? 'heading' : null;
}

/**
 * The command field after Run command: emptied only after a 2xx (`accepted`), and only while it
 * still holds the text that was sent, so what the person typed meanwhile stays; a refusal or a lost
 * answer keeps the text, so a retry is the same request with the same key.
 */
export const inputAfterRun = (current: string, sent: string, accepted: boolean): string => (accepted && current === sent ? '' : current);

/**
 * The newest session the panel knows for its run (FE-T2, D-T53): the shown session (the newest the
 * run view listed, or the one a start answered with), else the run view's newest; null for none. A
 * start's request key belongs to it, so an immediate retry reuses the key, while a start sent after
 * a reload showed a newer session gets a new one.
 */
export const newestKnownSessionId = (
  view: Pick<TerminalRunView, 'sessions'> | null,
  session: Pick<TerminalSessionView, 'id'> | null,
): string | null => session?.id || view?.sessions[0]?.id || null;

/** The highest command seq the panel knows for the shown session, or null for none: a command's request key belongs to it (FE-T2, D-T53). */
export function highestKnownSeq(commands: readonly Pick<TerminalCommandView, 'seq'>[]): number | null {
  let highest: number | null = null;
  for (const command of commands) if (command.seq !== null && (highest === null || command.seq > highest)) highest = command.seq;
  return highest;
}

// ------------------------------------------------------------------ errors and the Coding page tab

/** The server's sentence for an error (ApiError.message is its `detail`), never other keys of its body. */
export const errorMessage = (error: unknown) => (error instanceof Error && error.message ? error.message : 'no answer');

/** 503 feature_disabled: the terminal is switched off on this server. */
export const terminalOff = (error: unknown) =>
  error instanceof ApiError && error.status === 503 && String(error.data?.code ?? '') === 'feature_disabled';

/** What the Coding page knows about a reviewer's read access: asked once per run (A-17). */
export type TerminalAccess = 'unknown' | 'granted' | 'denied';

/** The Terminal tab shows for the run owner, and for anyone else only once the server granted reading. */
export function terminalTabVisible({ owner, reviewerAccess }: { owner: boolean; reviewerAccess: TerminalAccess }): boolean {
  return owner || reviewerAccess === 'granted';
}
