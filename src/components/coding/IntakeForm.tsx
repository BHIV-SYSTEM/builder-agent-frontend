import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Link2 } from 'lucide-react';
import { Button } from '../common/Button';
import { PlacementButtons } from '../commands/CommandButton';
import { projectsApi } from '../../services/api';
import { errorText } from '../../services/coding';
import { getSpecForTask, prefill as storyPrefill } from '../../services/specs';
import { tasksApi } from '../../services/tasks';
import { agentRuntimeApi } from '../../services/agentRuntime';
import { KEY_LABEL_NAMES, keyLabelName, liveCheckText, profileOptionText } from '../models/modelText';
import type { DataUseView } from '../../types/agentRuntime';
import type { CodingAssignment, CodingCapabilities, CodingModelProfile } from '../../types/coding';
import type { StoryPrefill } from '../../types/specs';
import {
  activeAgents, agentScopeNotes, buildAssignment, creatableRepositories, DEFAULT_NON_GOALS, defaultReviewer, LIMITS,
  parseAllowedPlaceholders, PLACEHOLDERS_HINT, reviewerOptions, selectableModels, storyBlockedReason, storyFields, storyNote,
  storyOutsideRepository, storyScope, taskPrefill, type StoryLoad, type TaskPrefill,
} from './intake';
import { fieldClass, hintClass, labelClass, toneBox, toneText } from './ui';

// The pure parser lives in ./intake with the other intake rules; exported here as well.
export { parseAllowedPlaceholders } from './intake';

type Linked = Extract<TaskPrefill, { ok: true }>;
type Prefill =
  | { status: 'none' }
  | { status: 'loading'; taskId: string }
  | { status: 'linked'; value: Linked }
  | { status: 'blocked'; value: Extract<TaskPrefill, { ok: false }> }
  | { status: 'error'; taskId: string; message: string };

const taskPath = (id: string) => `/tasks/${encodeURIComponent(id)}`;

const readOnlyFieldClass = `${fieldClass.replace('bg-surface-950', 'bg-surface-900').replace('text-white', 'text-surface-300')} cursor-not-allowed`;

/** Shown when the prefill left out the task text (decision 9a: the Gemini key's tier is not confirmed). */
export const TASK_TEXT_WITHHELD_NOTE = 'Only the task title was filled in. The approved plan, description and non-goals were not copied, because the operator has not confirmed a paid Gemini tier (decision 9a), so task text is not sent to the model. Type what the model needs, or ask the operator to confirm the tier.';

// D-1a (review FR-10): a note that suggests marking task or Niyantran text synthetic says "(only on a
// development or test server)": MODEL_SYNTHETIC_DATA_CLASSES counts only there, and a sandbox server
// refuses to start with it.
/**
 * The same note on a newer server (WS16: its data-use view lists every gated provider), when the
 * operator has not confirmed data use for each provider of the profiles this form offers.
 */
export const TASK_TEXT_WITHHELD_ALL_PROVIDERS_NOTE = 'Only the task title was filled in. The approved plan, description and non-goals were not copied, because the operator has not confirmed data use for every model provider on this server (decision 9a), so task text is not copied into a run. Type what the model needs, or ask the operator to confirm data use or (only on a development or test server) mark task text as synthetic.';
/**
 * D-W73: the same note when the providers that count are confirmed, but the task came from Niyantran
 * and the operator neither consented to sending Niyantran text (niyantran_text in
 * MODEL_EXTERNAL_DATA_CLASSES) nor marked it synthetic; the server's gate would leave it out.
 */
export const TASK_TEXT_NIYANTRAN_NOTE = 'Only the task title was filled in. The approved plan, description and non-goals were not copied, because this task came from Niyantran and the operator has not consented to sending Niyantran text to model providers (niyantran_text in MODEL_EXTERNAL_DATA_CLASSES; decision 9a), so task text is not copied into a run. Type what the model needs, or ask the operator to give that consent or (only on a development or test server) mark Niyantran text as synthetic.';
/** D-W78: the data-use view could not be read, so nothing is known about the operator's settings. */
export const TASK_TEXT_UNREAD_NOTE = "Only the task title was filled in: Builder could not read the server's data-use settings, so task text was not copied (decision 9a). Reload to try again.";
/** Why Create is disabled: the form holds copied task text, but the chosen profile's provider is not confirmed for it (decision 9a). */
export const TASK_TEXT_PROVIDER_BLOCKED_TEXT = 'Task text is filled in, but the operator has not confirmed data use for the chosen profile’s provider (decision 9a). Choose another profile, or use a manual run instead.';

/** The providers behind the data-use gate (WS16): Gemini (by its paid tier), Claude and OpenAI. */
const GATED: readonly string[] = ['gemini', 'anthropic', 'openai'];

