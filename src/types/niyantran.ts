/**
 * Niyantran local-test-account integration (Phase B contract, 9 December 2026).
 *
 * The browser only calls Builder's own `/integrations/niyantran/*` routes. The Builder server
 * talks to the LOCAL Niyantran on the user's behalf, keeps the Niyantran token encrypted on the
 * server and never returns it. Nothing here contacts a deployed BHIV service.
 */

/** Server-side switch, set by the operator (`NIYANTRAN_MODE`). Off by default. */
export type NiyantranMode = 'off' | 'local_test_account';

/** The Niyantran identity linked to the signed-in Builder account. */
export interface NiyantranAccount {
  /** Niyantran user ID (the JWT `id` claim / `GET /api/auth/me` id). */
  subject: string;
  email: string;
  name: string;
  role: string;
  linked_at: string | null;
  /** When Builder's encrypted copy of the Niyantran token stops being used. */
  token_expires_at: string | null;
  /** The stored token expired or was refused: the account must be linked again. */
  relink_required: boolean;
}

/** GET /integrations/niyantran/status */
export interface NiyantranStatus {
  mode: NiyantranMode | string;
  /** The Niyantran API the server uses (loopback in local_test_account mode). */
  base_url: string | null;
  /** The Niyantran web UI, used only for links. */
  web_url: string | null;
  /** The mode is on and its settings are valid (null when the server did not say). */
  configured: boolean | null;
  /** Why an enabled mode cannot run, as a code (for example niyantran_token_key_missing). */
  configuration_error: string | null;
  linked: boolean;
  account: NiyantranAccount | null;
  /** Whether the server reached Niyantran while answering; null when it did not check. */
  reachable: boolean | null;
}

/** The latest Niyantran submission of a task, as the server summarises it. */
export interface NiyantranSubmissionSummary {
  id: string | null;
  /** Niyantran submission status: Pending, Approved or Rejected. */
  status: string | null;
  /** Parikshak verdict (PASS, PARTIAL, FAIL, OFFLINE), or null while none applies. */
  parikshak_status: string | null;
  /** The server's review state (awaiting_review, approved, revisions_requested …). */
  parikshak_state: string | null;
  /**
   * The verdict came from the local Parikshak stand-in, not an independent review (the
   * server's `parikshak_standin`, or a stand-in label in the row). Absent on older servers.
   */
  parikshak_standin?: boolean;
}

export interface NiyantranPerson {
  name: string | null;
  email: string | null;
}

/** One row of GET /integrations/niyantran/my-tasks (the linked account's own tasks). */
export interface NiyantranMyTask {
  /** Niyantran Mongo `_id`: the stable key used for import. */
  external_id: string;
  /** Niyantran `task_id` (for example T-TSK-…), shown to people. */
  display_id: string;
  title: string;
  /** Niyantran task status, for example Pending, Approved, In Progress or Completed. */
  status: string;
  priority: string | null;
  due_date: string | null;
  department: string | null;
  assignee: NiyantranPerson | null;
  latest_submission: NiyantranSubmissionSummary | null;
  /** The caller's Builder task already imported from this Niyantran task, if any. */
  already_imported_task_id: string | null;
  /** The server's answer to "can this be imported now" (null when it did not say). */
  importable: boolean | null;
  /** Digest of the task as listed; sent back so the import refuses a changed task. */
  source_sha256: string | null;
  /** The task in the local Niyantran web UI. */
  web_link: string | null;
}

/** Project part of an import: link one of the caller's projects, create one, or none. */
export type NiyantranImportProject =
  | { id: string }
  | {
      create: {
        name: string;
        description?: string | null;
        language: string;
        framework: string;
      };
    }
  | null;

/** Body of POST /integrations/niyantran/tasks/{external_id}/import (with an Idempotency-Key). */
export interface NiyantranImportRequest {
  module_ids: string[];
  mentor_email?: string;
  project: NiyantranImportProject;
  /** Refuse the import if the Niyantran task changed since it was listed. */
  expected_source_sha256?: string;
}

