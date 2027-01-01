/**
 * Coding runs in the "Hand to hand" route language: which list group a run belongs to for the
 * viewer, whose hands it is in and what colour its status earns. Pure functions over the run's
 * recorded status and the owner/reviewer account IDs (turn.ts decides whose turn it is).
 */
import { holderText, initialsOf, runTurn, type Holder, type RouteRun, type RunTurn, type Turn } from '../route';

type RunLike = Pick<RouteRun, 'status' | 'owner_id' | 'reviewer_id'>;
export type NameOf = (accountId: string) => string | null | undefined;

/** The run list's groups, in order. Empty groups are not shown. */
export type RunListGroup = 'yours' | 'reviewing' | 'waiting' | 'finished';
export const RUN_GROUPS: { key: RunListGroup; title: string; hint?: string }[] = [
  { key: 'yours', title: 'Your turn' },
  { key: 'reviewing', title: 'Reviewing', hint: 'You are the reviewer' },
  { key: 'waiting', title: 'Waiting on others' },
  { key: 'finished', title: 'Finished or stopped' },
];

/** Your turn as the run owner, your turn as the reviewer, waiting on someone (or Builder), finished. */
export function listGroupOf(turn: Pick<RunTurn, 'group' | 'holder'>): RunListGroup {
  if (turn.group === 'yours') return turn.holder?.role === 'reviewer' ? 'reviewing' : 'yours';
  return turn.group;
}

/** Runs grouped by whose turn it is, keeping the server's order inside each group. */
export function groupRunsByTurn<T extends RunLike>(
  runs: T[],
  viewerId: string | null | undefined,
  nameOf?: NameOf,
): Record<RunListGroup, { run: T; turn: RunTurn }[]> {
  const groups: Record<RunListGroup, { run: T; turn: RunTurn }[]> = { yours: [], reviewing: [], waiting: [], finished: [] };
  for (const run of runs) {
    const turn = runTurn(run, viewerId, nameOf);
    groups[listGroupOf(turn)].push({ run, turn });
  }
  return groups;
}

const OWNER_WAITS = ['inspected', 'awaiting_approval', 'approved', 'revision_requested', 'test_failed', 'timed_out', 'blocked'];
const STOPPED = ['test_failed', 'timed_out', 'blocked', 'cancelled', 'rejected', 'revision_requested'];

/**
 * The colour a status earns and who it waits on. Amber: a named person must act (the run owner,
 * or the reviewer); rose: stopped or sent back; emerald only for the distinct reviewer's local
 * acceptance; neutral while Builder plans or runs (never the register ink, which means "yours").
 * An accepted run's colour follows its evidence origin (A-26 D-B40): emerald only for
 * `actual_container_execution`, amber for `offline_test_double`, neutral without a known origin
 * (run summaries carry none). Every other status ignores `origin`.
 */
export function statusTone(status: string, origin?: string | null): { text: string; waitsOn: 'owner' | 'reviewer' | 'builder' | null } {
  const waitsOn = status === 'completed_pending_review' ? 'reviewer'
    : ['planning', 'running'].includes(status) ? 'builder'
    : OWNER_WAITS.includes(status) ? 'owner' : null;
  if (STOPPED.includes(status)) return { text: 'text-rose-300', waitsOn };
  if (status === 'accepted_local_review') return { text: origin === 'actual_container_execution' ? 'text-emerald-300' : origin === 'offline_test_double' ? 'text-amber-300' : 'text-surface-200', waitsOn };
  if (waitsOn === 'owner' || waitsOn === 'reviewer') return { text: 'text-amber-300', waitsOn };
  return { text: 'text-surface-200', waitsOn };
}

/** A name without an appended "<email>" (personLabel style), or null. */
const plainName = (value: string | null | undefined) => (value ?? '').replace(/\s*<[^<>]*>\s*$/, '').trim() || null;

/** The run owner and the reviewer as route holders; the owner is never also the reviewer. */
export function runHolders(run: Pick<RouteRun, 'owner_id' | 'reviewer_id'>, viewerId: string | null | undefined, nameOf?: NameOf): { owner: Holder; reviewer: Holder } {
  const holder = (id: string, role: string, you: boolean): Holder => {
    const name = plainName(nameOf?.(id));
    return { name, role, you, initials: initialsOf(name), kind: 'person' };
  };
  const ownerYou = !!viewerId && run.owner_id === viewerId;
  return {
    owner: holder(run.owner_id, 'run owner', ownerYou),
    reviewer: holder(run.reviewer_id, 'reviewer', !!viewerId && run.reviewer_id === viewerId && !ownerYou),
  };
}

export type BandTurn = Pick<Turn, 'kind' | 'title' | 'line' | 'holder' | 'correction'>;

/**
 * The turn band for the selected run: "Your turn", "With Priya Rao (reviewer)", "Builder is
 * working", outside Builder once accepted locally, or finished. `line` is the next step in words.
 */
export function runBandTurn(run: RunLike, viewerId: string | null | undefined, nameOf: NameOf | undefined, line: string): BandTurn {
  const turn = runTurn(run, viewerId, nameOf);
  const correction = turn.marker === 'correction';
  if (turn.group === 'yours') return { kind: 'yours', title: 'Your turn', line, holder: turn.holder, correction };
  if (turn.group === 'waiting') {
    if (turn.holder?.kind === 'builder') return { kind: 'machine', title: 'Builder is working', line, holder: turn.holder, correction: false };
    if (turn.holder) return { kind: 'theirs', title: `With ${holderText(turn.holder)}`, line, holder: turn.holder, correction };
    return { kind: 'none', title: turn.line, line, holder: null, correction: false };
  }
  if (run.status === 'accepted_local_review') return { kind: 'outside', title: 'Outside Builder', line, holder: null, correction: false };
  return { kind: 'none', title: 'Finished', line, holder: null, correction: false };
}
