import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ChevronDown, ChevronRight, Download, FileDiff, FolderTree, Info, ListChecks, Loader2, Plus, RefreshCw, ScrollText, ShieldCheck, SquareTerminal, Terminal, X,
} from 'lucide-react';
import { Button } from '../components/common/Button';
import { CodingEvidence, CodingFailureNotice, CodingPlanPanel, CodingTestsPanel } from '../components/editor/CodingEvidence';
import { activitySummary as summarizeActivity, formatWhen, modelContextSuffix, registryTag } from '../components/coding/activity';
import { CompletionChip } from '../components/coding/CompletionChip';
import { CopyButton } from '../components/coding/Digest';
import { ApprovePlanButton, ApproveReason, flagInputId, HONESTY_PANEL_ID, HONESTY_TITLE_ID } from '../components/coding/HonestyChecks';
import { acceptBlocker, acceptNote, approveBlocker, flagCodes, flagsToAcknowledge, honestyFromError } from '../components/coding/honesty';
import { parseUnifiedDiff } from '../components/coding/diff';
import { diffAnchor, DiffCounts, DiffView } from '../components/coding/DiffView';
import { downloadExecutionEvent, downloadJson, safeFileName } from '../components/coding/download';
import { allContainerRuns, originsOf } from '../components/coding/evidence';
import { FilesView } from '../components/coding/FilesView';
import { IntakeForm } from '../components/coding/IntakeForm';
import { AgentIdentity, ExecutionSummary, IntegrityFlags, RunTimeline } from '../components/coding/RunActivity';
import { RunFocusNotice } from '../components/coding/RunFocusNotice';
import {
  feedbackFor, finishAction, finishExport, initialActions, PAGE_KEY, relabelAction, scopeKey, setMessage, startAction, startExport,
  type ActionState, type Scope,
} from '../components/coding/runActions';
import { defaultTabFor, pinnedVersionInactive, runFacts, stepperFor, type RunTab } from '../components/coding/runStages';
import { RunStepper } from '../components/coding/RunStepper';
import { groupRunsByTurn, runBandTurn, runHolders, RUN_GROUPS, statusTone } from '../components/coding/runTurns';
import { codeClass, factLabelClass, fieldClass, hintClass, labelClass } from '../components/coding/ui';
import { ChecksPanel } from '../components/reports/ChecksPanel';
import { CHECKS_TAB_LABEL, PREFILL_NOTICE } from '../components/reports/reportText';
import { HolderMarker, initialsOf, TurnBand } from '../components/route';
import { REPORT_GAP, stackedSourceSuffix } from '../components/specs/stepB';
import { StoryActionDialog } from '../components/specs/StoryActionDialog';
import { TerminalPanel } from '../components/terminal/TerminalPanel';
import { TAB_LABEL, TESTS_TAB_LABEL, terminalTabVisible, type TerminalAccess } from '../components/terminal/terminal';
import { useAuth } from '../context/AuthContext';
import { ApiError, projectsApi } from '../services/api';
import { AGENT_STOP_CODES, codingApi, codingStatus, errorCode, errorText, outcomeUncertain, type RepeatOptions } from '../services/coding';
import { listForRun } from '../services/terminal';
import { personLabel, personName, usersApi } from '../services/users';
import type { CodingCapabilities, CodingHonesty, CodingRepository, CodingRun, CodingRunSummary } from '../types/coding';

const TABS: { id: RunTab; label: string; icon: typeof ListChecks }[] = [
  { id: 'plan', label: 'Plan', icon: ListChecks },
  { id: 'diff', label: 'Diff', icon: FileDiff },
  { id: 'tests', label: TESTS_TAB_LABEL, icon: SquareTerminal },
  { id: 'files', label: 'Files', icon: FolderTree },
  { id: 'checks', label: CHECKS_TAB_LABEL, icon: ShieldCheck },
  { id: 'evidence', label: 'Evidence', icon: ScrollText },
  { id: 'terminal', label: TAB_LABEL, icon: Terminal },
];
const CANCELLABLE = ['inspected', 'planning', 'awaiting_approval', 'approved', 'running', 'blocked'];
const REVIEWABLE = ['completed_pending_review', 'blocked', 'test_failed', 'timed_out'];
const REVISABLE = ['revision_requested', 'rejected', 'blocked', 'test_failed', 'timed_out', 'cancelled'];
/** Owner steps the Builder Studio kill switch refuses once a pinned version is suspended or retired. */
const AGENT_GATED = ['inspected', 'awaiting_approval', 'approved', ...REVISABLE];
const AGENT_INACTIVE_TITLE = 'Disabled: the pinned Builder Studio version is suspended or retired (the server refuses this step).';
const UNCERTAIN: Partial<Record<Scope, string>> = {
  intake: ' Reload to confirm the outcome. Submitting the same input again retries the saved request; edited input is sent as a new request.',
  revise: ' Reload to confirm the outcome. Submitting the same revision again retries the saved request.',
  step: ' Reload to confirm the outcome. Retrying reuses the saved request.',
};
const RETRIED = 'Retried the previous request with its saved key; the server returned its recorded outcome.';
// Kept verbatim from before the redesign: it is an honesty label, and the local demo check
// (upstream-backend scripts/demo/e2e_local_demo.py) waits for "... remain external".
const OUTSIDE = 'PARIKSHAK validation and SETU closure remain external and pending.';

// The next step in words, under the turn band's title ("Your turn", "With Priya Rao (reviewer)").
const OWNER_NEXT: Record<string, string> = {
  inspected: 'Generate a structured plan from the pinned files. Nothing is written or run at this step.',
  planning: 'The model is preparing the plan. This view refreshes automatically.',
  awaiting_approval: 'Check the plan and diff, then approve the exact plan digest and file scope. Nothing runs before approval.',
  approved: 'Run the approved changes. The operator’s fixed commands run against the approved files in an isolated workspace.',
  running: 'Isolated execution is in progress. This view refreshes automatically.',
  completed_pending_review: 'You can’t review your own run. The reviewer accepts it, rejects it or asks for a revision.',
  test_failed: 'The tests did not pass. Start a revised attempt now, or wait for the reviewer’s decision.',
  timed_out: 'Execution timed out. Start a revised attempt now, or wait for the reviewer’s decision.',
  blocked: 'The run is blocked. Generate again while model attempts remain, or start a revised attempt.',
  revision_requested: 'The reviewer asked for a revision. Describe the revised assignment to start a new linked attempt.',
  rejected: 'The reviewer rejected this attempt. You can start a new reviewed attempt.',
  cancelled: 'This run was cancelled and revoked. You can start a new reviewed attempt.',
  accepted_local_review: `Accepted in local review. ${OUTSIDE}`,
};
const REVIEWER_NEXT: Record<string, string> = {
  completed_pending_review: 'The fixed tests passed. Record your decision below; acceptance stays local and BHIV validation remains pending.',
  test_failed: 'This attempt did not pass, so acceptance is disabled. Reject it or request a revision.',
  timed_out: 'This attempt timed out, so acceptance is disabled. Reject it or request a revision.',
  blocked: 'This attempt is blocked, so acceptance is disabled. Reject it or request a revision.',
  inspected: 'Planning, plan approval and execution are the run owner’s steps.',
  planning: 'Planning, plan approval and execution are the run owner’s steps.',
  awaiting_approval: 'Planning, plan approval and execution are the run owner’s steps.',
  approved: 'Planning, plan approval and execution are the run owner’s steps.',
  running: 'Isolated execution is in progress. This view refreshes automatically.',
  revision_requested: 'Your decision is recorded. The run owner can start a revised attempt.',
  rejected: 'Your decision is recorded.',
  accepted_local_review: `Your decision is recorded. ${OUTSIDE}`,
  cancelled: 'This run was cancelled and revoked.',
};
const DECISION: Record<string, { text: string; tone: string }> = {
  accept: { text: 'accepted', tone: 'text-emerald-300' },
  reject: { text: 'rejected', tone: 'text-rose-300' },
  request_revision: { text: 'revision requested', tone: 'text-rose-300' },
};
// WS15 step B (P10 Amendment B-10, D-B100 N-2): the line beside the button once the server recorded
// a story's intent gap; the words of the Spec tab's notice, copied so this page never imports SpecPanel.
const gapRecordedText = (key: string) => `Story ${key}: the intent gap is recorded.`;

