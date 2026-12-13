import { apiRequest, apiBlobRequest } from './api';
import { definiteRefusal } from './coding';
import { saveBlob } from './saveFile';
import type { Project } from '../types';
import { normalizeExternalRef } from '../types/tasks';
import type {
  BuilderTask,
  DoneOptions,
  GuidanceAttempt,
  Plan,
  RecordData,
  Registry,
  TaskCodingRun,
  TaskDoneRequest,
  TaskEvent,
  TaskInput,
  TaskProjectDraft,
  TaskRecord,
} from '../types/tasks';

const path = (id: string) => `/tasks/${encodeURIComponent(id)}`;
const json = (method: string, data: unknown) => ({ method, body: JSON.stringify(data) });
/**
 * A typed PMC reference is sent trimmed, blank as null (clears it). A brief without the
 * field (older callers) omits it, which keeps the saved value on PATCH.
 */
const brief = <T extends TaskInput>(data: T): T =>
  data.external_ref === undefined
    ? data
    : { ...data, external_ref: normalizeExternalRef(data.external_ref) };
type Pending = { key: string; revision: number };
const pending = new Map<string, Pending>();

/** The document formats of the task export (WS7 step 1a): the brief as DOCX, the packet as HTML. */
export type TaskDocumentFormat = 'docx' | 'html';

/**
 * The saved name of a document export, `task-<short id>-brief.docx` or `task-<short id>-packet.html`.
 * The browser names the file itself: the API does not expose Content-Disposition across origins.
 */
export const taskExportFileName = (id: string, format: TaskDocumentFormat) =>
  `task-${id.slice(0, 8).replace(/[^A-Za-z0-9_-]/g, '_')}-${format === 'docx' ? 'brief.docx' : 'packet.html'}`;

const storage = () => (typeof window !== 'undefined' ? window.sessionStorage : undefined);

async function generate(id: string, revision: number): Promise<GuidanceAttempt> {
  const storageKey = `bhiv_guidance_${id}`;
  let request = pending.get(storageKey);
  if (!request) {
    try {
      const saved = JSON.parse(storage()?.getItem(storageKey) || 'null');
      if (saved && typeof saved.key === 'string' && Number.isInteger(saved.revision))
        request = saved;
    } catch {
      /* unavailable storage does not prevent a request */
    }
  }
  request ??= { key: crypto.randomUUID(), revision };
  pending.set(storageKey, request);
  try {
    storage()?.setItem(storageKey, JSON.stringify(request));
  } catch {
    /* memory fallback */
  }
  const clear = () => {
    pending.delete(storageKey);
    try {
      storage()?.removeItem(storageKey);
    } catch {
      /* memory fallback */
    }
  };
  try {
    const result = await apiRequest<GuidanceAttempt>(path(id) + '/guidance', {
      ...json('POST', { expected_revision: request.revision }),
      headers: { 'Idempotency-Key': request.key },
      timeoutMs: 155000,
    });
    if (result.status !== 'running') clear();
    return result;
  } catch (error) {
    // Unknown/5xx outcomes retain the same key and original revision across retries/reloads. A
    // definite refusal (a 4xx, or a data-use refusal such as 503 paid_tier_required, given before
    // anything was recorded) ends the key, so a later request uses the task's current revision.
    if (definiteRefusal(error)) clear();
    throw error;
  }
}

