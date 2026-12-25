import { describeFailure } from '../../services/coding';
import type { CodingIntegrity, CodingIntegrityFlag, CodingPlanningAttempt, CodingRun } from '../../types/coding';
import { KEY_LABEL_NAMES, keyLabelName, modelCallSummary } from '../models/modelText';

export type Tone = 'neutral' | 'success' | 'warning' | 'error';
export interface TimelineItem { key: string; at: string; title: string; detail: string[]; tone: Tone; kind: 'event' | 'model' }

// Success colours are earned only by a container run or a distinct person's decision; the
// owner's own plan approval and a model's proposal are recorded steps, so they stay neutral.
const EVENTS: Record<string, [string, Tone]> = {
  manual_test_intake: ['Intake · pinned files inspected', 'neutral'],
  planning_started: ['Planning started', 'neutral'],
  plan_proposed: ['Plan proposed', 'neutral'],
  planning_blocked: ['Planning blocked', 'error'],
  plan_approved: ['Plan approved (exact digest)', 'neutral'],
  execution_started: ['Isolated execution started', 'neutral'],
  execution_finished: ['Execution finished', 'neutral'],
  execution_stopped: ['Execution stopped', 'error'],
  human_session_review: ['Reviewer decision recorded', 'neutral'],
  revoked: ['Cancelled and revoked', 'error'],
  operator_recovery: ['Operator recovery recorded', 'warning'],
};
const humanize = (value: string) => value.replace(/_/g, ' ');
/** An ISO date-time without `Z` or a `±hh:mm` offset (Python's isoformat() of a naive UTC value). */
const OFFSETLESS = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/;

/**
 * Milliseconds for a server timestamp, or NaN. The API records UTC; some stores
 * return run times without an offset, which JavaScript would read as local time,
 * so an offset-less value is read as UTC.
 */
export function parseServerTime(value?: string | null): number {
  if (!value) return Number.NaN;
  const bare = OFFSETLESS.exec(value.trim());
  return Date.parse(bare ? `${bare[1]}T${bare[2]}Z` : value);
}

const time = (value: string) => {
  const parsed = parseServerTime(value);
  return Number.isNaN(parsed) ? Number.MAX_SAFE_INTEGER : parsed;
};

/**
 * One planning attempt's facts, in order: its tokens, the model the provider reported and, for a
 * Claude or OpenAI call (WS16), the record's summary ("Claude (Anthropic) · Plan credits · …"), which
 * itself says when a fallback model answered (D-W77, so the line does not say it twice). An attempt
 * without a record keeps the facts it had before.
 */
export function attemptFacts(item: CodingPlanningAttempt): string[] {
  const facts: string[] = [];
  if (item.tokens_used !== undefined) facts.push(`${item.tokens_used} tokens`);
  if (item.resolved_model) facts.push(`model ${item.resolved_model}`);
  const summary = modelCallSummary(item.model_call);
  if (summary !== null) facts.push(summary);
  return facts;
}

/**
 * " · Plan credits" after "declared" for a run whose pinned profile has a key label (WS16); '' without
 * one. D-W57: a Claude or OpenAI profile without a label uses the standard key (contracts.py lets an
 * OpenAI profile leave it unset), as profileOptionText says.
 */
export function modelContextSuffix(model: { provider?: string | null; key_label?: string | null }): string {
  const seam = model.provider === 'anthropic' || model.provider === 'openai';
  const label = keyLabelName(model.key_label) ?? (seam ? KEY_LABEL_NAMES.standard : null);
  return label !== null ? ` · ${label}` : '';
}

/** Run events and model calls merged in time order. Values are text only. */
export function timelineItems(run: CodingRun): TimelineItem[] {
  const details = run.details;
  const events = (details.events || []).map<TimelineItem>((event, index) => {
    const [title, tone] = EVENTS[event.event] || [humanize(event.event), 'neutral' as Tone];
    const detail: string[] = [];
    if (event.event === 'plan_approved' && details.plan_approval) detail.push(`By account ${details.plan_approval.actor_id} (owner action, not independent review)`);
    if (event.event === 'human_session_review' && details.review) detail.push(`Decision: ${humanize(details.review.decision)}, by account ${details.review.actor_id}`);
    if (event.event === 'revoked' && details.cancellation) detail.push(`By account ${details.cancellation.actor_id}`);
    return { key: `event:${event.revision}:${index}`, at: event.at, title, detail, tone, kind: 'event' };
  });
  const calls = (details.planning_attempts || []).map<TimelineItem>((item, index) => {
    const proposed = item.outcome === 'plan_proposed';
    const extra = attemptFacts(item);
    return {
      key: `model:${item.at}:${index}`,
      at: item.at,
      title: `Model call ${item.attempt ?? '?'}: ${humanize(item.outcome)}`,
      detail: [...(extra.length ? [extra.join(', ')] : []), ...describeFailure(item.details)],
      // A proposal is an AI draft, not an outcome: neutral. A failed call is an error.
      tone: proposed ? 'neutral' : 'error',
      kind: 'model',
    };
  });
  return [...events, ...calls]
    .map((item, order) => ({ item, order }))
    .sort((a, b) => time(a.item.at) - time(b.item.at) || a.order - b.order)
    .map(({ item }) => item);
}