/** The operator confirmed data use for this gated provider: its own entry, or Gemini's paid tier on a view without one. */
function attested(view: DataUseView, provider: string): boolean {
  const entry = (Array.isArray(view.providers) ? view.providers : []).find(item => item?.provider === provider);
  if (entry) return entry.attested === true;
  return provider === 'gemini' && view.paid_tier_attested === true;
}

/** The task was imported from Niyantran (its reference starts "niyantran:"), so its text is Niyantran text too. */
const fromNiyantran = (externalRef?: string | null) =>
  typeof externalRef === 'string' && externalRef.trim().toLowerCase().startsWith('niyantran:');

/** The operator marked task text (and, for a Niyantran import, Niyantran text) as synthetic test material. */
function syntheticAllows(view: DataUseView, externalRef?: string | null): boolean {
  const synthetic = view.synthetic_data_classes ?? [];
  return synthetic.includes('task_text') && (!fromNiyantran(externalRef) || synthetic.includes('niyantran_text'));
}

/**
 * D-W73: Niyantran text is a consent class (backend CONSENT_CLASSES), so under an attestation it still
 * needs the operator's consent (niyantran_text in MODEL_EXTERNAL_DATA_CLASSES) or its synthetic mark,
 * for every gated provider. Always true for a task that did not come from Niyantran.
 */
function niyantranAllowed(view: DataUseView, externalRef?: string | null): boolean {
  if (!fromNiyantran(externalRef)) return true;
  const listed = (value: unknown) => Array.isArray(value) && value.includes('niyantran_text');
  return listed(view.external_data_classes) || listed(view.synthetic_data_classes);
}

/** What the task-text rule decided, and whether it was the per-provider rule of a newer server. */
export interface TaskTextDecision {
  allowed: boolean;
  allProviders: boolean;
  /**
   * Set only when the text is withheld for a reason other than a provider's confirmation: `unknown`,
   * the data-use view could not be read (D-W78); `niyantran_consent`, every provider that counts is
   * confirmed, but a Niyantran task's text needs the operator's consent or synthetic mark (D-W73).
   */
  reason?: 'unknown' | 'niyantran_consent';
}

/**
 * Whether the task's own text may be copied into the run; it is sent to the model as part of the
 * assignment. Unknown (the view could not be read): withheld. An older server: allowed with the
 * operator's paid-tier attestation or the synthetic mark, as before. A newer server (its view lists
 * `providers`): the gated providers of `offered` (the providers of the configured profiles the form
 * offers; without it, every listed provider) count, and the text may be copied when the synthetic mark
 * allows it or the operator confirmed data use for each of them (decision 9a, architecture A-26.7).
 * When none of them is gated, the rule of an older server applies. On both, a confirmation copies a
 * Niyantran task's text only with the operator's niyantran_text consent or its synthetic mark (D-W73).
 */
export function taskTextDecision(view: DataUseView | null, externalRef?: string | null, offered?: readonly string[]): TaskTextDecision {
  if (!view) return { allowed: false, allProviders: false, reason: 'unknown' };
  const synthetic = syntheticAllows(view, externalRef);
  const niyantran = niyantranAllowed(view, externalRef);
  const decide = (confirmed: boolean, allProviders: boolean): TaskTextDecision =>
    synthetic || (confirmed && niyantran) ? { allowed: true, allProviders }
      : confirmed ? { allowed: false, allProviders, reason: 'niyantran_consent' }
      : { allowed: false, allProviders };
  if (!Array.isArray(view.providers)) return decide(Boolean(view.paid_tier_attested), false);
  const candidates: readonly unknown[] = offered ?? view.providers.map(item => item?.provider);
  const gated = GATED.filter(provider => candidates.includes(provider));
  if (!gated.length) return decide(Boolean(view.paid_tier_attested), false);
  return decide(gated.every(provider => attested(view, provider)), true);
}

/**
 * The gated providers (Gemini, Claude, OpenAI, each once, in that order) of the configured profiles
 * the intake offers: what taskTextDecision counts (A-26.7). No agent version is chosen when the
 * prefill reads the task, so this is the widest offer (a version only narrows it); a profile whose
 * key is not configured cannot be chosen, so it does not count.
 */
export function offeredProviders(capabilities: CodingCapabilities): string[] {
  const configured = selectableModels(capabilities).filter(model => model.configured).map(model => model.provider);
  return GATED.filter(provider => configured.includes(provider));
}

/** The note for task text the prefill left out (decision 9a), by what the rule decided. */
export function taskTextWithheldNote({ allProviders, reason }: Pick<TaskTextDecision, 'allProviders' | 'reason'>): string {
  if (reason === 'unknown') return TASK_TEXT_UNREAD_NOTE;
  if (reason === 'niyantran_consent') return TASK_TEXT_NIYANTRAN_NOTE;
  return allProviders ? TASK_TEXT_WITHHELD_ALL_PROVIDERS_NOTE : TASK_TEXT_WITHHELD_NOTE;
}

