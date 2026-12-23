/**
 * Why a task is done (decision 1b (i)), in words: pure functions over the server's records
 * (BuilderTask.done_* and GET /tasks/{id}/done-options). The server decides which grounds are
 * allowed; this only renders them. "Done — not verified by Builder" is never green.
 */
import type { BuilderTask, DoneGround, DoneGroundOption, DoneOptions } from '../../types/tasks';

export const CONTAINER_ORIGIN = 'actual_container_execution';
export const DOUBLE_ORIGIN = 'offline_test_double';

/** The three grounds as the dialog offers them, word for word. */
export const DONE_GROUND_LABELS: Record<DoneGround, string> = {
  verified_run: 'Done (verified run)',
  done_without_coding: 'Done without coding (reason)',
  done_not_verified: 'Done — not verified by Builder (reason)',
};
const KNOWN_GROUNDS = Object.keys(DONE_GROUND_LABELS) as DoneGround[];
const isKnownGround = (value: unknown): value is DoneGround => KNOWN_GROUNDS.includes(value as DoneGround);

/** Task chips, word for word. Green only for a verified run recorded by an actual container. */
export const DONE_CHIP_TEXT = {
  verifiedContainer: 'Done (verified run)',
  verifiedDouble: 'Done (verified by a test double — not real execution)',
  withoutCoding: 'Done without coding',
  notVerified: 'Done — not verified by Builder',
  beforeRule: 'Done (recorded before the evidence rule)',
} as const;

export type DoneTone = 'success' | 'neutral' | 'warning';

/** The chip of a done task, or null for a task that is not done. */
export function doneChip(
  task: Pick<BuilderTask, 'status'> & Partial<Pick<BuilderTask, 'done_ground' | 'done_completion_origin'>>,
): { text: string; tone: DoneTone } | null {
  if (task.status !== 'done') return null;
  switch (task.done_ground) {
    case 'verified_run':
      if (task.done_completion_origin === CONTAINER_ORIGIN) return { text: DONE_CHIP_TEXT.verifiedContainer, tone: 'success' };
      if (task.done_completion_origin === DOUBLE_ORIGIN) return { text: DONE_CHIP_TEXT.verifiedDouble, tone: 'neutral' };
      // The origin is not reported: the ground is shown, but not as a real container run.
      return { text: DONE_CHIP_TEXT.verifiedContainer, tone: 'neutral' };
    case 'done_without_coding':
      return { text: DONE_CHIP_TEXT.withoutCoding, tone: 'neutral' };
    case 'done_not_verified':
      return { text: DONE_CHIP_TEXT.notVerified, tone: 'warning' };
    default:
      // Tasks marked done before the evidence rule (and responses of older servers) carry no ground.
      return { text: DONE_CHIP_TEXT.beforeRule, tone: 'neutral' };
  }
}

/** Done tasks recorded as "not verified by Builder" (the Done lane counts them separately). */
export const notVerifiedCount = (tasks: (Pick<BuilderTask, 'status'> & Partial<Pick<BuilderTask, 'done_ground'>>)[]) =>
  tasks.filter((task) => task.status === 'done' && task.done_ground === 'done_not_verified').length;

/** The grounds the server allows now (known grounds only), in the server's order. */
export const offeredGrounds = (options?: DoneOptions | null): DoneGroundOption[] =>
  (Array.isArray(options?.grounds) ? options.grounds : []).filter((item) => item?.available && isKnownGround(item.ground));

/** The grounds the server does not allow now, with its reason (shown on request, never offered). */
export const withheldGrounds = (options?: DoneOptions | null): DoneGroundOption[] =>
  (Array.isArray(options?.grounds) ? options.grounds : []).filter((item) => item && !item.available && isKnownGround(item.ground));

/** The ground to preselect: the only one offered, else none (the person chooses). */
export function soleGround(options?: DoneOptions | null): DoneGround | '' {
  const offered = offeredGrounds(options);
  return offered.length === 1 ? offered[0].ground : '';
}

export const DONE_REASON_MIN = 5;
export const DONE_REASON_MAX = 1000;

/** Why the chosen ground and reason cannot be sent yet, or null. The server checks again. */
export function doneReasonProblem(option: DoneGroundOption | null | undefined, reason: string): string | null {
  const text = reason.trim();
  if (!option) return 'Choose why this task is done.';
  if (option.reason_required && text.length < DONE_REASON_MIN)
    return `Write a reason of at least ${DONE_REASON_MIN} characters.`;
  if (!option.reason_required && text && text.length < DONE_REASON_MIN)
    return `Leave the reason empty or write at least ${DONE_REASON_MIN} characters.`;
  if (text.length > DONE_REASON_MAX) return `Use at most ${DONE_REASON_MAX} characters for the reason.`;
  return null;
}

/** Why "Mark done" is disabled, or null. */
export function markDoneBlocker(options: DoneOptions | null | undefined, ground: DoneGround | '', reason: string): string | null {
  if (!options) return 'The grounds the server allows have not loaded yet.';
  if (!options.can_mark_done) return 'Builder does not allow marking this task done now (reasons above).';
  const offered = offeredGrounds(options);
  if (!offered.length) return 'No ground is available for this task now (see why other grounds are not offered).';
  return doneReasonProblem(offered.find((item) => item.ground === ground), reason);
}

const CANNOT_TEXT: Record<string, string> = {
  not_task_editor: 'Only the task creator or its assigned builder can mark it done.',
  task_archived: 'Restore the archived task first.',
  plan_approval_required: 'Approve the plan first.',
  plan_not_approved: 'Approve the plan first.',
  already_done: 'This task is already marked done.',
};
/** A server reason for `can_mark_done: false`, in words (codes are mapped; text is shown as sent). */
export const cannotMarkDoneText = (reason: string) =>
  CANNOT_TEXT[reason] ?? (/^[a-z0-9_]+$/.test(reason) ? `Not allowed now: ${reason.replace(/_/g, ' ')}.` : reason);

/** D-A15: "The task's spec: N of M stories accepted." from the verified-run ground, when the server sent it. */
export function storiesText(options: Pick<DoneOptions, 'grounds'>): string | null {
  const stories = options.grounds.find((item) => item.ground === 'verified_run')?.stories;
  return stories && typeof stories.text === 'string' && stories.text ? `The task's spec: ${stories.text}.` : null;
}

/** What the accepted verified run behind "Done (verified run)" is. */
export function verifiedRunText(run: DoneOptions['accepted_verified_run']): string | null {
  if (!run) return null;
  const origin =
    run.completion_origin === CONTAINER_ORIGIN
      ? 'verified by a real container run'
      : run.completion_origin === DOUBLE_ORIGIN
        ? 'verified by a test double — not real execution'
        : 'verified (evidence origin not reported)';
  return `Accepted coding run ${run.run_id.slice(0, 8)}, ${origin}.`;
}
