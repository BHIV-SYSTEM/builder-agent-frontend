import type { CodingCapabilities, CodingRun, CodingRunStatus } from '../../types/coding';

/**
 * True when the run is pinned to a Builder Studio version that the server no longer advertises
 * as active (suspended or retired), so the kill switch refuses its owner steps. False for the
 * built-in agent and for servers that do not report Builder Studio versions. The server decides.
 */
export function pinnedVersionInactive(run: CodingRun, capabilities?: Pick<CodingCapabilities, 'agents'> | null): boolean {
  const versionId = run.details.agent?.builder_studio ? run.details.agent.version_id : undefined;
  return !!versionId && !!capabilities?.agents && !capabilities.agents.some(item => item.version_id === versionId);
}

/** Workbench stepper stages, in delivery order. */
export const STAGES = ['Intake', 'Plan', 'Approved', 'Running', 'Tests', 'Review', 'Done'] as const;
export type Stage = (typeof STAGES)[number];
/** done: recorded; current: in progress; waiting: needs a person; error: stopped here. */
export type StageState = 'done' | 'current' | 'waiting' | 'error' | 'upcoming';
export interface StageView { stage: Stage; state: StageState; note?: string }
export interface StageFacts {
  hasPlan?: boolean;
  approved?: boolean;
  executed?: boolean;
  testsPassed?: boolean;
  /** The run's pinned Builder Studio version is no longer active, so its next owner step is refused. */
  agentInactive?: boolean;
}

/** Facts the stepper needs, read from recorded run evidence (never inferred from labels). */
export function runFacts(run: CodingRun): StageFacts {
  const results = run.details.execution?.commands || [];
  return {
    hasPlan: !!run.details.plan,
    approved: !!run.details.plan_approval,
    executed: results.length > 0,
    testsPassed: results.length > 0 && results.every(item => item.status === 'passed') && results.some(item => item.kind === 'test'),
  };
}

const overlay: Record<CodingRunStatus, [Stage, StageState, string] | 'first-open' | null> = {
  inspected: ['Plan', 'waiting', 'ready to generate'],
  planning: ['Plan', 'current', 'generating'],
  awaiting_approval: ['Approved', 'waiting', 'approval required'],
  approved: ['Running', 'waiting', 'ready to run'],
  running: ['Running', 'current', 'in progress'],
  completed_pending_review: ['Review', 'waiting', 'review required'],
  test_failed: ['Tests', 'error', 'failed'],
  timed_out: ['Tests', 'error', 'timed out'],
  blocked: 'first-open',
  cancelled: 'first-open',
  revision_requested: ['Review', 'error', 'revision requested'],
  rejected: ['Review', 'error', 'rejected'],
  accepted_local_review: null,
};

/**
 * Maps an actual backend run status (plus recorded evidence) to the stepper.
 * Failed, timed-out, blocked, cancelled, rejected and revision states are errors.
 */
export function stepperFor(status: string, facts: StageFacts = {}): StageView[] {
  const accepted = status === 'accepted_local_review';
  const recorded: Record<Stage, boolean> = {
    Intake: true,
    Plan: !!facts.hasPlan,
    Approved: !!facts.approved,
    Running: !!facts.executed,
    Tests: !!facts.testsPassed,
    Review: accepted,
    Done: accepted,
  };
  const views = STAGES.map<StageView>(stage => ({ stage, state: recorded[stage] ? 'done' : 'upcoming' }));
  if (accepted) {
    views[STAGES.indexOf('Done')].note = 'local review · BHIV validation pending';
    return views;
  }
  if (facts.executed && !facts.testsPassed && status !== 'running') views[STAGES.indexOf('Tests')] = { stage: 'Tests', state: 'error', note: 'not passed' };
  const rule = (overlay as Record<string, (typeof overlay)[CodingRunStatus] | undefined>)[status];
  if (rule === 'first-open') {
    const index = views.findIndex(view => view.state !== 'done');
    if (index >= 0) views[index] = { stage: views[index].stage, state: 'error', note: status === 'cancelled' ? 'cancelled' : 'blocked' };
  } else if (rule) {
    const [stage, state, note] = rule;
    // A step waiting for the owner cannot proceed once the pinned version is suspended or retired.
    views[STAGES.indexOf(stage)] = facts.agentInactive && state === 'waiting' && stage !== 'Review'
      ? { stage, state: 'error', note: 'agent version inactive' }
      : { stage, state, note };
  }
  return views;
}

export type RunTab = 'plan' | 'diff' | 'tests' | 'files' | 'checks' | 'evidence' | 'terminal';

/** The tab that shows the newest evidence: terminal output once execution starts, otherwise the plan. */
export const defaultTabFor = (run: CodingRun): RunTab => (run.status === 'running' || run.details.execution ? 'tests' : 'plan');

/** The stage a person should look at: the first error/current/waiting stage. */
export function focusStage(views: StageView[]): StageView | undefined {
  return views.find(view => view.state === 'error') || views.find(view => view.state === 'current' || view.state === 'waiting');
}