/** Whether the task's own text may be copied into the run (see taskTextDecision). */
export function taskTextAllowed(view: DataUseView | null, externalRef?: string | null, offered?: readonly string[]): boolean {
  return taskTextDecision(view, externalRef, offered).allowed;
}

/**
 * Whether Create must stay disabled because copied task text would go to a provider the operator has
 * not confirmed (decision 9a): the form holds the task's text, a newer server reports each provider's
 * data use, the chosen profile's provider is gated, and neither the synthetic mark nor that
 * provider's attestation (with, for a Niyantran task, the niyantran_text consent or mark; D-W73)
 * allows it. The server checks again before anything is sent.
 */
export function taskTextProviderBlocked(
  linked: Pick<Linked, 'taskTextWithheld' | 'externalRef'> | null,
  dataUse: DataUseView | null,
  profile?: Pick<CodingModelProfile, 'provider'> | null,
): boolean {
  if (!linked || linked.taskTextWithheld || !dataUse || !Array.isArray(dataUse.providers)) return false;
  if (!profile || !GATED.includes(profile.provider)) return false;
  return !syntheticAllows(dataUse, linked.externalRef)
    && !(attested(dataUse, profile.provider) && niyantranAllowed(dataUse, linked.externalRef));
}

/** A story run (WS15 step A): what its prefill means. The packet goes to the model in place of the task plan. */
export const STORY_PREFILL_NOTE = 'The approved story filled in the assignment, its acceptance criteria, what is out of scope and its planned files. The run sends the server’s copy of the story packet to the model instead of the task plan, and the server checks the story again before it plans, approves or runs.';
/** The same note while task text is withheld (decision 9a): the story's text stays out of the form, so only its planned files were filled in. */
export const STORY_PREFILL_FILES_ONLY_NOTE = 'The approved story filled in its planned files only. The run sends the server’s copy of the story packet to the model instead of the task plan, and the server checks the story again before it plans, approves or runs.';
/** Shown when the story's text was not copied (decision 9a); a story run sends the story to the model as its objective. */
export const STORY_TEXT_WITHHELD_NOTE = 'The story’s text was not copied either, because it is task text (decision 9a). A story run sends the server’s copy of the story to the model as its objective, so with Gemini its plan is refused until the operator confirms a paid tier or (only on a development or test server) marks task text as synthetic.';
/** The same note on a newer server (WS16), whose data-use rule covers every gated provider. */
export const STORY_TEXT_WITHHELD_ALL_PROVIDERS_NOTE = 'The story’s text was not copied either, because it is task text (decision 9a). A story run sends the server’s copy of the story to the model as its objective, so its plan is refused until the operator confirms data use for the chosen provider or (only on a development or test server) marks task text as synthetic.';
/** D-W73: the same note when only the operator's consent to Niyantran text (or its synthetic mark) is missing. */
export const STORY_TEXT_WITHHELD_NIYANTRAN_NOTE = 'The story’s text was not copied either, because it is task text from a Niyantran task (decision 9a). A story run sends the server’s copy of the story to the model as its objective, so its plan is refused until the operator consents to sending Niyantran text or (only on a development or test server) marks it as synthetic.';
/** D-W78 (review SF-1): the story note when the data-use view could not be read; it names no provider. */
export const STORY_TEXT_UNREAD_NOTE = "The story’s text was not copied either: Builder could not read the server's data-use settings (decision 9a). Reload to try again.";
/** Shown when the task has no spec: a story comes from its task's spec. */
export const NO_SPEC_TEXT = 'This task has no spec, so it has no stories to run.';
export const STORY_BLOCKERS_ID = 'coding-story-blockers';
const specTabPath = (id: string) => `/tasks/${encodeURIComponent(id)}?tab=spec`;

/**
 * The server's prefill of one story for the intake form: the task's spec (GET /specs?task_id=), then
 * GET /specs/{id}/stories/{key}/prefill. Its blockers are the server's words.
 */
export async function loadStoryPrefill(taskId: string, storyKey: string): Promise<StoryPrefill> {
  const state = await getSpecForTask(taskId);
  if (!state) throw new Error(NO_SPEC_TEXT);
  return storyPrefill(state.spec.id, storyKey);
}

/**
 * A story run's prefill (WS15 step A, architecture A-16): the story and the packet the run will pin
 * ("Story S-1.2 · packet … · about … tokens"), and every reason the server gives why it cannot start
 * yet. Create stays disabled while any is listed. Nothing here is green: a story is a plan, not
 * verified work.
 */
