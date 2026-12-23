import { Code2 } from 'lucide-react';
import { Button } from '../common/Button';
import { ButtonLink } from '../common/ButtonLink';
import { chipTone, codeClass, statusChipClass } from '../coding/ui';
import type { PrefillBlocker, SpecSummary, StoryEntry, StorySetView } from '../../types/specs';
import { boardWaves, domId, startBlockers, storyRowText, storyRunPath } from './board';
import { storyStatus } from './labels';

export const START_STORY_RUN = 'Start story run';
export const BOARD_NOTE =
  'A story turns green only when its run was verified from real container evidence and accepted by its distinct reviewer.';
export const NO_STORIES_TEXT = 'This stories version has no stories.';
export const LATEST_RUN_LINK = "Open the story's latest run";
/** D-A13: the run behind "Changed since accepted" implemented the story's earlier content. */
export const EARLIER_RUN_LINK = 'Open the run accepted for its earlier content';

function StoryRow({ taskId, story, blockers }: { taskId: string; story: StoryEntry; blockers: PrefillBlocker[] }) {
  const keyId = domId('spec-story', story.key);
  const blockersId = `${keyId}-blockers`;
  const status = storyStatus(story.status);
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
            {story.status === 'changed_since_accepted' ? EARLIER_RUN_LINK : LATEST_RUN_LINK}
          </ButtonLink>
        )}
      </div>
    </li>
  );
}

/**
 * The stories of one set by wave (architecture A-16): key, title, status chip, packet estimate and
 * "Start story run", which opens the coding intake for the story (`/coding?task=<id>&story=<key>`)
 * or is disabled with every reason the server's prefill would give. Dropped stories are listed with
 * their reasons. Only an accepted story is green (REQ-24).
 */
export function StoryBoard({
  taskId,
  set,
  statuses,
  spec,
  hardCap,
  canEdit,
  archived,
}: {
  taskId: string;
  set: StorySetView;
  /** Every story's status by key, across the spec's story sets. */
  statuses: Record<string, string>;
  spec: Pick<SpecSummary, 'status'>;
  hardCap: number | null;
  canEdit: boolean;
  archived: boolean;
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
                  blockers={startBlockers({ set, story, spec, hardCap, statuses, canEdit, archived })}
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
