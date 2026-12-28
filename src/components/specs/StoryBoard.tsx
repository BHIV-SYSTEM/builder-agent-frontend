import { Code2 } from 'lucide-react';
import { Button } from '../common/Button';
import { ButtonLink } from '../common/ButtonLink';
import { chipTone, codeClass, statusChipClass } from '../coding/ui';
import type { PrefillBlocker, SpecPolicy, SpecSummary, StoryEntry, StorySetView } from '../../types/specs';
import { boardWaves, domId, startBlockers, storyRowText, storyRunPath } from './board';
import { storyStatus } from './labels';
import { KEEP_ACCEPTANCE, KEPT_RUN_LINK, REPORT_GAP, stackPlanText } from './stepB';

export const START_STORY_RUN = 'Start story run';
export const BOARD_NOTE =
  'A story turns green only when its run was verified from real container evidence and accepted by its distinct reviewer.';
export const NO_STORIES_TEXT = 'This stories version has no stories.';
export const LATEST_RUN_LINK = "Open the story's latest run";
/** D-A13: the run behind "Changed since accepted" implemented the story's earlier content. */
export const EARLIER_RUN_LINK = 'Open the run accepted for its earlier content';

/**
 * The label of a story row's run link (D-A13, D-B104): a changed story's run implemented its
 * earlier content, and a kept story's run is the one whose acceptance a person kept (D-B83,
 * D-B96), which is often not its latest run; every other status links the story's latest run.
 */
export function storyRunLinkText(status: string): string {
  if (status === 'changed_since_accepted') return EARLIER_RUN_LINK;
  if (status === 'accepted_kept') return KEPT_RUN_LINK;
  return LATEST_RUN_LINK;
}

/** A story action the board offers (WS15 step B, A-7): an intent-gap report, or keeping an acceptance. */
export type StoryActionMode = 'report' | 'keep';

/** The statuses whose story a task editor may report an intent gap on (A-19). */
const REPORT_STATUSES: readonly string[] = ['accepted', 'in_review', 'needs_work'];
/**
 * D-B83: a reviewed attempt that cannot be cancelled may hide an earlier accepted run of the same
 * content (backend HIDING_RUN_STATUSES), so a `needs_work` story with such a status run is offered
 * the keep action too; the server decides (409 story_not_reverify shows in the dialog).
 */
const HIDING_RUN_STATUSES: readonly string[] = ['rejected', 'revision_requested'];

/**
 * Which story actions a row offers (P9 Amendment B-4): none without the server's step B policy,
 * for a person who is not a task editor, on an archived task, an abandoned spec or a stories
 * version that is not approved (hidden, never shown disabled). The intent-gap report: while
 * `intent_gap_reporters` is not `off` (A-26 D-B44), on an accepted, in-review or needs-work story.
 * The keep action: only while `reverify_policy` is `editor_may_keep`, on a `reverify` or
 * `changed_since_accepted` story, or a `needs_work` story whose status run was rejected or sent
 * back for a revision. The server checks every rule again.
 */
export function storyActions({
  story,
  set,
  spec,
  policy,
  canEdit,
  archived,
}: {
  story: Pick<StoryEntry, 'status' | 'run_status'>;
  set: Pick<StorySetView, 'stories_status'>;
  spec: Pick<SpecSummary, 'status'>;
  policy: SpecPolicy | null | undefined;
  canEdit: boolean;
  archived: boolean;
}): Record<StoryActionMode, boolean> {
  if (!policy || !canEdit || archived || spec.status !== 'active' || set.stories_status !== 'approved')
    return { report: false, keep: false };
  const report = policy.intent_gap_reporters !== 'off' && REPORT_STATUSES.includes(story.status);
  const keep =
    policy.reverify_policy === 'editor_may_keep' &&
    (story.status === 'reverify' ||
      story.status === 'changed_since_accepted' ||
      (story.status === 'needs_work' && HIDING_RUN_STATUSES.includes(story.run_status ?? '')));
  return { report, keep };
}

