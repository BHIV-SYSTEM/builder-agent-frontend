/**
 * Daily AIM and end of day (WS4 P1; Stage 1 contract 2.17 and 2.19 E11–E18). Field for field the
 * JSON the backend returns (snake_case kept). Builder records your work day itself; anything sent
 * to Niyantran (an AIM line, a progress note) goes only after you preview and confirm it. Nothing
 * here starts or ends the Niyantran attendance day, and no route of it is ever called.
 */
import type { ModelCallRecord } from './models';

/** Builder's ledger state of one AIM line (daily_aims.state). */
export type AimLineState =
  | 'draft'
  | 'pending'
  | 'sent'
  | 'unverified'
  | 'outcome_unknown'
  | 'failed'
  | 'removed_by_user'
  | 'skipped_closed'
  | 'copy_only';

/** End-of-day state of one task's work-log row (daily_work_log.eod_state). */
export type EodState = 'none' | 'drafted' | 'posted' | 'copied' | 'skipped';

export interface AimLineView {
  id: string;
  state: AimLineState;
  /** "[Builder <ref>] <title>: <focus>" (ASCII, at most 150 characters). */
  text: string;
  marker_ref: string;
  sent_at: string | null;
}

/** The Niyantran side of the day as Builder knows it (no Niyantran request is made for it). */
export interface DailyNiyantranView {
  mode: 'off' | 'local_test_account' | string;
  linked: boolean;
  relink_required: boolean;
  web_url: string | null;
  /** `${web}/dashboard`, where Niyantran's own Start Day and End Day live. */
  dashboard_url: string | null;
}

/** One tasks[] entry of GET /daily/today (E11); also the answer of POST /daily/state (E15). */
export interface DailyTaskView {
  task_id: string;
  title: string;
  imported: boolean;
  niyantran_task_id: string | null;
  niyantran_display_id: string | null;
  first_started_at: string;
  first_trigger: 'start_command' | 'coding_run' | 'agent_session' | string;
  last_activity_at: string;
  stopped_at: string | null;
  aim_line: AimLineView | null;
  eod_state: EodState;
  /** The task's stored draft (contract: "the draft object of E14"); null until drafted. */
  eod_draft: EodTaskDraft | EodDraft | null;
  /** `${web}/progress?taskId=<id>` for imported tasks, `${web}/progress` for others; null when off. */
  progress_link: string | null;
}

/** GET /daily/today (E11). */
export interface DailyToday {
  /** The work day in the user's work-day clock (YYYY-MM-DD). */
  work_day: string;
  timezone: string;
  timezone_source: 'company_default' | 'user_setting';
  now_local: string;
  reminder: { enabled: boolean; time: string; due: boolean };
  niyantran: DailyNiyantranView;
  attendance_note: string;
  tasks: DailyTaskView[];
}

/** One proposed line of an AIM preview. */
export interface AimPreviewLine {
  task_id: string;
  line_id: string;
  ref: string;
  text: string;
  state: 'new' | 'already_present' | 'removed_by_user' | 'skipped_closed';
  imported: boolean;
  /** Imported tasks only: aim text is visible across the organisation, so others are opt-in. */
  included_by_default: boolean;
}

export interface NiyantranAimView {
  id: string;
  date: string;
  updated_at: string;
  completion_status: string;
}

export interface DailyWarning {
  code: string;
  message: string;
}

/** POST /integrations/niyantran/aim/preview (E17), or the copy-only preview inside E12. */
export interface AimPreview {
  work_day: string;
  timezone: string;
  aim: NiyantranAimView | null;
  existing_text: string;
  existing_sha256: string;
  expected_updated_at: string | null;
  lines: AimPreviewLine[];
  merged_text: string;
  merged_sha256: string;
  merged_length: number;
  /** Whether the aim's date falls on the work day; null when there is no aim to compare. */
  day_aligned: boolean | null;
  copy_only: boolean;
  can_post: boolean;
  cannot_post_reasons: string[];
  warnings: DailyWarning[];
  visibility_note: string;
}

/** Body of POST /integrations/niyantran/aim/confirm (E18), sent with an Idempotency-Key. */
export interface AimConfirmRequest {
  confirm: true;
  work_day: string;
  expected_aim_sha256: string;
  expected_updated_at: string | null;
  lines: { task_id: string; text: string }[];
}

