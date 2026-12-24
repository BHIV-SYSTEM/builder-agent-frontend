/**
 * The sandbox terminal (WS14 terminal v1; backend app/terminal/service.py, docs/SANDBOX_TERMINAL.md)
 * as the browser reads it, after the tolerant normalizers in services/terminal.ts. Every session
 * and command is labelled "sandbox terminal" and is never official evidence.
 */

export type TerminalSource = 'candidate' | 'snapshot';
/** The server's five session statuses; anything else reads as 'unknown' (never open or active). */
export type TerminalSessionStatus = 'starting' | 'active' | 'closing' | 'ended' | 'cleanup_pending' | 'unknown';
/** The server's eight command statuses; anything else reads as 'unknown' (never running). */
export type TerminalCommandStatus =
  | 'queued'
  | 'running'
  | 'finished'
  | 'timed_out'
  | 'output_limit'
  | 'cancelled'
  | 'failed'
  | 'interrupted'
  | 'unknown';
/** Where a session ran: a real sandbox container, the labelled offline test double, or nothing yet. */
export type TerminalOrigin = 'actual_container_execution' | 'offline_test_double' | null;
export type TerminalStream = 'stdout' | 'stderr' | 'system';

/**
 * A limits record: the run view's current settings, or the record a session took at creation.
 * A missing or malformed value is null ("not reported"), never a guessed default.
 */
export interface TerminalLimits {
  command_timeout_seconds: number | null;
  output_max_bytes: number | null;
  excerpt_bytes: number | null;
  tail_bytes: number | null;
  idle_seconds: number | null;
  session_max_seconds: number | null;
  workspace_bytes: number | null;
  workspace_files: number | null;
  tmp_bytes: number | null;
  memory_mb: number | null;
  cpus: number | null;
  pids: number | null;
  nofile: number | null;
  commands_per_minute: number | null;
  commands_per_session: number | null;
  network: string | null;
  runtime_class: string | null;
  /** Recorded on each session at creation (TERMINAL_END_SESSION_ON_TIMEOUT). */
  end_session_on_timeout: boolean | null;
}

/** The server's three decision switches (A-17); null when the server did not report one. */
export interface TerminalPolicy {
  snapshot_before_approval: boolean | null;
  end_session_on_timeout: boolean | null;
  reviewer_can_read: boolean | null;
}

/** Who is reading. `can_use` is true only for the owner; an unknown role has no controls. */
export interface TerminalViewer {
  role: 'owner' | 'reviewer' | 'unknown';
  can_use: boolean;
}

/** Whether a source can be opened, with the server's reason when it cannot. */
export interface TerminalSourceState {
  available: boolean;
  reason: string | null;
}

export interface TerminalEligibility {
  candidate: TerminalSourceState;
  snapshot: TerminalSourceState;
}

export interface TerminalCommandView {
  id: string;
  session_id: string | null;
  seq: number | null;
  /** The server's redacted command text. */
  command: string | null;
  cwd: string | null;
  status: TerminalCommandStatus;
  /** Only for a finished command. */
  exit_code: number | null;
  termination_reason: string | null;
  runner_origin: TerminalOrigin;
  stdout_sha256: string | null;
  stderr_sha256: string | null;
  stdout_bytes: number | null;
  stderr_bytes: number | null;
  excerpt_truncated: boolean;
  output_redacted: boolean;
  chunk_count: number | null;
  duration_ms: number | null;
  actor: { kind: string | null; id: string | null };
  created_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  /** A command that passed a limit was stopped and its session kept open (proven by the server). */
  stopped_in_place: boolean;
  label: 'sandbox terminal';
  official_evidence: false;
}

export interface TerminalFailure {
  code: string;
  text: string | null;
}

export interface TerminalAudit {
  entries: number | null;
  head_sha256: string | null;
  verified: boolean;
}

export interface TerminalSessionView {
  id: string;
  run_id: string | null;
  owner_id: string | null;
  status: TerminalSessionStatus;
  end_reason: string | null;
  failure: TerminalFailure | null;
  source: TerminalSource | null;
  language: string | null;
  image_ref: string | null;
  image_id: string | null;
  runtime_class: string | null;
  runner_origin: TerminalOrigin;
  files_sha256: string | null;
  file_count: number | null;
  /** The record taken when the session was created (never the current settings). */
  limits: TerminalLimits;
  container_removed: boolean;
  created_at: string | null;
  started_at: string | null;
  ended_at: string | null;
  last_activity_at: string | null;
  idle_expires_at: string | null;
  expires_at: string | null;
  audit: TerminalAudit;
  viewer: TerminalViewer;
  label: 'sandbox terminal';
  official_evidence: false;
  /** Only GET /terminal/sessions/{id} sends the commands (in seq order). */
  commands?: TerminalCommandView[];
}

/** One stored output line (cut at 8192 characters), already redacted by the server. */
export interface TerminalChunk {
  seq: number;
  stream: TerminalStream;
  text: string;
}

/** GET .../commands/{id}?after=n: the command, the chunks after n, and whether nothing is left. */
export interface TerminalPoll {
  command: TerminalCommandView;
  chunks: TerminalChunk[];
  next_after: number;
  complete: boolean;
}

/** GET /terminal/sessions?run_id=: what the caller may open, the current settings and the sessions. */
export interface TerminalRunView {
  run_id: string | null;
  eligibility: TerminalEligibility;
  languages: string[];
  /** The server's current settings (a new session would get these). */
  limits: TerminalLimits;
  policy: TerminalPolicy;
  /** The run owner's sessions, newest first, without commands. */
  sessions: TerminalSessionView[];
  viewer: TerminalViewer;
  label: 'sandbox terminal';
  official_evidence: false;
}