export function StoryRunNotice({ story, taskId, withheld = false, allProviders = false, reason }: { story: StoryLoad; taskId: string; withheld?: boolean; allProviders?: boolean; reason?: TaskTextDecision['reason'] }) {
  if (story.status === 'none') return null;
  if (story.status === 'loading') return <p role="status" className={hintClass}>{`Loading story ${story.key}…`}</p>;
  if (story.status === 'error') return <div role="alert" className={`space-y-2 rounded-lg border p-3 text-sm ${toneBox.error}`}>
    <p className="break-words">{`Could not load story ${story.key}: ${story.message}`}</p>
    <Link to={specTabPath(taskId)} className="inline-block font-medium underline underline-offset-2">Back to the task’s Spec tab</Link>
  </div>;
  const { value } = story;
  return <div data-testid="story-prefill" className="space-y-2 rounded-lg border border-surface-700 bg-surface-800/50 p-3 text-sm text-surface-200">
    <p className="break-words font-semibold text-white">{storyNote(value)}</p>
    <p className="text-surface-300">{withheld ? STORY_PREFILL_FILES_ONLY_NOTE : STORY_PREFILL_NOTE}</p>
    {withheld && <p role="note" className="text-surface-300">{reason === 'unknown' ? STORY_TEXT_UNREAD_NOTE : reason === 'niyantran_consent' ? STORY_TEXT_WITHHELD_NIYANTRAN_NOTE : allProviders ? STORY_TEXT_WITHHELD_ALL_PROVIDERS_NOTE : STORY_TEXT_WITHHELD_NOTE}</p>}
    {/* WS15 step B (A-20): the base a stacked story run starts from, in the server's words. */}
    {value.stack?.text && <p className="break-words text-surface-200">{value.stack.text}</p>}
    {value.blockers.length > 0 && <div role="alert" className={`space-y-1 rounded-md border p-3 ${toneBox.warning}`}>
      <p className="font-medium">{`Story ${value.story_key} cannot start a run yet:`}</p>
      <ul id={STORY_BLOCKERS_ID} className="list-disc space-y-0.5 pl-5">
        {value.blockers.map((blocker, index) => <li key={`${blocker.code}-${index}`} className="break-words">{blocker.text}</li>)}
      </ul>
    </div>}
    <Link to={specTabPath(taskId)} className="inline-block text-brand-300 underline-offset-2 hover:underline">Open the task’s Spec tab</Link>
  </div>;
}

/**
 * What a task-prefilled run is linked to: the task, its SETU PMC/Niyantran ID when recorded, and the
 * delivery project by name (its ID only when the name cannot be read). The link is a record: the run
 * works on the operator-enrolled repository chosen in the form. `storyKey`: the story that prefilled
 * a story run.
 */
export function LinkedTaskNotice({ linked, projectName, onManualRun, storyKey }: { linked: Linked; projectName?: string; onManualRun: () => void; storyKey?: string | null }) {
  // A record of what the run is linked to: a quiet sheet (the register ink is kept for actions).
  return <div data-testid="task-prefill" className="space-y-2 rounded-lg border border-surface-700 bg-surface-800/50 p-3 text-sm text-surface-200">
    <p className="flex items-center gap-2 font-semibold text-white"><Link2 aria-hidden="true" className="h-4 w-4 shrink-0 text-surface-400" />Linked to an approved task</p>
    <p className="break-words">{linked.title}, revision {linked.revision}</p>
    {linked.externalRef && <p className="break-words">SETU PMC/Niyantran ID: <span className="font-mono text-[13px] text-white">{linked.externalRef}</span></p>}
    <p className="break-words">Project {projectName || <span className="break-all font-mono text-[13px]">{linked.projectId}</span>}</p>
    <p className="text-surface-300">{storyKey
      ? linked.taskTextWithheld
        ? `Story ${storyKey} of the task’s approved spec filled in its planned files; the assignment keeps the task title.`
        : `Story ${storyKey} of the task’s approved spec prefilled the assignment; edit it as needed.`
      : 'The approved plan prefilled the assignment; edit it as needed.'} The task and project links are recorded with this run. The run reads and changes only the operator-enrolled repository you choose below; accepted changes are not written into this project.</p>
    <div className="flex flex-wrap gap-3">
      <Link to={taskPath(linked.taskId)} className="text-brand-300 underline-offset-2 hover:underline">Open task</Link>
      <button type="button" onClick={onManualRun} className="text-brand-300 underline-offset-2 hover:underline">Use a manual run instead</button>
    </div>
  </div>;
}

interface IntakeFormProps {
  capabilities: CodingCapabilities;
  userId: string;
  /** Another action is in flight. */
  busy: boolean;
  /** Busy/error/retry feedback for this form, rendered beside its submit button. */
  feedback?: ReactNode;
  onSubmit: (body: CodingAssignment) => void;
  /** Records to start from, for rendering without a server (static tests); the form still loads in the browser. */
  initial?: IntakeSeed;
}