/** The answer of POST /integrations/niyantran/aim/confirm (E18). */
export interface AimConfirmResult {
  /** `sent` only when Niyantran echoed exactly the merged text Builder sent. */
  state: 'sent' | 'unverified' | 'outcome_unknown';
  aim: NiyantranAimView | null;
  merged_sha256: string;
  lines: { task_id: string; line_id: string; state: AimLineState | string }[];
  action_ids: string[];
  replayed: boolean;
  visibility_note: string;
}

export interface EodClaim {
  text: string;
  evidence_ids: string[];
  verified: boolean;
  /** null, "(offline test double)" or "(unverified)". */
  label: string | null;
}

/** The draft text of one task: Niyantran's three fields and Builder's suggested percentage. */
export interface EodDraft {
  notes: string;
  achievements: string;
  blockers: string;
  /** At most 90: "Builder's suggestion — you choose the percentage". */
  suggested_percentage: number;
  claims: EodClaim[];
}

export interface EodEvidence {
  id: string;
  kind: string;
  summary: string;
  at: string;
}

/** One tasks[] entry of POST /daily/eod/drafts (E14). */
export interface EodTaskDraft {
  task_id: string;
  title: string;
  imported: boolean;
  niyantran_task_id: string | null;
  niyantran_display_id: string | null;
  can_post: boolean;
  cannot_post_reasons: string[];
  draft: EodDraft;
  evidence: EodEvidence[];
  /** The last Niyantran progress Builder observed (no new Niyantran read is made for drafts). */
  niyantran_current_progress: number | null;
  niyantran_progress_observed_at: string | null;
  already_posted_today: boolean;
  progress_link: string | null;
  copy_texts: { notes: string; achievements: string; blockers: string };
  warnings: DailyWarning[];
  /**
   * WS16: present only on a model-drafted entry (the digests of the draft's facts, typed loosely);
   * a Claude or OpenAI entry also holds the call's model-call/1 record. Only `model_call` is read.
   */
  generation?: { model_call?: ModelCallRecord | null } & Record<string, unknown>;
}

/** POST /daily/eod/drafts (E14). */
export interface EodDrafts {
  work_day: string;
  timezone: string;
  text_source: 'template' | 'model';
  text_source_reason: string | null;
  tasks: EodTaskDraft[];
}

/** GET and PATCH /daily/preferences (E16). */
export interface DailyPreferences {
  /** null: the company clock (IST); otherwise an IANA zone name. */
  timezone: string | null;
  effective_timezone: string;
  company_timezone: string;
  timezone_source: 'company_default' | 'user_setting';
  eod_reminder_enabled: boolean;
  /** HH:MM in the work-day clock. */
  eod_reminder_time: string;
  /** Dormant in Stage 1 (auto-post is not built); always false here. */
  aim_auto_post: boolean;
  aim_auto_post_available: boolean;
  fill_helper_available: boolean;
}
export interface DailyPreferencesUpdate {
  timezone?: string | null;
  eod_reminder_enabled?: boolean;
  eod_reminder_time?: string;
}

export interface DailyAction {
  kind: 'relink' | 'route';
  to: string;
}

/** POST /daily/start (E12), also the `data` of an invoked /start. */
export interface DailyStartResult {
  work_day: string;
  timezone: string;
  /** False for a second /start on the same task and day. */
  created: boolean;
  work_log: DailyTaskView;
  aim_preview: AimPreview | null;
  aim_preview_error: { code: string; message: string; action: DailyAction | null } | null;
  attendance_note: string;
  dashboard_url: string | null;
}

/** POST /daily/stop (E13), also the `data` of an invoked /stop. Makes zero Niyantran requests. */
export interface DailyStopResult {
  work_day: string;
  timezone: string;
  stopped_task_ids: string[];
  drafts: EodDrafts;
  open: { kind: 'route'; to: string };
  relink: DailyAction | null;
  attendance_note: string;
  dashboard_url: string | null;
}

/** POST /daily/state (E15). */
export interface DailyStateRequest {
  task_id: string;
  work_day: string;
  eod_state?: 'copied' | 'skipped' | null;
  aim_line_state?: 'copy_only' | null;
}

/**
 * The fill code the optional fill helper (option (e)) pastes into Niyantran's own Progress page:
 * three texts with their SHA-256 and where they may go. No token, password or Builder id.
 */
export interface FillCode {
  v: 1;
  kind: 'bhiv-builder-fill';
  origin: string;
  path: '/progress';
  task_id: string;
  task_title: string;
  fields: { notes: string; achievements: string; blockers: string };
  sha256: { notes: string; achievements: string; blockers: string };
}
