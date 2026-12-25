import type { ModelCallRecord } from './models';

export const PLAN_SECTIONS = {
  task_understanding: 'Task Understanding',
  module_context: 'Module Context',
  execution_plan: 'Execution Plan',
  risks_failure_points: 'Risks / Failure Points',
  what_not_to_do: 'What NOT to do',
  integration_notes: 'Integration Notes',
  ai_augmented_workflow: 'Suggested AI-Augmented Workflow',
} as const;
export type SectionKey = keyof typeof PLAN_SECTIONS;
export type Plan = { schema_version: 'builder-guidance/1.0' } & Record<SectionKey, string>;
export const emptyPlan = (): Plan =>
  ({
    schema_version: 'builder-guidance/1.0',
    ...Object.fromEntries(Object.keys(PLAN_SECTIONS).map((k) => [k, ''])),
  }) as Plan;

export interface TaskInput {
  title: string;
  description: string;
  owner: string;
  module_ids: string[];
  due_date: string | null;
  /**
   * Optional SETU PMC / Niyantran task ID: a reference to that record, never a parallel
   * tracker. Absent from older API responses; omitted in a PATCH it keeps the saved value.
   */
  external_ref?: string | null;
}

/** Backend rule for external_ref (app/schemas/task.py), checked again by the server. */
export const EXTERNAL_REF_MAX = 80;
export const EXTERNAL_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/#-]*$/;
/**
 * The same rule as an HTML `pattern` (valid in the browsers' `v`-flag regex mode). Like the
 * server, it ignores surrounding whitespace, and whitespace alone means "no reference".
 */
export const EXTERNAL_REF_HTML_PATTERN = String.raw`\s*(?:[A-Za-z0-9][A-Za-z0-9._:\/#\-]*\s*)?`;

/** Why a typed reference would be refused, or null when it is blank or valid. */
export function externalRefProblem(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  if (!text) return null;
  if (text.length > EXTERNAL_REF_MAX) return `Use at most ${EXTERNAL_REF_MAX} characters.`;
  if (!EXTERNAL_REF_PATTERN.test(text))
    return 'Start with a letter or digit, then use only letters, digits and . _ : / # -';
  return null;
}

/** The value sent for a typed reference: trimmed, with blank meaning "none". */
export const normalizeExternalRef = (value: string | null | undefined) =>
  (value ?? '').trim() || null;
export interface BuilderTask extends TaskInput {
  id: string;
  creator_id: string;
  assignee_id: string | null;
  mentor_id: string | null;
  status: 'draft' | 'in_progress' | 'submitted' | 'done';
  archived: boolean;
  revision: number;
  plan: Plan | null;
  review_status: 'draft' | 'pending_review' | 'approved' | 'changes_requested';
  active_generation_id: string | null;
  /** The Builder project this task is delivered in. Absent from older API responses. */
  project_id?: string | null;
  /**
   * Why a done task is done (decision 1b (i)), from its latest `task_done_recorded` event.
   * Null for tasks that are not done and for tasks marked done before the evidence rule;
   * absent from older API responses.
   */
  done_ground?: DoneGround | null;
  done_reason?: string | null;
  done_recorded_at?: string | null;
  /** Evidence origin of the accepted run behind a `verified_run` ground. */
  done_completion_origin?: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * The three grounds for marking a task done (decision 1b (i)):
 * - `verified_run`: an accepted run of the current plan whose completion is verified;
 * - `done_without_coding`: with a reason, only for a task that has no coding run;
 * - `done_not_verified`: with a reason, only while the task's repository is not verification-ready.
 */
export type DoneGround = 'verified_run' | 'done_without_coding' | 'done_not_verified';
export interface DoneGroundOption {
  ground: DoneGround;
  label: string;
  available: boolean;
  reason_required: boolean;
  unavailable_reason: string | null;
  /** D-A15, on `verified_run` only: the spec's accepted stories, for a task whose active spec has approved stories. */
  stories?: { accepted: number; total: number; text: string };
}
/** GET /tasks/{id}/done-options: which grounds the server allows for this task now. */
export interface DoneOptions {
  task_id: string;
  task_revision: number;
  status: BuilderTask['status'];
  plan_approved: boolean;
  has_coding_runs: boolean;
  repository_id: string | null;
  repository_verification_ready: boolean | null;
  accepted_verified_run: { run_id: string; completion_status: string; completion_origin: string | null } | null;
  can_mark_done: boolean;
  cannot_mark_done_reasons: string[];
  grounds: DoneGroundOption[];
  current: { ground: DoneGround; reason: string | null; recorded_at: string } | null;
}
/** The `done` field of a task PATCH, sent only on the transition to done. */
export interface TaskDoneRequest {
  ground: DoneGround;
  reason?: string | null;
}
/** Body of "Create project from task"; the backend creates it for the acting builder. */
export interface TaskProjectDraft {
  name: string;
  description: string;
  language: string;
  framework: string;
}
export interface ModuleContext {
  id: string;
  name: string;
  purpose: string;
  current_state: string;
  verification: string;
  owner: string;
  owner_source: string;
  inputs: string[];
  outputs: string[];
  dependencies: string[];
  boundaries: string[];
}
export interface Registry {
  registry_version: string;
  schema_version: string;
  scope: string;
  modules: ModuleContext[];
}
export interface GuidanceAttempt {
  id: string;
  task_id: string;
  status: 'running' | 'succeeded' | 'failed' | 'stale';
  provider: string;
  model: string | null;
  schema_version: string;
  template_version: string;
  base_revision: number;
  input_snapshot: Record<string, unknown>;
  output: Plan | null;
  error_code: string | null;
  error_message: string | null;
  duration_ms: number | null;
  created_at: string;
  completed_at: string | null;
  /** WS16: the model-call/1 record of a Claude or OpenAI guidance call; null for Gemini and the doubles. */
  model_call?: ModelCallRecord | null;
}
export type RecordKind =
  'learning' | 'ai_experiment' | 'test_case' | 'defect' | 'submission' | 'mentor_comment';
export type RecordData = { kind: RecordKind; title: string } & Record<string, string | number>;
export interface TaskRecord {
  id: string;
  task_id: string;
  author_id: string;
  kind: RecordKind;
  data: RecordData;
  revision: number;
  review_status: string;
  created_at: string;
  updated_at: string;
}
export interface TaskEvent {
  id: string;
  actor_id: string;
  action: string;
  task_revision: number;
  data: Record<string, unknown>;
  created_at: string;
}

/**
 * A coding run started from a task (GET /coding/runs?task_id=<id>): only runs the viewer
 * owns or reviews. Fields newer than the original run summary are optional.
 */
export interface TaskCodingRun {
  id: string;
  owner_id: string;
  reviewer_id: string;
  revision: number;
  status: string;
  created_at: string;
  updated_at: string;
  task_ref: string;
  repository_id: string;
  goal: string;
  task_id?: string | null;
  project_id?: string | null;
  /** 1 for the first attempt; revisions count up (5 at most). */
  attempt_number?: number | null;
  /** The distinct reviewer's decision, or null until reviewed. */
  review_decision?: 'accept' | 'reject' | 'request_revision' | null;
  /** The task revision whose approved plan the run implements. */
  task_revision?: number | null;
}
