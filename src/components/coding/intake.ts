import type { BuilderTask } from '../../types/tasks';
import type { AllowedPlaceholder, CodingAgentVersion, CodingAssignment, CodingCapabilities, CodingRepository } from '../../types/coding';
import type { StoryPrefill } from '../../types/specs';
import { personLabel } from '../../services/users';

/** Backend Assignment limits (app/coding/contracts.py). */
export const LIMITS = { taskRef: 150, goal: 6000, criteria: 3000, nonGoals: 2000 } as const;
export const DEFAULT_NON_GOALS = 'No production access, deployments or dependency changes.';

/**
 * The coding link of a task. TaskResponse.project_id exists on servers with the
 * task-project link; external_ref (the SETU PMC/Niyantran task ID) on servers
 * that record it. Both are optional so older responses still work.
 */
type LinkableTask = BuilderTask & { project_id?: string | null; external_ref?: string | null };

export type TaskPrefill =
  | {
      ok: true;
      taskId: string;
      projectId: string;
      title: string;
      revision: number;
      taskRef: string;
      goal: string;
      acceptanceCriteria: string;
      nonGoals: string | null;
      /** The task's assigned mentor, if any (a candidate default reviewer). */
      mentorId: string | null;
      /** SETU PMC/Niyantran task ID recorded on the brief, if any. Shown only; never sent as the run reference. */
      externalRef: string | null;
      /**
       * True when the approved plan, description and non-goals were NOT copied into the form because the
       * operator has not attested a paid Gemini tier (decision 9a) and has not marked task text as synthetic.
       * The goal then holds only the task title; the person may type what the model needs.
       */
      taskTextWithheld: boolean;
    }
  | { ok: false; taskId: string; title: string; reason: string };

const clip = (value: string, max: number) => (value.length > max ? value.slice(0, max - 1).trimEnd() + '…' : value);
const reviewLabels: Record<string, string> = {
  draft: 'still a draft',
  pending_review: 'waiting for review',
  changes_requested: 'returned with requested changes',
};

/**
 * Prefill for /coding?task=<id>. Only an approved, project-linked task the
 * user created or is assigned to can start a linked run (the backend checks
 * the same rules and stays authoritative).
 */
export function taskPrefill(task: LinkableTask, userId?: string | null, options: { includeTaskText?: boolean } = {}): TaskPrefill {
  const includeTaskText = options.includeTaskText !== false;
  const blocked = (reason: string): TaskPrefill => ({ ok: false, taskId: task.id, title: task.title, reason });
  if (task.archived) return blocked('The task is archived.');
  if (task.review_status !== 'approved') {
    return blocked(`Its plan is ${reviewLabels[task.review_status] || task.review_status.replace(/_/g, ' ')}. A reviewer must approve the plan before coding starts.`);
  }
  if (!task.project_id) return blocked('No delivery project is linked to this task yet. Link or create one on the task page first.');
  if (userId && userId !== task.creator_id && userId !== task.assignee_id) {
    return blocked('Only the task creator or its assignee can start a linked coding run.');
  }
  const plan = task.plan;
  const goal = includeTaskText
    ? [task.title.trim(), plan?.execution_plan?.trim() ? `Approved execution plan:\n${plan.execution_plan.trim()}` : task.description.trim()]
      .filter(Boolean)
      .join('\n\n')
    : task.title.trim();
  const criteria = includeTaskText ? (task.description.trim() || plan?.task_understanding?.trim() || '') : '';
  return {
    ok: true,
    taskId: task.id,
    projectId: task.project_id,
    title: task.title,
    revision: task.revision,
    taskRef: clip(`task:${task.id}@r${task.revision}`, LIMITS.taskRef),
    goal: clip(goal, LIMITS.goal),
    acceptanceCriteria: clip(criteria, LIMITS.criteria),
    nonGoals: includeTaskText && plan?.what_not_to_do?.trim() ? clip(plan.what_not_to_do.trim(), LIMITS.nonGoals) : null,
    mentorId: task.mentor_id || null,
    externalRef: typeof task.external_ref === 'string' && task.external_ref.trim() ? task.external_ref.trim() : null,
    taskTextWithheld: !includeTaskText,
  };
}