function StoryRow({
  taskId,
  story,
  blockers,
  actions,
  onAction,
}: {
  taskId: string;
  story: StoryEntry;
  blockers: PrefillBlocker[];
  actions: Record<StoryActionMode, boolean>;
  onAction?: (storyKey: string, mode: StoryActionMode) => void;
}) {
  const keyId = domId('spec-story', story.key);
  const blockersId = `${keyId}-blockers`;
  const status = storyStatus(story.status);
  const stackLine = stackPlanText(story.stack);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span id={keyId} className={`${codeClass} shrink-0 text-surface-100`}>
          {story.key}
        </span>
        {/* Document text (a person, a template or a model wrote it): inert text, never markup. */}
        <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-sans text-sm font-medium text-white">{story.title}</pre>
        <span className={`${statusChipClass} ${chipTone[status.tone]}`}>{status.label}</span>
      </div>
      <p className="mt-1 text-sm text-surface-300">{storyRowText(story)}</p>
      {/* WS15 step B (A-6): why the story has its status, in the server's words; the detail is a person's text. */}
      {story.reason && story.reason.text ? <p className="mt-1 text-sm text-surface-200">{story.reason.text}</p> : null}
      {story.reason && story.reason.detail ? (
        <pre className="mt-1 whitespace-pre-wrap break-words font-sans text-sm text-surface-300">{story.reason.detail}</pre>
      ) : null}
      {stackLine ? <p className="mt-1 text-sm text-surface-300">{stackLine}</p> : null}
      <div className="mt-2 flex flex-wrap items-start gap-2">
        {blockers.length === 0 ? (
          <ButtonLink to={storyRunPath(taskId, story.key)} size="sm" aria-describedby={keyId} icon={<Code2 aria-hidden="true" className="h-4 w-4" />}>
            {START_STORY_RUN}
          </ButtonLink>
        ) : (
          <div className="min-w-0">
            <Button type="button" size="sm" disabled aria-describedby={`${keyId} ${blockersId}`} icon={<Code2 aria-hidden="true" className="h-4 w-4" />}>
              {START_STORY_RUN}
            </Button>
            <ul id={blockersId} className="mt-2 list-disc space-y-1 pl-5 text-sm text-surface-300">
              {blockers.map((blocker, index) => (
                <li key={`${blocker.code}-${index}`}>{blocker.text}</li>
              ))}
            </ul>
          </div>
        )}
        {story.run_id && (
          <ButtonLink to={`/coding?run=${encodeURIComponent(story.run_id)}`} size="sm" variant="ghost" aria-describedby={keyId}>
            {storyRunLinkText(story.status)}
          </ButtonLink>
        )}
        {actions.report && onAction ? (
          <Button type="button" size="sm" variant="outline" aria-describedby={keyId} onClick={() => onAction(story.key, 'report')}>
            {REPORT_GAP}
          </Button>
        ) : null}
        {actions.keep && onAction ? (
          <Button type="button" size="sm" variant="outline" aria-describedby={keyId} onClick={() => onAction(story.key, 'keep')}>
            {KEEP_ACCEPTANCE}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The stories of one set by wave (architecture A-16): key, title, status chip, packet estimate and
 * "Start story run", which opens the coding intake for the story (`/coding?task=<id>&story=<key>`)
 * or is disabled with every reason the server's prefill would give. Dropped stories are listed with
 * their reasons. Only an accepted story is green (REQ-24).
 *
 * WS15 step B (A-19, P9 Amendment B-4): each row also shows the server's reason for its status, the
 * planned stack, and the story actions `storyActions` allows; the blockers follow the server's
 * `satisfied` (A-26 CR-12). Every new prop is optional: without them the board renders as before.
 */
export function StoryBoard({
  taskId,
  set,
  statuses,
  spec,
  hardCap,
  canEdit,
  archived,
  satisfied,
  policy,
  onAction,
}: {
  taskId: string;
  set: StorySetView;
  /** Every story's status by key, across the spec's story sets. */
  statuses: Record<string, string>;
  spec: Pick<SpecSummary, 'status'>;
  hardCap: number | null;
  canEdit: boolean;
  archived: boolean;
  /** WS15 step B: whether each story's dependents may start, by key (board.ts storySatisfied). */
  satisfied?: Record<string, boolean>;
  /** WS15 step B: the server's switches (GET /specs/config `policy`); absent on an older server. */
  policy?: SpecPolicy | null;
  /** WS15 step B: a task editor chose a story action; the panel opens its dialog. */
  onAction?: (storyKey: string, mode: StoryActionMode) => void;
}) {
  const headingId = domId('spec-board', set.epic_key || 'light');
  const waves = boardWaves(set);
  return (
    <section aria-labelledby={headingId} className="rounded-lg border border-surface-800 bg-surface-950 p-4">
      <h4 id={headingId} className="text-base font-semibold text-white">
        Story board{set.epic_key ? ` for ${set.epic_key}` : ''}
      </h4>
      <p className="mt-1 max-w-prose text-sm text-surface-400">{BOARD_NOTE}</p>
      {set.stories.length === 0 ? (
        <p className="mt-3 text-sm text-surface-300">{NO_STORIES_TEXT}</p>
      ) : (
        waves.map((wave) => (
          <div key={wave.title} className="mt-3">
            <h5 className="text-sm font-semibold text-surface-200">{wave.title}</h5>
            <ul className="divide-y divide-surface-800 border-b border-t border-surface-800">
              {wave.stories.map((story) => (
                <StoryRow
                  key={story.key}
                  taskId={taskId}
                  story={story}
                  blockers={startBlockers({ set, story, spec, hardCap, statuses, satisfied, canEdit, archived })}
                  actions={
                    onAction ? storyActions({ story, set, spec, policy, canEdit, archived }) : { report: false, keep: false }
                  }
                  onAction={onAction}
                />
              ))}
            </ul>
          </div>
        ))
      )}
      {set.dropped.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium text-brand-300">Dropped stories ({set.dropped.length})</summary>
          <ul className="mt-2 space-y-2">
            {set.dropped.map((item) => (
              <li key={item.key} className="flex flex-wrap items-baseline gap-x-2">
                <span className={`${codeClass} text-surface-100`}>{item.key}</span>
                <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-sans text-sm text-surface-300">{item.reason}</pre>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