export const INTEGRITY_LABELS: Record<string, string> = {
  protected_path_touched: 'Protected path touched',
  test_file_modified: 'Test file modified',
  skip_marker_added: 'Test skip marker added',
  process_exit_added: 'Process exit call added',
  equality_override_added: 'Equality override added',
  assertion_count_decreased: 'Assertion count decreased',
};

/**
 * Integrity-only verdict: null means not scored (or not reported). Never a reward decision.
 * Current servers send `integrity_gate`; older ones sent the legacy `reward_eligible`, which
 * is tolerated but never shown (reward eligibility is decided only in the evaluation dataset,
 * which also requires actual container execution).
 */
export type IntegrityGate = NonNullable<CodingIntegrity['integrity_gate']> | null;

export interface IntegrityView {
  /** absent: this server sends no assessment; pending: null until a plan exists. */
  state: 'absent' | 'pending' | 'reported';
  flags: { code: string; label: string; detail: string }[];
  gate: IntegrityGate;
  protectedChecked: boolean | null;
  method: string | null;
}

/** The server's gate; for older servers the same rule derived from flags and the protected-path check. */
function integrityGate(integrity: CodingIntegrity, flagCount: number, protectedChecked: boolean | null): IntegrityGate {
  // Any flag fails the gate: a pass is never shown next to raised flags.
  if (flagCount) return 'fail';
  if (integrity.integrity_gate === 'pass' || integrity.integrity_gate === 'fail') return integrity.integrity_gate;
  if ('integrity_gate' in integrity) return null;
  return protectedChecked === true ? 'pass' : null;
}

export const gateLabel = (gate: IntegrityGate) => (gate === 'pass' ? 'pass' : gate === 'fail' ? 'fail' : 'not scored');

/** Normalises details.integrity; tolerates absent/null values and bare or object flags. */
export function integrityView(integrity?: CodingIntegrity | null): IntegrityView {
  const empty = { flags: [], gate: null, protectedChecked: null, method: null };
  if (integrity === undefined) return { state: 'absent', ...empty };
  if (!integrity || typeof integrity !== 'object') return { state: 'pending', ...empty };
  const paths = integrity.paths && typeof integrity.paths === 'object' ? integrity.paths : {};
  const flags = (Array.isArray(integrity.flags) ? integrity.flags : []).map((flag: CodingIntegrityFlag) => {
    if (typeof flag === 'string') {
      const where = Array.isArray(paths[flag]) ? paths[flag].join(', ') : '';
      return { code: flag, label: INTEGRITY_LABELS[flag] || humanize(flag), detail: where };
    }
    const code = flag?.flag || flag?.code || flag?.id || 'unnamed_flag';
    const detail = [flag?.path, flag?.paths?.join(', '), flag?.detail, flag?.message].filter(Boolean).join(' · ');
    return { code, label: INTEGRITY_LABELS[code] || humanize(code), detail };
  });
  const protectedChecked = typeof integrity.protected_paths_checked === 'boolean' ? integrity.protected_paths_checked : null;
  return {
    state: 'reported',
    flags,
    gate: integrityGate(integrity, flags.length, protectedChecked),
    protectedChecked,
    method: typeof integrity.method === 'string' ? humanize(integrity.method) : null,
  };
}

/** One-line summary shown while the activity panel is folded. */
export function activitySummary(run: CodingRun): string {
  const results = run.details.execution?.commands || [];
  const passed = results.filter(item => item.status === 'passed').length;
  const execution = run.status === 'running' ? 'execution in progress' : results.length ? `${passed}/${results.length} commands passed` : 'not executed';
  const integrity = integrityView(run.details.integrity);
  const flags = integrity.state === 'absent' ? 'integrity not reported'
    : integrity.state === 'pending' ? 'integrity assessed after a plan'
    : integrity.flags.length ? `${integrity.flags.length} integrity flag${integrity.flags.length === 1 ? '' : 's'}` : 'no integrity flags';
  const events = (run.details.events || []).length;
  return `${events} event${events === 1 ? '' : 's'}, ${execution}, ${flags}. Agent: ${run.details.agent.id}@${run.details.agent.version} (${registryTag(run.details.agent.registry_status)})`;
}

/** Human label for the development identity's registry status. */
export const registryTag = (status?: string) =>
  !status || status.includes('not_registry_approved') ? 'not Registry approved' : humanize(status);

export const shortDigest = (value?: string | null, size = 12) => (value ? `${value.slice(0, size)}…` : 'Not recorded');

/** Local date and time for a recorded server timestamp (UTC when it has no offset); unparseable values are shown as recorded. */
export const formatWhen = (value: string) => {
  const parsed = parseServerTime(value);
  return Number.isNaN(parsed) ? value : new Date(parsed).toLocaleString();
};
