import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Code2, Download, FileJson, FolderGit2, Link2, Save, Sparkles, Unlink } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AccountSelect, type KnownAccount } from '../components/common/AccountSelect';
import { Button } from '../components/common/Button';
import { ButtonLink } from '../components/common/ButtonLink';
import { FIELD_LABEL_CLASS } from '../components/common/fieldStyles';
import { TaskCommandBar } from '../components/commands/TaskCommandBar';
import { useTaskDocumentCommands } from '../components/docs/documentCommands';
import { DocumentsPanel } from '../components/docs/DocumentsPanel';
import { ExportFormats } from '../components/docs/ExportFormats';
import { NiyantranPanel } from '../components/niyantran/NiyantranPanel';
import { SPEC_TITLE_ID, SpecPanel } from '../components/specs/SpecPanel';
import { useTaskSpecCommands } from '../components/specs/specCommands';
import {
  HolderMarker,
  JUMP_LABELS,
  RouteRail,
  TurnBand,
  holderText,
  initialsOf,
  jumpToStation,
  runTurn,
  stampLine,
  taskRoute,
  type RouteStation,
  type StationKey,
} from '../components/route';
import { DoneGroundRecord } from '../components/tasks/DoneGroundChip';
import { doneChip } from '../components/tasks/doneGround';
import { MarkDoneDialog } from '../components/tasks/MarkDoneDialog';
import { TaskFields, inputClass, labelClass, moduleFacts } from '../components/tasks/TaskFields';
import { TaskRecords, recordDefinitions } from '../components/tasks/TaskRecords';
import { dayText, sentenceCase, shortName, whenText } from '../components/tasks/format';
import { modelCallSummary } from '../components/models/modelText';
import { ApiError, projectsApi } from '../services/api';
import { codingStatus } from '../services/coding';
import { isNiyantranRef } from '../services/niyantran';
import { downloadStatusSnapshot } from '../services/statusSnapshot';
import { rankProjectsForTask, tasksApi } from '../services/tasks';
import {
  CANDIDATE_QUERY_MIN,
  personLabel,
  sameEmail,
  searchBuilders,
  searchBuildersAndCandidates,
  usersApi,
} from '../services/users';
import type { Project } from '../types';
import type { NiyantranTaskStatus } from '../types/niyantran';
import type { DirectoryAccount, TaskPeople, TaskPerson } from '../types/users';
import {
  BuilderTask,
  emptyPlan,
  GuidanceAttempt,
  normalizeExternalRef,
  PLAN_SECTIONS,
  Plan,
  Registry,
  SectionKey,
  TaskCodingRun,
  TaskDoneRequest,
  TaskEvent,
  TaskInput,
  TaskProjectDraft,
  TaskRecord,
} from '../types/tasks';

export const inputOf = (t: BuilderTask): TaskInput => ({
  title: t.title,
  description: t.description,
  owner: t.owner,
  module_ids: t.module_ids,
  due_date: t.due_date,
  // Older servers neither return nor accept the PMC reference: send it back only when the
  // server returned it (or the user types one).
  ...(t.external_ref !== undefined ? { external_ref: t.external_ref } : {}),
});
/** Brief fields as the server would store them (a typed PMC reference is trimmed). */
export const savedForm = (input: TaskInput) =>
  JSON.stringify({ ...input, external_ref: normalizeExternalRef(input.external_ref) });

/** A flat sheet on the desk: one rule, no shadow. */
const sheet = 'rounded-lg border border-surface-800 bg-surface-900 p-4 sm:p-5';
const hint = 'text-sm text-surface-300';

// ------------------------------------------------------------------ page building blocks

/**
 * A route station's section on the task page: its number on the route (a real sequence),
 * a plain heading whose id is the route's jump target, and its content. The number hangs in
 * the margin so headings and content line up.
 */
export function Station({
  n,
  id,
  title,
  action,
  testId,
  className = '',
  children,
}: {
  n: number;
  /** station-<key>: RouteStation.targetId, where the rail and the turn band jump to. */
  id: string;
  title: ReactNode;
  /** At most one control beside the heading (for example Generate guidance or Refresh runs). */
  action?: ReactNode;
  testId?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} data-testid={testId} className={`min-w-0 space-y-4 ${className}`.trim()}>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        {/* The space keeps "4 Delivery project" apart in the heading's text; flex gap lays it out. */}
        <h2 id={id} className="flex min-w-0 items-baseline gap-3 text-xl font-semibold text-white">
          <span className="w-5 shrink-0 text-base font-bold tabular-nums text-surface-400">{n}</span>{' '}
          <span className="min-w-0 break-words">{title}</span>
        </h2>
        {action && <div className="flex flex-wrap items-center gap-2 sm:pl-8">{action}</div>}
      </div>
      <div className="min-w-0 space-y-4 sm:pl-8">{children}</div>
    </section>
  );
}

/** One label/value fact ("Attempt 2"), instead of a middle-dot string. */
function Fact({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-wrap gap-x-1.5">
      <dt className="text-surface-400">{label}</dt>
      <dd className="min-w-0 break-words text-surface-200">{children}</dd>
    </div>
  );
}

/** The outcome of the viewer's last action, shown where they acted. Errors say what to do. */
function Notices({ error, notice }: { error: string; notice: string }) {
  if (!error && !notice) return null;
  return (
    <div className="space-y-2">
      {error && (
        <p role="alert" className="rounded-md border border-rose-800 bg-rose-950/30 px-4 py-3 text-sm text-rose-200">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-md border border-surface-700 bg-surface-900 px-4 py-3 text-sm text-surface-100">
          {notice}
        </p>
      )}
    </div>
  );
}

const capitalFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// ------------------------------------------------------------------ plan review provenance

export interface PlanReviewProvenance {
  /** Who recorded the latest plan review, and what they decided. */
  text: string;
  /** Present when that review is a self-approval or no mentor can review independently. */
  warning: string | null;
  /** The decision in words ("approved", "changes requested"). */
  decision: string;
  approved: boolean;
  /** "you", the reviewer's recorded name ("Name <email>") or a short account ID. */
  reviewer: string;
  /** The viewer recorded this review. */
  you: boolean;
  /** The role the review was recorded in ("assigned mentor", "task creator", …). */
  role: string;
  /** The task revision the review was recorded at. */
  revision: number;
  /** When it was recorded (server time). */
  at: string;
  /** The reviewer's comment, when one was recorded. */
  comment: string | null;
}

/**
 * The latest recorded plan review from the task's own audit events. The server records
 * `self_review` when the reviewer created the task or saved its current plan: an honest
 * record, but not separation of duties, so it is labelled here whatever the reviewer's
 * role. Reviews recorded before that flag existed fall back to "the creator approved",
 * also regardless of who the mentor is, so a creator assigned as mentor is still flagged.
 */
export function planReviewProvenance(
  task: Pick<BuilderTask, 'creator_id' | 'mentor_id'>,
  events: TaskEvent[],
  userId: string | undefined,
  /** "Name <email>" of an account, when known; otherwise its short ID is shown. */
  nameOf?: (accountId: string) => string | null,
): PlanReviewProvenance | null {
  let latest: TaskEvent | undefined;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    if (events[i].action === 'plan_reviewed') {
      latest = events[i];
      break;
    }
  }
  if (!latest) return null;
  const data = latest.data ?? {};
  const decision = String(data.decision ?? 'unknown').split('_').join(' ');
  const you = latest.actor_id === userId;
  const who = you ? 'you' : (nameOf?.(latest.actor_id) ?? `account ${latest.actor_id.slice(0, 8)}`);
  const byCreator = latest.actor_id === task.creator_id;
  const byMentor = latest.actor_id === task.mentor_id;
  // The role the server recorded at review time; older events have none.
  const recorded =
    data.reviewer_role === 'mentor'
      ? 'assigned mentor'
      : data.reviewer_role === 'creator'
        ? 'task creator'
        : null;
  const role =
    byCreator && byMentor
      ? 'task creator and assigned mentor'
      : (recorded ?? (byMentor ? 'assigned mentor' : byCreator ? 'task creator' : 'reviewer'));
  const when = new Date(latest.created_at).toLocaleString();
  const text = `Latest plan review: ${decision} by ${who} (${role}) · revision ${latest.task_revision} · ${when}.`;
  let warning: string | null = null;
  if (data.decision === 'approved' && (data.self_review === true || byCreator)) {
    if (!byCreator)
      warning =
        'Self-approval: the approving account also saved the plan it approved. This is not separation of duties; ask a mentor who did not write the plan to review it.';
    else if (byMentor)
      warning =
        'Self-approval: the task creator approved their own plan while also assigned as its mentor. This is not separation of duties; assign a different mentor for an independent plan review.';
    else if (task.mentor_id)
      warning =
        'Self-approval: the task creator approved their own plan. This is not separation of duties; ask the assigned mentor to review it for an independent decision.';
    else
      warning =
        'Self-approval: the task creator approved their own plan and no mentor is assigned. Assign a mentor for an independent plan review.';
  }
  const comment = typeof data.comment === 'string' && data.comment.trim() ? data.comment : null;
  return {
    text,
    warning,
    decision,
    approved: data.decision === 'approved',
    reviewer: who,
    you,
    role,
    revision: latest.task_revision,
    at: latest.created_at,
    comment,
  };
}

/** Why Approve plan and Request plan changes are unavailable, or null when they can be used. */
export function reviewBlocker(
  task: Pick<BuilderTask, 'plan' | 'archived' | 'active_generation_id'>,
  state: { dirty: boolean; comment: string },
): string | null {
  if (!task.plan) return 'There is no saved plan to review yet.';
  if (task.archived) return 'Restore the archived task first.';
  if (state.dirty) return 'Save or reload your unsaved edits first.';
  if (task.active_generation_id) return 'Wait for the running guidance request to finish.';
  if (!state.comment.trim()) return 'Write a review comment to approve the plan or request changes.';
  return null;
}

/** Why "Start coding" is unavailable; empty when coding can start. Mirrors the server rules. */
export function startCodingBlockers(
  task: Pick<BuilderTask, 'review_status' | 'project_id' | 'archived'>,
  viewer: { canEdit: boolean; candidate?: boolean; dirty?: boolean },
): string[] {
  const reasons: string[] = [];
  if (task.review_status !== 'approved')
    reasons.push(
      `Approve the plan first (review status: ${task.review_status.split('_').join(' ')}).`,
    );
  if (!task.project_id) reasons.push('Link or create a delivery project first.');
  if (task.archived) reasons.push('Restore the archived task first.');
  if (viewer.candidate) reasons.push('Coding runs are started by builder accounts.');
  else if (!viewer.canEdit)
    reasons.push('Only the task owner or the assigned builder can start coding.');
  if (viewer.dirty) reasons.push('Save or reload your unsaved edits first.');
  return reasons;
}

/** The project name the server recorded when the current link was made (or null). */
export function recordedProjectName(events: TaskEvent[], projectId?: string | null) {
  let latest: TaskEvent | null = null;
  for (const e of events)
    if (
      e.action === 'project_linked' &&
      projectId &&
      e.data.project_id === projectId &&
      (!latest || e.task_revision > latest.task_revision)
    )
      latest = e;
  const name = latest?.data.project_name;
  return typeof name === 'string' && name ? name : null;
}

// ------------------------------------------------------------------ 4 Delivery project

export type ProjectsStatus = 'loading' | 'ready' | 'error' | 'skipped';
export interface ProjectMessage {
  kind: 'notice' | 'error';
  text: string;
  /** Offer a reload: a revision conflict, or an outcome that may still be pending. */
  reload?: boolean;
}
const LANGUAGES: [string, string][] = [
  ['python', 'Python'],
  ['typescript', 'TypeScript'],
  ['javascript', 'JavaScript'],
  ['go', 'Go'],
  ['rust', 'Rust'],
];
const FRAMEWORKS: [string, string][] = [
  ['fastapi', 'FastAPI'],
  ['react', 'React'],
  ['express', 'Express'],
  ['node', 'Node.js Clean'],
  ['vanilla', 'Vanilla'],
];