/**
 * The reviewer preselected for a repository: the linked task's mentor when that
 * mentor is one of the repository's enrolled reviewers, otherwise the first
 * enrolled reviewer. The run owner is never preselected (a run needs a distinct
 * reviewer), nor a reviewer the server marks unavailable. The server still checks the choice.
 */
export function defaultReviewer(repository?: Pick<CodingRepository, 'reviewer_ids' | 'reviewers'> | null, mentorId?: string | null, userId?: string | null): string {
  if (!repository) return '';
  const unavailable = new Set((repository.reviewers || []).filter(item => item.available === false).map(item => item.id));
  const eligible = (id: string) => id !== userId && !unavailable.has(id);
  if (mentorId && eligible(mentorId) && repository.reviewer_ids.includes(mentorId)) return mentorId;
  return repository.reviewer_ids.find(eligible) || '';
}

export interface ReviewerOption {
  id: string;
  label: string;
  disabled: boolean;
}

const UNAVAILABLE: Record<string, string> = {
  you: 'you',
  inactive: 'inactive',
  not_builder: 'not a builder',
  unknown_account: 'unknown account',
};

/**
 * Reviewer choices for a repository, in enrolment order: "Name <email>" (the account ID when
 * the server sends no name), " (task mentor)" for the linked task's mentor, and the reason in
 * brackets, disabled, for an account the server says cannot review this run (for example
 * " (inactive)"). The value stays the ID.
 */
export function reviewerOptions(repository?: Pick<CodingRepository, 'reviewer_ids' | 'reviewers'> | null, mentorId?: string | null, userId?: string | null): ReviewerOption[] {
  if (!repository) return [];
  const details = new Map((repository.reviewers || []).map(item => [item.id, item]));
  return repository.reviewer_ids.map(id => {
    const reviewer = details.get(id);
    const name = reviewer?.email ? personLabel({ id, email: reviewer.email, display_name: reviewer.display_name }) : id;
    const disabled = reviewer?.available === false;
    const reason = !disabled ? '' : UNAVAILABLE[reviewer?.unavailable_reason || ''] || (id === userId ? 'you' : 'unavailable');
    const suffix = (id === mentorId ? ' (task mentor)' : '') + (reason ? ` (${reason})` : '');
    return { id, label: name + suffix, disabled };
  });
}

/** Active Builder Studio versions advertised by the server (absent on older servers). */
export const activeAgents = (capabilities?: CodingCapabilities | null): CodingAgentVersion[] =>
  (capabilities?.agents || []).filter(agent => !!agent?.version_id);

/** Repositories this account may start runs in, narrowed to the chosen agent version's grants. */
export const creatableRepositories = (capabilities: CodingCapabilities, agent?: CodingAgentVersion | null) =>
  capabilities.repositories.filter(item => item.can_create && (!agent || agent.repository_ids.includes(item.id)));

/** Server model profiles, narrowed to the chosen agent version's grants. */
export const selectableModels = (capabilities: CodingCapabilities, agent?: CodingAgentVersion | null) =>
  capabilities.models.filter(model => !agent || agent.model_profile_ids.includes(model.id));

/** Honest limits of a version's operations (the server intersects them with the manifest). */
export function agentScopeNotes(agent?: CodingAgentVersion | null): string[] {
  if (!agent) return [];
  const notes: string[] = [];
  if (!agent.operations.includes('propose')) notes.push('This version cannot propose plans, so planning will be denied.');
  if (!agent.operations.includes('write') || !agent.operations.includes('execute')) {
    notes.push('This version cannot write files or execute the fixed tests; runs stop after the plan.');
  }
  if (!agent.repository_ids.length || !agent.model_profile_ids.length) notes.push('This version has no repository or model grant.');
  return notes;
}

export interface IntakeDraft {
  taskRef: string;
  repositoryId: string;
  modelId: string;
  reviewerId: string;
  goal: string;
  criteria: string;
  nonGoals: string;
  scope: string[];
  /** datetime-local value in the user's time zone. */
  deadline: string;
  /** Placeholders a person allows (parsed from "Placeholders you allow"); omitted from the request when empty. */
  placeholders?: AllowedPlaceholder[];
}