/** A linked task, a story prefill and a chosen repository to render from (static tests). */
export interface IntakeSeed {
  linked?: Linked;
  story?: StoryLoad;
  repositoryId?: string;
  /** The chosen server model profile. */
  modelId?: string;
  /** The data-use view the prefill read; null (the default) when none was read. */
  dataUse?: DataUseView | null;
  /** The prefill withheld task text under a newer server's per-provider rule (default false). */
  allProviders?: boolean;
  /** Why the prefill withheld task text, when no provider's confirmation was the reason (D-W73, D-W78). */
  reason?: TaskTextDecision['reason'];
}

/**
 * "New run" intake: a manual development assignment, or one prefilled from an approved task (/coding?task=<id>),
 * or from one approved story of the task's spec (/coding?task=<id>&story=<key>, WS15 step A).
 * The form is remounted whenever the ?task or ?story value changes, so no reference or text from one task
 * or story can survive into a run for another (or into a manual run).
 */
export function IntakeForm(props: IntakeFormProps) {
  const [params] = useSearchParams();
  const taskParam = params.get('task');
  // A story run starts from its task: ?story= counts only with ?task=.
  const storyParam = taskParam ? params.get('story') : null;
  return <TaskIntakeForm key={`${taskParam ?? ''}|${storyParam ?? ''}`} taskParam={taskParam} storyParam={storyParam} {...props} />;
}