export interface DeliveryProjectPanelProps {
  task: BuilderTask;
  canEdit: boolean;
  candidate: boolean;
  /** Busy, archived or unsaved edits: link, create and unlink are unavailable. */
  locked: boolean;
  dirty: boolean;
  /** The viewer's own projects; only these can be linked or opened. */
  projects: Project[] | null;
  projectsStatus: ProjectsStatus;
  projectsError: string;
  recordedName: string | null;
  message: ProjectMessage | null;
  /** The plan approval in effect is a self-approval (see planReviewProvenance). */
  selfApprovalWarning?: string | null;
  onLink: (projectId: string) => void;
  onCreate: (draft: TaskProjectDraft) => void;
  onUnlink: () => void;
  onReload: () => void;
}

/**
 * Station 4, task <-> delivery project. Only the task's editors see link controls, and only
 * their own projects are offered. Anyone else sees at most a name the server returned: never
 * files. Start coding lives here, disabled with each reason until the route allows it.
 */
export function DeliveryProjectPanel({
  task,
  canEdit,
  candidate,
  locked,
  dirty,
  projects,
  projectsStatus,
  projectsError,
  recordedName,
  message,
  selfApprovalWarning = null,
  onLink,
  onCreate,
  onUnlink,
  onReload,
}: DeliveryProjectPanelProps) {
  const linkedId = task.project_id || null;
  const owned = (linkedId && projects?.find((p) => p.id === linkedId)) || null;
  const ranked = useMemo(
    () =>
      rankProjectsForTask(task, projects || []).filter((entry) => entry.project.id !== linkedId),
    [task.title, task.description, projects, linkedId],
  );
  const suggested = ranked.filter((entry) => entry.score > 0);
  const others = ranked.filter((entry) => entry.score === 0);
  const [selected, setSelected] = useState('');
  const choice = ranked.some((entry) => entry.project.id === selected)
    ? selected
    : suggested[0]?.project.id || '';
  const [draft, setDraft] = useState<TaskProjectDraft>(() => ({
    name: task.title.slice(0, 120),
    description: task.description.slice(0, 2000),
    language: 'python',
    framework: 'fastapi',
  }));
  const blockers = startCodingBlockers(task, { canEdit, candidate, dirty });
  const option = (entry: (typeof ranked)[number]) => (
    <option key={entry.project.id} value={entry.project.id}>
      {entry.project.name} ({entry.project.language} / {entry.project.framework})
      {entry.matches.length ? ` — shared words: ${entry.matches.join(', ')}` : ''}
    </option>
  );
  const controls = (
    <div className="mt-4 grid gap-6 lg:grid-cols-2">
      <form
        aria-labelledby="link-existing-title"
        className="min-w-0 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (choice) onLink(choice);
        }}
      >
        <h3 id="link-existing-title" className="text-base font-semibold text-white">
          Link existing project
        </h3>
        {projectsStatus === 'loading' && (
          <p role="status" className={hint}>
            Loading your projects…
          </p>
        )}
        {projectsStatus === 'error' && (
          <p role="alert" className="text-sm text-rose-300">
            Your projects could not load: {projectsError}
          </p>
        )}
        {projectsStatus === 'ready' && ranked.length === 0 && (
          <p className={hint}>
            No other project of yours is available. Create one from this task instead.
          </p>
        )}
        <label className={labelClass}>
          Your projects
          <select
            className={inputClass}
            value={choice}
            disabled={locked || ranked.length === 0}
            onChange={(e) => setSelected(e.target.value)}
          >
            {!choice && <option value="">Choose a project…</option>}
            {suggested.length > 0 && (
              <optgroup label="Suggested: shares words with this task">
                {suggested.map(option)}
              </optgroup>
            )}
            {others.length > 0 && (
              <optgroup label={suggested.length ? 'Other projects' : 'Your projects'}>
                {others.map(option)}
              </optgroup>
            )}
          </select>
        </label>
        <p className={hint}>
          Suggestions compare words in the task title and description with each project's name
          and description. No AI is used.
        </p>
        <Button
          type="submit"
          variant="secondary"
          disabled={locked || !choice}
          aria-describedby={!locked && !choice && ranked.length > 0 ? 'link-project-reason' : undefined}
          icon={<Link2 className="h-4 w-4" />}
        >
          {linkedId ? 'Switch to selected project' : 'Link selected project'}
        </Button>
        {/* The lock reasons (archived, unsaved edits) are said once below the two forms. */}
        {!locked && !choice && ranked.length > 0 && (
          <p id="link-project-reason" className={hint}>
            Choose a project above to link it.
          </p>
        )}
      </form>
      <form
        aria-labelledby="create-project-title"
        className="min-w-0 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.name.trim()) onCreate(draft);
        }}
      >
        <h3 id="create-project-title" className="text-base font-semibold text-white">
          Create project from task
        </h3>
        <label className={labelClass}>
          Project name
          <input
            className={inputClass}
            required
            maxLength={120}
            value={draft.name}
            disabled={locked}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <label className={labelClass}>
          Project description
          <textarea
            className={`${inputClass} resize-y`}
            rows={3}
            maxLength={2000}
            value={draft.description}
            disabled={locked}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>
            Language
            <select
              className={inputClass}
              value={draft.language}
              disabled={locked}
              onChange={(e) => setDraft({ ...draft, language: e.target.value })}
            >
              {LANGUAGES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Framework
            <select
              className={inputClass}
              value={draft.framework}
              disabled={locked}
              onChange={(e) => setDraft({ ...draft, framework: e.target.value })}
            >
              {FRAMEWORKS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className={hint}>
          Creates a project owned by you, with a starter README, and links it to this task.
        </p>
        <Button
          type="submit"
          variant="secondary"
          disabled={locked || !draft.name.trim()}
          icon={<FolderGit2 className="h-4 w-4" />}
        >
          Create and link project
        </Button>
      </form>
    </div>
  );
  return (
    <Station n={4} id="station-project" title="Delivery project">
      <div className={sheet}>
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <p className="max-w-prose text-sm text-surface-300">
            A record of the Builder project this task is delivered in. Coding runs start from
            the approved plan and work on the operator-enrolled repository chosen at intake,
            not on this project&apos;s files. Accepted changes are not yet written back into
            this project.
          </p>
          <div className="shrink-0 md:max-w-xs">
            {blockers.length === 0 ? (
              <ButtonLink
                to={`/coding?task=${encodeURIComponent(task.id)}`}
                icon={<Code2 className="h-4 w-4" />}
              >
                Start coding
              </ButtonLink>
            ) : (
              <>
                <Button
                  disabled
                  aria-describedby="start-coding-blockers"
                  icon={<Code2 className="h-4 w-4" />}
                >
                  Start coding
                </Button>
                <ul
                  id="start-coding-blockers"
                  className="mt-2 list-disc space-y-1 pl-5 text-sm text-surface-300"
                >
                  {blockers.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </>
            )}
            {selfApprovalWarning && task.review_status === 'approved' && (
              <p
                role="note"
                data-testid="start-coding-self-approval"
                className="mt-2 rounded-md border border-amber-700/60 bg-amber-950/30 p-2 text-sm text-amber-200"
              >
                {selfApprovalWarning}
              </p>
            )}
          </div>
        </div>
        {linkedId ? (
          <div
            data-testid="linked-project"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-surface-800 pt-4"
          >
            <div className="min-w-0 text-sm">
              <p className="text-surface-400">Linked project</p>
              {owned ? (
                <>
                  <p className="break-words text-base font-semibold text-white">{owned.name}</p>
                  <p className="text-surface-300">
                    {owned.language} / {owned.framework}
                  </p>
                </>
              ) : (
                <>
                  <p className="break-words text-base font-semibold text-white">
                    {recordedName ?? `Project ${linkedId.slice(0, 8)}`}
                  </p>
                  <p className="text-surface-300">
                    {projectsStatus === 'loading'
                      ? 'Checking your projects…'
                      : projectsStatus === 'error'
                        ? 'Your projects could not load, so the workspace link is unavailable.'
                        : 'This project belongs to another account. Only its owner can open its files.'}
                    {recordedName ? ' Name as recorded when it was linked.' : ''}
                  </p>
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {owned && (
                <ButtonLink to={`/workspace?project=${encodeURIComponent(owned.id)}`} variant="outline">
                  Open in Builder Workspace
                </ButtonLink>
              )}
              {canEdit && (
                <Button
                  variant="outline"
                  disabled={locked}
                  onClick={onUnlink}
                  icon={<Unlink className="h-4 w-4" />}
                >
                  Unlink project
                </Button>
              )}
            </div>
          </div>
        ) : (
          <p className="mt-4 border-t border-surface-800 pt-4 text-sm text-surface-300">
            No delivery project is linked yet.
            {!canEdit && ' The task owner or assigned builder links one.'}
          </p>
        )}
        {message && (
          <div
            role={message.kind === 'error' ? 'alert' : 'status'}
            className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3 text-sm ${
              message.kind === 'error'
                ? 'border-rose-800 bg-rose-950/30 text-rose-200'
                : 'border-surface-700 bg-surface-950 text-surface-100'
            }`}
          >
            <span>{message.text}</span>
            {message.reload && (
              <Button variant="outline" size="sm" onClick={onReload}>
                Reload task
              </Button>
            )}
          </div>
        )}
        {canEdit && (
          <>
            {task.archived && (
              <p className="mt-4 text-sm text-amber-200">
                Restore the archived task to change its delivery project.
              </p>
            )}
            {dirty && !task.archived && (
              <p className="mt-4 text-sm text-amber-200">
                Save or reload your unsaved edits before changing the delivery project.
              </p>
            )}
            {linkedId ? (
              <details className="mt-4">
                <summary className="cursor-pointer text-sm font-medium text-brand-300">
                  Change delivery project
                </summary>
                {controls}
              </details>
            ) : (
              controls
            )}
          </>
        )}
      </div>
    </Station>
  );
}

// ------------------------------------------------------------------ 5 Coding runs, 6 Review

export type CodingRunsState =
  | { status: 'loading' }
  | { status: 'ready'; runs: TaskCodingRun[] }
  | { status: 'unavailable'; message: string }
  | { status: 'error'; message: string };

const REVIEW_DECISIONS: Record<string, string> = {
  accept: 'accepted',
  reject: 'rejected',
  request_revision: 'revision requested',
};

/** Coding-run times may come without an offset (SQLite); the server writes UTC. */
export function runDate(value: string): Date | null {
  const zoned = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(value);
  const date = new Date(zoned ? value : value + 'Z');
  return Number.isNaN(date.getTime()) ? null : date;
}
export const runTime = (value: string) => runDate(value)?.toLocaleString() ?? value;

/** A list state from a failed GET /coding/runs?task_id: an unconfigured runtime is not an error. */
export function codingRunsFailure(error: unknown): CodingRunsState {
  const code = error instanceof ApiError ? error.data?.code : undefined;
  if (error instanceof ApiError && error.status === 503 && code === 'setup_failed')
    return {
      status: 'unavailable',
      message: 'The Coding Runtime is not configured on this server, so no coding runs are listed.',
    };
  return { status: 'error', message: (error as Error).message };
}

/** Why some runs of this task are not listed: the server lists only runs the viewer owns or reviews. */
export function hiddenRunsText(count: number): string | null {
  if (count <= 0) return null;
  return count === 1
    ? "This task's history records a coding run that you neither own nor review. Only its owner and reviewer can open it."
    : `This task's history records ${count} coding runs that you neither own nor review. Only their owners and reviewers can open them.`;
}

/**
 * Station 5: runs started from this task (status, whose turn, attempt, review decision, last
 * update) with links to the Coding page. The server lists only runs the viewer owns or reviews,
 * so an empty list says exactly that, never "no runs".
 */
export function TaskCodingRuns({
  state,
  onRefresh,
  viewerId,
  nameOf,
  hidden = 0,
  earlierPlan,
}: {
  state: CodingRunsState;
  onRefresh: () => void;
  /** The viewer: each run then says whose turn it is. */
  viewerId?: string | null;
  nameOf?: (accountId: string) => string | null;
  /** Runs this task's history records that the list does not include. */
  hidden?: number;
  /** Listed runs started for an earlier version of the plan (TaskRoute.earlierPlanRuns). */
  earlierPlan?: ReadonlySet<string>;
}) {
  const hiddenText = hiddenRunsText(hidden);
  return (
    <Station
      n={5}
      id="station-coding"
      title="Coding runs"
      testId="task-coding-runs"
      action={
        <Button variant="outline" size="sm" disabled={state.status === 'loading'} onClick={onRefresh}>
          Refresh runs
        </Button>
      }
    >
      <div className={sheet}>
        <p className="max-w-prose text-sm text-surface-300">
          Runs started from this task that you own or review. Their plans, diffs, tests and
          reviews are on the Coding page.
        </p>
        {state.status === 'loading' && (
          <p role="status" className={`mt-4 ${hint}`}>
            Loading coding runs…
          </p>
        )}
        {state.status === 'unavailable' && <p className={`mt-4 ${hint}`}>{state.message}</p>}
        {state.status === 'error' && (
          <p role="alert" className="mt-4 text-sm text-rose-300">
            Coding runs could not load: {state.message}
          </p>
        )}
        {state.status === 'ready' && state.runs.length === 0 && (
          <div className="mt-4 space-y-1">
            <p className="text-base text-white">No coding runs that you own or review yet.</p>
            <p className={hint}>Runs owned and reviewed by other people are not listed here.</p>
          </div>
        )}
        {hiddenText && <p className={`mt-3 ${hint}`}>{hiddenText}</p>}
        {state.status === 'ready' && state.runs.length > 0 && (
          <ul aria-label="Coding runs of this task" className="mt-3 divide-y divide-surface-800">
            {state.runs.map((run) => {
              const turn = viewerId ? runTurn(run, viewerId, nameOf) : null;
              return (
                <li key={run.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-3">
                  <div className="min-w-0 space-y-1">
                    <Link
                      to={`/coding?run=${encodeURIComponent(run.id)}`}
                      className="break-words text-base font-medium text-brand-300 hover:underline"
                    >
                      {codingStatus(run.status)}
                    </Link>
                    {turn && (
                      <p className="flex items-center gap-2 text-sm text-surface-200">
                        <HolderMarker state={turn.marker} initials={turn.holder?.initials} size="sm" />
                        {turn.line}
                      </p>
                    )}
                    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      <Fact label="Attempt">{run.attempt_number ?? 'not recorded'}</Fact>
                      <Fact label="Review">
                        {run.review_decision
                          ? REVIEW_DECISIONS[run.review_decision] || run.review_decision
                          : 'not yet reviewed'}
                      </Fact>
                      {run.task_revision ? <Fact label="Plan of task revision">{run.task_revision}</Fact> : null}
                      <Fact label="Updated">{whenText(run.updated_at)}</Fact>
                    </dl>
                    {earlierPlan?.has(run.id) && (
                      <p className="max-w-prose text-sm text-surface-300">
                        Started for an earlier version of the plan, so it doesn’t count for the
                        current one.
                      </p>
                    )}
                  </div>
                  <span className="font-mono text-sm text-surface-400">Run {run.id.slice(0, 8)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Station>
  );
}

/** The review station in one sentence, from the route: whose turn it is or what was recorded. */
export function reviewStationLine(station: RouteStation, candidate: boolean): string {
  switch (station.state) {
    case 'your-turn':
      return `Your turn: ${(station.action ?? 'review the result').replace(/^./, (c) => c.toLowerCase())}.`;
    case 'their-turn':
      return station.holder ? `With ${holderText(station.holder)}.` : 'Waiting for the reviewer.';
    case 'stamped':
    case 'correction':
      return station.note ?? (station.state === 'stamped' ? 'Reviewed.' : 'Sent back.');
    case 'unknown':
      return candidate
        ? "Only a run's owner and its reviewer can see the run and its review."
        : (station.note ?? 'Not known: the coding runs of this task are not loaded.');
    default:
      return 'No coding run is waiting for review.';
  }
}

function ReviewStation({ station, candidate }: { station: RouteStation; candidate: boolean }) {
  const stamp = station.state === 'stamped' || station.state === 'correction' ? stampLine(station) : null;
  return (
    <Station n={6} id="station-review" title="Review">
      <div className={`${sheet} space-y-2`}>
        <p className={`flex items-start gap-3 text-base ${station.state === 'correction' ? 'text-rose-300' : 'text-surface-100'}`}>
          <HolderMarker
            state={station.state}
            initials={station.state === 'your-turn' || station.state === 'their-turn' ? station.holder?.initials : null}
            size="sm"
            flagged={station.flag === 'self-approval'}
            className="mt-0.5"
          />
          <span className="min-w-0">{reviewStationLine(station, candidate)}</span>
        </p>
        {(station.state === 'your-turn' || station.state === 'their-turn') && station.note && (
          <p className="max-w-prose text-sm text-surface-300 sm:pl-8">{station.note}</p>
        )}
        {stamp && <p className="text-sm text-surface-400 sm:pl-8">Recorded: {stamp}</p>}
        <p className="max-w-prose text-sm text-surface-300">
          A person other than the run's owner reviews each coding run on the Coding page and
          accepts it, rejects it or asks for a revision. A local acceptance is not BHIV
          validation.
        </p>
      </div>
    </Station>
  );
}

// ------------------------------------------------------------------ task people and assignment

export type PeopleState =
  | { status: 'loading' }
  /** `refreshing`: a newer read is in flight (for example after an assignment change). */
  | { status: 'ready'; people: TaskPeople; refreshing?: boolean }
  | { status: 'error'; message: string };

/** The assignment form: the emails it will post to /assign ('' removes that assignment). */
export interface AssignmentDraft {
  assignee: string;
  mentor: string;
}

/** Both fields start from the current assignment, so changing one never clears the other. */
export const assignmentDraftOf = (people: TaskPeople | null | undefined): AssignmentDraft => ({
  assignee: people?.assignee?.email ?? '',
  mentor: people?.mentor?.email ?? '',
});

const sameChoice = (draft: string, current: string | null | undefined) =>
  draft ? sameEmail(draft, current) : !current;

/** The draft differs from the saved assignment. */
export const assignmentChanged = (draft: AssignmentDraft, people: TaskPeople) =>
  !sameChoice(draft.assignee, people.assignee?.email) || !sameChoice(draft.mentor, people.mentor?.email);

/** Why the server would refuse the chosen mentor (separation of duties), or null. */
export function mentorProblem(draft: AssignmentDraft, creatorEmail: string | null | undefined): string | null {
  if (!draft.mentor) return null;
  if (sameEmail(draft.mentor, creatorEmail))
    return 'Choose a mentor other than the task creator, so the plan review stays independent.';
  if (sameEmail(draft.mentor, draft.assignee))
    return 'Choose a mentor other than the assignee, so the plan review stays independent.';
  return null;
}

/** Why an account cannot be chosen as the mentor (shown on its option), or null. */
export function mentorUnavailable(
  account: KnownAccount,
  draft: AssignmentDraft,
  creator: Pick<TaskPerson, 'id' | 'email'> | null | undefined,
  viewerId?: string | null,
): string | null {
  if (account.role && account.role !== 'builder') return 'not a builder';
  if (creator && (account.id === creator.id || sameEmail(account.email, creator.email)))
    return account.id === viewerId ? 'you (task creator)' : 'task creator';
  if (draft.assignee && sameEmail(account.email, draft.assignee)) return 'already assignee';
  return null;
}

/** Why an account cannot be chosen as the assignee (the chosen mentor), or null. */
export const assigneeUnavailable = (account: KnownAccount, draft: AssignmentDraft): string | null =>
  draft.mentor && sameEmail(account.email, draft.mentor) ? 'already mentor' : null;

/**
 * "Name <email>" for an account ID: task people first, then accounts looked up by ID
 * (for example earlier mentors in the history). Null when the account is not known.
 */
export function peopleNames(
  people: TaskPeople | null | undefined,
  others: Pick<DirectoryAccount, 'id' | 'email' | 'display_name'>[] = [],
): (accountId: string) => string | null {
  const names = new Map<string, string>();
  for (const account of others) if (account?.id && account.email) names.set(account.id, personLabel(account));
  for (const person of [people?.creator, people?.assignee, people?.mentor])
    if (person?.id && person.email) names.set(person.id, personLabel(person));
  return (accountId) => names.get(accountId) ?? null;
}

export interface TaskPeoplePanelProps {
  task: Pick<BuilderTask, 'creator_id' | 'assignee_id' | 'mentor_id'> & { archived?: boolean };
  people: PeopleState;
  viewerId?: string | null;
  /** Only the task creator changes access. */
  canAssign: boolean;
  draft: AssignmentDraft;
  onDraft: (draft: AssignmentDraft) => void;
  onSubmit: (draft: AssignmentDraft) => void;
  onRetryPeople: () => void;
  /** Busy or archived. */
  locked: boolean;
  /** Unsaved brief or plan edits: assignment waits for them. */
  dirty: boolean;
}

/**
 * Access & mentoring: who created, carries out and mentors the task ("Name <email>"), and for
 * the creator the assignment form. Both pickers start from the current assignment.
 */
export function TaskPeoplePanel({
  task,
  people,
  viewerId,
  canAssign,
  draft,
  onDraft,
  onSubmit,
  onRetryPeople,
  locked,
  dirty,
}: TaskPeoplePanelProps) {
  const ready = people.status === 'ready' ? people.people : null;
  const refreshing = people.status === 'ready' && !!people.refreshing;
  // The task's own IDs decide who is assigned; people only name them (a stale read never does).
  const show = (person: TaskPerson | null | undefined, accountId: string | null) => {
    if (!accountId) return 'Not assigned';
    if (person && person.id === accountId)
      return personLabel(person) + (person.id === viewerId ? ' (you)' : '');
    if (people.status === 'loading' || refreshing) return 'Loading…';
    return `Account ${accountId.slice(0, 8)}`;
  };
  const known = [ready?.assignee, ready?.mentor].filter(Boolean) as TaskPerson[];
  const problem = ready ? mentorProblem(draft, ready.creator?.email) : null;
  const changed = !!ready && assignmentChanged(draft, ready);
  const canSubmit = !!ready && !refreshing && changed && !problem && !locked && !dirty;
  // Why Update assignment waits (the mentor rule itself shows on the Mentor field).
  const assignmentWait = canSubmit || problem
    ? null
    : !ready || refreshing
      ? 'Waiting for the current assignment to load.'
      : dirty
        ? 'Save or reload your unsaved edits first.'
        : locked
          ? task.archived
            ? 'Restore the archived task first.'
            : 'Wait for the current request to finish.'
          : 'Change the assignee or the mentor to update the assignment.';
  const rows: [string, TaskPerson | null | undefined, string | null][] = [
    ['Creator', ready?.creator, task.creator_id],
    ['Assignee', ready?.assignee, task.assignee_id],
    ['Mentor', ready?.mentor, task.mentor_id],
  ];
  return (
    <div className="min-w-0 space-y-4">
      {/* A turn-band jump target ("Go to the assignment"), below the sticky top bar. */}
      <h3 id="task-assignment" className="scroll-mt-20 text-base font-semibold text-white">
        Access & mentoring
      </h3>
      <p className={hint}>
        Assign existing approved accounts. Assignment shares this task and its full evidence
        history.
      </p>
      <dl data-testid="task-people" className="space-y-1 break-words text-sm text-surface-100">
        {rows.map(([role, person, accountId]) => (
          <div key={role}>
            <dt className="inline text-surface-400">{role}: </dt>
            <dd className="inline">{show(person, accountId)}</dd>
          </div>
        ))}
      </dl>
      {people.status === 'error' && (
        <div role="alert" className="space-y-2 rounded-md border border-rose-800 bg-rose-950/30 p-3 text-sm text-rose-200">
          <p>Task people could not load: {people.message}</p>
          {canAssign && <p>The assignment form waits for them, so no assignment is cleared by mistake.</p>}
          <Button variant="outline" onClick={onRetryPeople}>
            Retry
          </Button>
        </div>
      )}
      {canAssign && (
        <form
          aria-label="Task assignment"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) onSubmit(draft);
          }}
        >
          <AccountSelect
            id="task-assignee"
            label="Assignee"
            value={draft.assignee}
            onChange={(value) => onDraft({ ...draft, assignee: value })}
            load={searchBuildersAndCandidates}
            known={known}
            noneLabel="Not assigned"
            disabledReason={(account) => assigneeUnavailable(account, draft)}
            queryHint={(query) =>
              query.trim().length < CANDIDATE_QUERY_MIN
                ? `Builder accounts are listed. Type ${CANDIDATE_QUERY_MIN} or more characters of a name or email to include candidate accounts.`
                : null
            }
            disabled={!ready || locked}
            labelClassName={FIELD_LABEL_CLASS}
            inputClassName={inputClass}
          />
          <AccountSelect
            id="task-mentor"
            label="Mentor"
            value={draft.mentor}
            onChange={(value) => onDraft({ ...draft, mentor: value })}
            load={searchBuilders}
            known={known}
            noneLabel="Not assigned"
            disabledReason={(account) => mentorUnavailable(account, draft, ready?.creator, viewerId)}
            error={problem}
            disabled={!ready || locked}
            labelClassName={FIELD_LABEL_CLASS}
            inputClassName={inputClass}
          />
          <p className={hint}>
            Both fields start with the current assignment; change either one. Choose “Not
            assigned” to remove that assignment.
          </p>
          <p className={hint}>
            The mentor must be a builder and a different account from you (the task creator) and
            from the assignee, so the plan review stays independent.
          </p>
          <Button
            type="submit"
            variant="secondary"
            disabled={!canSubmit}
            aria-describedby={assignmentWait ? 'assignment-reason' : undefined}
          >
            Update assignment
          </Button>
          {assignmentWait && (
            <p id="assignment-reason" className={hint}>
              {assignmentWait}
            </p>
          )}
        </form>
      )}
      <p className="border-t border-surface-800 pt-4 text-sm text-surface-400">
        Candidate access is supervised. Identity and baseline approval are handled by the
        maintainer before account provisioning.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ history

export interface HistoryEntry {
  event: TaskEvent;
  /** One plain sentence: who did what. */
  summary: string;
  /** A review comment recorded with the event, shown as written. */
  comment: string | null;
}

const BRIEF_FIELDS: [string, string][] = [
  ['title', 'title'],
  ['description', 'scope'],
  ['owner', 'owner'],
  ['due_date', 'due date'],
  ['module_ids', 'modules'],
  ['external_ref', 'SETU PMC / Niyantran task ID'],
];
const listText = (items: string[]) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
const quoted = (value: unknown) => (typeof value === 'string' && value.trim() ? `“${value.trim()}”` : '');
const commentOf = (data: Record<string, unknown>) =>
  typeof data.comment === 'string' && data.comment.trim() ? data.comment : null;

/** A task_updated event compared with the previous saved brief: what changed, in words. */
function briefChange(previous: Record<string, unknown> | null, data: Record<string, unknown>): string {
  if (previous && previous.archived !== data.archived && typeof data.archived === 'boolean')
    return data.archived ? 'archived the task' : 'restored the task';
  if (!previous) return 'saved the task brief';
  const changed = BRIEF_FIELDS.filter(
    ([key]) => JSON.stringify(previous[key] ?? null) !== JSON.stringify(data[key] ?? null),
  ).map(([, label]) => `the ${label}`);
  if (previous.status !== data.status && typeof data.status === 'string')
    changed.push(`the status to ${sentenceCase(data.status).toLowerCase()}`);
  return changed.length ? `changed ${listText(changed)}` : 'saved the task brief without changes';
}

/**
 * Readable summaries of the task's audit events, in the order given (oldest first). Each is
 * a sentence with the actor ("Priya Rao approved the plan."); the recorded data stays available
 * as raw JSON beside it. `name` returns "You" for the viewer.
 */
export function historyEntries(events: TaskEvent[], name: (accountId: string) => string): HistoryEntry[] {
  let previous: Record<string, unknown> | null = null;
  return events.map((event) => {
    const data = (event.data ?? {}) as Record<string, unknown>;
    const actor = name(event.actor_id);
    const object = (id: unknown) => {
      if (typeof id !== 'string' || !id) return 'nobody';
      const who = name(id);
      return who === 'You' ? 'you' : who;
    };
    const recordLabel = () => {
      const record = (data.data ?? {}) as Record<string, unknown>;
      const kind = String(data.kind ?? record.kind ?? '');
      const label = recordDefinitions[kind as keyof typeof recordDefinitions]?.label.toLowerCase() ?? 'record';
      const title = quoted(record.title);
      return title ? `${label} ${title}` : label;
    };
    let did: string;
    let comment: string | null = null;
    switch (event.action) {
      case 'task_created':
        did = `${actor} created the task`;
        break;
      case 'task_imported':
        did = `${actor} imported the task from Niyantran`;
        break;
      case 'task_updated':
        did = `${actor} ${briefChange(previous, data)}`;
        break;
      case 'task_assignment_changed':
        did = `${actor} set the assignee to ${object(data.assignee_id)} and the mentor to ${object(data.mentor_id)}`;
        break;
      case 'plan_edited':
        did = `${actor} saved the plan`;
        break;
      case 'guidance_requested':
        did = `${actor} asked Builder to draft guidance`;
        break;
      case 'guidance_completed':
        did =
          data.status === 'succeeded'
            ? `Builder saved a guidance draft for ${object(event.actor_id)}`
            : data.status === 'failed'
              ? `Builder could not draft guidance for ${object(event.actor_id)}${typeof data.error_code === 'string' && data.error_code ? ` (${data.error_code})` : ''}`
              : `A guidance request for ${object(event.actor_id)} ended (${sentenceCase(String(data.status ?? 'unknown')).toLowerCase()})`;
        break;
      case 'guidance_expired':
        did = `A guidance request for ${object(event.actor_id)} expired`;
        break;
      case 'plan_reviewed':
        did =
          data.decision === 'approved'
            ? `${actor} approved the plan${data.self_review === true ? ' (recorded as a self-approval)' : ''}`
            : data.decision === 'changes_requested'
              ? `${actor} requested changes to the plan`
              : `${actor} recorded a plan review (${sentenceCase(String(data.decision ?? 'unknown')).toLowerCase()})`;
        comment = commentOf(data);
        break;
      case 'project_linked':
        did = `${actor} ${data.created === true ? 'created and linked' : 'linked'} the delivery project${
          typeof data.project_name === 'string' && data.project_name ? ` ${data.project_name}` : ''
        }`;
        break;
      case 'project_unlinked':
        did = `${actor} unlinked the delivery project`;
        break;
      case 'record_created':
        did = `${actor} added the ${recordLabel()}`;
        break;
      case 'record_updated':
        did = `${actor} edited the ${recordLabel()}`;
        break;
      case 'submission_reviewed':
        did =
          data.decision === 'approved'
            ? `${actor} accepted a submission`
            : `${actor} asked for changes to a submission`;
        comment = commentOf(data);
        break;
      case 'coding_run_started':
        did = `${actor} started coding run attempt ${typeof data.attempt_number === 'number' ? data.attempt_number : '(not recorded)'}`;
        break;
      case 'niyantran_submitted':
        did = `${actor} ${data.action === 'resubmission' ? 'resubmitted' : 'submitted'} the work to Niyantran`;
        break;
      case 'niyantran_progress_posted':
        did = `${actor} posted a progress note to Niyantran`;
        break;
      default:
        did = `${actor} recorded “${sentenceCase(event.action).toLowerCase()}”`;
    }
    if (['task_created', 'task_imported', 'task_updated'].includes(event.action) && 'archived' in data)
      previous = data;
    return { event, summary: `${did}.`, comment };
  });
}

const ATTEMPT_WORDS: Record<string, string> = {
  running: 'Running',
  succeeded: 'Draft saved',
  failed: 'Failed',
  stale: 'Expired',
};

/**
 * The provider and model of a guidance attempt: a Claude or OpenAI call's record (WS16) as
 * "Claude (Anthropic) · Plan credits · claude-opus-5-5"; otherwise "gemini / gemini-2.5-flash", with
 * `missing` in place of an unrecorded model, as before.
 */
export function guidanceModelText(attempt: Pick<GuidanceAttempt, 'provider' | 'model' | 'model_call'>, missing: string): string {
  return modelCallSummary(attempt.model_call) ?? `${attempt.provider} / ${attempt.model || missing}`;
}

// ------------------------------------------------------------------ the page

export function TaskDetailPage() {
  const { id } = useParams();
  return <TaskWorkspace key={id} id={id || ''} />;
}

/** Where the outcome of the viewer's last action is shown: next to the control they used. */
type Spot = 'page' | 'brief' | 'plan' | 'save' | 'signoff' | 'records' | 'handover';
type RecordTab = 'context' | 'records' | 'history' | 'documents' | 'spec';
const RECORD_TABS: [RecordTab, string][] = [
  ['context', 'Module context'],
  ['records', 'Evidence & mentoring'],
  ['history', 'History & provenance'],
  ['documents', 'Documents'],
  ['spec', 'Spec'],
];
const STATUS_OPTIONS: [BuilderTask['status'], string][] = [
  ['draft', 'Draft'],
  ['in_progress', 'In progress'],
  ['submitted', 'Submitted'],
  ['done', 'Done'],
];
/** What the Niyantran panel last reported: its observed status, and whether it is shown at all. */
type NiyantranReport = { value: NiyantranTaskStatus | null; shown: boolean };

/**
 * Loaded records to start from, for rendering the page without a server (unit tests render
 * statically, where effects never run). The page itself always loads from the API.
 */
export interface TaskWorkspaceSeed {
  task: BuilderTask;
  registry: Registry;
  events?: TaskEvent[];
  people?: TaskPeople;
  runs?: CodingRunsState;
  attempts?: GuidanceAttempt[];
  records?: TaskRecord[];
  projects?: Project[];
}

export function TaskWorkspace({ id, seed }: { id: string; seed?: TaskWorkspaceSeed }) {
  const { user } = useAuth();
  const candidate = user?.role === 'candidate';
  const [task, setTask] = useState<BuilderTask | null>(seed?.task ?? null);
  const [draft, setDraft] = useState<TaskInput | null>(seed ? inputOf(seed.task) : null);
  const [status, setStatus] = useState<BuilderTask['status']>(seed?.task.status ?? 'draft');
  const [plan, setPlan] = useState<Plan>(seed?.task.plan ?? emptyPlan());
  const [registry, setRegistry] = useState<Registry | null>(seed?.registry ?? null);
  const [attempts, setAttempts] = useState<GuidanceAttempt[]>(seed?.attempts ?? []);
  const [records, setRecords] = useState<TaskRecord[]>(seed?.records ?? []);
  const [events, setEvents] = useState<TaskEvent[]>(seed?.events ?? []);
  // The route reads stamps and run starts from the history, so it waits for the first read.
  const [eventsLoaded, setEventsLoaded] = useState(!!seed?.events);
  // ?tab=spec (a spec review notification links there) opens the Spec tab.
  const [params] = useSearchParams();
  const tabParam = params.get('tab');
  const [tab, setTab] = useState<RecordTab>(tabParam === 'spec' ? 'spec' : 'records');
  // Once opened, the Documents tab stays mounted (hidden on the other tabs), so a running document
  // job keeps its status and polling while the person reads another tab (review fix G29).
  const [documentsOpened, setDocumentsOpened] = useState(false);
  if (tab === 'documents' && !documentsOpened) setDocumentsOpened(true);
  // The Spec tab stays mounted the same way, so a model draft in flight keeps its status.
  const [specOpened, setSpecOpened] = useState(false);
  if (tab === 'spec' && !specOpened) setSpecOpened(true);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [spot, setSpot] = useState<Spot>('page');
  const [reviewComment, setReviewComment] = useState('');
  const [assignment, setAssignment] = useState<AssignmentDraft>(() => assignmentDraftOf(seed?.people));
  const [people, setPeople] = useState<PeopleState>(
    seed?.people ? { status: 'ready', people: seed.people } : { status: 'loading' },
  );
  // Accounts named in the history that are no longer task people (looked up by ID).
  const [historyAccounts, setHistoryAccounts] = useState<DirectoryAccount[]>([]);
  const [projects, setProjects] = useState<Project[] | null>(seed?.projects ?? null);
  const [projectsStatus, setProjectsStatus] = useState<ProjectsStatus>(seed?.projects ? 'ready' : 'loading');
  const [projectsError, setProjectsError] = useState('');
  const [projectMessage, setProjectMessage] = useState<ProjectMessage | null>(null);
  const [codingRuns, setCodingRuns] = useState<CodingRunsState>(seed?.runs ?? { status: 'loading' });
  const [niyantran, setNiyantran] = useState<NiyantranReport | null>(null);
  // null: the brief follows the task (open until a plan exists); otherwise the viewer's choice.
  const [briefOpen, setBriefOpen] = useState<boolean | null>(null);
  // Stations already stamped when the viewer's own last action started: what it newly stamps plays the stamp.
  const [stampBase, setStampBase] = useState<StationKey[] | null>(null);
  // "Mark this task done": saving "Done" as the status asks why first (decision 1b (i)).
  const [doneDialog, setDoneDialog] = useState(false);
  const live = useRef(true);
  const requestSequence = useRef(0);
  const projectSequence = useRef(0);
  const runsSequence = useRef(0);
  const peopleSequence = useRef(0);
  const stampedNow = useRef<StationKey[]>([]);
  const canEdit =
    !!task &&
    user?.role !== 'candidate' &&
    [task.creator_id, task.assignee_id].includes(user?.id || '');
  const canReview =
    !!task &&
    user?.role !== 'candidate' &&
    [task.creator_id, task.mentor_id].includes(user?.id || '');
  const dirtyTask =
    !!task &&
    !!draft &&
    (savedForm(draft) !== savedForm(inputOf(task)) || status !== task.status);
  const dirtyPlan = !!task && JSON.stringify(plan) !== JSON.stringify(task.plan || emptyPlan());
  const dirty = dirtyTask || dirtyPlan;
  const acceptTask = (value: BuilderTask, preserve?: 'task' | 'plan') => {
    setTask(value);
    if (preserve !== 'task') {
      setDraft(inputOf(value));
      setStatus(value.status);
    } else if (status === task?.status) {
      // Keep deliberate status edits, but accept server transitions after a plan save.
      setStatus(value.status);
    }
    if (preserve !== 'plan') setPlan(value.plan || emptyPlan());
  };
  const extras = async () => {
    const values = await Promise.all([
      tasksApi.attempts(id),
      tasksApi.records(id),
      tasksApi.events(id),
    ]);
    if (!live.current) return;
    setAttempts(values[0]);
    setRecords(values[1]);
    setEvents(values[2]);
    setEventsLoaded(true);
  };
  // The viewer's own projects: the only ones they may link or open. Failure is not fatal.
  const loadProjects = async () => {
    const seq = ++projectSequence.current;
    if (user?.role === 'candidate') {
      setProjectsStatus('skipped');
      return;
    }
    setProjectsStatus('loading');
    try {
      const list = await projectsApi.list();
      if (!live.current || seq !== projectSequence.current) return;
      setProjects(list);
      setProjectsStatus('ready');
      setProjectsError('');
    } catch (e) {
      if (!live.current || seq !== projectSequence.current) return;
      setProjectsStatus('error');
      setProjectsError((e as Error).message);
    }
  };
  // Coding runs started from this task (builder accounts only); failure is not fatal.
  const loadCodingRuns = async () => {
    const seq = ++runsSequence.current;
    if (user?.role === 'candidate') return;
    setCodingRuns({ status: 'loading' });
    try {
      const runs = await tasksApi.codingRuns(id);
      if (!live.current || seq !== runsSequence.current) return;
      setCodingRuns({ status: 'ready', runs });
    } catch (e) {
      if (!live.current || seq !== runsSequence.current) return;
      setCodingRuns(codingRunsFailure(e));
    }
  };
  const reload = async () => {
    const seq = ++requestSequence.current;
    setBusy(true);
    setError('');
    setSpot('page');
    setStampBase(null);
    setProjectMessage(null);
    void loadProjects();
    void loadCodingRuns();
    try {
      // GET task performs expired-request recovery before the other reads.
      const current = await tasksApi.get(id);
      const modules = await tasksApi.registry();
      if (!live.current || seq !== requestSequence.current) return;
      acceptTask(current);
      setRegistry(modules);
      await extras();
    } catch (e) {
      if (live.current && seq === requestSequence.current) setError((e as Error).message);
    } finally {
      if (live.current && seq === requestSequence.current) setBusy(false);
    }
  };
  useEffect(() => {
    live.current = true;
    void reload();
    return () => {
      live.current = false;
      requestSequence.current++;
    };
  }, [id]);
  // Names of the creator, assignee and mentor. The assignment form starts from them, so
  // changing one field never clears the other. Reloaded whenever the task's people change.
  const loadPeople = async () => {
    const seq = ++peopleSequence.current;
    setPeople((current) =>
      current.status === 'ready' ? { ...current, refreshing: true } : { status: 'loading' },
    );
    try {
      const value = await usersApi.taskPeople(id);
      if (!live.current || seq !== peopleSequence.current) return;
      setPeople({ status: 'ready', people: value });
      setAssignment(assignmentDraftOf(value));
    } catch (e) {
      if (!live.current || seq !== peopleSequence.current) return;
      setPeople({ status: 'error', message: (e as Error).message });
    }
  };
  const peopleKey = task ? [task.creator_id, task.assignee_id, task.mentor_id].join('|') : '';
  useEffect(() => {
    if (peopleKey) void loadPeople();
  }, [peopleKey]);
  // Builders also see earlier participants in the history, and the authors of evidence and
  // mentoring records, by name (one bounded lookup, once the task people are known so they
  // are not looked up twice).
  const knownIds = people.status === 'ready' ? peopleKey.split('|') : [];
  const historyIds =
    people.status === 'loading'
      ? ''
      : [...new Set([...events.map((e) => e.actor_id), ...records.map((r) => r.author_id)])]
          .filter((actor) => actor && actor !== user?.id && !knownIds.includes(actor))
          .sort()
          .join(',');
  useEffect(() => {
    if (!historyIds || user?.role === 'candidate') return;
    let active = true;
    usersApi
      .lookup(historyIds.split(','))
      .then((accounts) => {
        if (active && live.current) setHistoryAccounts(Array.isArray(accounts) ? accounts : []);
      })
      .catch(() => {
        // Names are a convenience: the history keeps short account IDs.
      });
    return () => {
      active = false;
    };
  }, [historyIds, user?.role]);
  const nameOf = peopleNames(people.status === 'ready' ? people.people : null, historyAccounts);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, [dirty]);
  // The first saved plan closes the brief, so the plan comes into view; the viewer can reopen it.
  const hasPlan = !!task?.plan;
  useEffect(() => {
    setBriefOpen(null);
  }, [hasPlan]);

  // Where the task is, whose hands it is in and the one next step, from loaded records only.
  const route = task
    ? taskRoute({
        task,
        viewer: { id: user?.id, candidate, dirty },
        people: people.status === 'ready' ? people.people : null,
        events: eventsLoaded ? events : null,
        runs: candidate ? null : codingRuns,
        niyantranLinked: isNiyantranRef(task.external_ref) && (niyantran?.shown ?? true),
        niyantran: niyantran?.value ?? null,
        nameOf,
      })
    : null;
  const stampedKeys = route ? route.stations.filter((s) => s.state === 'stamped').map((s) => s.key) : [];
  useEffect(() => {
    stampedNow.current = stampedKeys;
  });
  // /docx, /pdf, /ocr and /html open the Documents tab, filtered, with focus on its heading.
  const documents = useTaskDocumentCommands(() => setTab('documents'), !candidate);
  // /triage, /spec and /stories open the Spec tab with focus on its heading; they never send a prompt.
  useTaskSpecCommands(() => setTab('spec'), SPEC_TITLE_ID, !candidate);
  // A ?tab=spec link also selects the Spec tab when this task is already open, and once the task
  // shows, scrolls the tab into view.
  const specLinkShown = useRef(false);
  const taskShown = !!task;
  useEffect(() => {
    if (tabParam !== 'spec') {
      specLinkShown.current = false;
      return;
    }
    setTab('spec');
    if (!taskShown || specLinkShown.current) return;
    specLinkShown.current = true;
    document.getElementById('tab-spec')?.scrollIntoView({ block: 'center' });
  }, [tabParam, taskShown]);

  async function mutate(
    action: () => Promise<BuilderTask>,
    message: string,
    preserve?: 'task' | 'plan',
    at: Spot = 'page',
  ) {
    const before = stampedNow.current;
    setSpot(at);
    setStampBase(null);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const saved = await action();
      if (!live.current) return;
      acceptTask(saved, preserve);
      setStampBase(before);
      setNotice(message);
      try {
        await extras();
      } catch {
        if (live.current) setNotice(message + ' History could not refresh; reload to view it.');
      }
    } catch (e) {
      if (live.current) setError((e as Error).message);
    } finally {
      if (live.current) setBusy(false);
    }
  }
  /**
   * Saves the brief with status "done" and the chosen ground (the dialog's confirm). Resolves once the
   * saved task is shown; throws on failure so the dialog shows the server's reason and stays open.
   */
  async function markDone(current: BuilderTask, input: TaskInput, done: TaskDoneRequest) {
    const before = stampedNow.current;
    setSpot('brief');
    setStampBase(null);
    setBusy(true);
    setError('');
    setNotice('');
    let saved: BuilderTask;
    try {
      saved = await tasksApi.update(current, { ...input, status: 'done', archived: current.archived, done });
    } catch (e) {
      if (live.current) setBusy(false);
      throw e;
    }
    if (!live.current) return;
    acceptTask(saved, dirtyPlan ? 'plan' : undefined);
    setStampBase(before);
    // Enabled again before the dialog closes, so focus can return to Save task.
    setBusy(false);
    setDoneDialog(false);
    const recorded = doneChip(saved);
    const message = `Task saved. ${recorded ? `${recorded.text}.` : 'Marked done.'}`;
    setNotice(message);
    try {
      await extras();
    } catch {
      if (live.current) setNotice(message + ' History could not refresh; reload to view it.');
    }
  }
  async function recordMutation(action: () => Promise<TaskRecord>) {
    setSpot('records');
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const saved = await action();
      if (!live.current) return false;
      setRecords((current) => [saved, ...current.filter((r) => r.id !== saved.id)]);
      setNotice('Record saved.');
      try {
        acceptTask(await tasksApi.get(id));
        await extras();
      } catch {
        if (live.current)
          setNotice(
            'Record saved. Reload before your next change to refresh the task revision and history.',
          );
      }
      return true;
    } catch (e) {
      if (live.current) setError((e as Error).message);
      return false;
    } finally {
      if (live.current) setBusy(false);
    }
  }
  // Link, create or unlink the delivery project; outcomes are shown next to the panel.
  async function projectMutation(
    action: () => Promise<BuilderTask>,
    message: string,
    refreshProjects = false,
  ) {
    const before = stampedNow.current;
    setStampBase(null);
    setBusy(true);
    setProjectMessage(null);
    try {
      const saved = await action();
      if (!live.current) return;
      acceptTask(saved);
      setStampBase(before);
      setProjectMessage({ kind: 'notice', text: message });
      if (refreshProjects) void loadProjects();
      try {
        await extras();
      } catch {
        if (live.current)
          setProjectMessage({
            kind: 'notice',
            text: message + ' History could not refresh; reload to view it.',
          });
      }
    } catch (e) {
      if (!live.current) return;
      const status = e instanceof ApiError ? e.status : 0;
      setProjectMessage({
        kind: 'error',
        text: (e as Error).message,
        reload: status === 409 || status === 0 || status >= 500,
      });
    } finally {
      if (live.current) setBusy(false);
    }
  }
  const generate = async (current: BuilderTask) => {
    const before = stampedNow.current;
    setSpot('plan');
    setStampBase(null);
    setBusy(true);
    setGenerating(true);
    setError('');
    setNotice('');
    try {
      const attempt = await tasksApi.generate(current.id, current.revision);
      if (!live.current) return;
      setAttempts((old) => [attempt, ...old.filter((a) => a.id !== attempt.id)]);
      setNotice(
        attempt.status === 'succeeded'
          ? 'Guidance saved as a draft. Review and edit it below.'
          : attempt.error_message || 'Guidance is still running. Reload to check its outcome.',
      );
      try {
        acceptTask(await tasksApi.get(id));
        setStampBase(before);
        await extras();
      } catch {
        if (live.current)
          setError(
            'Request outcome received, but the task could not refresh. Reload to see the saved plan.',
          );
      }
    } catch (e) {
      if (live.current) setError((e as Error).message);
    } finally {
      if (live.current) {
        setBusy(false);
        setGenerating(false);
      }
    }
  };
  const download = async (format: 'json' | 'markdown') => {
    setSpot('handover');
    setError('');
    try {
      await tasksApi.download(id, format);
    } catch (e) {
      if (live.current) setError((e as Error).message);
    }
  };
  // Proposed BIQOS status snapshot: a read-only download, never sent anywhere.
  const downloadSnapshot = async () => {
    setSpot('handover');
    setError('');
    try {
      await downloadStatusSnapshot(id);
      if (live.current)
        setNotice('Status snapshot downloaded. It uses a proposed BIQOS format; nothing was sent.');
    } catch (e) {
      if (live.current) setError(`Status snapshot not downloaded: ${(e as Error).message}`);
    }
  };
  const messages = <Notices error={error} notice={notice} />;
  const say = (at: Spot) => (spot === at ? messages : null);

  if (!task || !draft || !registry || !route)
    return (
      <div className="max-w-3xl space-y-4">
        <Link to="/tasks" className="text-sm font-medium text-brand-300 hover:underline">
          All tasks
        </Link>
        {messages}
        {busy ? (
          <p role="status" className="text-base text-surface-200">
            Loading task workspace…
          </p>
        ) : (
          <Button onClick={() => void reload()}>Retry task</Button>
        )}
      </div>
    );

  const locked = busy || task.archived;
  const reviewProvenance = planReviewProvenance(task, events, user?.id, nameOf);
  const briefIsOpen = briefOpen ?? !task.plan;
  const viewerInitials = initialsOf(user?.full_name || user?.email);
  const listedRuns = codingRuns.status === 'ready' ? codingRuns.runs : [];
  const startedRuns = events.filter((e) => e.action === 'coding_run_started');
  const listedIds = new Set(listedRuns.map((run) => run.id));
  const hiddenRuns =
    eventsLoaded && codingRuns.status === 'ready'
      ? new Set(
          startedRuns
            .map((e) => e.data?.run_id)
            .filter((runId): runId is string => typeof runId === 'string' && !listedIds.has(runId)),
        ).size
      : 0;
  const justStamped = stampBase ? stampedKeys.filter((key) => !stampBase.includes(key)) : [];
  const niyantranRef = isNiyantranRef(task.external_ref);

  // ---------------------------------------------------------------- turn band
  const jump = (key: StationKey) => {
    jumpToStation(`station-${key}`);
  };
  // Controls inside the brief's details (Restore task, Task status, the assignment): open the
  // details first, so the jump never lands next to a hidden control.
  const jumpIntoBrief = (targetId: string) => {
    flushSync(() => setBriefOpen(true));
    jumpToStation(targetId);
  };
  const jumpButton = (key: StationKey) => (
    <Button variant="secondary" onClick={() => jump(key)}>
      {JUMP_LABELS[key]}
    </Button>
  );
  const briefButton = (label: string, targetId: string) => (
    <Button variant="secondary" onClick={() => jumpIntoBrief(targetId)}>
      {label}
    </Button>
  );
  const focus = route.focus;
  let bandAction: ReactNode = null;
  if (task.archived) bandAction = canEdit ? briefButton(JUMP_LABELS.brief, 'restore-task') : null;
  else if (task.status === 'done') bandAction = canEdit ? briefButton('Go to the task status', 'task-status') : null;
  else if (focus) {
    const key = focus.key;
    if ((key === 'coding' || key === 'review') && route.run)
      bandAction = (
        <ButtonLink variant="secondary" to={`/coding?run=${encodeURIComponent(route.run.id)}`}>
          Open the coding run
        </ButtonLink>
      );
    // No mentor: assigning one (in the brief) comes before signing off yourself.
    else if (key === 'signoff' && focus.holder?.you && !task.mentor_id && user?.id === task.creator_id)
      bandAction = briefButton('Go to the assignment', 'task-assignment');
    // Changes requested go back to the plan; a new coding run starts from the delivery project.
    else bandAction = jumpButton(focus.jump ?? key);
  } else if (route.turn.kind === 'outside') bandAction = jumpButton('handover');
  const bandNote = task.archived ? (
    <p className={hint}>Its saved plan, records and exports remain available.</p>
  ) : route.turn.correction && focus?.key === 'signoff' && reviewProvenance?.comment ? (
    <p className="line-clamp-3 max-w-prose text-sm text-surface-300">
      {reviewProvenance.you ? 'Your' : 'Their'} comment: “{reviewProvenance.comment}”
    </p>
  ) : null;

  // ---------------------------------------------------------------- people
  const readyPeople = people.status === 'ready' ? people.people : null;
  const personText = (person: TaskPerson | null | undefined, accountId: string | null) => {
    if (!accountId) return 'Not assigned';
    if (person && person.id === accountId)
      return `${shortName(personLabel(person))}${accountId === user?.id ? ' (you)' : ''}`;
    if (people.status === 'loading') return 'Loading…';
    return `Account ${accountId.slice(0, 8)}`;
  };
  const mentorName =
    task.mentor_id && readyPeople?.mentor?.id === task.mentor_id
      ? shortName(personLabel(readyPeople.mentor))
      : null;

  // ---------------------------------------------------------------- brief
  const saveTaskReason = !canEdit
    ? null
    : task.archived
      ? 'Restore the archived task to edit its brief.'
      : !draft.module_ids.length
        ? 'Select at least one module to save the task.'
        : null;
  const archiveReason = canEdit && dirty ? 'Save or reload your edits before archiving or restoring.' : null;

  // ---------------------------------------------------------------- plan
  const sections = (Object.entries(PLAN_SECTIONS) as [SectionKey, string][]).map(([key, title], index) => ({
    n: index + 1,
    key,
    title,
  }));
  const emptySections = sections.filter((section) => !plan[section.key].trim());
  const sectionsLine =
    emptySections.length === 0
      ? 'All seven sections are written.'
      : emptySections.length === sections.length
        ? 'No section is written yet.'
        : `${sections.length - emptySections.length} of ${sections.length} sections written. Still empty: ${emptySections
            .map((section) => `${section.n} ${section.title}`)
            .join(', ')}.`;
  const generateReason = !canEdit
    ? null
    : task.archived
      ? 'Restore the archived task to generate guidance.'
      : dirty
        ? 'Save or reload your edits before generating guidance.'
        : task.active_generation_id
          ? 'A guidance request is already running.'
          : null;

  // ---------------------------------------------------------------- sign-off
  const reviewHint = reviewBlocker(task, { dirty, comment: reviewComment });
  // Recorded names and handles are shown as recorded (never capitalised).
  const reviewerText = reviewProvenance
    ? `${reviewProvenance.you ? 'You' : (shortName(reviewProvenance.reviewer) ?? reviewProvenance.reviewer)} (${reviewProvenance.role})`
    : null;
  const approvalNote = !reviewProvenance
    ? null
    : reviewProvenance.approved
      ? task.review_status === 'approved'
        ? reviewProvenance.revision < task.revision
          ? `The task is at revision ${task.revision} now. This approval still applies: only changes to the scope, assignment or plan reset it.`
          : null
        : `This approval no longer applies: the task changed after revision ${reviewProvenance.revision}, so the plan needs a new sign-off.`
      : task.review_status === 'pending_review' && reviewProvenance.revision < task.revision
        ? 'The plan was saved again after this review and waits for a new sign-off.'
        : null;
  const viewerIsCreator = user?.id === task.creator_id;
  const selfReviewNote =
    canReview && viewerIsCreator
      ? !task.mentor_id
        ? 'No mentor is assigned. Assign one so someone other than the author signs off; your own approval is recorded as a self-approval.'
        : task.mentor_id === user?.id
          ? 'You are both the creator and the mentor of this task, so your approval is recorded as a self-approval. Assign a different mentor for an independent sign-off.'
          : `You created this task, so approving it yourself is recorded as a self-approval. ${mentorName ?? 'The assigned mentor'} gives the independent sign-off.`
      : null;
  const signerText = task.mentor_id
    ? `${mentorName ? `${mentorName} (mentor)` : 'The assigned mentor'} signs off this plan.`
    : 'No mentor is assigned yet. The task owner can assign one, so that someone other than the author signs off.';

  // ---------------------------------------------------------------- records
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = RECORD_TABS.map(([key]) => key);
    const index = keys.indexOf(tab);
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % keys.length
        : event.key === 'ArrowLeft'
          ? (index - 1 + keys.length) % keys.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? keys.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    setTab(keys[next]);
    document.getElementById(`tab-${keys[next]}`)?.focus();
  };
  const actorName = (accountId: string) =>
    accountId === user?.id ? 'You' : (shortName(nameOf(accountId)) ?? `Account ${accountId.slice(0, 8)}`);

  return (
    <div className="max-w-[84rem] space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Link
          to="/tasks"
          onClick={(e) => {
            if (dirty && !window.confirm('Discard unsaved task or plan edits?')) e.preventDefault();
          }}
          className="text-sm font-medium text-brand-300 hover:underline"
        >
          All tasks
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-sm text-surface-400">
            Revision {task.revision}, saved {whenText(task.updated_at)}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => {
              setNotice('');
              void reload();
            }}
          >
            Reload saved task
          </Button>
        </div>
      </div>
      <header className="space-y-3">
        <h2 className="break-words text-3xl font-semibold tracking-[-0.01em] text-white">{task.title}</h2>
        <p className="flex flex-wrap gap-2 text-sm">
          <span className="rounded bg-surface-800 px-2 py-0.5 text-surface-200">
            Status: {task.archived ? 'archived' : task.status.split('_').join(' ')}
          </span>
          <span data-testid="plan-review-status" className="rounded bg-surface-800 px-2 py-0.5 text-surface-200">
            Plan: {task.review_status.split('_').join(' ')}
          </span>
        </p>
        <DoneGroundRecord task={task} />
        {/* Present facts are label/value pairs; absent ones are plain statements. */}
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <dl className="flex flex-wrap gap-x-6 gap-y-1">
            <Fact label="Owner">{task.owner}</Fact>
            {task.due_date && <Fact label="Due">{dayText(task.due_date)}</Fact>}
            {task.external_ref && (
              <Fact label="SETU PMC / Niyantran task ID" testId="task-external-ref">
                <span className="break-all font-mono text-white">{task.external_ref}</span>
              </Fact>
            )}
          </dl>
          {!task.due_date && <p className="text-surface-400">No due date</p>}
          {!task.external_ref && (
            <p data-testid="task-external-ref" className="text-surface-400">
              Not linked to a SETU or Niyantran task
            </p>
          )}
        </div>
      </header>
      {say('page')}
      {dirty && (
        <p role="status" className="max-w-prose text-sm text-amber-200">
          You have unsaved edits. Save them before generating guidance, reviewing or adding
          evidence. Reload replaces them with the saved version.
        </p>
      )}
      <div className="xl:grid xl:grid-cols-[18rem_minmax(0,1fr)] xl:items-start xl:gap-10">
        {/* The route: the one bold element. Beside the stations from xl (1280px), a strip below
            that. A deliberate change from the spec's lg: at 1024px the 256px sidebar leaves 720px,
            and an 18rem rail would squeeze the plan and project forms to about 390px. Below xl the
            strip and the turn band carry the route; each station's own section keeps its notes. */}
        <div className="hidden xl:sticky xl:top-[4.5rem] xl:block xl:max-h-[calc(100vh-5.5rem)] xl:overflow-y-auto xl:pb-2">
          <p aria-hidden="true" className="mb-4 text-sm font-semibold text-surface-300">
            Task route
          </p>
          <RouteRail route={route} onJump={(station) => jump(station.key)} justStamped={justStamped} />
        </div>
        <div className="min-w-0 space-y-10">
          <div className="space-y-4">
            <RouteRail variant="strip" route={route} justStamped={justStamped} className="xl:hidden" />
            <TurnBand turn={route.turn} viewerInitials={viewerInitials} actions={bandAction}>
              {bandNote}
            </TurnBand>
            {/* Start today / Stop for today and the later workstream commands, for the people who can
                start or stop this task; everyone else uses the palette (Ctrl+K, or Commands). */}
            {canEdit && <TaskCommandBar taskId={task.id} />}
          </div>

          <Station n={1} id="station-brief" title="Brief and people">
            {say('brief')}
            <details
              className="rounded-lg border border-surface-800 bg-surface-900"
              open={briefIsOpen}
              onToggle={(e) => {
                const next = e.currentTarget.open;
                if (next !== briefIsOpen) setBriefOpen(next);
              }}
            >
              <summary className="cursor-pointer select-none rounded-lg px-4 py-3 text-base font-semibold text-white sm:px-5">
                Task brief & assignment
              </summary>
              <div className="grid gap-6 border-t border-surface-800 p-4 sm:p-5 lg:grid-cols-[minmax(0,2fr)_minmax(240px,1fr)]">
                <form
                  className="min-w-0 space-y-5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    // Only the transition to done asks why (the server requires the ground then).
                    if (status === 'done' && task.status !== 'done') {
                      setDoneDialog(true);
                      return;
                    }
                    void mutate(
                      () => tasksApi.update(task, { ...draft, status, archived: task.archived }),
                      'Task saved. Changes to scope require a fresh review.',
                      dirtyPlan ? 'plan' : undefined,
                      'brief',
                    );
                  }}
                >
                  <TaskFields
                    value={draft}
                    onChange={setDraft}
                    registry={registry}
                    disabled={!canEdit || locked}
                  />
                  <label className={labelClass}>
                    Task status
                    <select
                      id="task-status"
                      className={`${inputClass} scroll-mt-20`}
                      value={status}
                      disabled={!canEdit || locked}
                      onChange={(e) => setStatus(e.target.value as BuilderTask['status'])}
                    >
                      {STATUS_OPTIONS.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {canEdit && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-3">
                        <Button
                          type="submit"
                          variant={dirtyTask ? 'primary' : 'secondary'}
                          disabled={locked || !draft.module_ids.length}
                          aria-describedby={saveTaskReason ? 'save-task-reason' : undefined}
                          icon={<Save className="h-4 w-4" />}
                        >
                          Save task
                        </Button>
                        <Button
                          id={task.archived ? 'restore-task' : undefined}
                          className="scroll-mt-20"
                          variant="outline"
                          type="button"
                          disabled={busy || dirty}
                          aria-describedby={archiveReason ? 'archive-task-reason' : undefined}
                          onClick={() =>
                            mutate(
                              () =>
                                tasksApi.update(task, {
                                  ...inputOf(task),
                                  status: task.status,
                                  archived: !task.archived,
                                }),
                              task.archived ? 'Task restored.' : 'Task archived.',
                              undefined,
                              'brief',
                            )
                          }
                        >
                          {task.archived ? 'Restore task' : 'Archive task'}
                        </Button>
                      </div>
                      {saveTaskReason && (
                        <p id="save-task-reason" className={hint}>
                          {saveTaskReason}
                        </p>
                      )}
                      {archiveReason && (
                        <p id="archive-task-reason" className={hint}>
                          {archiveReason}
                        </p>
                      )}
                    </div>
                  )}
                </form>
                <TaskPeoplePanel
                  task={task}
                  people={people}
                  viewerId={user?.id}
                  canAssign={user?.role !== 'candidate' && user?.id === task.creator_id}
                  draft={assignment}
                  onDraft={setAssignment}
                  onSubmit={(next) =>
                    void mutate(
                      () => tasksApi.assign(task, next.assignee, next.mentor),
                      'Assignment saved. Any previous plan approval needs review.',
                      undefined,
                      'brief',
                    )
                  }
                  onRetryPeople={() => void loadPeople()}
                  locked={locked}
                  dirty={dirty}
                />
              </div>
            </details>
            {!briefIsOpen && (
              <div className="space-y-3 px-1">
                {task.description.trim() && (
                  <p className="line-clamp-3 max-w-prose whitespace-pre-line text-base text-surface-200">
                    {task.description}
                  </p>
                )}
                <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                  <Fact label="Created by">{personText(readyPeople?.creator, task.creator_id)}</Fact>
                  <Fact label="Assignee">{personText(readyPeople?.assignee, task.assignee_id)}</Fact>
                  <Fact label="Mentor">{personText(readyPeople?.mentor, task.mentor_id)}</Fact>
                </dl>
              </div>
            )}
          </Station>

          <div className="grid gap-10 2xl:grid-cols-[minmax(0,1fr)_20rem] 2xl:items-start">
            <Station
              n={2}
              id="station-plan"
              title="A plan you can inspect and edit"
              action={
                canEdit ? (
                  <Button
                    variant={task.plan ? 'secondary' : 'primary'}
                    icon={<Sparkles className="h-4 w-4" />}
                    disabled={locked || dirty || !!task.active_generation_id}
                    aria-describedby={generateReason ? 'generate-guidance-reason' : undefined}
                    onClick={() => void generate(task)}
                  >
                    {generating ? 'Drafting guidance…' : 'Generate guidance'}
                  </Button>
                ) : undefined
              }
            >
              <p className="max-w-prose text-base text-surface-300">
                Seven required sections. AI output is a draft; check its facts before approval.
              </p>
              {generateReason && (
                <p id="generate-guidance-reason" className={hint}>
                  {generateReason}
                </p>
              )}
              {say('plan')}
              {task.active_generation_id && (
                <p role="status" className="text-sm text-surface-200">
                  A guidance request is running. Reload to check completion or recover an expired
                  request. Your saved plan remains available.
                </p>
              )}
              {attempts[0]?.error_message && (
                <p className="rounded-md border border-amber-700/60 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">
                  {attempts[0].error_message}
                </p>
              )}
              {!task.plan && (
                <div className="space-y-1">
                  <p className="text-base font-semibold text-white">No plan saved yet.</p>
                  <p className={`max-w-prose ${hint}`}>
                    {canEdit
                      ? 'Ask Builder to draft the seven sections with a configured provider, or write them yourself.'
                      : 'The task owner or the assignee writes it. It appears here once it is saved.'}
                  </p>
                </div>
              )}
              <form
                className="rounded-lg border border-surface-800 bg-surface-900"
                onSubmit={(e) => {
                  e.preventDefault();
                  void mutate(
                    () => tasksApi.savePlan(task, plan),
                    'Plan saved for human review.',
                    dirtyTask ? 'task' : undefined,
                    'save',
                  );
                }}
              >
                <p className="border-b border-surface-800 px-4 py-3 text-sm text-surface-300 sm:px-5">
                  {sectionsLine}
                </p>
                <ol className="divide-y divide-surface-800">
                  {sections.map(({ n, key, title }) => (
                    <li key={key} className="flex gap-3 px-4 py-4 sm:gap-4 sm:px-5">
                      <span
                        aria-hidden="true"
                        className="w-6 shrink-0 pt-px text-right text-base font-bold tabular-nums text-surface-400"
                      >
                        {n}
                      </span>
                      <label className="flex min-w-0 flex-1 flex-col gap-2">
                        <span className="text-base font-semibold text-white">{title}</span>
                        <textarea
                          aria-label={title}
                          className={`${inputClass} max-w-[72ch] scroll-mb-28 resize-y leading-relaxed`}
                          rows={key === 'execution_plan' ? 6 : 4}
                          required
                          maxLength={5000}
                          readOnly={!canEdit || locked}
                          value={plan[key]}
                          onChange={(e) => setPlan({ ...plan, [key]: e.target.value })}
                          placeholder={canEdit ? `Write ${title.toLowerCase()}…` : 'Not written yet.'}
                        />
                      </label>
                    </li>
                  ))}
                </ol>
                {canEdit && (
                  // Opaque, sticky and one line tall: Save plan stays in reach while the plan is
                  // in view, and its outcome replaces the status line instead of growing the bar.
                  <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-b-lg border-t border-surface-800 bg-surface-900 px-4 py-3 sm:px-5">
                    {spot === 'save' && error ? (
                      <p role="alert" className="min-w-0 flex-1 text-sm text-rose-300">
                        {error}
                      </p>
                    ) : spot === 'save' && notice && !dirtyPlan ? (
                      <p role="status" className="min-w-0 flex-1 text-sm text-surface-100">
                        {notice}
                      </p>
                    ) : (
                      <p id="save-plan-state" className={`min-w-0 flex-1 ${hint}`}>
                        {task.archived
                          ? 'Restore the archived task to edit and save its plan.'
                          : dirtyPlan
                            ? 'Unsaved plan edits.'
                            : 'No unsaved plan edits.'}
                      </p>
                    )}
                    <Button
                      type="submit"
                      variant={dirtyPlan ? 'primary' : 'secondary'}
                      disabled={locked}
                      aria-describedby={task.archived ? 'save-plan-state' : undefined}
                      icon={<Save className="h-4 w-4" />}
                    >
                      Save plan
                    </Button>
                  </div>
                )}
              </form>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-surface-200">Guidance provenance</h3>
                {attempts[0] ? (
                  <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                    <Fact label="Latest AI request">
                      {ATTEMPT_WORDS[attempts[0].status] ?? sentenceCase(attempts[0].status)}
                    </Fact>
                    <Fact label="Provider and model">
                      {guidanceModelText(attempts[0], 'not configured')}
                    </Fact>
                    <Fact label="Schema and template">
                      {attempts[0].schema_version}, {attempts[0].template_version}
                    </Fact>
                    <Fact label="Duration">
                      {attempts[0].duration_ms !== null ? `${attempts[0].duration_ms} ms` : 'not recorded'}
                    </Fact>
                  </dl>
                ) : (
                  <p className="text-sm text-surface-400">
                    No AI request recorded. Manual edits are recorded in history.
                  </p>
                )}
              </div>
            </Station>

            <Station n={3} id="station-signoff" title="Mentor sign-off" className="2xl:sticky 2xl:top-[4.5rem]">
              <div className={`${sheet} space-y-4`}>
                <p className="max-w-prose text-sm text-surface-300">
                  Approval records a review of the saved plan. It grants no execution, deployment
                  or access authority. Edits to scope, assignment or plan invalidate approval.
                </p>
                {reviewProvenance && (
                  <div data-testid="plan-review-provenance" className="space-y-3 border-t border-surface-800 pt-4">
                    <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
                      <dt className="text-surface-400">Latest review</dt>
                      <dd className="font-semibold text-white">{capitalFirst(reviewProvenance.decision)}</dd>
                      <dt className="text-surface-400">Reviewer</dt>
                      <dd className="break-words text-surface-100">{reviewerText}</dd>
                      <dt className="text-surface-400">Plan revision</dt>
                      <dd className="tabular-nums text-surface-100">{reviewProvenance.revision}</dd>
                      <dt className="text-surface-400">Recorded</dt>
                      <dd className="text-surface-100">{whenText(reviewProvenance.at)}</dd>
                      {reviewProvenance.comment && (
                        <>
                          <dt className="text-surface-400">Comment</dt>
                          <dd className="whitespace-pre-wrap break-words text-surface-100">
                            {reviewProvenance.comment}
                          </dd>
                        </>
                      )}
                    </dl>
                    {approvalNote && <p className={hint}>{approvalNote}</p>}
                    {reviewProvenance.warning && (
                      <p
                        role="note"
                        className="rounded-md border border-amber-700/60 bg-amber-950/30 p-3 text-sm text-amber-200"
                      >
                        {reviewProvenance.warning}
                      </p>
                    )}
                  </div>
                )}
                {canReview ? (
                  <div className="space-y-3 border-t border-surface-800 pt-4">
                    {selfReviewNote && <p className="text-sm text-amber-200">{selfReviewNote}</p>}
                    <label className={labelClass}>
                      Review comment
                      <textarea
                        rows={4}
                        maxLength={6000}
                        className={`${inputClass} resize-y`}
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant={task.review_status === 'pending_review' ? 'primary' : 'secondary'}
                        disabled={busy || !!reviewHint}
                        aria-describedby={reviewHint ? 'plan-review-hint' : undefined}
                        onClick={() =>
                          mutate(
                            () => tasksApi.review(task, 'approved', reviewComment),
                            'Plan review saved: approved.',
                            undefined,
                            'signoff',
                          )
                        }
                      >
                        Approve plan
                      </Button>
                      <Button
                        variant="outline"
                        disabled={busy || !!reviewHint}
                        aria-describedby={reviewHint ? 'plan-review-hint' : undefined}
                        onClick={() =>
                          mutate(
                            () => tasksApi.review(task, 'changes_requested', reviewComment),
                            'Plan review saved: changes requested.',
                            undefined,
                            'signoff',
                          )
                        }
                      >
                        Request plan changes
                      </Button>
                    </div>
                    {reviewHint && (
                      <p id="plan-review-hint" className={hint}>
                        {reviewHint}
                      </p>
                    )}
                    {say('signoff')}
                  </div>
                ) : (
                  <p className="border-t border-surface-800 pt-4 text-sm text-surface-100">{signerText}</p>
                )}
              </div>
            </Station>
          </div>

          <DeliveryProjectPanel
            task={task}
            canEdit={canEdit}
            candidate={candidate}
            locked={locked || dirty}
            dirty={dirty}
            projects={projects}
            projectsStatus={projectsStatus}
            projectsError={projectsError}
            recordedName={recordedProjectName(events, task.project_id)}
            message={projectMessage}
            selfApprovalWarning={
              task.review_status === 'approved' ? (reviewProvenance?.warning ?? null) : null
            }
            onLink={(projectId) =>
              void projectMutation(
                () => tasksApi.linkProject(task, projectId),
                'Delivery project linked.',
              )
            }
            onCreate={(projectDraft) =>
              void projectMutation(
                () => tasksApi.createProjectForTask(task, projectDraft),
                'Project created from this task and linked.',
                true,
              )
            }
            onUnlink={() =>
              void projectMutation(
                () => tasksApi.unlinkProject(task),
                'Delivery project unlinked. The project and its files are unchanged.',
              )
            }
            onReload={() => void reload()}
          />

          {candidate ? (
            <Station n={5} id="station-coding" title="Coding runs">
              <p className={`max-w-prose ${hint}`}>
                Builder accounts start coding runs. Each run is visible only to its owner and its
                reviewer, on the Coding page.
              </p>
            </Station>
          ) : (
            <TaskCodingRuns
              state={codingRuns}
              onRefresh={() => void loadCodingRuns()}
              viewerId={user?.id}
              nameOf={nameOf}
              hidden={hiddenRuns}
              earlierPlan={new Set(route.earlierPlanRuns)}
            />
          )}

          <ReviewStation station={route.stations[5]} candidate={candidate} />

          <Station n={7} id="station-handover" title="Hand-over">
            <p className="max-w-prose text-base text-surface-300">
              {niyantranRef
                ? 'After the local review, the accepted work is submitted to Niyantran from here. Niyantran and its Parikshak review decide the outcome.'
                : 'After the local review, export the brief and the evidence packet to hand the work over.'}
            </p>
            {niyantranRef && (
              <NiyantranPanel
                taskId={task.id}
                externalRef={task.external_ref ?? null}
                archived={task.archived}
                viewerId={user?.id ?? ''}
                canAct={canEdit}
                candidate={candidate}
                runs={codingRuns}
                onStatus={(value, shown) =>
                  setNiyantran((current) =>
                    current && current.value === value && current.shown === shown ? current : { value, shown },
                  )
                }
              />
            )}
            <div className={`${sheet} space-y-3`}>
              <h3 className="text-base font-semibold text-white">Exports</h3>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  icon={<Download className="h-4 w-4" />}
                  onClick={() => void download('markdown')}
                >
                  Export brief
                </Button>
                <Button variant="secondary" onClick={() => void download('json')}>
                  Export packet
                </Button>
                <Button
                  variant="secondary"
                  icon={<FileJson className="h-4 w-4" />}
                  title="A read-only JSON snapshot in a proposed BIQOS format. Nothing is sent anywhere."
                  onClick={() => void downloadSnapshot()}
                >
                  Status snapshot (proposed BIQOS contract)
                </Button>
              </div>
              {/* This hint describes the three buttons above; Brief as PDF says what it keeps (G34). */}
              <p className={`max-w-prose ${hint}`}>
                The brief is Markdown, the packet is the full JSON review record and the snapshot
                uses a proposed BIQOS format. Each downloads to your computer: nothing is sent
                anywhere, and a download is not recorded on the route.
              </p>
              <ExportFormats taskId={task.id} briefRevision={task.revision ?? task.updated_at} candidate={candidate} />
              {say('handover')}
            </div>
            <p className="flex items-start gap-3 text-sm text-surface-300">
              <HolderMarker state="outside" size="sm" className="mt-px" />
              <span className="max-w-prose">
                Outside Builder: Parikshak validation and SETU closure. Builder never approves,
                closes or reviews them.
              </span>
            </p>
          </Station>

          <section aria-labelledby="task-records-title" className="space-y-4">
            <h2 id="task-records-title" className="text-xl font-semibold text-white">
              Records
            </h2>
            <div
              role="tablist"
              aria-label="Task records"
              onKeyDown={onTabKey}
              className="flex flex-wrap gap-x-6 border-b border-surface-800"
            >
              {RECORD_TABS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  id={`tab-${key}`}
                  aria-selected={tab === key}
                  aria-controls={tab === key ? `panel-${key}` : undefined}
                  tabIndex={tab === key ? 0 : -1}
                  onClick={() => setTab(key)}
                  className={`-mb-px border-b-2 py-2.5 text-sm ${
                    tab === key
                      ? 'border-current font-semibold text-white'
                      : 'border-transparent font-medium text-surface-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="min-w-0 space-y-4">
              {tab === 'records' && say('records')}
              {tab === 'context' && (
                <div className="space-y-4">
                  <p className="max-w-prose text-sm text-surface-300">
                    Registry {registry.registry_version}. {registry.scope}
                  </p>
                  {registry.modules
                    .filter((m) => task.module_ids.includes(m.id))
                    .map((m) => {
                      const facts = moduleFacts(m);
                      return (
                        <article key={m.id} className={sheet}>
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h3 className="text-lg font-semibold text-white">{m.name}</h3>
                            <span className={`text-sm ${facts.unverified ? 'text-amber-300' : 'text-surface-300'}`}>
                              {sentenceCase(m.current_state)}
                            </span>
                          </div>
                          <p className="mt-2 max-w-prose text-base text-surface-200">{m.purpose}</p>
                          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                            {[
                              ['Verified state', m.verification],
                              ['Owner', m.owner + '. ' + m.owner_source],
                              ['Inputs', m.inputs.join('\n')],
                              ['Outputs', m.outputs.join('\n')],
                              ['Dependencies', m.dependencies.join('\n')],
                              ['Boundaries', m.boundaries.join('\n')],
                            ].map(([label, value]) => (
                              <div key={label} className="min-w-0">
                                <dt className="text-sm text-surface-400">{label}</dt>
                                <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-surface-100">{value}</dd>
                              </div>
                            ))}
                          </dl>
                        </article>
                      );
                    })}
                </div>
              )}
              {tab === 'records' && (
                <TaskRecords
                  records={records}
                  userId={user?.id || ''}
                  nameOf={nameOf}
                  canReview={canReview}
                  disabled={locked || dirty}
                  onSave={(data, record) =>
                    recordMutation(() =>
                      record ? tasksApi.editRecord(task, record, data) : tasksApi.addRecord(task, data),
                    )
                  }
                  onReview={(record, decision, comment) =>
                    recordMutation(() => tasksApi.reviewRecord(task, record, decision, comment))
                  }
                />
              )}
              {documentsOpened && (
                <div hidden={tab !== 'documents'}>
                  <DocumentsPanel
                    taskId={task.id}
                    canEdit={canEdit}
                    candidate={candidate}
                    archived={task.archived}
                    filter={documents.filter}
                    onFilterChange={documents.setFilter}
                  />
                </div>
              )}
              {specOpened && (
                <div hidden={tab !== 'spec'}>
                  <SpecPanel
                    taskId={task.id}
                    canEdit={canEdit}
                    archived={task.archived}
                    isMentor={!!user?.id && user.id === task.mentor_id}
                    nameOf={nameOf}
                  />
                </div>
              )}
              {tab === 'history' && (
                <div className="space-y-6">
                  <div className={sheet}>
                    <h3 className="text-lg font-semibold text-white">Saved history</h3>
                    <p className={`mt-1 max-w-prose ${hint}`}>
                      Every saved change, newest first, with the account and the task revision.
                      Recorded review is not independent acceptance.
                    </p>
                    {events.length === 0 && <p className={`mt-3 ${hint}`}>No history is recorded yet.</p>}
                    <ol className="mt-3 divide-y divide-surface-800">
                      {historyEntries(events, actorName)
                        .reverse()
                        .map(({ event, summary, comment }) => (
                          <li key={event.id} className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
                            <p className="text-sm text-surface-400">
                              <time dateTime={event.created_at}>{whenText(event.created_at)}</time>
                              <span className="block">Revision {event.task_revision}</span>
                            </p>
                            <div className="min-w-0 space-y-1">
                              <p className="break-words text-base text-surface-100">{summary}</p>
                              {comment && (
                                <p className="max-w-prose whitespace-pre-wrap break-words border-l-2 border-surface-700 pl-3 text-sm text-surface-200">
                                  {comment}
                                </p>
                              )}
                              <details>
                                <summary className="cursor-pointer text-sm text-surface-300">Recorded data (JSON)</summary>
                                <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md border border-surface-800 bg-surface-950 p-3 font-mono text-sm text-surface-200">
                                  {JSON.stringify(event.data, null, 2)}
                                </pre>
                              </details>
                            </div>
                          </li>
                        ))}
                    </ol>
                  </div>
                  <div className={sheet}>
                    <h3 className="text-lg font-semibold text-white">Guidance attempts</h3>
                    {attempts.length === 0 && <p className={`mt-2 ${hint}`}>No AI requests recorded.</p>}
                    <ol className="mt-3 divide-y divide-surface-800">
                      {attempts.map((a) => (
                        <li key={a.id} className="space-y-1 py-3">
                          <p className="break-words text-base text-surface-100">
                            {`${ATTEMPT_WORDS[a.status] ?? sentenceCase(a.status)}: ${guidanceModelText(a, 'no model')}`}
                          </p>
                          <p className="text-sm text-surface-400">
                            {whenText(a.created_at)}
                            {a.duration_ms !== null ? `, ${a.duration_ms} ms` : ''}
                          </p>
                          {a.error_message && <p className="text-sm text-amber-200">{a.error_message}</p>}
                          <details>
                            <summary className="cursor-pointer text-sm text-surface-300">Recorded request (JSON)</summary>
                            <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md border border-surface-800 bg-surface-950 p-3 font-mono text-sm text-surface-200">
                              {JSON.stringify(a, null, 2)}
                            </pre>
                          </details>
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
      {doneDialog && (
        <MarkDoneDialog
          task={task}
          onConfirm={(done) => markDone(task, draft, done)}
          onClose={() => {
            // Cancelling keeps the brief edits but not the unsaved "Done" status.
            setDoneDialog(false);
            setStatus(task.status);
          }}
          returnFocus={() => [document.getElementById('task-status')]}
        />
      )}
    </div>
  );
}