/**
 * Request body for POST /coding/runs; optional links and allowances are omitted unless chosen. A
 * story key is sent only with the task link (a story run needs task_id), so every other run's body
 * stays exactly as before story runs.
 */
export function buildAssignment(
  draft: IntakeDraft,
  link?: { taskId: string; projectId: string } | null,
  agentVersionId?: string | null,
  storyKey?: string | null,
): CodingAssignment {
  return {
    mode: 'manual_test',
    task_ref: draft.taskRef,
    repository_id: draft.repositoryId,
    model_profile_id: draft.modelId,
    reviewer_id: draft.reviewerId,
    goal: draft.goal,
    acceptance_criteria: draft.criteria,
    non_goals: draft.nonGoals,
    write_paths: draft.scope,
    deadline: new Date(draft.deadline).toISOString(),
    execution_budget_seconds: 90,
    model_attempt_budget: 2,
    ...(link ? { task_id: link.taskId, project_id: link.projectId } : {}),
    ...(agentVersionId ? { agent_version_id: agentVersionId } : {}),
    ...(draft.placeholders?.length ? { allowed_placeholders: draft.placeholders } : {}),
    ...(link && storyKey ? { story_key: storyKey } : {}),
  };
}

// ------------------------------------------------------------------ story runs (WS15 step A)

/**
 * A story run's prefill as the intake form holds it (/coding?task=<id>&story=<key>): the server's
 * GET /specs/{id}/stories/{key}/prefill, read once the task is linked.
 */
export type StoryLoad =
  | { status: 'none' }
  | { status: 'loading'; key: string }
  | { status: 'ready'; value: StoryPrefill }
  | { status: 'error'; key: string; message: string };

/** The server's words for write paths outside the story (app/coding/story_context.py, 422 story_scope). */
export const STORY_SCOPE_TEXT = 'Write paths must be files the story plans to change.';
export const STORY_LOADING_REASON = 'Loading the story…';
export const STORY_FAILED_REASON = 'The story could not load, so a story run cannot start yet.';
export const STORY_BLOCKED_REASON = 'This story cannot start a run yet: resolve the reasons listed above first.';

/** "Story S-1.2 · packet 0123456789ab · about 840 tokens": the story and packet a run will pin (A-16). */
export function storyNote(story: Pick<StoryPrefill, 'story_key' | 'packet_sha256' | 'tokens'>): string {
  const packet = story.packet_sha256 ? story.packet_sha256.slice(0, 12) : 'not reported';
  const tokens = story.tokens === null ? 'an unreported number of' : String(story.tokens);
  return `Story ${story.story_key} · packet ${packet} · about ${tokens} tokens`;
}

/**
 * The fields a story run starts with: the server's prefill of the assignment, the acceptance
 * criteria and what is out of scope, clipped to the assignment limits. Null while task text is
 * withheld (decision 9a): the story is task text, so the form keeps the task title alone.
 */
export function storyFields(
  story: Pick<StoryPrefill, 'goal' | 'acceptance_criteria' | 'non_goals'>,
  includeTaskText: boolean,
): { goal: string; criteria: string; nonGoals: string | null } | null {
  if (!includeTaskText) return null;
  return {
    goal: clip(story.goal, LIMITS.goal),
    criteria: clip(story.acceptance_criteria, LIMITS.criteria),
    nonGoals: story.non_goals.trim() ? clip(story.non_goals, LIMITS.nonGoals) : null,
  };
}

/** The story's planned files that the chosen repository permits, in the story's order: the run's scope. */
export const storyScope = (planned: readonly string[], permitted: readonly string[]): string[] =>
  planned.filter((path, index) => permitted.includes(path) && planned.indexOf(path) === index);

/** The story's planned files that the chosen repository does not permit (the run cannot change them). */
export const storyOutsideRepository = (planned: readonly string[], permitted: readonly string[]): string[] =>
  planned.filter((path) => !permitted.includes(path));

/**
 * Why Create is disabled for a story run, or null: the story is loading or could not load, the
 * server's prefill lists blockers, or a chosen file is not one the story plans. The server checks
 * every rule again when the run is created.
 */
