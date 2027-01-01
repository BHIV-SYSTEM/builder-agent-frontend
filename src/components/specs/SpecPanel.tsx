import { Fragment, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../common/Button';
import { FIELD_HINT_CLASS } from '../common/fieldStyles';
import { codeClass, toneBox, toneText } from '../coding/ui';
import { ApiError } from '../../services/api';
import { errorCode } from '../../services/coding';
import * as specsApi from '../../services/specs';
import {
  TRACKS,
  type ModelDraftResult,
  type RevisionRef,
  type SpecConfig,
  type SpecDocument,
  type SpecState,
  type SpecTrack,
  type TaskFocus,
  type TaskFocusDirect,
  type Track,
  type TriageHistory,
  type VersionSummary,
  type VersionView,
} from '../../types/specs';
import { whenText } from '../tasks/format';
import { modelCallSummary } from '../models/modelText';
import { ArtifactCard, type CardBlocks, type CardEntry } from './ArtifactCard';
import { ArtifactEditor, DraftConflict } from './ArtifactEditor';
import { storySatisfied, storyStatuses } from './board';
import { FocusNotice } from './FocusNotice';
import { approvalIncomplete, artifactTitle, countsAsApproved, humanCode, requiredRolesText, stillNeedsText, trackLabel } from './labels';
import { PatchSeriesCard } from './PatchSeriesCard';
import { ReactivateDialog, REACTIVATE_SPEC } from './ReactivateDialog';
import { ReadinessCard } from './ReadinessCard';
import { SWITCHES_SUMMARY, coverageText, policyRows } from './stepB';
import { StoryActionDialog } from './StoryActionDialog';
import { StoryBoard, type StoryActionMode } from './StoryBoard';
import { SwitchDialog } from './SwitchDialog';
import { KEEP_DIRECT_TEXT, TrackDialog, TriageCard, type TrackChangeLoad } from './TriageCard';

export const SPEC_TITLE_ID = 'spec-title';
export const SPEC_TITLE = 'Spec';
export const SPEC_INTRO =
  'A larger task can be planned as a spec first: requirements, an architecture on the full track, then stories that each become one focused coding run. A person approves every version; nothing is approved by a timer, by default or by a model.';
export const CANDIDATE_NOTE = 'Specs are available to builder accounts.';
export const LOADING_TEXT = 'Loading the spec…';
export const RELOAD_SPEC = 'Reload spec';
export const NOT_EDITOR_TEXT = 'Only the task creator or its assigned builder can change this spec.';
export const ARCHIVED_TEXT = 'Restore the archived task first.';
export const ABANDONED_TEXT = 'This spec is abandoned. Reactivate it before changing it.';
export const PLAN_NOT_APPROVED_TEXT = 'Approve the task plan before planning or drafting its spec.';
export const STORIES_TEMPLATE_TEXT = 'Approve the requirements before drafting stories from a template.';
export const PLAN_CHANGED_TEXT =
  'The task plan changed after this spec started. Versions based on the earlier plan are marked stale.';
export const UNCERTAIN_TEXT = 'Its outcome is not confirmed yet: the spec is reloaded to show what was recorded.';
export const SPEC_DRAFTING_REASON_ID = 'spec-drafting-reason';
export const REACTIVATED_TEXT = 'The spec is active again. Builder kept every version and your reason.';
const RELOAD_ID = 'spec-reload';
const NEXT_TITLE_ID = 'spec-next-title';
const REACTIVATE_REASON_ID = 'spec-reactivate-reason';

const sheet = 'rounded-lg border border-surface-800 bg-surface-900 p-4 sm:p-5';
const alertClass = 'rounded-md border border-rose-800 bg-rose-950/30 px-4 py-3 text-sm text-rose-200';
const statusClass = 'rounded-md border border-surface-700 bg-surface-950 px-4 py-3 text-sm text-surface-100';

/** Records to start from, for rendering without a server (static tests); the panel still loads. */
export interface SpecPanelSeed {
  config?: SpecConfig | null;
  triage?: TriageHistory | null;
  state?: SpecState | null;
  /** Version views (GET .../artifacts/{id}: content, Markdown and findings). */
  versions?: VersionView[];
  /** The newest track change (GET .../events), as the panel loads it when the tracks differ. */
  trackChange?: TrackChangeLoad | null;
  /** WS15 step B: the task's focus view (GET /specs/focus?task_id=), as the panel loads it. */
  focus?: TaskFocus | null;
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  /** The spec tools are off on this server (503 feature_disabled): its words. */
  | { status: 'off'; message: string }
  | { status: 'ready'; config: SpecConfig | null; triage: TriageHistory; state: SpecState | null };

export type Message = { tone: 'error' | 'notice'; text: string };

const EMPTY_TRIAGE: TriageHistory = { latest: null, history: [] };
const versionKey = (version: Pick<VersionSummary, 'id' | 'revision'>) => `${version.id}@${version.revision}`;

/** Whether `text` names `ref` as a whole token ("S-1.1" is not named by "S-1.10"). */
const names = (text: string, ref: string) =>
  new RegExp(`(^|[^A-Za-z0-9])${ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`).test(text);

/**
 * The refusal in the server's words, with the refs and field paths it names (never a submitted
 * value). Refs the words already name (409 duplicate_story_key names its keys) are not repeated.
 */
function refusalText(error: unknown): string {
  const base = error instanceof Error && error.message ? error.message : 'The request failed.';
  const refs = specsApi.errorRefs(error).filter((ref) => !names(base, ref));
  const fields = specsApi.errorFields(error);
  let text = refs.length ? `${base} (${refs.join(', ')})` : base;
  if (fields.length) text += ` Fields: ${fields.slice(0, 10).join(', ')}${fields.length > 10 ? ` and ${fields.length - 10} more` : ''}.`;
  return text;
}

/** The refusal in the server's words (refusalText); a 5xx that is not final says the outcome is open. */
export function failureText(error: unknown): string {
  const text = refusalText(error);
  return error instanceof ApiError && error.status >= 500 && !specsApi.specAnswerDefinite(error) ? `${text} ${UNCERTAIN_TEXT}` : text;
}

/**
 * What a failed POST /specs after "Use a different track" means (FE-1). The person's choice is
 * recorded either way. A definite refusal means the spec did not start. A lost answer or a 5xx
 * that is not final may still have started it, so the text follows the reload: `reloaded` is the
 * task's spec as read again (null: none; undefined: the read failed too).
 */
export function startOutcome(track: SpecTrack, error: unknown, reloaded?: SpecState | null): Message {
  const choice = `Your choice of the ${track} track is recorded`;
  if (specsApi.specAnswerDefinite(error)) return { tone: 'error', text: `${choice}, but the spec did not start: ${failureText(error)}` };
  const open = `${choice}. Starting the spec had no final answer (${refusalText(error)})`;
  if (reloaded === undefined)
    return { tone: 'error', text: `${open}, and the spec could not be read again, so whether it started is not confirmed.` };
  if (reloaded) return { tone: 'notice', text: `${open}; read again, the task now has a spec: ${trackLabel(reloaded.spec.track)}.` };
  return { tone: 'error', text: `${open}; read again, the task has no spec yet. Start it again from the Track card.` };
}

/** POST /specs from the person's recorded choice; an open outcome reads the task's spec again (FE-1). */
export async function startSpecAfterChoice(taskId: string, track: SpecTrack, triageId: string): Promise<Message | string> {
  try {
    await specsApi.createSpec({ task_id: taskId, track, triage_id: triageId });
  } catch (error) {
    if (specsApi.specAnswerDefinite(error)) return startOutcome(track, error);
    let reloaded: SpecState | null | undefined;
    try {
      reloaded = await specsApi.getSpecForTask(taskId);
    } catch {
      reloaded = undefined;
    }
    return startOutcome(track, error, reloaded);
  }
  return `${trackLabel(track)} is recorded as your choice and the spec is started.`;
}

/** Codes of a draft save that cannot succeed with the editor's revision: it moved on, or is no draft. */
const MOVED_ON: ReadonlySet<string> = new Set(['revision_conflict', 'not_draft']);

/**
 * FE-4: a save refused because the draft moved on (409 revision_conflict, or not_draft) becomes a
 * DraftConflict holding the version as it is now, so the editor can offer to apply the open edits
 * to it; null for any other failure. The edits stay in the editor either way.
 */
export async function draftConflict(editing: Pick<VersionSummary, 'id' | 'spec_id'>, error: unknown): Promise<DraftConflict | null> {
  if (!MOVED_ON.has(errorCode(error) ?? '')) return null;
  try {
    return new DraftConflict(failureText(error), await specsApi.getVersion(editing.spec_id, editing.id));
  } catch (readError) {
    return new DraftConflict(failureText(error), null, refusalText(readError));
  }
}

/** A person's name for an account id: "you", the task people's names, else the short id. */
export function actorName(accountId: string, viewerId: string, nameOf?: (accountId: string) => string | null): string {
  if (accountId && accountId === viewerId) return 'you';
  return (accountId && nameOf?.(accountId)) || (accountId ? `account ${accountId.slice(0, 8)}` : 'an unknown account');
}

/**
 * A model draft's outcome in Builder's fixed words (never model text); a failed or stale attempt is
 * an error. A Claude or OpenAI attempt's record (WS16) adds " Model: Claude (Anthropic) · …".
 */
export function draftOutcome(result: ModelDraftResult, title: string): Message {
  const text = result.attempt.text ?? `The AI draft ended as "${humanCode(result.attempt.status)}".`;
  const failed = result.attempt.status === 'failed' || result.attempt.status === 'stale';
  const summary = modelCallSummary(result.attempt.model_call);
  return { tone: failed ? 'error' : 'notice', text: `${title}: ${text}${summary ? ` Model: ${summary}.` : ''}` };
}

/** WS15 step B (P9 Amendment B-6): the panel's notice once the server recorded a story action. */
export const intentGapRecordedText = (storyKey: string) => `Story ${storyKey}: the intent gap is recorded.`;
export const acceptanceKeptText = (storyKey: string) =>
  `Story ${storyKey}: the acceptance is kept without a new run (not re-verified).`;

/**
 * A story action with a person's reason (A-7, A-26 CR-5, P9 Amendment B-6): POST .../intent-gap or
 * .../keep-acceptance with the spec's expected_revision. Resolves with the panel's notice once the
 * server recorded it; throws the server's refusal (the dialog shows it).
 */
export async function sendStoryAction(spec: RevisionRef, storyKey: string, mode: StoryActionMode, reason: string): Promise<string> {
  if (mode === 'report') {
    await specsApi.reportIntentGap(spec, storyKey, { reason });
    return intentGapRecordedText(storyKey);
  }
  await specsApi.keepAcceptance(spec, storyKey, reason);
  return acceptanceKeptText(storyKey);
}

/**
 * D-B107 (review F2-3): whether a refused story action closes its dialog. A keep refused with 409
 * revision_conflict means the spec changed behind the dialog: the panel reloads, then closes the
 * dialog and shows the refusal in its error line, so the person opens the keep action again on the
 * content they can now see (a retry from the open dialog would send the reloaded revision, and a
 * keep could land on content the person never saw). A report, and every other refusal of a keep,
 * stays in the dialog with its text (P9 Amendment B-6).
 */
export function closesOnRefusal(mode: StoryActionMode, error: unknown): boolean {
  return mode === 'keep' && error instanceof ApiError && error.status === 409 && errorCode(error) === 'revision_conflict';
}

/** The panel's error line after such a refusal: the server's words, then a failed reload beside them. */
export function refusalMessage(error: unknown, stale: string | null): Message {
  const text = failureText(error);
  return { tone: 'error', text: stale ? `${text} ${stale}` : text };
}

/**
 * The person's decision on the focus monitor's recommendation (A-13, P9 Amendment B-8): POST
 * /specs/switch with the request key of the task, the run and the track. Resolves with the panel's
 * notice (the Track dialog's words); throws the server's refusal (the dialog shows it).
 */
export async function switchFromFocus({
  taskId,
  runId,
  track,
  reason,
}: {
  taskId: string;
  runId: string;
  track: Track;
  reason: string;
}): Promise<string> {
  await specsApi.switchTrack({ taskId, runId, track, reason });
  return track === 'direct'
    ? `${trackLabel('direct')} is recorded as your choice. No spec is created.`
    : `${trackLabel(track)} is recorded as your choice and the spec is started.`;
}

/** The epic keys of an approved requirements view, in document order. */
function epicKeysOf(view: VersionView | undefined): string[] {
  const epics = (view?.content as { epics?: unknown } | null | undefined)?.epics;
  if (!Array.isArray(epics)) return [];
  return epics
    .map((epic) => (epic && typeof epic === 'object' ? (epic as { key?: unknown }).key : undefined))
    .filter((key): key is string => typeof key === 'string' && !!key);
}

/**
 * The artifact cards of a spec, in the order the work goes: the brief (optional; on the full
 * track, or when one exists), the requirements, the architecture (full track), then the stories:
 * one set on a light spec, one per epic of the approved requirements on a full spec (and any other
 * epic that already has stories).
 */
export function specCards(state: SpecState, epicKeys: readonly string[]): CardEntry[] {
  const byKey = new Map(state.artifacts.map((entry) => [`${entry.kind}@${entry.epic_key}`, entry]));
  const cards: CardEntry[] = [];
  const add = (kind: CardEntry['kind'], epic = '', optional = false) => {
    const entry = byKey.get(`${kind}@${epic}`);
    cards.push({ kind, epic_key: epic, latest: entry?.latest ?? null, approved: entry?.approved ?? null, optional });
  };
  if (state.track === 'full' || byKey.has('brief@')) add('brief', '', true);
  add('requirements');
  if (state.track === 'full') add('architecture');
  if (state.track === 'light') add('stories');
  else {
    const present = state.artifacts.filter((entry) => entry.kind === 'stories' && entry.epic_key).map((entry) => entry.epic_key);
    for (const epic of new Set([...epicKeys, ...present])) add('stories', epic);
  }
  return cards;
}

/** Why each control of a card is disabled, in the server's words. */
export function cardBlocks({
  entry,
  state,
  config,
  canEdit,
  archived,
}: {
  entry: Pick<CardEntry, 'kind'>;
  state: SpecState;
  config: SpecConfig | null;
  canEdit: boolean;
  archived: boolean;
}): CardBlocks {
  const abandoned = state.spec.status !== 'active';
  const write = !canEdit ? NOT_EDITOR_TEXT : archived ? ARCHIVED_TEXT : abandoned ? ABANDONED_TEXT : null;
  const decide = archived ? ARCHIVED_TEXT : abandoned ? ABANDONED_TEXT : null;
  const draft = write ?? (state.task.plan_approved ? null : PLAN_NOT_APPROVED_TEXT);
  // D-A11: approved requirements that still need a role do not count as approved.
  const requirementsApproved = state.artifacts.some(
    (item) => item.kind === 'requirements' && !!item.approved && countsAsApproved(item.approved),
  );
  const template = entry.kind === 'stories' && !requirementsApproved ? STORIES_TEMPLATE_TEXT : null;
  const drafting = config?.drafting.available
    ? null
    : { text: config?.drafting.reason?.text ?? specsApi.DRAFTING_UNKNOWN, id: SPEC_DRAFTING_REASON_ID };
  return { write, decide, draft, template, drafting };
}

/**
 * The Spec tab of a task (WS15 step A, architecture A-16): the track (triage), the spec's
 * artifacts with their versions and approvals, the readiness of each story set and the story
 * board. It owns its own records, busy state and status messages; the page passes only ids and
 * flags. Every rule is the server's: a control it would refuse is disabled with its reason, and
 * a refusal is shown in its words. A candidate account sees a note and nothing is requested. An
 * abandoned spec offers its task editors Reactivate spec (a reason, then PATCH with the spec's
 * expected_revision).
 *
 * WS15 step B (A-19, P9): the focus monitor's notice and its switch dialog for a Direct task, each
 * approved version's impact report, the story rows' reasons, planned stacks and story actions, the
 * done coverage, the patch series and the server's switches. Each shows only with the server's data
 * for it (the impact report, the story actions, the patch series and the switches only for a server
 * that reports its step B `policy`), so a step A server keeps today's markup (REQ-35).
 */
export function SpecPanel({
  taskId,
  canEdit,
  archived = false,
  isMentor = false,
  nameOf,
  initial,
}: {
  taskId: string;
  /** The task's creator or assigned builder: they write the spec and approve as task editor. */
  canEdit: boolean;
  /** An archived task: its spec can be read; changes wait until it is restored. */
  archived?: boolean;
  /**
   * The viewer is the task mentor, who also approves full-track requirements and architecture
   * (REQ-12). The server checks the role again on every decision.
   */
  isMentor?: boolean;
  /** "Name <email>" for an account id the task page knows (who changed the track), else null. */
  nameOf?: (accountId: string) => string | null;
  /** Records to start from (static tests); the panel still loads in the browser. */
  initial?: SpecPanelSeed;
}) {
  const { user } = useAuth();
  const candidate = user?.role === 'candidate';
  const viewerId = user?.id ?? '';
  const [load, setLoad] = useState<LoadState>(() =>
    initial
      ? { status: 'ready', config: initial.config ?? null, triage: initial.triage ?? EMPTY_TRIAGE, state: initial.state ?? null }
      : { status: 'loading' },
  );
  const [versions, setVersions] = useState<Record<string, VersionView>>(() =>
    Object.fromEntries((initial?.versions ?? []).map((view) => [versionKey(view), view])),
  );
  const [versionErrors, setVersionErrors] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [editing, setEditing] = useState<VersionView | null>(null);
  const [dialog, setDialog] = useState<{ preset: Track | null } | null>(null);
  const [reactivating, setReactivating] = useState(false);
  const [trackChange, setTrackChange] = useState<TrackChangeLoad | null>(() => initial?.trackChange ?? null);
  // WS15 step B: the task's focus view, the story action and the switch dialog on screen.
  const [focus, setFocus] = useState<TaskFocus | null>(() => initial?.focus ?? null);
  const [storyAction, setStoryAction] = useState<{ key: string; mode: StoryActionMode } | null>(null);
  const [switching, setSwitching] = useState<TaskFocusDirect | null>(null);
  // Reload spec also retries version views that failed to load.
  const [reloads, setReloads] = useState(0);
  const live = useRef(true);
  const sequence = useRef(0);
  const busyRef = useRef(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  const versionsRef = useRef(versions);
  versionsRef.current = versions;
  const inFlight = useRef(new Set<string>());

  /**
   * Reads the config, the triage history and the task's spec. A failed refresh keeps what is
   * shown and returns its text; `quiet` leaves reporting it to the caller (an action keeps its own
   * confirmed outcome beside it).
   */
  const refresh = async (quiet = false): Promise<string | null> => {
    const seq = ++sequence.current;
    setRefreshing(true);
    try {
      const [config, triage, state, taskFocus] = await Promise.all([
        specsApi.getConfig(),
        specsApi.getTriage(taskId),
        specsApi.getSpecForTask(taskId),
        // WS15 step B: a failed read only means "not reported" (an older server has no focus view).
        specsApi.taskFocus(taskId).catch(() => null),
      ]);
      if (!live.current || seq !== sequence.current) return null;
      setLoad({ status: 'ready', config, triage, state });
      setFocus(taskFocus);
      return null;
    } catch (error) {
      if (!live.current || seq !== sequence.current) return null;
      const text = error instanceof Error ? error.message : 'The spec could not load.';
      if (errorCode(error) === 'feature_disabled') setLoad({ status: 'off', message: text });
      else if (loadRef.current.status === 'ready') {
        if (!quiet)
          setMessage((current) => (current?.tone === 'error' ? current : { tone: 'error', text: `The spec could not refresh: ${text}` }));
      } else setLoad({ status: 'error', message: text });
      return `The spec could not refresh: ${text} Use ${RELOAD_SPEC} to see the current state.`;
    } finally {
      if (live.current && seq === sequence.current) setRefreshing(false);
    }
  };

  /** Loads one version's view (content, Markdown, findings) once per revision. */
  const loadVersion = async (summary: VersionSummary) => {
    const key = versionKey(summary);
    if (versionsRef.current[key] || inFlight.current.has(key)) return;
    inFlight.current.add(key);
    setVersionErrors((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    try {
      const view = await specsApi.getVersion(summary.spec_id, summary.id);
      if (live.current) setVersions((current) => ({ ...current, [key]: view }));
    } catch (error) {
      if (live.current) setVersionErrors((current) => ({ ...current, [key]: `The version could not load: ${failureText(error)}` }));
    } finally {
      inFlight.current.delete(key);
    }
  };

  useEffect(() => {
    live.current = true;
    if (!candidate) void refresh();
    return () => {
      live.current = false;
      sequence.current += 1;
    };
    // The panel belongs to one task; the page remounts it for another.
  }, [taskId, candidate]);

  const ready = load.status === 'ready' ? load : null;
  const state = ready?.state ?? null;
  const storedRequirements = state?.artifacts.find((entry) => entry.kind === 'requirements')?.approved ?? null;
  // D-A11: requirements stored as approved that still need a role name no epics yet (as on the server).
  const approvedRequirements = storedRequirements && countsAsApproved(storedRequirements) ? storedRequirements : null;
  // A full spec's story sets follow the approved requirements' epics.
  useEffect(() => {
    if (state?.track === 'full' && approvedRequirements) void loadVersion(approvedRequirements);
  }, [state?.track, approvedRequirements?.id, approvedRequirements?.revision, reloads]);

  // FE-3: the spec's track is not the one its triage decision chose, so a person changed it later:
  // who and why come from the newest track_changed event (read again when the track changes).
  const specDecision = state?.triage.spec_decision ?? null;
  const trackChanged = !!state && !!specDecision && specDecision.final_track !== state.spec.track;
  useEffect(() => {
    if (!trackChanged || !state) return;
    let active = true;
    setTrackChange({ status: 'loading' });
    specsApi
      .latestTrackChange(state.spec.id)
      .then((change) => {
        if (active && live.current) setTrackChange({ status: 'ready', change });
      })
      .catch((error: unknown) => {
        if (active && live.current) setTrackChange({ status: 'error', message: failureText(error) });
      });
    return () => {
      active = false;
    };
  }, [trackChanged, state?.spec.id, state?.spec.track, reloads]);

  const focusIfLost = () => {
    if (typeof window === 'undefined') return;
    window.requestAnimationFrame(() => {
      if (!document.activeElement || document.activeElement === document.body) document.getElementById(SPEC_TITLE_ID)?.focus();
    });
  };

  /** One action at a time: its busy line, then a reload of the spec, then its outcome next to it. */
  const act = async (label: string, run: () => Promise<Message | string | void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(label);
    setMessage(null);
    try {
      const outcome = await run();
      if (!live.current) return;
      const stale = await refresh(true);
      if (!live.current) return;
      // The confirmed outcome stays; a failed refresh is said beside it, never instead of it.
      const result: Message | null = outcome ? (typeof outcome === 'string' ? { tone: 'notice', text: outcome } : outcome) : null;
      if (result) setMessage(stale ? { ...result, text: `${result.text} ${stale}` } : result);
      else if (stale) setMessage({ tone: 'error', text: stale });
    } catch (error) {
      if (!live.current) return;
      setMessage({ tone: 'error', text: failureText(error) });
      // A refusal such as a revision conflict means the spec moved on: show what it is now.
      void refresh();
    } finally {
      busyRef.current = false;
      if (live.current) setBusy(null);
      focusIfLost();
    }
  };

  if (candidate) return <p className="max-w-prose text-base text-surface-300">{CANDIDATE_NOTE}</p>;

  const spec = state?.spec ?? null;
  // The decision on screen: the spec's own once a spec exists, else the newest one (its id is sent).
  const decision = state ? state.triage.spec_decision : (ready?.triage.latest ?? null);
  const estimate = state?.model_call_estimate ?? decision?.model_call_estimate ?? null;
  const currentTrack: Track = spec ? spec.track : (decision?.final_track ?? 'direct');
  const choices: Track[] = spec
    ? (['light', 'full'] as Track[]).filter((track) => track !== spec.track)
    : TRACKS.filter((track) => track !== currentTrack);
  const config = ready?.config ?? null;
  const draftingOff = !config?.drafting.available;
  const requirementsView = approvedRequirements ? versions[versionKey(approvedRequirements)] : undefined;
  const cards = state ? specCards(state, epicKeysOf(requirementsView)) : [];
  const statuses = state ? storyStatuses(state.story_sets) : {};
  // WS15 step B: the server's `satisfied` per story (B-4), the done coverage (B-12) and its switches (B-3).
  const satisfied = state ? storySatisfied(state.story_sets) : {};
  const coverage = state ? coverageText(state.coverage) : null;
  const policy = config?.policy ?? null;

  const onStart = (track: SpecTrack) =>
    void act('Starting the spec', async () => {
      await specsApi.createSpec({ task_id: taskId, track, triage_id: decision?.id ?? null });
      return `${trackLabel(track)}: the spec is started.`;
    });

  /** After a confirmed change made outside `act`: reload, then its notice, with a failed reload beside it. */
  const settle = async (notice: string) => {
    const stale = await refresh(true);
    if (live.current) setMessage({ tone: 'notice', text: stale ? `${notice} ${stale}` : notice });
  };

  /** "Use a different track": an override with its reason (no spec yet), or a switch of the spec's track. */
  const confirmTrack = async (track: Track, reason: string) => {
    if (spec) {
      if (track === 'direct') throw new Error('A spec is light or full.');
      await specsApi.patchSpec(spec, { track, reason });
      if (!live.current) return;
      setDialog(null);
      await settle(`The spec is on the ${track} track now. Builder kept every version and your reason.`);
      return;
    }
    // Recorded first (REQ-3), so the spec can start from this decision: POST /specs sends its id.
    const recorded = await specsApi.triage(taskId, { track, reason });
    if (!live.current) return;
    setDialog(null);
    if (track === 'direct') {
      await settle(`${trackLabel('direct')} is recorded as your choice. No spec is created.`);
      return;
    }
    // FE-1: "did not start" only for a definite refusal; an open outcome is decided by a reload.
    await act('Starting the spec', () => startSpecAfterChoice(taskId, track, recorded.id));
  };

  const reactivate = async (reason: string) => {
    if (!spec) return;
    await specsApi.patchSpec(spec, { status: 'active', reason });
    if (!live.current) return;
    setReactivating(false);
    await settle(REACTIVATED_TEXT);
  };

  const actions = {
    onTemplate: (entry: CardEntry) => {
      if (!spec) return;
      const title = artifactTitle(entry.kind, entry.epic_key);
      void act(`Drafting ${title} from the template`, async () => {
        const view = await specsApi.createTemplate(spec, { kind: entry.kind, epic_key: entry.epic_key });
        return `${title}: version ${view.version} was drafted from the template. Review it and edit it before sending it for approval.`;
      });
    },
    onModelDraft: (entry: CardEntry) => {
      if (!spec) return;
      const title = artifactTitle(entry.kind, entry.epic_key);
      void act(`Drafting ${title} with AI. This can take up to two and a half minutes`, async () =>
        draftOutcome(await specsApi.modelDraft(spec, { kind: entry.kind, epic_key: entry.epic_key }), title),
      );
    },
    onEdit: async (summary: VersionSummary) => {
      if (busyRef.current) return;
      const cached = versionsRef.current[versionKey(summary)];
      if (cached?.content) {
        setEditing(cached);
        return;
      }
      busyRef.current = true;
      setBusy('Opening the draft');
      setMessage(null);
      try {
        const view = await specsApi.getVersion(summary.spec_id, summary.id);
        if (!live.current) return;
        setVersions((current) => ({ ...current, [versionKey(view)]: view }));
        // Never open the editor on missing content: saving it would replace the draft with blanks.
        if (view.content) setEditing(view);
        else setMessage({ tone: 'error', text: `The draft could not open: ${specsApi.UNREADABLE_ANSWER}` });
      } catch (error) {
        if (live.current) setMessage({ tone: 'error', text: `The draft could not open: ${failureText(error)}` });
      } finally {
        busyRef.current = false;
        if (live.current) setBusy(null);
      }
    },
    onPropose: (summary: VersionSummary) => {
      const title = artifactTitle(summary.kind, summary.epic_key);
      void act('Sending for approval', async () => {
        const view = await specsApi.propose(summary.spec_id, summary);
        return `${title}: version ${view.version} waits for approval.`;
      });
    },
    onDecide: (summary: VersionSummary, choice: 'approve' | 'reject') => {
      const title = artifactTitle(summary.kind, summary.epic_key);
      void act(choice === 'approve' ? 'Recording your approval' : 'Recording your rejection', async () => {
        const view = await specsApi.decide(summary.spec_id, summary, choice);
        // D-A11: approved but still short of a role required now is not approved yet.
        if (approvalIncomplete(view))
          return `${title}: your approval is recorded. Version ${view.version} still needs ${stillNeedsText(view.missing_roles ?? [])}.`;
        if (view.status === 'approved') return `${title}: version ${view.version} is approved.`;
        if (view.status === 'rejected') return `${title}: version ${view.version} is rejected. Draft a new version to continue.`;
        const missing = view.missing_roles ?? [];
        return `${title}: your decision is recorded. ${missing.length ? `It still needs ${stillNeedsText(missing)}.` : requiredRolesText(view.required_roles)}`;
      });
    },
    onOpenMarkdown: (summary: VersionSummary) => void loadVersion(summary),
  };

  const saveDraft = async (content: SpecDocument) => {
    if (!editing) return;
    const view = await specsApi.editDraft(editing.spec_id, editing, content);
    if (!live.current) return;
    setEditing(null);
    await settle(`${artifactTitle(view.kind, view.epic_key)}: version ${view.version} is saved as a draft.`);
    focusIfLost();
  };

  return (
    <div className={sheet}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={SPEC_TITLE_ID} tabIndex={-1} className="text-lg font-semibold text-white">
            {SPEC_TITLE}
          </h3>
          <p className="mt-1 max-w-prose text-sm text-surface-300">{SPEC_INTRO}</p>
        </div>
        <Button
          id={RELOAD_ID}
          type="button"
          variant="ghost"
          icon={<RefreshCw aria-hidden="true" className="h-4 w-4" />}
          loading={refreshing}
          disabled={!!busy}
          onClick={() => {
            setMessage(null);
            setVersionErrors({});
            setReloads((count) => count + 1);
            void refresh();
          }}
        >
          {RELOAD_SPEC}
        </Button>
      </div>

      {/* Kept mounted (empty while idle) so the first busy line is announced. */}
      <p role="status" aria-live="polite" className={busy ? `mt-4 ${statusClass}` : 'sr-only'}>
        {busy ? `${busy}…` : ''}
      </p>
      {message && (
        <p role={message.tone === 'error' ? 'alert' : 'status'} className={`mt-4 ${message.tone === 'error' ? alertClass : statusClass}`}>
          {message.text}
        </p>
      )}

      {load.status === 'loading' && (
        <p role="status" className="mt-4 text-sm text-surface-300">
          {LOADING_TEXT}
        </p>
      )}
      {load.status === 'error' && (
        <p role="alert" className={`mt-4 ${alertClass}`}>
          The spec could not load: {load.message} Use {RELOAD_SPEC} to try again.
        </p>
      )}
      {load.status === 'off' && (
        <p role="status" className="mt-4 text-base text-surface-300">
          {load.message}
        </p>
      )}

      {ready && (
        <div className="mt-4 space-y-4">
          <TriageCard
            decision={decision}
            spec={spec}
            estimate={estimate}
            canEdit={canEdit}
            archived={archived}
            busy={!!busy}
            latest={state?.triage.latest ?? null}
            conflictsWithSpec={!!state?.triage.conflicts_with_spec}
            trackChange={trackChanged ? trackChange : null}
            actorName={(accountId) => actorName(accountId, viewerId, nameOf)}
            onCheck={() =>
              void act('Checking the track', async () => {
                const decided = await specsApi.triage(taskId);
                return `The rules chose ${trackLabel(decided.final_track)}.`;
              })
            }
            onStart={onStart}
            onChoose={(track) => setDialog({ preset: track })}
            onKeepDirect={() => setMessage({ tone: 'notice', text: KEEP_DIRECT_TEXT })}
          />
          <FocusNotice
            focus={focus}
            canEdit={canEdit}
            archived={archived}
            busy={!!busy}
            actorName={(accountId) => actorName(accountId, viewerId, nameOf)}
            onReview={(direct) => setSwitching(direct)}
          />
          {state && spec && (
            <>
              <div className="space-y-1 text-sm text-surface-300">
                <p>
                  {trackLabel(spec.track)}. Spec {humanCode(spec.status).toLowerCase()}, revision {spec.revision}
                  {state.as_of ? `, as of ${whenText(state.as_of)}` : ''}.
                </p>
                {!state.task.plan_approved && <p className="text-amber-300">{PLAN_NOT_APPROVED_TEXT}</p>}
                {spec.plan_current === false && <p className="text-amber-300">{PLAN_CHANGED_TEXT}</p>}
                {spec.status !== 'active' && <p className="text-amber-300">{ABANDONED_TEXT}</p>}
              </div>
              {/* An abandoned spec: task editors reactivate it with a reason (PATCH with expected_revision). */}
              {spec.status !== 'active' && canEdit && (
                <div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={archived || !!busy}
                    aria-describedby={archived ? REACTIVATE_REASON_ID : undefined}
                    onClick={() => setReactivating(true)}
                  >
                    {REACTIVATE_SPEC}
                  </Button>
                  {archived && (
                    <p id={REACTIVATE_REASON_ID} className={`mt-1 ${FIELD_HINT_CLASS}`}>
                      {ARCHIVED_TEXT}
                    </p>
                  )}
                </div>
              )}
              {state.next_actions.length > 0 && (
                <section aria-labelledby={NEXT_TITLE_ID}>
                  <h4 id={NEXT_TITLE_ID} className="text-base font-semibold text-white">
                    Next steps
                  </h4>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-sm text-surface-200">
                    {state.next_actions.map((text, index) => (
                      <li key={`${index}-${text}`}>{text}</li>
                    ))}
                  </ol>
                </section>
              )}
              {draftingOff && (
                <p id={SPEC_DRAFTING_REASON_ID} className="max-w-prose text-sm text-surface-300">
                  Draft with AI: {config?.drafting.reason?.text ?? specsApi.DRAFTING_UNKNOWN}
                </p>
              )}
              {state.track === 'full' && approvedRequirements && versionErrors[versionKey(approvedRequirements)] && (
                <p role="alert" className={alertClass}>
                  The epics of the approved requirements could not load, so their story cards are not shown.{' '}
                  {versionErrors[versionKey(approvedRequirements)]} Use {RELOAD_SPEC} to try again.
                </p>
              )}
              {cards.map((entry) => {
                const latest = entry.latest;
                const key = latest ? versionKey(latest) : '';
                return (
                  <ArtifactCard
                    key={`${entry.kind}@${entry.epic_key}`}
                    entry={entry}
                    view={latest ? versions[key] : undefined}
                    viewError={latest ? versionErrors[key] : undefined}
                    viewerId={viewerId}
                    canEdit={canEdit}
                    isMentor={isMentor}
                    blocks={cardBlocks({ entry, state, config, canEdit, archived })}
                    busy={!!busy}
                    actions={actions}
                    showImpact={!!policy}
                  />
                );
              })}
              {coverage && <p className={`max-w-prose text-sm ${toneText.neutral}`}>{coverage}</p>}
              {state.story_sets.map((set) => (
                <div key={set.stories_artifact_id} className="space-y-4">
                  <ReadinessCard set={set} />
                  <StoryBoard
                    taskId={taskId}
                    set={set}
                    statuses={statuses}
                    spec={spec}
                    hardCap={config?.packet.hard ?? null}
                    canEdit={canEdit}
                    archived={archived}
                    satisfied={satisfied}
                    policy={policy}
                    onAction={(key, mode) => setStoryAction({ key, mode })}
                  />
                </div>
              ))}
              {/* D-B106: the board's story statuses label a kept or advisory acceptance in the preview. */}
              {policy && state.story_sets.length > 0 && <PatchSeriesCard specId={spec.id} policy={policy} statuses={statuses} />}
            </>
          )}
          {/* WS15 step B (A-19, A-26 CR-18): the server's switches with their setting names, so a person sees what can be toggled. */}
          {config && config.policy && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium text-brand-300">{SWITCHES_SUMMARY}</summary>
              {(config.policy_deviations ?? []).map((item, index) => (
                <p key={`${item.setting}-${index}`} role="note" className={`mt-2 max-w-prose rounded-md border p-3 text-sm ${toneBox.warning}`}>
                  {item.text}
                </p>
              ))}
              <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
                {policyRows(config.policy).map((row) => (
                  <Fragment key={row.setting}>
                    <dt className={`${codeClass} text-surface-200`}>{row.setting}</dt>
                    <dd className="min-w-0 break-words text-surface-100">{row.value}</dd>
                  </Fragment>
                ))}
              </dl>
            </details>
          )}
        </div>
      )}

      {editing && (
        <ArtifactEditor
          // Keyed by the version, not its revision: applying the edits to a newer revision keeps them.
          key={editing.id}
          version={editing}
          onSave={async (content) => {
            try {
              await saveDraft(content);
            } catch (error) {
              // Shown in the editor, which keeps the edits; the panel reloads beside it.
              void refresh(true);
              // FE-4: the draft moved on; the editor offers to apply the edits to it as it is now.
              const moved = await draftConflict(editing, error);
              throw moved ?? new Error(failureText(error));
            }
          }}
          onRebase={(current) => {
            setVersions((cache) => ({ ...cache, [versionKey(current)]: current }));
            setEditing(current);
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {reactivating && spec && (
        <ReactivateDialog
          returnFocusId={SPEC_TITLE_ID}
          onConfirm={async (reason) => {
            try {
              await reactivate(reason);
            } catch (error) {
              // Shown in the dialog in the server's words; the panel reloads (a conflict means the spec moved on).
              void refresh(true);
              throw new Error(failureText(error));
            }
          }}
          onClose={() => setReactivating(false)}
        />
      )}
      {dialog && (
        <TrackDialog
          current={currentTrack}
          choices={choices}
          preset={dialog.preset}
          estimate={estimate}
          existingSpec={!!spec}
          onConfirm={async (track, reason) => {
            try {
              await confirmTrack(track, reason);
            } catch (error) {
              // Shown in the dialog in the server's words; the panel reloads (a conflict means the spec moved on).
              void refresh(true);
              throw new Error(failureText(error));
            }
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {storyAction && spec && (
        <StoryActionDialog
          id="spec-story-action-dialog"
          mode={storyAction.mode}
          storyKey={storyAction.key}
          returnFocus={() => [document.getElementById(SPEC_TITLE_ID)]}
          onClose={() => setStoryAction(null)}
          // Built at render from the current spec: a report retried after 409 revision_conflict sends the reloaded revision; a keep closes (D-B107).
          onSend={async (reason) => {
            let notice: string;
            try {
              notice = await sendStoryAction(spec, storyAction.key, storyAction.mode, reason);
            } catch (error) {
              if (closesOnRefusal(storyAction.mode, error)) {
                // D-B107: a keep on content that changed meanwhile: reload, then close and say why in the panel.
                const stale = await refresh(true);
                if (live.current) {
                  setStoryAction(null);
                  setMessage(refusalMessage(error, stale));
                }
                throw new Error(failureText(error));
              }
              // Shown in the dialog in the server's words; the panel reloads (a conflict means the spec moved on).
              void refresh(true);
              throw new Error(failureText(error));
            }
            await settle(notice);
          }}
        />
      )}
      {switching && (
        <SwitchDialog
          direct={switching}
          returnFocusId={SPEC_TITLE_ID}
          onConfirm={async (track, reason) => {
            let notice: string;
            try {
              notice = await switchFromFocus({ taskId, runId: switching.run_id, track, reason });
            } catch (error) {
              // Shown in the dialog in the server's words; the reload shows a decision that was recorded meanwhile.
              void refresh(true);
              throw new Error(failureText(error));
            }
            await settle(notice);
            setSwitching(null);
            focusIfLost();
          }}
          onClose={() => setSwitching(null)}
        />
      )}
    </div>
  );
}