function TaskIntakeForm({ capabilities, userId, busy, feedback, onSubmit, taskParam, storyParam, initial }: IntakeFormProps & { taskParam: string | null; storyParam: string | null }) {
  const [, setParams] = useSearchParams();
  // Static tests start from seeded records; in the browser every field starts empty and loads.
  const seedLinked = initial?.linked ?? null;
  const seedStory: StoryLoad = initial?.story ?? { status: 'none' };
  const seedFields = seedLinked && seedStory.status === 'ready' ? storyFields(seedStory.value, !seedLinked.taskTextWithheld) : null;
  const seedRepository = initial?.repositoryId ? creatableRepositories(capabilities).find(item => item.id === initial.repositoryId) : undefined;
  const [prefill, setPrefill] = useState<Prefill>(seedLinked ? { status: 'linked', value: seedLinked } : { status: 'none' });
  const [story, setStory] = useState<StoryLoad>(seedStory);
  const [taskRef, setTaskRef] = useState(seedLinked?.taskRef ?? '');
  const [agentVersionId, setAgentVersionId] = useState('');
  const [repositoryId, setRepositoryId] = useState(seedRepository?.id ?? '');
  const [modelId, setModelId] = useState(initial?.modelId ?? '');
  /** The data-use view the prefill read, and whether its per-provider rule (WS16) withheld task text. */
  const [dataUse, setDataUse] = useState<DataUseView | null>(initial?.dataUse ?? null);
  const [allProviders, setAllProviders] = useState(initial?.allProviders ?? false);
  const [withheldReason, setWithheldReason] = useState<TaskTextDecision['reason']>(initial?.reason);
  const [reviewerId, setReviewerId] = useState('');
  const [scope, setScope] = useState<string[]>(() => {
    const permitted = seedRepository?.write_paths ?? [];
    return seedStory.status === 'ready' ? storyScope(seedStory.value.write_paths, permitted) : permitted;
  });
  const [goal, setGoal] = useState(seedFields?.goal ?? seedLinked?.goal ?? '');
  const [criteria, setCriteria] = useState(seedFields?.criteria ?? seedLinked?.acceptanceCriteria ?? '');
  const [nonGoals, setNonGoals] = useState(seedFields?.nonGoals ?? seedLinked?.nonGoals ?? DEFAULT_NON_GOALS);
  // "path, marker, reason" lines: placeholders a person allows (the honesty checks skip only those).
  const [placeholderText, setPlaceholderText] = useState('');
  const [deadline, setDeadline] = useState('');
  /** Linked project's name: undefined while loading, '' when it could not be read. */
  const [projectName, setProjectName] = useState<string | undefined>(undefined);
  /** The user picked a reviewer themselves; defaults no longer replace it. */
  const reviewerChosen = useRef(false);

  const agents = activeAgents(capabilities);
  const agent = agents.find(item => item.version_id === agentVersionId) || null;
  const repositories = creatableRepositories(capabilities, agent);
  const models = selectableModels(capabilities, agent);
  const repository = repositories.find(item => item.id === repositoryId);
  const linked = prefill.status === 'linked' ? prefill.value : null;
  const mentorId = linked?.mentorId ?? null;

  useEffect(() => {
    if (!taskParam) { setPrefill({ status: 'none' }); return; }
    let active = true;
    setPrefill({ status: 'loading', taskId: taskParam });
    Promise.all([tasksApi.get(taskParam), agentRuntimeApi.dataUse().catch(() => null)]).then(([task, view]) => {
      if (!active) return;
      // Decision 9a (A-26.7): a newer server counts the gated providers of the configured profiles this
      // form offers. No agent version is chosen yet, so this is the widest offer (a version only narrows it).
      const decision = taskTextDecision(view, task.external_ref, offeredProviders(capabilities));
      setDataUse(view);
      setAllProviders(decision.allProviders);
      setWithheldReason(decision.reason);
      const result = taskPrefill(task, userId, { includeTaskText: decision.allowed });
      if (!result.ok) { setPrefill({ status: 'blocked', value: result }); return; }
      setPrefill({ status: 'linked', value: result });
      setTaskRef(result.taskRef);
      setGoal(result.goal);
      setCriteria(result.acceptanceCriteria);
      if (result.nonGoals) setNonGoals(result.nonGoals);
    }).catch(failure => { if (active) setPrefill({ status: 'error', taskId: taskParam, message: errorText(failure) }); });
    return () => { active = false; };
  }, [taskParam, userId]);

  // The prefill names the linked project by its name, as the run header does.
  const linkedProjectId = linked?.projectId;
  useEffect(() => {
    if (!linkedProjectId) return;
    let active = true;
    setProjectName(undefined);
    projectsApi.get(linkedProjectId)
      .then(project => { if (active) setProjectName(project.name || ''); })
      .catch(() => { if (active) setProjectName(''); });
    return () => { active = false; };
  }, [linkedProjectId]);

  // A story run (?story=, WS15 step A): once the task is linked, the server's prefill of the story fills
  // the assignment, criteria, non-goals and file scope (its text only when task text may be copied,
  // decision 9a); its blockers keep Create disabled.
  const linkedTaskId = linked?.taskId ?? null;
  const withheld = linked?.taskTextWithheld ?? true;
  useEffect(() => {
    if (!storyParam || !linkedTaskId) return;
    let active = true;
    setStory({ status: 'loading', key: storyParam });
    loadStoryPrefill(linkedTaskId, storyParam).then(value => {
      if (!active) return;
      setStory({ status: 'ready', value });
      const fields = storyFields(value, !withheld);
      if (fields) { setGoal(fields.goal); setCriteria(fields.criteria); if (fields.nonGoals) setNonGoals(fields.nonGoals); }
      // A repository chosen before the story loaded keeps only the files the story plans.
      setScope(current => current.filter(path => value.write_paths.includes(path)));
    }).catch(failure => { if (active) setStory({ status: 'error', key: storyParam, message: errorText(failure) }); });
    return () => { active = false; };
  }, [linkedTaskId, storyParam, withheld]);
  // Until its read starts, a requested story counts as loading, so Create cannot send a run without it.
  const storyState: StoryLoad = storyParam && linked && story.status === 'none' ? { status: 'loading', key: storyParam } : story;
  const storyReady = storyState.status === 'ready' ? storyState.value : null;

  // A version that is no longer active falls back to the built-in agent.
  useEffect(() => {
    if (agentVersionId && !agent) setAgentVersionId('');
  }, [agentVersionId, agent]);

  // When the task loads after a repository was chosen, prefer its mentor unless the user picked a reviewer.
  // Only a newly loaded mentor triggers this; repository changes go through chooseRepository.
  useEffect(() => {
    if (mentorId && repository && !reviewerChosen.current) setReviewerId(defaultReviewer(repository, mentorId, userId));
  }, [mentorId]);

  function chooseRepository(id: string) {
    const next = repositories.find(item => item.id === id);
    reviewerChosen.current = false;
    // A story run's scope: the story's planned files that this repository permits.
    const permitted = next?.write_paths || [];
    setRepositoryId(id); setScope(storyReady ? storyScope(storyReady.write_paths, permitted) : permitted); setReviewerId(defaultReviewer(next, mentorId, userId));
  }

  function chooseAgent(id: string) {
    const next = agents.find(item => item.version_id === id) || null;
    setAgentVersionId(id);
    // Grants only narrow the manifest: drop choices the version does not allow.
    if (repositoryId && !creatableRepositories(capabilities, next).some(item => item.id === repositoryId)) chooseRepository('');
    if (modelId && !selectableModels(capabilities, next).some(item => item.id === modelId)) setModelId('');
  }

  // Removing ?task (and ?story) remounts the form (see IntakeForm), so the manual form starts blank.
  function switchToManualRun() {
    setParams(previous => { const next = new URLSearchParams(previous); next.delete('task'); next.delete('story'); return next; }, { replace: true });
  }

  const placeholders = parseAllowedPlaceholders(placeholderText);
  // An allowance only applies to a file the run may change: a note, not a refusal (the server decides).
  const outsideScope = repository ? placeholders.items.filter(item => !scope.includes(item.path)).map(item => item.path) : [];
  // A story run needs its task: without the link, the form is a manual run and sends no story.
  const storyReason = linked ? storyBlockedReason(storyState, scope) : null;
  const unpermitted = storyReady && repository ? storyOutsideRepository(storyReady.write_paths, repository.write_paths) : [];
  const chosenModel = models.find(item => item.id === modelId);
  // Copied task text never goes to a provider the operator has not confirmed (decision 9a, A-26.7).
  const providerBlocked = taskTextProviderBlocked(linked, dataUse, chosenModel);
  const blockedReason = !capabilities.enabled ? 'The operator has not enabled the coding runtime.'
    : capabilities.blockers.length ? 'Resolve the runtime blockers listed above first (operator action).'
    : !repositories.length ? (agent ? 'The chosen agent version has no repository you can start runs in.' : 'Your account does not own an approved repository.')
    : prefill.status === 'loading' ? 'Loading the linked task…'
    : storyReason ? storyReason
    : providerBlocked ? TASK_TEXT_PROVIDER_BLOCKED_TEXT
    : repository && !scope.length ? 'Select at least one permitted file.'
    : placeholders.problems.length ? 'Correct the placeholders you allow (see the problems listed under that field).'
    : '';
  const blockedBy = blockedReason ? `coding-intake-blocked${storyReady?.blockers.length ? ` ${STORY_BLOCKERS_ID}` : ''}` : undefined;

  return <form className="space-y-4 p-4" onSubmit={event => {
    event.preventDefault();
    if (!repository || !deadline || prefill.status === 'loading' || storyReason || providerBlocked || placeholders.problems.length) return;
    onSubmit(buildAssignment(
      { taskRef, repositoryId, modelId, reviewerId, goal, criteria, nonGoals, scope, deadline, placeholders: placeholders.items },
      linked ? { taskId: linked.taskId, projectId: linked.projectId } : null,
      agent?.version_id,
      linked ? storyReady?.story_key : null,
    ));
  }}>
    {prefill.status === 'loading' && <p role="status" className={hintClass}>Loading task {prefill.taskId}…</p>}
    {linked && <LinkedTaskNotice linked={linked} projectName={projectName} onManualRun={switchToManualRun} storyKey={storyReady?.story_key} />}
    {linked?.taskTextWithheld && <p role="note" className={hintClass}>{taskTextWithheldNote({ allProviders, reason: withheldReason })}</p>}
    {linked && <StoryRunNotice story={storyState} taskId={linked.taskId} withheld={linked.taskTextWithheld} allProviders={allProviders} reason={withheldReason} />}
    {prefill.status === 'blocked' && <div role="alert" className="space-y-2 rounded-lg border border-amber-700 bg-amber-950/30 p-3 text-sm text-amber-200">
      <p className="font-medium">Task “{prefill.value.title}” cannot start a coding run yet.</p>
      <p>{prefill.value.reason}</p>
      <p>You can still start an unlinked manual run below.</p>
      <Link to={taskPath(prefill.value.taskId)} className="inline-block font-medium underline underline-offset-2">Back to the task</Link>
    </div>}
    {prefill.status === 'error' && <div role="alert" className="space-y-2 rounded-lg border border-rose-800 bg-rose-950/30 p-3 text-sm text-rose-200">
      <p>Could not load the linked task: {prefill.message}. Reload the page, or start an unlinked manual run below.</p>
      <Link to={taskPath(prefill.taskId)} className="inline-block font-medium underline underline-offset-2">Back to the task</Link>
    </div>}

    <label className={labelClass}>{linked ? 'Linked task reference' : 'Manual test reference'}
      <input required maxLength={LIMITS.taskRef} readOnly={!!linked} value={taskRef} onChange={event => setTaskRef(event.target.value)}
        className={linked ? readOnlyFieldClass : fieldClass} placeholder="Your approved development task reference" />
    </label>
    <label className={labelClass}>Agent version
      <select className={fieldClass} value={agentVersionId} onChange={event => chooseAgent(event.target.value)}>
        <option value="">Built-in development agent</option>
        {agents.map(item => <option key={item.version_id} value={item.version_id}>{item.name} ({item.slug}), version {item.version_no}</option>)}
      </select>
    </label>
    {/* Modes (WS5) from the command registry: disabled with their reason until packs ship. */}
    <PlacementButtons placement="intake.agent_version" context={null} label="Agent modes" />
    <p className={hintClass}>
      {agent ? `Builder Studio version (not Registry approved). Operations: ${agent.operations.join(', ') || 'none'}.`
        : capabilities.agent ? `Built-in agent ${capabilities.agent.id}, version ${capabilities.agent.version} (not Registry approved).` : 'Server default development agent.'}
      {!agents.length && ' No active Builder Studio agent versions are advertised.'}
    </p>
    {agentScopeNotes(agent).map(note => <p key={note} className="text-sm text-amber-300">{note}</p>)}
    <label className={labelClass}>Approved repository
      <select required className={fieldClass} value={repositoryId} onChange={event => chooseRepository(event.target.value)}>
        <option value="">Select repository</option>
        {repositories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    <label className={labelClass}>Server model profile
      <select required className={fieldClass} value={modelId} onChange={event => setModelId(event.target.value)}
        aria-describedby={chosenModel && (chosenModel.provider === 'anthropic' || chosenModel.provider === 'openai') ? 'coding-model-hint' : undefined}>
        <option value="">Select provider/model</option>
        {models.map(model => <option key={model.id} value={model.id} disabled={!model.configured}>
          {profileOptionText(model)}
        </option>)}
      </select>
    </label>
    {/* A Claude or OpenAI profile (WS16): whether an operator-run live check passed, and which key pays. */}
    {chosenModel && (chosenModel.provider === 'anthropic' || chosenModel.provider === 'openai') && <div id="coding-model-hint" data-testid="coding-model-hint" className="space-y-1">
      <p className={hintClass}>{liveCheckText(chosenModel.live_check)}</p>
      <p className={hintClass}>{`Credits come from the ${keyLabelName(chosenModel.key_label) ?? KEY_LABEL_NAMES.standard} key. When they run out, Builder says so and does not switch profiles.`}</p>
    </div>}
    <p className={hintClass}>Model profiles and credentials are configured by the backend operator. Keys never belong in this form.</p>
    <label className={labelClass}>Distinct reviewer account
      <select required className={fieldClass} value={reviewerId} onChange={event => { reviewerChosen.current = true; setReviewerId(event.target.value); }}>
        <option value="">Select approved reviewer</option>
        {reviewerOptions(repository, mentorId, userId).map(item => <option key={item.id} value={item.id} disabled={item.disabled}>{item.label}</option>)}
      </select>
    </label>
    {repository && mentorId && mentorId !== userId && !repository.reviewer_ids.includes(mentorId) && <p className={hintClass}>
      The task’s mentor is not an enrolled reviewer for this repository; choose one of its enrolled reviewers.
    </p>}
    {repository && <fieldset className="space-y-2">
      <legend className={labelClass}>Permitted file changes</legend>
      {repository.write_paths.map(name => <label key={name} className="flex min-w-0 items-center gap-3 text-sm text-surface-200">
        <input type="checkbox" className="h-4 w-4 shrink-0 accent-brand-600" checked={scope.includes(name)} onChange={event => setScope(current => event.target.checked ? [...current, name] : current.filter(item => item !== name))} />
        <span className="min-w-0 break-all font-mono text-[13px]">{name}</span>
      </label>)}
    </fieldset>}
    {storyReady && unpermitted.length > 0 && <p className={`text-sm ${toneText.warning}`}>{`Story ${storyReady.story_key} also plans files this repository does not permit, so this run cannot change them: ${unpermitted.join(', ')}.`}</p>}
    <label className={labelClass}>Assignment
      <textarea required minLength={10} maxLength={LIMITS.goal} rows={4} className={fieldClass} value={goal} onChange={event => setGoal(event.target.value)} />
    </label>
    <label className={labelClass}>Acceptance criteria
      <textarea required minLength={5} maxLength={LIMITS.criteria} rows={3} className={fieldClass} value={criteria} onChange={event => setCriteria(event.target.value)} />
    </label>
    <label className={labelClass}>Out of scope
      <textarea required maxLength={LIMITS.nonGoals} rows={2} className={fieldClass} value={nonGoals} onChange={event => setNonGoals(event.target.value)} />
    </label>
    <label className={labelClass}>Placeholders you allow (optional)
      <textarea rows={2} maxLength={6000} spellCheck={false} className={`${fieldClass} font-mono text-[13px]`} value={placeholderText}
        aria-describedby={`coding-placeholders-hint${placeholders.problems.length ? ' coding-placeholders-problems' : ''}`} aria-invalid={placeholders.problems.length > 0 || undefined}
        onChange={event => setPlaceholderText(event.target.value)} />
    </label>
    <p id="coding-placeholders-hint" className={hintClass}>{PLACEHOLDERS_HINT}</p>
    {placeholders.problems.length > 0 && <ul id="coding-placeholders-problems" className="list-disc space-y-0.5 pl-5 text-sm text-rose-300">
      {placeholders.problems.map(problem => <li key={problem}>{problem}</li>)}
    </ul>}
    {outsideScope.length > 0 && <p className="text-sm text-amber-300">Not among the permitted file changes, so the allowance cannot apply: {outsideScope.join(', ')}.</p>}
    <label className={labelClass}>Deadline (your local time)
      <input required type="datetime-local" className={fieldClass} value={deadline} onChange={event => setDeadline(event.target.value)} />
    </label>
    <p className={hintClass}>Budget: at most two model calls and 90 seconds of execution, subject to operator caps.</p>
    <div className="space-y-2">
      <Button type="submit" className="w-full" disabled={busy || !!blockedReason} aria-describedby={blockedBy}>Inspect approved repository</Button>
      {blockedReason && <p id="coding-intake-blocked" className={hintClass}>{blockedReason}</p>}
      {feedback}
    </div>
  </form>;
}