export function storyBlockedReason(story: StoryLoad, scope: readonly string[]): string | null {
  if (story.status === 'none') return null;
  if (story.status === 'loading') return STORY_LOADING_REASON;
  if (story.status === 'error') return STORY_FAILED_REASON;
  if (story.value.blockers.length) return STORY_BLOCKED_REASON;
  if (scope.some((path) => !story.value.write_paths.includes(path))) return STORY_SCOPE_TEXT;
  return null;
}

/** Backend AllowedPlaceholder limits (app/coding/contracts.py). */
export const PLACEHOLDER_LIMITS = { items: 10, marker: 80, reasonMin: 5, reasonMax: 300, path: 180 } as const;
export const PLACEHOLDERS_HINT = 'One per line: path, marker, reason. Example: calculator.py, TODO, tracked in issue 12';

const PATH_CHARACTERS = /^[A-Za-z0-9_./-]+$/;
const RESERVED_NAMES = new Set(['con', 'prn', 'aux', 'nul', 'credentials', 'secrets', 'node_modules', 'venv']);
const DEVICE_NAME = /^(com|lpt)[0-9]$/i;
const CREDENTIAL_SUFFIXES = ['.pem', '.key', '.p12', '.pfx', '.db', '.sqlite', '.sqlite3', '.env'];

/** Why the server's relative_path rule would refuse a path, or null (mirrors app/coding/contracts.py). */
export function relativePathProblem(value: string): string | null {
  if (!value || value.length > PLACEHOLDER_LIMITS.path || !PATH_CHARACTERS.test(value))
    return `use a relative file path of letters, digits and _ . / - (at most ${PLACEHOLDER_LIMITS.path} characters).`;
  const parts = value.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..' || part.startsWith('.') || part.startsWith('-') || part.endsWith('.')))
    return 'hidden, parent-folder and option-like paths are not allowed.';
  if (parts.some((part) => RESERVED_NAMES.has(part.toLowerCase().split('.')[0]) || DEVICE_NAME.test(part.split('.')[0])))
    return 'reserved or sensitive paths are not allowed.';
  if (CREDENTIAL_SUFFIXES.some((suffix) => value.toLowerCase().endsWith(suffix)))
    return 'credential and database files are not allowed.';
  return null;
}

/**
 * "Placeholders you allow": one `path, marker, reason` per line (the reason may contain commas).
 * Blank lines are ignored. Problems name the line number; a repeated path and marker (compared
 * case-insensitively, as the server matches them) is a problem, and so are more than 10 items.
 */
export function parseAllowedPlaceholders(text: string): { items: AllowedPlaceholder[]; problems: string[] } {
  const items: AllowedPlaceholder[] = [];
  const problems: string[] = [];
  const seen = new Map<string, number>();
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    const n = index + 1;
    const parts = line.split(',');
    if (parts.length < 3) {
      problems.push(`Line ${n}: write the path, the marker and the reason, separated by commas.`);
      return;
    }
    const path = parts[0].trim();
    const marker = parts[1].trim();
    const reason = parts.slice(2).join(',').trim();
    const pathProblem = relativePathProblem(path);
    if (pathProblem) problems.push(`Line ${n}: ${pathProblem}`);
    else if (!marker || marker.length > PLACEHOLDER_LIMITS.marker)
      problems.push(`Line ${n}: the marker needs 1 to ${PLACEHOLDER_LIMITS.marker} characters.`);
    else if (reason.length < PLACEHOLDER_LIMITS.reasonMin || reason.length > PLACEHOLDER_LIMITS.reasonMax)
      problems.push(`Line ${n}: the reason needs ${PLACEHOLDER_LIMITS.reasonMin} to ${PLACEHOLDER_LIMITS.reasonMax} characters.`);
    else {
      const key = `${path}\n${marker}`.toLowerCase();
      const first = seen.get(key);
      if (first) problems.push(`Line ${n} repeats the path and marker of line ${first}.`);
      else {
        seen.set(key, n);
        items.push({ path, marker, reason });
      }
    }
  });
  if (items.length > PLACEHOLDER_LIMITS.items)
    problems.push(`List at most ${PLACEHOLDER_LIMITS.items} placeholders (${items.length} given).`);
  return { items, problems };
}