/** A Parikshak verdict as observed through Niyantran (never produced by Builder). */
export interface ParikshakResult {
  /** The verdict: PASS, PARTIAL, FAIL, OFFLINE …; null while none applies. */
  status: string | null;
  /** Niyantran's `aiReviewDetails.result` (OFFLINE when Parikshak could not be reached). */
  result: string | null;
  /**
   * The server's summary state, when it sends one: not_submitted, awaiting_review,
   * manual_review_pending (Parikshak unavailable), approved or revisions_requested.
   */
  state: string | null;
  /** Who decided: parikshak, or niyantran_human_review (a reviewer in Niyantran). */
  decided_by: string | null;
  score: number | null;
  readiness: string | null;
  /** The review text Niyantran stored (bounded by the server). */
  review: string | null;
  /** The review came from the local Parikshak stand-in, not an independent review. */
  stand_in: boolean;
  reviewed_at: string | null;
}

/** A reviewer's decision recorded in Niyantran (Builder never makes it). */
export interface NiyantranHumanReview {
  status: string | null;
  reviewer: string | null;
  reviewed_at: string | null;
}

/** The server's readiness to submit, from Builder records and the last observation. */
export interface NiyantranReadiness {
  accepted_coding_run_id: string | null;
  next_action: 'submission' | 'resubmission' | null;
  can_submit: boolean;
  can_resubmit: boolean;
  /** Codes such as accepted_coding_run_required or niyantran_review_pending. */
  blockers: string[];
  /** D-A15: "N of M stories accepted", only for a task whose active spec has approved stories. */
  stories?: StoryCount;
}

/** The server's count of a spec's accepted stories (D-A15), with its fixed text. */
export interface StoryCount {
  accepted: number;
  total: number;
  text: string;
}

/** The recorded outcome of a progress note or submission (integration action). */
export interface NiyantranActionResult {
  action: string | null;
  /** sent or failed. */
  status: string | null;
  external_submission_id: string | null;
  trace_id: string | null;
  created_at: string | null;
  /** The server answered an earlier request with the same key (nothing new was sent). */
  replayed: boolean;
}

/** GET /integrations/niyantran/tasks/{builder_task_id}/status, normalised for display. */
export interface NiyantranTaskStatus {
  external_id: string | null;
  display_id: string | null;
  title: string | null;
  /** The Niyantran task status last observed by the server. */
  task_status: string | null;
  progress: number | null;
  due_date: string | null;
  assignee: NiyantranPerson | null;
  submission: { id: string | null; status: string | null; resubmitted_at: string | null } | null;
  parikshak: ParikshakResult | null;
  human_review: NiyantranHumanReview | null;
  /** When the server fetched these values from Niyantran (`last_observed`). */
  fetched_at: string | null;
  /** The task in the local Niyantran web UI, as the server builds it. */
  web_link: string | null;
  /** True when fetched now; false when this is the last stored observation. */
  live: boolean | null;
  /** Why the values are not live (a code), and the server's explanation. */
  reason: string | null;
  message: string | null;
  readiness: NiyantranReadiness | null;
  last_action: NiyantranActionResult | null;
}

/** The "Post progress note" form. */
export interface NiyantranProgressDraft {
  progress_percentage: number | '';
  notes: string;
  achievements: string;
  blockers: string;
}

/** Body of POST /integrations/niyantran/tasks/{id}/progress (sent only after confirmation). */
export interface NiyantranProgressRequest {
  progress_percentage: number;
  notes: string;
  achievements: string;
  blockers: string;
  confirm: true;
}

/** GET /integrations/niyantran/tasks/{id}/preview-submission: what a confirmed submit sends. */
export interface NiyantranSubmissionPreview {
  /** A first submission, or a resubmission after a rejection. */
  action: 'submission' | 'resubmission';
  /** The exact notes Builder would send (REVIEW_PACKET and CODE_PACKET sections). */
  notes: string;
  /**
   * The server's notes digest: SHA-256 of the JSON-encoded notes string (not of the raw notes
   * text). Sent back so the server refuses notes that changed since.
   */
  notes_sha256: string | null;
  github_link: string | null;
  /** provided (a GitHub link typed by the user) or builder_run (the Builder run link). */
  github_link_source: string | null;
  /** The exact JSON payload, when the server shows it. */
  payload: Record<string, unknown> | null;
  method: string | null;
  path: string | null;
  word_count: number;
  /** The accepted coding run the notes describe. */
  coding_run_id: string | null;
  tests: { total: number; passed: number; failed: number } | null;
  changed_files: { path: string; added: number; removed: number }[];
  /** The Niyantran task status when the preview was made. */
  niyantran_status: string | null;
}

/** Body of POST /integrations/niyantran/tasks/{id}/submit (sent only after confirmation). */
export interface NiyantranSubmitRequest {
  confirm: true;
  github_link?: string;
  expected_notes_sha256?: string;
}