/** Busy, error and retry notices for one action; rendered next to the control that caused them. */
function Feedback({ busy, error, notice }: { busy?: string; error?: string; notice?: string }) {
  if (!busy && !error && !notice) return null;
  return <div className="min-w-0 space-y-1">
    {busy && <p role="status" className="flex items-center gap-2 text-sm text-surface-200"><Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 motion-safe:animate-spin" />{busy}…</p>}
    {error && <p role="alert" className="break-words text-sm text-rose-300">{error}</p>}
    {notice && <p className="text-sm text-surface-300">{notice}</p>}
  </div>;
}

/** A muted label and its value on one line ("Source arithmetic@0c88d7"). */
function ContextItem({ label, children }: { label: string; children: ReactNode }) {
  return <li className="flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1.5"><span className={factLabelClass}>{label}</span>{children}</li>;
}

/** "Name <email>" of an enrolled reviewer of the run's repository, from the loaded capabilities. */
export function enrolledReviewerLabel(repository: Pick<CodingRepository, 'reviewers'> | null | undefined, accountId: string): string | null {
  const reviewer = repository?.reviewers?.find(item => item.id === accountId && !!item.email?.trim());
  return reviewer ? personLabel({ id: accountId, email: reviewer.email, display_name: reviewer.display_name }) : null;
}

/**
 * Who recorded a run's review, as "Name <email>" (" (you)" for the viewer): the repository's
 * enrolled reviewers first, then the account lookup (`lookedUp`); the full account ID when
 * neither knows the account.
 */
export function reviewerName(accountId: string, enrolled: string | null, lookedUp: string | null | undefined, viewerId?: string | null): string {
  const name = enrolled || lookedUp;
  if (!name) return `account ${accountId}`;
  return name + (viewerId && viewerId === accountId ? ' (you)' : '');
}

/**
 * The line under the reviewer's decision buttons: what blocks a decision, why Accept is off (the
 * run's completion is not verified with an allowed origin: block point 5), or what is recorded.
 */
export function reviewHint({ commentShort, status, acceptRefusal, acceptDoubleNote }: {
  commentShort: boolean;
  status: string;
  acceptRefusal: string | null;
  acceptDoubleNote: string | null;
}): string {
  if (commentShort) return 'Write at least 3 characters of feedback to record a decision.';
  if (status !== 'completed_pending_review') return 'Accept is available only after the fixed tests pass.';
  if (acceptRefusal) return acceptRefusal;
  return `Your decision and feedback are recorded with your account.${acceptDoubleNote ? ` ${acceptDoubleNote}` : ''}`;
}

/**
 * Whether the run page offers its intent-gap report (WS15 step B, A-20, D-B15): to the run's owner
 * and its reviewer, for a story run (a task-linked run with a story key, the Story link's own
 * condition). The page cannot know whether the owner still edits the task, so the server decides
 * who may report, and its refusal is the answer (D-B73, D-B88).
 */
export function intentGapOffered(run: Pick<CodingRun, 'owner_id' | 'reviewer_id' | 'details'>, viewerId: string | null | undefined): boolean {
  if (!viewerId || (viewerId !== run.owner_id && viewerId !== run.reviewer_id)) return false;
  return !!run.details.assignment.task_id && !!run.details.story_context?.story_key;
}

/**
 * Whether the run page shows its intent-gap report now (D-B105, review F1-3): `intentGapOffered`,
 * and only once this run's focus view answered (GET /coding/runs/{id}/focus with 200 and any body,
 * an off view included), which proves the server has step B. A server without step B has neither
 * route, so its run page stays as it was. While reports are off (D-B44) the view still answers, so
 * the button stays and the server's refusal is the answer.
 */
export function intentGapShown(
  run: Pick<CodingRun, 'id' | 'owner_id' | 'reviewer_id' | 'details'>,
  viewerId: string | null | undefined,
  focusAnsweredFor: string | null,
): boolean {
  return focusAnsweredFor === run.id && intentGapOffered(run, viewerId);
}

/** The longest Revised assignment: the textarea's maxLength and RevisionRequest.goal's cap (backend app/coding/contracts.py). */
export const REVISION_GOAL_MAX = 6000;

/**
 * The Revised assignment box after "Use approved findings in a revision" (A-19, A-26 CR-3): an empty
 * box takes `goal_text` (the run's goal, a blank line, the findings); a filled box keeps its text and
 * adds a blank line and `text`. Null when the result would pass REVISION_GOAL_MAX: the box stays.
 */
export function prefilledGoal(previous: string, { text, goal_text }: { text: string; goal_text: string }): string | null {
  const next = previous.trim() ? `${previous.trimEnd()}\n\n${text}` : goal_text;
  return next.length > REVISION_GOAL_MAX ? null : next;
}

/** The (run, report) pair a review command's route opens on the Checks tab once (A-19, D-R45), or null. */
export function checksLinkFor(runId: string | null | undefined, query: { run: string | null; tab: string | null; report: string | null }): string | null {
  return runId && query.tab === 'checks' && query.run === runId ? `${runId}:${query.report ?? ''}` : null;
}

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** Keeps the newer of two copies of the same run (a slow response never rolls the view back). */
const newer = (previous: CodingRun | null, next: CodingRun) => (previous && previous.id === next.id && previous.revision > next.revision ? previous : next);

export function CodingPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const taskParam = params.get('task');
  const runParam = params.get('run');
  const tabParam = params.get('tab');
  const reportParam = params.get('report');
  const [capabilities, setCapabilities] = useState<CodingCapabilities | null>(null);
  const [showCapabilities, setShowCapabilities] = useState(false);
  const [runs, setRuns] = useState<CodingRunSummary[]>([]);
  const [runsLoaded, setRunsLoaded] = useState(false);
  const [run, setRun] = useState<CodingRun | null>(null);
  const [loadingRun, setLoadingRun] = useState(false);
  // Busy/error/notice state per run (and for the page), so one run's state never shows on another.
  const [actions, setActions] = useState<ActionState>(initialActions);
  // The confirmed result of an action on a run the user has since left.
  const [update, setUpdate] = useState<{ runId: string; text: string } | null>(null);
  // null: automatic (open while there are no runs, or when a task is being started); otherwise the user's choice.
  const [intakeChoice, setIntakeChoice] = useState<boolean | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [tabChoice, setTabChoice] = useState<{ stage: string; tab: RunTab } | null>(null);
  const [tabJump, setTabJump] = useState<{ count: number; anchor?: string; focus?: string }>({ count: 0 });
  // Honesty flags the owner ticked ("I have read this flag"), for one run, plan digest and honesty computation.
  const [ticks, setTicks] = useState<{ key: string; keys: string[] }>({ key: '', keys: [] });
  // The recomputed honesty a refused approval returned (409 flags_not_acknowledged), for one run and plan digest.
  const [refusedHonesty, setRefusedHonesty] = useState<{ key: string; honesty: CodingHonesty } | null>(null);
  const [stuck, setStuck] = useState(false);
  const [reviewComment, setReviewComment] = useState('');
  const [revisionGoal, setRevisionGoal] = useState('');
  const [reveal, setReveal] = useState(0);
  // The run whose whole assignment is shown (the lead shows two lines otherwise).
  const [goalOpenFor, setGoalOpenFor] = useState<string | null>(null);
  const [projectNames, setProjectNames] = useState<Record<string, string>>({});
  // "Name <email>" of run owners, reviewers and review authors who are not enrolled reviewers, by account ID.
  const [accountNames, setAccountNames] = useState<Record<string, string>>({});
  // Whether the run's reviewer may read its sandbox terminal (the server's answer, once per run).
  const [terminalAccess, setTerminalAccess] = useState<{ runId: string; access: TerminalAccess } | null>(null);
  // WS15 step B: the run whose intent-gap dialog is open, and the recorded report's line (by run).
  const [gapFor, setGapFor] = useState<string | null>(null);
  const [gapNotice, setGapNotice] = useState<{ runId: string; text: string } | null>(null);
  // D-B105: the run whose focus view answered (so the server has step B); the report waits for it.
  const [focusAnswered, setFocusAnswered] = useState<string | null>(null);
  // Stage 2 part 3 (A-26 CR-3): the run whose Revised assignment box the approved findings were added to.
  const [prefillNotice, setPrefillNotice] = useState<string | null>(null);
  const requestedNames = useRef(new Set<string>());
  const session = useRef(0);
  const selection = useRef(0);
  const loads = useRef(0);
  const operation = useRef(0);
  const latest = useRef<Record<string, number>>({});
  const currentId = useRef<string | null>(null);
  const deepLinked = useRef<string | null>(null);
  const checksLinked = useRef<string | null>(null);
  const mounted = useRef(true);
  const runPanel = useRef<HTMLElement>(null);
  const runHeading = useRef<HTMLHeadingElement>(null);
  const tabsTop = useRef<HTMLDivElement>(null);
  const tabBody = useRef<HTMLDivElement>(null);
  const owner = !!run && run.owner_id === user?.id;
  const reviewer = !!run && run.reviewer_id === user?.id && !owner;
  const reviewerAccess: TerminalAccess = run && terminalAccess?.runId === run.id ? terminalAccess.access : 'unknown';
  const terminalVisible = terminalTabVisible({ owner, reviewerAccess });
  const tabs = terminalVisible ? TABS : TABS.filter(item => item.id !== 'terminal');
  const attemptsLeft = !!run && run.details.model_attempts < run.details.assignment.model_attempt_budget;
  const runBusy = run ? actions.busy[run.id] : undefined;
  const polls = !!runBusy?.polls;
  const projectId = run?.details.assignment.project_id;
  const reviewActor = run?.details.review?.actor_id || '';
  const enrolledReviewer = run && reviewActor
    ? enrolledReviewerLabel(capabilities?.repositories.find(item => item.id === run.details.assignment.repository_id), reviewActor)
    : null;
  // A run pinned to a Builder Studio version that is no longer advertised as active (suspended or
  // retired): the server refuses its owner steps, so the page says so up front. Unknown on old servers.
  const agentInactive = !!run && pinnedVersionInactive(run, capabilities);
  const agentBlocked = !!run && agentInactive && AGENT_GATED.includes(run.status);
  const intakeOpen = intakeChoice ?? (!!taskParam || (runsLoaded && !runs.length));
  // The newest evidence is shown whenever a different run or a new status appears;
  // a tab the user picks applies until then (derived synchronously, no effect race).
  const stage = run ? `${run.id}:${run.status}` : '';
  const chosenTab: RunTab = run ? (tabChoice?.stage === stage ? tabChoice.tab : defaultTabFor(run)) : 'plan';
  const tab: RunTab = run && chosenTab === 'terminal' && !terminalVisible ? defaultTabFor(run) : chosenTab;
  /**
   * A tab the user picks also brings the tab bar to the top of the run panel (lg) and, optionally, an
   * anchor into view and an element into focus.
   */
  const chooseTab = (next: RunTab, anchor?: string, focus?: string) => {
    setTabChoice({ stage, tab: next });
    setTabJump(previous => ({ count: previous.count + 1, anchor, focus }));
  };
  // Honesty checks of the shown plan: the server's, or the newer set a refused approval returned.
  const planKey = run ? `${run.id}:${run.details.plan_sha256 ?? ''}` : '';
  const honesty = run ? (refusedHonesty?.key === planKey ? refusedHonesty.honesty : run.details.honesty) : undefined;
  const tickKey = `${planKey}:${honesty?.computed_at ?? ''}`;
  const ticked = new Set(ticks.key === tickKey ? ticks.keys : []);
  const tickFlag = (key: string, checked: boolean) => setTicks(previous => {
    const keys = new Set(previous.key === tickKey ? previous.keys : []);
    if (checked) keys.add(key); else keys.delete(key);
    return { key: tickKey, keys: [...keys] };
  });

  // Names for the route markers and turn lines: enrolled reviewers come with the capabilities,
  // other accounts from one lookup, and the viewer from the session. Never invented: without a
  // recorded name the turn line uses role words ("With the reviewer").
  // "Name <email>" (or the recorded name alone) of every enrolled reviewer, by account ID.
  const enrolledNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const repository of capabilities?.repositories ?? [])
      for (const item of repository.reviewers ?? []) {
        if (item.email?.trim()) names.set(item.id, personLabel(item));
        else if (item.display_name?.trim()) names.set(item.id, item.display_name.trim());
      }
    return names;
  }, [capabilities]);
  const nameOf = useCallback((accountId: string): string | null => {
    if (user && accountId === user.id) return user.full_name?.trim() || personName({ email: user.email }) || null;
    return enrolledNames.get(accountId) ?? accountNames[accountId] ?? null;
  }, [user, enrolledNames, accountNames]);
  const viewerInitials = user ? initialsOf(nameOf(user.id)) : null;

  const load = useCallback(async () => {
    const current = session.current;
    const request = ++loads.current;
    const fresh = () => mounted.current && current === session.current && request === loads.current;
    try {
      const next = await codingApi.capabilities();
      if (!fresh()) return;
      setCapabilities(next);
      setActions(state => (state.errors[PAGE_KEY]?.load ? setMessage(state, PAGE_KEY, 'load') : state));
      if (!next.repositories.length) { setRuns([]); setRunsLoaded(true); return; }
      const items = await codingApi.list();
      if (fresh()) { setRuns(items); setRunsLoaded(true); }
    } catch (failure) { if (fresh()) setActions(state => setMessage(state, PAGE_KEY, 'load', errorText(failure))); }
  }, []);

  useEffect(() => {
    mounted.current = true;
    session.current += 1; selection.current += 1;
    currentId.current = null; deepLinked.current = null; checksLinked.current = null; latest.current = {};
    setRun(null); setRuns([]); setRunsLoaded(false); setActions(initialActions()); setUpdate(null); setIntakeChoice(null);
    void load();
    return () => { mounted.current = false; session.current += 1; };
  }, [user?.id, load]);

  // Arriving with (or switching to) ?task= reopens the intake for that task.
  useEffect(() => { setIntakeChoice(null); }, [taskParam]);

  // Deep link /coding?run=<id>: select that run once the page has loaded (once per link value).
  useEffect(() => {
    if (!capabilities || !runParam || deepLinked.current === runParam) return;
    deepLinked.current = runParam;
    if (currentId.current !== runParam) void selectRun(runParam);
  }, [capabilities, runParam]);

  // A review command's route (/coding?run=<id>&tab=checks&report=<id>, D-R45) opens the Checks tab once the
  // run is the selected one, once per (run, report) pair, so a tab the person picks later stays.
  useEffect(() => {
    const link = checksLinkFor(run?.id, { run: runParam, tab: tabParam, report: reportParam });
    if (!link || checksLinked.current === link) return;
    checksLinked.current = link;
    chooseTab('checks');
  }, [run?.id, runParam, tabParam, reportParam]);

  // The run's reviewer sees the Terminal tab only after GET /terminal/sessions?run_id= answered with the
  // reviewer role (TERMINAL_REVIEWER_CAN_READ on); a 404, a 503 or any failure keeps it hidden. The
  // owner never makes this call.
  useEffect(() => {
    if (!run || !reviewer) return;
    const id = run.id;
    let active = true;
    listForRun(id)
      .then(view => { if (active) setTerminalAccess({ runId: id, access: view.viewer.role === 'reviewer' ? 'granted' : 'denied' }); })
      .catch(() => { if (active) setTerminalAccess({ runId: id, access: 'denied' }); });
    return () => { active = false; };
  }, [run?.id, reviewer]);

  // Poll while the server reports planning/running or a plan/execute request for this run is in flight.
  useEffect(() => {
    if (!run || (!['running', 'planning'].includes(run.status) && !polls)) return;
    const id = run.id;
    const current = session.current;
    const timer = setInterval(() => {
      void codingApi.get(id).then(next => {
        if (mounted.current && session.current === current && currentId.current === id) setRun(previous => newer(previous, next));
      }).catch(() => { /* the explicit request/reload reports failures */ });
    }, 1500);
    return () => clearInterval(timer);
  }, [run?.id, run?.status, polls]);

  // After create, select and every action: bring the selected run into view and move focus to it.
  // The panel's scroll margin keeps its title clear of the sticky top bar on phones.
  useEffect(() => {
    const panel = runPanel.current;
    if (!reveal || !panel) return;
    const top = panel.getBoundingClientRect().top;
    const margin = parseFloat(getComputedStyle(panel).scrollMarginTop) || 0;
    panel.scrollTo?.({ top: 0 });
    setStuck(false);
    if (top < margin - 1 || top > window.innerHeight * 0.5) panel.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
    runHeading.current?.focus({ preventScroll: true });
  }, [reveal]);

  // On wide screens the run panel is the only scroll container. A chosen tab that does not fit below
  // the tab bar (or is chosen while the bar is stuck) starts right below the sticky tab bar; a tab that
  // already fits leaves the panel where it is, so large screens keep the run header in view.
  useEffect(() => {
    const panel = runPanel.current;
    const marker = tabsTop.current;
    const body = tabBody.current;
    if (!tabJump.count || !panel || !marker || !body) return;
    if (getComputedStyle(panel).overflowY !== 'visible' && panel.scrollHeight > panel.clientHeight + 1) {
      const view = panel.getBoundingClientRect();
      const viewTop = view.top + panel.clientTop;
      const markerTop = marker.getBoundingClientRect().top;
      const fits = markerTop >= viewTop && body.getBoundingClientRect().bottom <= viewTop + panel.clientHeight + 1;
      if (!fits) panel.scrollTo?.({ top: panel.scrollTop + markerTop - viewTop });
    }
    if (tabJump.anchor) document.getElementById(tabJump.anchor)?.scrollIntoView({ block: 'start' });
    if (tabJump.focus) document.getElementById(tabJump.focus)?.focus({ preventScroll: !!tabJump.anchor });
  }, [tabJump]);

  useEffect(() => {
    if (!projectId || projectNames[projectId] !== undefined) return;
    let active = true;
    projectsApi.get(projectId)
      .then(project => { if (active) setProjectNames(previous => ({ ...previous, [projectId]: project.name })); })
      .catch(() => { if (active) setProjectNames(previous => ({ ...previous, [projectId]: '' })); });
    return () => { active = false; };
  }, [projectId, projectNames]);

  // Run owners, reviewers and the recorded review's author who are not enrolled reviewers of a
  // loaded repository are looked up once, in one request (builder accounts; IDs stay if that fails).
  const wantedNames = [...new Set([...runs.flatMap(item => [item.owner_id, item.reviewer_id]), run?.owner_id, run?.reviewer_id, reviewActor])]
    .filter((id): id is string => !!id && id !== user?.id && !enrolledNames.has(id) && accountNames[id] === undefined)
    .sort()
    .join(',');
  useEffect(() => {
    if (!wantedNames || user?.role === 'candidate') return;
    const ids = wantedNames.split(',').filter(id => !requestedNames.current.has(id));
    if (!ids.length) return;
    ids.forEach(id => requestedNames.current.add(id));
    usersApi.lookup(ids)
      .then(accounts => {
        const found = Array.isArray(accounts) ? accounts.filter(item => item?.id && item.email) : [];
        if (mounted.current && found.length) setAccountNames(previous => ({ ...previous, ...Object.fromEntries(found.map(item => [item.id, personLabel(item)])) }));
      })
      .catch(() => { /* names are a convenience: turn lines use role words and the review keeps the account ID */ });
  }, [wantedNames, user?.role]);

  /** The tab bar is stuck once the run header has scrolled away; it then also names the run. */
  function onPanelScroll() {
    const panel = runPanel.current;
    const marker = tabsTop.current;
    if (!panel || !marker) return;
    const next = panel.scrollTop > 0 && marker.getBoundingClientRect().top <= panel.getBoundingClientRect().top + panel.clientTop + 0.5;
    setStuck(previous => (previous === next ? previous : next));
  }

  async function selectRun(id: string) {
    const current = session.current;
    const request = ++selection.current;
    if (id !== currentId.current) { setRun(null); setReviewComment(''); setRevisionGoal(''); setPrefillNotice(null); }
    currentId.current = id;
    setUpdate(previous => (previous?.runId === id ? null : previous));
    setLoadingRun(true); setActions(state => setMessage(state, PAGE_KEY, 'select'));
    const fresh = () => mounted.current && current === session.current && request === selection.current;
    try {
      const next = await codingApi.get(id);
      if (fresh()) { setRun(previous => newer(previous, next)); setReveal(value => value + 1); }
    } catch (failure) {
      if (fresh()) setActions(state => setMessage(state, PAGE_KEY, 'select', errorText(failure)));
    } finally {
      if (fresh()) setLoadingRun(false);
    }
  }

  /**
   * Runs one action for a run (`runId`) or for the intake form (null). Its busy, error and retry
   * state stays on that run. Resolves true only when its confirmed result is now displayed; a result
   * for a run the user has since left still refreshes the list and is announced instead.
   */
  async function act(runId: string | null, scope: Scope, label: string, request: (options: RepeatOptions) => Promise<CodingRun>, pollWhileBusy = false): Promise<boolean> {
    const current = session.current;
    const key = runId ?? PAGE_KEY;
    const action = ++operation.current;
    latest.current[key] = action;
    const origin = currentId.current;
    const reference = (runId && (run?.id === runId ? run.details.assignment.task_ref : runs.find(item => item.id === runId)?.task_ref)) || 'this run';
    const live = () => mounted.current && current === session.current;
    const newest = () => latest.current[key] === action;
    let replayed = false;
    setActions(state => startAction(state, key, { scope, label, polls: pollWhileBusy }));
    const options: RepeatOptions = {
      onReplay: () => {
        replayed = true;
        if (live() && newest()) setActions(state => relabelAction(state, key, { scope, label: 'Retrying the previous request', polls: pollWhileBusy }));
      },
    };
    try {
      const next = await request(options);
      if (!live()) return false;
      void load(); // a confirmed result always refreshes the list
      if (!newest()) return false;
      if (replayed) setActions(state => setMessage(state, key, scope, '', RETRIED));
      if (currentId.current === origin) {
        currentId.current = next.id;
        setRun(previous => newer(previous, next));
        if (next.id !== origin) { setReviewComment(''); setRevisionGoal(''); setPrefillNotice(null); }
        setReveal(value => value + 1);
        return true;
      }
      setUpdate({ runId: next.id, text: `${next.details.assignment.task_ref}: ${codingStatus(next.status)}.` });
      return false;
    } catch (failure) {
      if (!live()) return false;
      // A kill-switch refusal means the advertised active versions are stale: reload them.
      if (AGENT_STOP_CODES.includes(errorCode(failure) || '')) void load();
      if (!newest()) return false;
      setActions(state => setMessage(state, key, scope, errorText(failure) + (outcomeUncertain(failure) ? UNCERTAIN[scope] || '' : '')));
      if (runId && currentId.current !== runId) setUpdate({ runId, text: `${label} did not complete for ${reference}. Open the run to see why.` });
      return false;
    } finally {
      if (live() && newest()) setActions(state => finishAction(state, key));
    }
  }

  /** Local JSON downloads; tracked apart from run actions so neither clears the other's state. */
  async function exportFile(runId: string | null, scope: 'export' | 'dataset', label: string, request: () => Promise<unknown>) {
    const current = session.current;
    const key = runId ?? PAGE_KEY;
    const live = () => mounted.current && current === session.current;
    setActions(state => startExport(state, key, { scope, label }));
    try { await request(); }
    catch (failure) {
      const missing = failure instanceof ApiError && failure.status === 404;
      if (live()) setActions(state => setMessage(state, key, scope, missing ? 'This backend does not provide that export yet (404).' : errorText(failure)));
    } finally { if (live()) setActions(state => finishExport(state, key, scope)); }
  }

  /** Feedback for one control: run scopes show only the selected run's state. */
  const feedback = (scope: Scope) => <Feedback {...feedbackFor(actions, scopeKey(scope, run?.id), scope)} />;
  const selectError = actions.errors[PAGE_KEY]?.select;
  const loadError = actions.errors[PAGE_KEY]?.load;
  const exportingRun = !!run && actions.exporting[run.id]?.scope === 'export';

  function moveTab(event: KeyboardEvent<HTMLButtonElement>) {
    const order = tabs.map(item => item.id);
    const index = order.indexOf(tab);
    const next = event.key === 'ArrowRight' ? order[(index + 1) % order.length]
      : event.key === 'ArrowLeft' ? order[(index - 1 + order.length) % order.length]
      : event.key === 'Home' ? order[0] : event.key === 'End' ? order[order.length - 1] : null;
    if (!next) return;
    event.preventDefault();
    chooseTab(next);
    document.getElementById(`coding-tab-${next}`)?.focus();
  }

  const groups = groupRunsByTurn(runs, user?.id, nameOf);
  const diffFiles = run?.details.diff ? parseUnifiedDiff(run.details.diff) : [];
  const results = run?.details.execution?.commands || [];
  const passed = results.filter(item => item.status === 'passed').length;
  const containerEvidence = allContainerRuns(results);
  const guidance = run ? (owner ? (agentBlocked ? '' : OWNER_NEXT[run.status]) : reviewer ? REVIEWER_NEXT[run.status] : '') || '' : '';
  const activitySummary = run ? summarizeActivity(run) : '';
  const canGenerate = owner && !!run && (['inspected', 'planning'].includes(run.status) || run.status === 'blocked' && !run.details.execution && attemptsLeft);
  // Owner steps refused by the kill switch stay visible but disabled, with the reason.
  const gate = agentBlocked ? { title: AGENT_INACTIVE_TITLE, 'aria-describedby': 'coding-agent-inactive' } : {};
  const ownerStepDisabled = !!runBusy || agentBlocked;
  // Approval waits until no honesty block exists and every flag is ticked; the reason sits beside the
  // button (aria-describedby) and links to the checks. The server checks the same rules again.
  const approvalBlock = owner && run?.status === 'awaiting_approval' ? approveBlocker(honesty, ticked) : null;
  const firstUnticked = flagsToAcknowledge(honesty).findIndex(item => !ticked.has(item.key));
  const approvePlan = (target: CodingRun) => codingApi.approve(target, flagCodes(honesty)).catch((failure: unknown) => {
    // A refused approval may carry the server's recomputed checks (plans stored before the rule): show them.
    const recomputed = honestyFromError(failure);
    if (recomputed && mounted.current) setRefusedHonesty({ key: `${target.id}:${target.details.plan_sha256 ?? ''}`, honesty: recomputed });
    throw failure;
  });
  const holders = run ? runHolders(run, user?.id, nameOf) : undefined;
  const band = run ? runBandTurn(run, user?.id, nameOf, guidance || (agentBlocked ? 'The pinned agent version is no longer active, so this run cannot take its next owner step.' : codingStatus(run.status))) : null;
  const tone = run ? statusTone(run.status, run.details.completion?.origin ?? null) : null;
  const goal = run?.details.assignment.goal?.trim() || '';
  const storyKey = run?.details.story_context?.story_key || null;
  const goalOpen = !!run && goalOpenFor === run.id;
  const ownerSteps = owner && !!run && (canGenerate || ['awaiting_approval', 'approved', 'running'].includes(run.status));
  const cancellable = !!run && CANCELLABLE.includes(run.status);
  const commentShort = reviewComment.trim().length < 3;
  // Block point 5: the server accepts only a verified completion with an allowed origin.
  const acceptRefusal = run ? acceptBlocker(run.details.completion) : null;
  const acceptDoubleNote = run ? acceptNote(run.details.completion) : null;
  /** "Use approved findings in a revision" (A-19, A-26 CR-3): fills the Revised assignment box; nothing is submitted. */
  const prefillRevision = (value: { text: string; goal_text: string }): boolean => {
    if (!run) return false;
    const next = prefilledGoal(revisionGoal, value);
    if (next === null) return false;
    setRevisionGoal(next);
    setPrefillNotice(run.id);
    document.getElementById('coding-revision-goal')?.focus();
    // D-R116 item 10 (review F1-2): the server offered the text for its own copy of the run. When this
    // page's copy is not revisable (older than the server's), the run is read again: the same id keeps
    // the box's text and its notice, and the box appears with them once the server's status arrives.
    if (!REVISABLE.includes(run.status)) void selectRun(run.id);
    return true;
  };

  const accountLine = <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
    <p className="min-w-0 break-all text-sm text-surface-300">Your account ID: <span className={`${codeClass} text-surface-100`}>{user?.id}</span></p>
    {user?.id && <CopyButton value={user.id} label="Copy your account ID" />}
  </div>;

  return <div className="flex min-w-0 flex-col gap-3 text-sm text-surface-200 lg:h-[calc(100dvh-6.5rem)] lg:min-h-[34rem]">
    <header className="shrink-0 space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        {/* Quiet information: amber stays reserved for "a named person must act". */}
        <details className="group min-w-0 flex-1 basis-80 rounded-lg border border-surface-800 bg-surface-900 px-3 py-2 text-surface-300">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 [&::-webkit-details-marker]:hidden">
            <Info aria-hidden="true" className="h-4 w-4 shrink-0 text-surface-400" />
            <span className="min-w-0"><strong className="font-semibold text-white">Development test workflow.</strong> BHIV platform handoffs are pending.</span>
            <span className="inline-flex items-center gap-1 font-medium text-brand-300 underline decoration-dotted underline-offset-4">
              <ChevronRight aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-90" />What this means
            </span>
          </summary>
          <p className="mt-2 max-w-prose pl-6">This workspace cannot deploy code, approve its own work or close SETU assignments. When the operator has enabled the runtime, a run executes only the operator’s fixed tests in an isolated workspace, and a distinct reviewer decides each result locally. PARIKSHAK validation and SETU closure stay outside Builder.</p>
        </details>
        <div className="flex flex-wrap items-center gap-2">
          {capabilities && <Button variant="outline" aria-expanded={showCapabilities} aria-controls="coding-capabilities" onClick={() => setShowCapabilities(value => !value)}
            icon={<ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform ${showCapabilities ? 'rotate-180' : ''}`} />}>Available capabilities</Button>}
          <Button variant="outline" icon={<RefreshCw aria-hidden="true" className="h-4 w-4" />} onClick={() => { setActions(state => setMessage(state, PAGE_KEY, 'load')); void load(); }}>Refresh capabilities</Button>
        </div>
      </div>
      {feedback('load')}
      {/* Operators need the account ID to enrol it; when nothing else loaded, it is shown here. */}
      {!capabilities && loadError && accountLine}
      {!capabilities && !loadError && <p role="status" className="text-surface-300">Loading server capabilities…</p>}
      {capabilities?.blockers.map(item => <p key={item.code} className="flex gap-2 text-amber-300"><Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />{item.message}</p>)}
      {capabilities && showCapabilities && <section id="coding-capabilities" aria-label="Runtime configuration" className="ide-panel max-h-72 space-y-3 overflow-y-auto p-4">
        <p>Runtime enabled: {capabilities.enabled ? 'yes' : 'no'}. Toolchain configuration alone does not prove a successful execution.</p>
        {capabilities.agent && <p>Built-in agent: <span className={codeClass}>{capabilities.agent.id}</span>, version {capabilities.agent.version}, supervisor {capabilities.agent.supervisor} ({registryTag(capabilities.agent.registry_status)})</p>}
        <p>Builder Studio: {capabilities.agents === undefined ? 'not provided by this server version' : `${capabilities.agents.length} active agent version${capabilities.agents.length === 1 ? '' : 's'}`} (local development stand-in, not BHIV Agent Builder/Registry approved).</p>
        {capabilities.repositories.length > 0 && <ul aria-label="Permission summary" className="divide-y divide-surface-800 rounded-lg border border-surface-800">{capabilities.repositories.map(item => <li key={item.id} className="space-y-1 p-3">
          <p className="font-semibold text-white">{item.name}</p>
          <dl className="grid gap-x-4 gap-y-0.5 sm:grid-cols-[auto_minmax(0,1fr)]">
            <dt className={factLabelClass}>Your role</dt><dd>{item.can_create ? 'owner' : 'reviewer'}</dd>
            <dt className={factLabelClass}>Owner operations</dt><dd className="break-words">{(item.owner_operations || []).join(', ') || 'not reported'}</dd>
            <dt className={factLabelClass}>Writable files</dt><dd className={`${codeClass} break-all`}>{item.write_paths.join(', ')}</dd>
            <dt className={factLabelClass}>Fixed commands</dt><dd className="tabular-nums">{item.commands.length}</dd>
            <dt className={factLabelClass}>External context</dt><dd>{item.allow_external_context ? 'allowed' : 'blocked'}</dd>
          </dl>
        </li>)}</ul>}
        {/* Configured toolchains are a setting, not evidence: neutral, never green. */}
        <div className="flex flex-wrap gap-2">{capabilities.toolchains.map(tool => <span key={tool.language} className="inline-flex items-center gap-1.5 rounded border border-surface-700 bg-surface-800/60 px-2 py-0.5 text-surface-200">{tool.language}: {tool.status.replace(/_/g, ' ')}</span>)}</div>
        <details><summary className="cursor-pointer font-medium text-white">BHIV integration status</summary><ul className="mt-2 grid gap-1 sm:grid-cols-2">{capabilities.integration_status.map(item => <li key={item.component} className="break-words">{item.component}: {item.status.replace(/_/g, ' ')}</li>)}</ul></details>
      </section>}
    </header>

    {capabilities && <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[17rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)_auto] 2xl:grid-cols-[18rem_minmax(0,1fr)_21rem] 2xl:grid-rows-[minmax(0,1fr)]">
      <aside aria-label="Coding runs" className="ide-panel flex min-w-0 flex-col overflow-hidden lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:min-h-0 2xl:row-span-1 2xl:row-start-1">
        {/* The open intake is capped at 45% of the rail (its header stays visible), so the runs list always keeps room. */}
        <details open={intakeOpen} onToggle={event => setIntakeChoice(event.currentTarget.open)} className="shrink-0 border-b border-surface-800 lg:max-h-[45%] lg:overflow-y-auto">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 font-semibold text-white lg:sticky lg:top-0 lg:z-10 lg:bg-surface-900 [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-2"><Plus aria-hidden="true" className="h-4 w-4" />New run</span>
            <ChevronDown aria-hidden="true" className={`h-4 w-4 text-surface-400 transition-transform ${intakeOpen ? 'rotate-180' : ''}`} />
          </summary>
          <div className="min-w-0 border-t border-surface-800">
            <IntakeForm capabilities={capabilities} userId={user?.id || ''} busy={!!actions.busy[PAGE_KEY]} feedback={feedback('intake')}
              onSubmit={body => {
                if (!user) return;
                // A created run takes focus; folding the form brings the runs list and the run into view.
                void act(null, 'intake', 'Inspecting repository', options => codingApi.create(user.id, body, options)).then(shown => { if (shown && mounted.current) setIntakeChoice(false); });
              }} />
          </div>
        </details>
        <div className="min-w-0 lg:min-h-[8rem] lg:flex-1 lg:overflow-y-auto">
          <section aria-labelledby="coding-runs-title" className="space-y-3 p-3">
            <div className="space-y-0.5 px-1">
              <h2 id="coding-runs-title" className="font-semibold text-white">Your runs and reviews <span className="font-normal tabular-nums text-surface-400">({runs.length})</span></h2>
              <p className="text-surface-400">Only runs you own or review are listed.</p>
            </div>
            <div aria-live="polite">{update && <div data-testid="coding-run-update" className="flex items-start gap-2 rounded-lg border border-surface-700 bg-surface-800/60 p-2.5 text-surface-100">
              <p className="min-w-0 flex-1 break-words">Update: {update.text}</p>
              <button type="button" className="shrink-0 font-medium text-brand-300 underline-offset-2 hover:underline" onClick={() => void selectRun(update.runId)}>Open run</button>
              <button type="button" aria-label="Dismiss update" className="shrink-0 rounded p-0.5 text-surface-400 hover:text-white" onClick={() => setUpdate(null)}><X aria-hidden="true" className="h-4 w-4" /></button>
            </div>}</div>
            {!runs.length && (runsLoaded
              ? <div className="space-y-1 px-1">
                <p className="font-semibold text-white">No runs yet</p>
                <p className="text-surface-300">Start one with New run above, or with Start coding on a task whose plan is approved. Runs you are asked to review appear here too.</p>
              </div>
              : <p className="px-1 text-surface-300">Loading runs…</p>)}
            <div className="max-h-96 space-y-4 overflow-y-auto lg:max-h-none lg:overflow-visible">{RUN_GROUPS.map(group => {
              const items = groups[group.key];
              if (!items.length) return null;
              return <section key={group.key} aria-labelledby={`coding-runs-${group.key}`} className="space-y-1">
                <h3 id={`coding-runs-${group.key}`} className="flex flex-wrap items-baseline gap-x-2 px-1 font-semibold text-surface-100">
                  {group.title} <span className="font-normal tabular-nums text-surface-400">({items.length})</span>
                  {group.hint && <span className="font-normal text-surface-400">{group.hint}</span>}
                </h3>
                <ul className="space-y-1">{items.map(({ run: item, turn }) => {
                  const selected = run?.id === item.id || currentId.current === item.id;
                  const working = actions.busy[item.id];
                  const yours = turn.group === 'yours';
                  // The run reference stays the first span of the button (browser checks select runs by it);
                  // the marker follows it in the DOM and is placed in the first column.
                  return <li key={item.id}><button type="button" aria-current={selected ? 'true' : undefined} onClick={() => void selectRun(item.id)}
                    className={`relative grid w-full grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2.5 gap-y-0.5 rounded-md py-2 pl-3 pr-2 text-left transition-colors ${selected
                      ? 'bg-surface-800/70 text-white before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-current'
                      : 'hover:bg-surface-800/40'}`}>
                    <span className={`col-start-2 row-start-1 block break-all font-mono text-[13px] ${selected ? 'font-semibold' : 'font-medium'} text-white`}>{item.task_ref}</span>
                    <HolderMarker state={turn.marker} initials={turn.holder?.initials} size="sm" className="col-start-1 row-start-1" />
                    {item.goal?.trim() && <span className="col-start-2 line-clamp-2 break-words text-surface-200">{item.goal}</span>}
                    <span className={`col-start-2 ${statusTone(item.status).text}`}>{codingStatus(item.status)}</span>
                    <span className={`col-start-2 ${yours ? 'font-semibold text-brand-300' : 'text-surface-300'}`}>{turn.line}</span>
                    {working && <span className="col-start-2 flex items-center gap-2 text-surface-200"><Loader2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin" />{working.label}…</span>}
                    <span className="col-start-2 break-words text-surface-400">{item.repository_id}{item.task_id ? ', task linked' : ''}, <time dateTime={item.updated_at}>{formatWhen(item.updated_at)}</time></span>
                  </button></li>;
                })}</ul>
              </section>;
            })}</div>
          </section>
        </div>
        <div className="shrink-0 space-y-2 border-t border-surface-800 p-3">
          <Button variant="outline" className="w-full" icon={<Download aria-hidden="true" className="h-4 w-4" />} disabled={!runs.length || actions.exporting[PAGE_KEY]?.scope === 'dataset'}
            aria-describedby="coding-dataset-note"
            onClick={() => void exportFile(null, 'dataset', 'Preparing feedback dataset', async () => downloadJson(await codingApi.dataset(), 'coding-feedback.json'))}>Export feedback dataset</Button>
          <p id="coding-dataset-note" className={hintClass}>{runs.length ? 'Exports feedback for review only. Nothing here trains or promotes a model.' : 'Available once you own or review a run. It exports feedback for review only; nothing here trains or promotes a model.'}</p>
          {feedback('dataset')}
          {accountLine}
        </div>
      </aside>

      {/* On wide screens this panel is the single scroll container: the header and the turn band scroll
          away, the tab bar sticks to its top, and the tab content uses the rest of the height. Scroll anchoring
          is off so the run line that appears in the stuck bar pushes the content down instead of under it. */}
      {run && tone && band ? <section ref={runPanel} onScroll={onPanelScroll} aria-label="Selected coding run" className="ide-panel relative flex min-w-0 scroll-mt-16 flex-col [overflow-anchor:none] lg:col-start-2 lg:row-start-1 lg:min-h-0 lg:overflow-y-auto">
        <header className="shrink-0 space-y-3 border-b border-surface-800 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              {/* The run reference is the run's heading (browser checks read it). */}
              <h2 ref={runHeading} tabIndex={-1} className="min-w-0 max-w-full break-all font-mono text-base font-semibold text-white decoration-brand-400 decoration-2 underline-offset-4 focus:outline-none focus-visible:underline">{run.details.assignment.task_ref}</h2>
              <p className="text-surface-300"><span className={`font-semibold ${tone.text}`}>{codingStatus(run.status)}</span><span className="text-surface-400">, attempt {run.details.attempt_number}</span></p>
              <CompletionChip completion={run.details.completion} />
            </div>
            <Button variant="outline" icon={<RefreshCw aria-hidden="true" className="h-4 w-4" />} onClick={() => void selectRun(run.id)}>Reload run</Button>
          </div>
          {goal && <div className="space-y-1">
            <p id="coding-run-goal" className={`max-w-prose whitespace-pre-wrap break-words text-base text-surface-100 ${goalOpen ? '' : 'line-clamp-2'}`}>{goal}</p>
            {goal.length > 160 && <button type="button" aria-expanded={goalOpen} aria-controls="coding-run-goal" onClick={() => setGoalOpenFor(goalOpen ? null : run.id)}
              className="rounded-sm font-medium text-brand-300 underline-offset-2 hover:underline">{goalOpen ? 'Show less of the assignment' : 'Show the whole assignment'}</button>}
          </div>}
          {loadingRun && <p role="status" className="text-surface-300">Reloading run…</p>}
          {selectError && <p role="alert" className="break-words text-rose-300">{selectError}</p>}
          <ul aria-label="Run context" className="flex min-w-0 flex-wrap gap-x-5 gap-y-1.5">
            {run.details.assignment.task_id && <li className="min-w-0 max-w-full"><Link to={`/tasks/${encodeURIComponent(run.details.assignment.task_id)}`} className="inline-flex max-w-full flex-wrap items-baseline gap-x-1.5 rounded-sm text-brand-300 underline-offset-2 hover:underline">
              <span className={factLabelClass}>Task</span><span className={codeClass}>{run.details.assignment.task_id.slice(0, 8)}</span></Link></li>}
            {/* A story run (WS15 step A): its story, linked to the task's Spec tab. */}
            {run.details.assignment.task_id && run.details.story_context?.story_key && <li className="min-w-0 max-w-full"><Link to={`/tasks/${encodeURIComponent(run.details.assignment.task_id)}?tab=spec`} className="inline-flex max-w-full flex-wrap items-baseline gap-x-1.5 rounded-sm text-brand-300 underline-offset-2 hover:underline">
              <span className={factLabelClass}>Story</span><span className={codeClass}>{run.details.story_context.story_key}</span></Link></li>}
            {intentGapShown(run, user?.id, focusAnswered) && <li className="min-w-0 max-w-full"><Button type="button" size="sm" variant="outline" onClick={() => setGapFor(run.id)}>{REPORT_GAP}</Button>{gapNotice?.runId === run.id && <span role="status" className="ml-2 text-surface-300">{gapNotice.text}</span>}</li>}
            {projectId && <li className="min-w-0 max-w-full"><Link to={`/workspace?project=${encodeURIComponent(projectId)}`} className="inline-flex max-w-full flex-wrap items-baseline gap-x-1.5 rounded-sm text-brand-300 underline-offset-2 hover:underline">
              <span className={factLabelClass}>Project</span><span className="break-all">{projectNames[projectId] || projectId.slice(0, 8)}</span></Link></li>}
            <ContextItem label="Source"><span className={`${codeClass} break-all text-surface-100`}>{run.details.assignment.repository_id}@{run.details.snapshot.commit.slice(0, 12)}{stackedSourceSuffix(run.details.snapshot.stack)}</span></ContextItem>
            <ContextItem label="Agent"><span className={`${codeClass} break-all text-surface-100`}>{run.details.agent.id}@{run.details.agent.version}</span><span className="text-surface-300">({registryTag(run.details.agent.registry_status)})</span></ContextItem>
            {/* WS16: a profile with a key label reads "declared · Plan credits" (the pinned profile names its key label, never a key). */}
            <ContextItem label="Model"><span className={`${codeClass} break-all text-surface-100`}>{run.details.model.provider}/{run.details.model.model}</span><span className="text-surface-400">{`declared${modelContextSuffix(run.details.model)}`}</span></ContextItem>
          </ul>
          {gapFor === run.id && storyKey && <StoryActionDialog id="coding-intent-gap" mode="report" storyKey={storyKey} returnFocus={() => [runHeading.current]} onClose={() => setGapFor(null)}
            onSend={async (reason) => { await codingApi.reportIntentGap(run.id, reason); setGapNotice({ runId: run.id, text: gapRecordedText(storyKey) }); }} />}
          <RunStepper views={stepperFor(run.status, { ...runFacts(run), agentInactive })} holders={holders} />
        </header>

        <div className="shrink-0 border-b border-surface-800 p-3">
          <TurnBand id="coding-turn" headingLevel={3} turn={band} viewerInitials={viewerInitials}>
            <div className="space-y-3 pt-2">
              {agentBlocked && <p id="coding-agent-inactive" role="note" className="max-w-prose rounded-lg border border-amber-700 bg-amber-950/30 p-3 text-amber-200">
                <strong className="font-semibold">Pinned agent version is no longer active.</strong> Builder Studio version <span className={`${codeClass} break-all`}>{run.details.agent.id} v{run.details.agent.version}</span> was suspended or retired, so plan generation, plan approval, execution and revised attempts are disabled for this run; the server refuses them (agent_suspended). Start a new run with an active agent version.
              </p>}
              {run.details.failure && <CodingFailureNotice failure={run.details.failure} />}
              {results.length > 0 && !containerEvidence && <p className="flex max-w-prose gap-2 text-surface-300">
                <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-surface-400" />
                <span>Results recorded by: {originsOf(results).join(', ')}. They are not container evidence.</span>
              </p>}
              {run.details.review && <div className="space-y-0.5 border-l-2 border-surface-500 pl-3">
                <p className="break-words"><span className={`font-semibold ${DECISION[run.details.review.decision]?.tone ?? 'text-white'}`}>Recorded review: {DECISION[run.details.review.decision]?.text ?? run.details.review.decision.replace(/_/g, ' ')}</span>{' '}<span className="whitespace-pre-wrap text-surface-100">{run.details.review.comment}</span></p>
                <p data-testid="coding-review-author" className="break-words text-surface-300">Reviewed by {reviewerName(run.details.review.actor_id, enrolledReviewer, accountNames[run.details.review.actor_id] ?? enrolledNames.get(run.details.review.actor_id), user?.id)} on <time dateTime={run.details.review.at}>{formatWhen(run.details.review.at)}</time></p>
              </div>}
              {(ownerSteps || cancellable) && <div className="flex flex-wrap items-center gap-3">
                {canGenerate && <Button disabled={ownerStepDisabled} {...gate} onClick={() => void act(run.id, 'step', 'Generating plan', options => codingApi.plan(run.owner_id, run, options), true)}>Generate implementation plan</Button>}
                {owner && run.status === 'awaiting_approval' && <ApprovePlanButton blocker={approvalBlock} disabled={ownerStepDisabled}
                  title={agentBlocked ? AGENT_INACTIVE_TITLE : undefined} describedBy={agentBlocked ? ['coding-agent-inactive'] : []}
                  onApprove={() => void act(run.id, 'step', 'Approving exact plan', () => approvePlan(run))} />}
                {owner && ['approved', 'running'].includes(run.status) && <Button disabled={ownerStepDisabled} {...gate} onClick={() => void act(run.id, 'step', 'Executing commands', options => codingApi.execute(run.owner_id, run, options), true)}>Run approved changes and tests</Button>}
                {/* Destructive, never the next step: an outline at the end of the row. */}
                {cancellable && <Button variant="danger-outline" className="sm:ml-auto" disabled={runBusy?.scope === 'cancel'} onClick={() => void act(run.id, 'cancel', 'Cancelling run', () => codingApi.cancel(run))}>Cancel and revoke run</Button>}
              </div>}
              <ApproveReason blocker={approvalBlock}
                onShowChecks={() => chooseTab('plan', HONESTY_PANEL_ID, firstUnticked >= 0 ? flagInputId(firstUnticked) : HONESTY_TITLE_ID)} />
              {feedback('step')}
              {feedback('cancel')}
              {owner && run.status === 'blocked' && !run.details.execution && !attemptsLeft && <p className="text-amber-300">Model-attempt budget used ({run.details.model_attempts} of {run.details.assignment.model_attempt_budget}). Review the recorded cause, then create a new reviewed attempt below.</p>}
              {reviewer && REVIEWABLE.includes(run.status) && <div className="space-y-3 rounded-lg border border-surface-700 bg-surface-900 p-3">
                <h4 className="text-base font-semibold text-white">Reviewer decision</h4>
                <label className={labelClass}>Review feedback<textarea minLength={3} maxLength={2000} rows={3} className={fieldClass} value={reviewComment} aria-describedby="coding-review-hint" onChange={event => setReviewComment(event.target.value)} /></label>
                <div className="flex flex-wrap gap-2">{(['accept', 'reject', 'request_revision'] as const).map(decision => <Button key={decision}
                  disabled={!!runBusy || commentShort || decision === 'accept' && (run.status !== 'completed_pending_review' || !!acceptRefusal)}
                  aria-describedby="coding-review-hint"
                  variant={decision === 'accept' ? 'primary' : decision === 'reject' ? 'danger-outline' : 'outline'}
                  onClick={() => void act(run.id, 'review', 'Recording review', () => codingApi.review(run, decision, reviewComment))}>
                  {decision === 'accept' ? 'Accept local result' : decision === 'reject' ? 'Reject' : 'Request revision'}
                </Button>)}</div>
                <p id="coding-review-hint" className={hintClass}>{reviewHint({ commentShort, status: run.status, acceptRefusal, acceptDoubleNote })}</p>
                {feedback('review')}
                <p className={hintClass}>Local review does not replace PARIKSHAK validation or close a SETU assignment.</p>
              </div>}
              {owner && REVISABLE.includes(run.status) && <div className="space-y-3 rounded-lg border border-surface-700 bg-surface-900 p-3">
                <label className={labelClass}>Revised assignment<textarea id="coding-revision-goal" minLength={10} maxLength={6000} rows={3} className={fieldClass} value={revisionGoal} aria-describedby="coding-revision-hint" onChange={event => setRevisionGoal(event.target.value)} /></label>
                <Button disabled={ownerStepDisabled || revisionGoal.trim().length < 10} {...gate} aria-describedby={agentBlocked ? 'coding-agent-inactive' : 'coding-revision-hint'} onClick={() => void act(run.id, 'revise', 'Creating revision', options => codingApi.revise(run.owner_id, run, revisionGoal, options))}>Create a new reviewed attempt</Button>
                <p id="coding-revision-hint" className={hintClass}>Describe the revised assignment in at least 10 characters. The new attempt is linked to this run and reviewed again.</p>
                {prefillNotice === run.id && <p role="status" className={hintClass}>{PREFILL_NOTICE}</p>}
                {feedback('revise')}
              </div>}
            </div>
          </TurnBand>
        </div>

        {/* WS15 step B: the focus monitor's notice, above the tab bar and outside it (it never sticks). */}
        <RunFocusNotice key={run.id} run={run} actorName={id => (id && id === user?.id ? 'you' : (id && nameOf(id)) || (id ? `account ${id.slice(0, 8)}` : 'an unknown account'))} onAnswered={setFocusAnswered} />
        <div ref={tabsTop} aria-hidden="true" className="h-0 shrink-0" />
        <div data-testid="coding-tab-bar" className="shrink-0 border-b border-surface-800 lg:sticky lg:top-0 lg:z-10 lg:bg-surface-900">
          {stuck && <p className="hidden min-w-0 truncate px-4 pt-2 text-surface-300 lg:block">
            <span className={`${codeClass} font-semibold text-white`}>{run.details.assignment.task_ref}</span><span className={`ml-3 ${tone.text}`}>{codingStatus(run.status)}</span>
          </p>}
          <div role="tablist" aria-label="Run views" className="flex flex-wrap gap-x-1 px-2">
            {tabs.map(item => {
              const selected = tab === item.id;
              const Icon = item.icon;
              // The selected tab is a location: ink weight and an ink bar, never the register ink.
              return <button key={item.id} type="button" role="tab" id={`coding-tab-${item.id}`} aria-selected={selected} aria-controls="coding-tab-panel" tabIndex={selected ? 0 : -1}
                onClick={() => chooseTab(item.id)} onKeyDown={moveTab}
                className={`-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 transition-colors ${selected ? 'border-current font-semibold text-white' : 'border-transparent font-medium text-surface-300 hover:text-white'}`}>
                <Icon aria-hidden="true" className="h-4 w-4" />{item.label}
                {item.id === 'diff' && diffFiles.length > 0 && <DiffCounts additions={diffFiles.reduce((sum, file) => sum + file.additions, 0)} deletions={diffFiles.reduce((sum, file) => sum + file.deletions, 0)} />}
                {item.id === 'tests' && results.length > 0 && <span className={`tabular-nums ${containerEvidence ? (passed === results.length ? 'text-emerald-300' : 'text-rose-300') : 'text-surface-300'}`}>{passed}/{results.length}</span>}
              </button>;
            })}
          </div>
        </div>
        <div ref={tabBody} role="tabpanel" id="coding-tab-panel" aria-labelledby={`coding-tab-${tab}`} tabIndex={0} className="min-w-0 p-4 lg:shrink-0 lg:grow">
          {tab === 'plan' && <CodingPlanPanel run={run} honesty={honesty} ticked={ticked} onTick={tickFlag}
            canAcknowledge={owner && run.status === 'awaiting_approval' && !agentBlocked} />}
          {tab === 'diff' && <div className="space-y-3">
            <p className={hintClass}>Proposed changes only. Files change in an isolated workspace, and only after exact-plan approval.</p>
            <DiffView diff={run.details.diff} />
          </div>}
          {tab === 'tests' && <CodingTestsPanel run={run} />}
          {tab === 'terminal' && terminalVisible && <TerminalPanel key={run.id} run={run} />}
          {tab === 'files' && <FilesView run={run} onOpenDiff={path => chooseTab('diff', diffAnchor(path))} />}
          {tab === 'checks' && <ChecksPanel key={run.id} run={run} owner={owner} reviewer={reviewer} openReportId={run.id === runParam ? reportParam : null} onPrefill={prefillRevision} />}
          {tab === 'evidence' && <div className="space-y-5">
            <div className="flex flex-wrap items-start gap-3">
              <Button variant="outline" icon={<Download aria-hidden="true" className="h-4 w-4" />} disabled={exportingRun}
                onClick={() => void exportFile(run.id, 'export', 'Preparing evidence', async () => downloadJson(await codingApi.evidence(run), `coding-${safeFileName(run.id)}.json`))}>Export evidence</Button>
              <div className="space-y-1">
                <Button variant="outline" icon={<Download aria-hidden="true" className="h-4 w-4" />} disabled={exportingRun} aria-describedby="coding-execution-event-note"
                  title="Proposed TANTRA mapping - not sent" onClick={() => void exportFile(run.id, 'export', 'Preparing execution event', () => downloadExecutionEvent(run.id))}>Export execution event</Button>
                <p id="coding-execution-event-note" className="text-sm text-surface-300">Proposed TANTRA mapping - not sent</p>
              </div>
            </div>
            {feedback('export')}
            <CodingEvidence run={run} />
          </div>}
        </div>
      </section> : <section aria-label="Run workspace" className="ide-panel flex min-h-[12rem] min-w-0 items-center p-6 lg:col-start-2 lg:row-start-1">
        {loadingRun ? <p role="status" className="text-surface-300">Loading run…</p>
          : selectError ? <p role="alert" className="break-words text-rose-300">{selectError}</p>
          : <div className="max-w-prose space-y-1">
            <p className="text-base font-semibold text-white">No run selected</p>
            <p className="text-surface-300">{runs.length ? 'Choose a run to see its plan, diff, tests and evidence.' : 'Start a run with New run. Its plan, diff, tests and evidence appear here.'}</p>
          </div>}
      </section>}

      {/* A column at 2xl; under the run at lg, folded to a one-line summary unless opened; stacked on phones. */}
      <section aria-label="Run activity" className="ide-panel flex min-w-0 flex-col overflow-hidden lg:col-start-2 lg:row-start-2 2xl:col-start-3 2xl:row-start-1 2xl:min-h-0">
        <div className="flex shrink-0 items-center gap-3 border-b border-surface-800 px-4 py-2">
          <h2 className="shrink-0 text-sm font-semibold text-surface-100">Activity</h2>
          {run && !activityOpen && <p className="hidden min-w-0 flex-1 truncate text-surface-300 lg:block 2xl:hidden" title={activitySummary}>{activitySummary}</p>}
          <button type="button" aria-expanded={activityOpen} aria-controls="coding-activity-body" onClick={() => setActivityOpen(value => !value)}
            className="ml-auto hidden shrink-0 items-center gap-1 rounded-md px-2 py-1 text-surface-200 hover:bg-surface-800 hover:text-white lg:inline-flex 2xl:hidden">
            <ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform ${activityOpen ? 'rotate-180' : ''}`} />{activityOpen ? 'Hide' : 'Show'}
          </button>
        </div>
        <div id="coding-activity-body" className={`min-w-0 space-y-5 p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto ${activityOpen ? 'lg:max-h-[16rem] 2xl:max-h-none' : 'lg:hidden 2xl:block'}`}>
          {run ? <>
            <ExecutionSummary run={run} />
            <RunTimeline run={run} />
            <IntegrityFlags run={run} />
            <AgentIdentity run={run} />
          </> : <p className={hintClass}>Select a run to see its timeline, integrity flags and agent identity.</p>}
        </div>
      </section>
    </div>}
  </div>;
}