export const tasksApi = {
  registry: () => apiRequest<Registry>('/modules'),
  /** `awaitingReview`: only tasks whose saved plan waits for this account as mentor. */
  list: (archived = false, offset = 0, awaitingReview = false) =>
    apiRequest<BuilderTask[]>(
      `/tasks?archived=${archived}&offset=${offset}&limit=50` +
        (awaitingReview ? '&awaiting_review=true' : ''),
    ),
  create: (data: TaskInput) => apiRequest<BuilderTask>('/tasks', json('POST', brief(data))),
  get: (id: string) => apiRequest<BuilderTask>(path(id)),
  /**
   * Saves the brief and status. `done` (why the task is done) is sent only when given: the
   * server requires it on the transition to done and refuses it on any other save.
   */
  update: (
    task: BuilderTask,
    data: TaskInput & { status: BuilderTask['status']; archived: boolean; done?: TaskDoneRequest },
  ) => {
    const { done, ...rest } = data;
    return apiRequest<BuilderTask>(
      path(task.id),
      json('PATCH', {
        ...brief(rest),
        expected_revision: task.revision,
        ...(done ? { done: { ground: done.ground, reason: done.reason?.trim() || null } } : {}),
      }),
    );
  },
  /** The grounds the server allows for marking this task done now (task participants). */
  doneOptions: (taskId: string) => apiRequest<DoneOptions>(path(taskId) + '/done-options'),
  assign: (task: BuilderTask, assignee: string, mentor: string) =>
    apiRequest<BuilderTask>(
      path(task.id) + '/assign',
      json('POST', {
        expected_revision: task.revision,
        assignee_email: assignee || null,
        mentor_email: mentor || null,
      }),
    ),
  savePlan: (task: BuilderTask, plan: Plan) =>
    apiRequest<BuilderTask>(
      path(task.id) + '/plan',
      json('PATCH', { expected_revision: task.revision, plan }),
    ),
  review: (task: BuilderTask, decision: 'approved' | 'changes_requested', comment: string) =>
    apiRequest<BuilderTask>(
      path(task.id) + '/review',
      json('POST', { expected_revision: task.revision, decision, comment }),
    ),
  generate,
  attempts: (id: string) => apiRequest<GuidanceAttempt[]>(path(id) + '/guidance'),
  records: (id: string) => apiRequest<TaskRecord[]>(path(id) + '/records'),
  events: (id: string) => apiRequest<TaskEvent[]>(path(id) + '/events'),
  addRecord: (task: BuilderTask, data: RecordData) =>
    apiRequest<TaskRecord>(
      path(task.id) + '/records',
      json('POST', { expected_revision: task.revision, data }),
    ),
  editRecord: (task: BuilderTask, record: TaskRecord, data: RecordData) =>
    apiRequest<TaskRecord>(
      path(task.id) + `/records/${record.id}`,
      json('PATCH', {
        expected_revision: task.revision,
        expected_record_revision: record.revision,
        data,
      }),
    ),
  reviewRecord: (
    task: BuilderTask,
    record: TaskRecord,
    decision: 'approved' | 'changes_requested',
    comment: string,
  ) =>
    apiRequest<TaskRecord>(
      path(task.id) + `/records/${record.id}/review`,
      json('POST', {
        expected_revision: task.revision,
        expected_record_revision: record.revision,
        decision,
        comment,
      }),
    ),
  async download(id: string, format: 'json' | 'markdown') {
    const blob = await apiBlobRequest(`${path(id)}/export?format=${format}`, {
      timeoutMs: 20000,
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `task-${id}.${format === 'json' ? 'json' : 'md'}`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  /**
   * Brief as DOCX or Packet as HTML: GET /tasks/{id}/export?format=docx|html, built by the API
   * process from this task's own records (no uploaded file, no container, no model). The server
   * answers 503 feature_disabled while its document tools are switched off.
   */
  async exportDocument(
    id: string,
    format: TaskDocumentFormat,
    save: (blob: Blob, filename: string) => void = saveBlob,
  ): Promise<Blob> {
    const blob = await apiBlobRequest(`${path(id)}/export?format=${format}`, {
      headers: { Accept: '*/*' },
      timeoutMs: 30000,
    });
    save(blob, taskExportFileName(id, format));
    return blob;
  },
  // Task <-> delivery project. Every write is checked against the task revision, so a
  // retried request after a lost response fails with 409 instead of linking twice; a
  // conflicting "create" is rolled back by the server and leaves no orphan project.
  linkProject: (task: BuilderTask, projectId: string) =>
    apiRequest<BuilderTask>(
      path(task.id) + '/project',
      json('POST', { expected_revision: task.revision, project_id: projectId }),
    ),
  createProjectForTask: (task: BuilderTask, draft: TaskProjectDraft) =>
    apiRequest<BuilderTask>(
      path(task.id) + '/project',
      json('POST', {
        expected_revision: task.revision,
        create: {
          name: draft.name.trim(),
          // Blank keeps the server default: the task description.
          description: draft.description.trim() || null,
          language: draft.language,
          framework: draft.framework,
        },
      }),
    ),
  unlinkProject: (task: BuilderTask) =>
    apiRequest<BuilderTask>(
      path(task.id) + '/project/unlink',
      json('POST', { expected_revision: task.revision }),
    ),
  /** Tasks delivered in a project the caller owns (404 for anyone else's project). */
  projectTasks: (projectId: string) =>
    apiRequest<BuilderTask[]>(`/projects/${encodeURIComponent(projectId)}/tasks`),
  /**
   * Coding runs started from this task that the caller owns or reviews, newest first.
   * Builder accounts only; 503 while the server has no Coding Runtime manifest.
   */
  codingRuns: (taskId: string) =>
    apiRequest<TaskCodingRun[]>(
      `/coding/runs?task_id=${encodeURIComponent(taskId)}&limit=50`,
    ),
};

// Function words that say nothing about which project fits a task.
const STOPWORDS = new Set(
  (
    'a an and are as at be but by do for from has have if in into is it its me my no not of on ' +
    'or our so than that the their then this to up us via was we were what when where which ' +
    'who will with without would you your add use using make new build create task project'
  ).split(' '),
);

/** Lower-case words of a text (2+ letters, no stopwords), mapped to their first spelling. */
export function projectWords(text: string | null | undefined): Map<string, string> {
  const words = new Map<string, string>();
  for (const word of (text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (word.length < 2 || STOPWORDS.has(word) || /^\d+$/.test(word)) continue;
    // Fold a simple plural so "checks" matches "check"; both sides fold the same way.
    const plural = word.length > 3 && word.endsWith('s') && !word.endsWith('ss');
    const key = plural ? word.slice(0, -1) : word;
    if (!words.has(key)) words.set(key, word);
  }
  return words;
}

export interface ProjectSuggestion {
  project: Project;
  /** Shared words; a word in the project name counts twice. 0 means no overlap. */
  score: number;
  /** The project's own spelling of each shared word, sorted. */
  matches: string[];
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Deterministic project suggestions for a task: word overlap between the task title and
 * description and each project's name and description. No AI and no network call; ties
 * are ordered by name, then id, so the same inputs always give the same order.
 */
export function rankProjectsForTask(
  task: Pick<BuilderTask, 'title' | 'description'>,
  projects: Project[],
): ProjectSuggestion[] {
  const taskWords = projectWords(`${task.title}\n${task.description}`);
  return projects
    .map((project) => {
      const name = projectWords(project.name);
      const shared = new Map([...projectWords(project.description), ...name]);
      const keys = [...shared.keys()].filter((key) => taskWords.has(key));
      return {
        project,
        score: keys.reduce((sum, key) => sum + (name.has(key) ? 2 : 1), 0),
        matches: keys.map((key) => shared.get(key) as string).sort(byText),
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        byText(a.project.name.toLowerCase(), b.project.name.toLowerCase()) ||
        byText(a.project.id, b.project.id),
    );
}
