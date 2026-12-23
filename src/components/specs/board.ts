import type { PrefillBlocker, SpecSummary, StoryEntry, StorySetView } from '../../types/specs';

/**
 * The story board's pure rules (architecture A-16): stories grouped by the readiness waves, each
 * row's text, and why "Start story run" is disabled. The blockers mirror the server's
 * GET /specs/{id}/stories/{key}/prefill rules and texts (backend app/specs/service.py `prefill`),
 * read from the state view without a request per story; the coding intake form asks the server's
 * prefill again before a run is created, and the server decides.
 */

export interface BoardWave {
  /** The wave number, or null for stories on or behind a dependency cycle (they get no wave). */
  wave: number | null;
  title: string;
  stories: StoryEntry[];
}

export const NO_WAVE_TITLE = 'No wave: on or behind a dependency cycle';

/** Stories grouped by wave (wave 1 first), in the readiness order; stories without a wave come last. */
export function boardWaves(set: Pick<StorySetView, 'stories' | 'waves'>): BoardWave[] {
  const position = new Map<string, number>();
  for (const keys of set.waves.order) for (const key of keys) if (!position.has(key)) position.set(key, position.size);
  const groups = new Map<number | null, StoryEntry[]>();
  set.stories.forEach((story) => {
    const wave = set.waves.by_story[story.key] ?? story.wave ?? null;
    groups.set(wave, [...(groups.get(wave) ?? []), story]);
  });
  const documentOrder = new Map(set.stories.map((story, index) => [story.key, index]));
  const rank = (story: StoryEntry) => position.get(story.key) ?? set.stories.length + (documentOrder.get(story.key) ?? 0);
  const sorted = (stories: StoryEntry[]) => [...stories].sort((a, b) => rank(a) - rank(b));
  const numbers = [...groups.keys()].filter((wave): wave is number => wave !== null).sort((a, b) => a - b);
  const waves: BoardWave[] = numbers.map((wave) => ({ wave, title: `Wave ${wave}`, stories: sorted(groups.get(wave) ?? []) }));
  const unplaced = groups.get(null);
  if (unplaced?.length) waves.push({ wave: null, title: NO_WAVE_TITLE, stories: sorted(unplaced) });
  return waves;
}

/** The packet size in words: "about 840 tokens", or that it is not built yet (requirements not approved). */
export const tokensText = (tokens: number | null) => (tokens === null ? 'packet not built yet' : `packet about ${tokens} tokens`);

/** A row's text after its key, title and status: size, risk, the packet estimate and its dependencies. */
export function storyRowText(story: Pick<StoryEntry, 'size' | 'risk' | 'packet_tokens' | 'depends_on'>): string {
  const parts = [`Size ${story.size || 'not set'}`, `risk ${story.risk || 'not set'}`, tokensText(story.packet_tokens)];
  if (story.depends_on.length) parts.push(`after ${story.depends_on.join(', ')}`);
  return parts.join(' · ');
}

/** Every story's status by key, across every story set (a dependency may sit in another epic). */
export function storyStatuses(sets: Pick<StorySetView, 'stories'>[]): Record<string, string> {
  const statuses: Record<string, string> = {};
  for (const set of sets) for (const story of set.stories) statuses[story.key] = story.status;
  return statuses;
}

/** The coding intake for one story: `/coding?task=<id>&story=<key>`. */
export const storyRunPath = (taskId: string, storyKey: string) =>
  `/coding?task=${encodeURIComponent(taskId)}&story=${encodeURIComponent(storyKey)}`;

export const START_NOT_EDITOR = 'Only the task creator or its assigned builder can start a story run.';
export const START_ARCHIVED = 'Restore the archived task first.';
/**
 * The server's dependency blocker (D-A16 `dependency_not_accepted`, the prefill's text). Accepted
 * means accepted for the dependency's current approved content (D-A13), so a dependency that shows
 * "Changed since accepted" blocks too. Whether its change is in the repository's pinned commit is
 * checked when the run is created (409 `dependency_not_in_base`).
 */
export const dependencyNotAcceptedText = (key: string) =>
  `Story ${key} has no accepted run of its current content with real evidence on this repository yet.`;

/**
 * Why a story run cannot start, in order: who may start one, an archived task, then the server's
 * prefill rules (the spec is abandoned; the stories or the requirements are not approved; readiness
 * fails; the spec is stale; the packet is over the hard cap; a dependency is not accepted).
 */
export function startBlockers({
  set,
  story,
  spec,
  hardCap,
  statuses,
  canEdit,
  archived,
}: {
  set: Pick<StorySetView, 'stories_status' | 'stale' | 'readiness'>;
  story: Pick<StoryEntry, 'packet_tokens' | 'depends_on'>;
  spec: Pick<SpecSummary, 'status'>;
  hardCap: number | null;
  statuses: Record<string, string>;
  canEdit: boolean;
  archived: boolean;
}): PrefillBlocker[] {
  const blockers: PrefillBlocker[] = [];
  if (!canEdit) blockers.push({ code: 'not_task_editor', text: START_NOT_EDITOR });
  if (archived) blockers.push({ code: 'task_archived', text: START_ARCHIVED });
  if (spec.status !== 'active')
    blockers.push({ code: 'spec_abandoned', text: 'The spec is abandoned. Reactivate it before starting a story.' });
  if (set.stories_status !== 'approved')
    blockers.push({ code: 'stories_not_approved', text: 'Approve the stories before building a story packet.' });
  else if (story.packet_tokens === null)
    blockers.push({ code: 'upstream_not_approved', text: 'Approve the requirements before building a story packet.' });
  if (set.readiness.verdict === 'FAIL')
    blockers.push({ code: 'readiness_fail', text: "The story set's readiness check fails. Resolve its findings first." });
  if (set.stale) blockers.push({ code: 'spec_stale', text: 'The spec is stale. Re-approve the changed artifacts first.' });
  if (hardCap !== null && story.packet_tokens !== null && story.packet_tokens > hardCap)
    blockers.push({
      code: 'packet_over_hard_cap',
      text: `The story packet is about ${story.packet_tokens} tokens, over the hard cap of ${hardCap}.`,
    });
  for (const key of story.depends_on)
    if (statuses[key] !== 'accepted') blockers.push({ code: 'dependency_not_accepted', text: dependencyNotAcceptedText(key) });
  return blockers;
}

/** An element id from parts ("spec-story-S-1-2-blockers"): letters, digits and hyphens only. */
export const domId = (...parts: string[]) =>
  parts
    .join('-')
    .replace(/[^A-Za-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
