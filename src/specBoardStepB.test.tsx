// WS15 step B, frontend S-9.1 (architecture A-19; packet P9 with its Amendment B, B-4, B-5 and
// B-14): the story board's step B rows (the new status chips, the server's reason with a person's
// detail as inert text, the planned stack, the blockers that follow `satisfied`, `status` and
// `stack`, and the two story actions with their rules) and the story action dialog (its exact props,
// both modes, the reason rule, the refusal text and the no-service scan). Static renders with seeds
// and source pins: no jsdom, no server, no model and no browser here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError } from './services/api';
import { chipTone, statusChipClass } from './components/coding/ui';
import { FIELD_HINT_CLASS, FIELD_LABEL_CLASS } from './components/common/fieldStyles';
import {
  STORY_INTENT_GAP_TEXT,
  dependencyNotAcceptedText,
  dependencyReverifyText,
  storySatisfied,
  storyStatuses,
} from './components/specs/board';
import { STORY_STATUS_LABELS } from './components/specs/labels';
import {
  EARLIER_RUN_LINK,
  LATEST_RUN_LINK,
  START_STORY_RUN,
  StoryBoard,
  storyActions,
  storyRunLinkText,
} from './components/specs/StoryBoard';
import { GAP_REASON_HINT, StoryActionDialog, sendReason } from './components/specs/StoryActionDialog';
import {
  ACTION_CLOSE,
  GAP_CONFIRM,
  GAP_QUESTION,
  GAP_REASON_TEXT,
  KEEP_ACCEPTANCE,
  KEEP_CONFIRM,
  KEEP_QUESTION,
  KEPT_RUN_LINK,
  REPORT_GAP,
  stackPlanText,
} from './components/specs/stepB';
import type { PlannedStackEntry, SpecPolicy, StoryEntry, StoryReason, StorySetView, StoryStatus } from './types/specs';

const mockAuth = vi.fn();
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockAuth() }));

const decode = (html: string) =>
  html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
/** Each input, select and textarea that is not inside a <label> (labels never nest here). */
function unlabelled(html: string): string[] {
  const offenders: string[] = [];
  for (const match of html.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
    const before = html.slice(0, match.index);
    const opened = (before.match(/<label\b/g) ?? []).length;
    const closed = (before.match(/<\/label>/g) ?? []).length;
    if (opened <= closed) offenders.push(match[0].slice(0, 90));
  }
  return offenders;
}
const fieldCount = (html: string) => (html.match(/<(input|select|textarea)\b/g) ?? []).length;
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const button = (label: string) => new RegExp(`<button[^>]*>${escape(label)}</button>`);
const disabledButton = (label: string) => new RegExp(`<button[^>]*disabled=""[^>]*>${escape(label)}</button>`);
/** The enabled Start story run link of a story (a hash link outside a router). */
const startLink = (key: string) =>
  new RegExp(`<a href="#/coding\\?task=task-1&amp;story=${escape(key)}"[^>]*>(?:(?!</a>).)*${START_STORY_RUN}</a>`);
/** The disabled Start story run button of a story, pointing at its key and its blockers. */
const startDisabled = (id: string) =>
  new RegExp(`<button[^>]*disabled=""[^>]*aria-describedby="${id} ${id}-blockers"[^>]*>(?:(?!</button>).)*${START_STORY_RUN}</button>`);
const source = (file: string) =>
  readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), file), 'utf8').replace(/\r\n/g, '\n');

/** The server's default step B switches (GET /specs/config `policy`, A-7; backend app/core/config.py). */
const POLICY: SpecPolicy = {
  stacked_base: true,
  stack_run_choice: 'status_run',
  stack_max_bytes: 128000,
  stack_foreign_runs: 'task_editors',
  stack_evidence: 'real_only',
  packet_dependency_notes: 'facts',
  unordered_overlap: 'fail',
  focus_monitor: 'recommend',
  switch_template: true,
  stop_on_packet_change: true,
  reverify_on_intent_change: true,
  reverify_on_base_change: true,
  reverify_policy: 'editor_may_keep',
  intent_gap_reporters: 'editors_and_run_reviewer',
  done_gate: 'every_story',
  drop_needs_reason: true,
  done_epics: 'every_epic',
  done_plan_rule: 'story_intent',
  done_lists_stories: true,
  patch_export: true,
  patch_default_format: 'mbox',
  patch_index_lines: true,
  patch_max_bytes: 4194304,
  patch_author: 'Builder story export <story-export@builder.invalid>',
  patch_exporters: 'run_viewers',
};

// The backend's exact reason texts (app/specs/service.py), written out.
const INTENT_GAP = 'A person reported an intent gap: what the story asks for needs to change. Change it in a new approved stories version.';
const ON_DOUBLE =
  'Accepted on the offline test double: no container ran. In this test server it counts for stacking and the patch series only, never for done.';
const KEPT = 'A task editor kept this acceptance without a new run (not re-verified).';
const REVERIFY_DEPENDENCY = 'Story S-1.1, which this run was built on, is not accepted now. Run the story again once it is.';
const NEEDS_REFRESH_STORY =
  'The story changed after run run-1 started. The run stops at its next step; start a new run of the current story.';
// The backend's NOT_REVERIFY_TEXT (app/specs/story_actions.py, as D-B96 words it), written out.
const NOT_REVERIFY =
  'Only a story marked for re-verification, a story changed since its run was accepted on real evidence, or a story whose newest run of its current content was rejected or revision-requested and that has a run accepted on real evidence (of its current content, else of earlier content) can keep its acceptance.';
const GAPS_OFF = 'Intent-gap reports are switched off on this server (SPEC_INTENT_GAP_REPORTERS=off).';

const story = (key: string, overrides: Partial<StoryEntry> = {}): StoryEntry => ({
  key,
  title: `Story ${key}`,
  status: 'ready',
  run_id: null,
  run_status: null,
  wave: 1,
  depends_on: [],
  size: 'M',
  risk: 'medium',
  packet_tokens: 840,
  ...overrides,
});
const storySet = (overrides: Partial<StorySetView> = {}): StorySetView => ({
  epic_key: '',
  stories_artifact_id: 'ver-st-1',
  stories_version: 1,
  stories_status: 'approved',
  stale: false,
  readiness: { verdict: 'PASS', findings: [] },
  waves: { by_story: {}, order: [], external: [], cycle: [] },
  stories: [story('S-1.1')],
  dropped: [],
  ...overrides,
});
const planned = (story_key: string, status: string, satisfied: boolean, run_id: string | null = null): PlannedStackEntry => ({
  story_key,
  epic_key: '',
  run_id,
  status,
  satisfied,
});

/** The board as SpecPanel renders it; `actions: false` leaves out onAction (a caller without step B). */
function board(
  set: StorySetView,
  props: {
    canEdit?: boolean;
    archived?: boolean;
    specStatus?: string;
    policy?: SpecPolicy | null;
    satisfied?: Record<string, boolean>;
    actions?: boolean;
  } = {},
) {
  return renderToStaticMarkup(
    <StoryBoard
      taskId="task-1"
      set={set}
      statuses={storyStatuses([set])}
      spec={{ status: props.specStatus ?? 'active' }}
      hardCap={12000}
      canEdit={props.canEdit ?? true}
      archived={props.archived ?? false}
      satisfied={props.satisfied}
      policy={props.policy === undefined ? POLICY : props.policy}
      onAction={props.actions === false ? undefined : () => {}}
    />,
  ).replace(/<!-- -->/g, '');
}
/** Each story row's markup by its key (a row runs until the next row starts). */
function rows(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of html.split('<li class="py-3">').slice(1)) {
    const key = /^<div[^>]*><span id="spec-story-[^"]*"[^>]*>([^<]+)<\/span>/.exec(part)?.[1];
    if (key) out[key] = part;
  }
  return out;
}

describe('S-9.1 AC-1: the new chips, the reason, the planned stack and the server-driven blockers', () => {
  it('shows each new status in the warning chip, only accepted in the success chip, and the reason with its detail inert', () => {
    const NEW: [StoryStatus, StoryReason][] = [
      ['needs_refresh', { code: 'story_changed_after_start', text: NEEDS_REFRESH_STORY }],
      ['reverify', { code: 'dependency_not_satisfied', text: REVERIFY_DEPENDENCY }],
      ['intent_gap', { code: 'intent_gap_reported', text: INTENT_GAP, detail: '<script>alert(1)</script> It asks for floats.' }],
      ['accepted_kept', { code: 'kept_by_person', text: KEPT, detail: 'Its change is already\nin the pinned commit.' }],
      ['accepted_on_double', { code: 'accepted_on_labelled_double', text: ON_DOUBLE }],
    ];
    const set = storySet({
      stories: [
        ...NEW.map(([status, reason], index) => story(`S-1.${index + 1}`, { status, reason, run_id: `run-${index + 1}` })),
        story('S-1.9', { status: 'accepted', run_id: 'run-9', reason: null }),
      ],
    });
    const html = board(set);
    const byKey = rows(html);
    NEW.forEach(([status, reason], index) => {
      const row = byKey[`S-1.${index + 1}`];
      expect(row).toContain(`<span class="${statusChipClass} ${chipTone.warning}">${STORY_STATUS_LABELS[status]}</span>`);
      // The server's reason under the row text, in its words.
      expect(row).toContain(`</p><p class="mt-1 text-sm text-surface-200">${reason.text}</p>`);
    });
    // A person's detail: inert text in a <pre>, a script escaped, line breaks kept as text.
    const PRE = '<pre class="mt-1 whitespace-pre-wrap break-words font-sans text-sm text-surface-300">';
    expect(byKey['S-1.3']).toContain(`${PRE}&lt;script&gt;alert(1)&lt;/script&gt; It asks for floats.</pre>`);
    expect(byKey['S-1.4']).toContain(`${PRE}Its change is already\nin the pinned commit.</pre>`);
    expect(html).not.toMatch(/<script/);
    expect(byKey['S-1.1']).not.toContain(PRE);
    // Only `accepted` takes the success chip, once; nothing else on the board is green.
    const acceptedChip = `<span class="${statusChipClass} ${chipTone.success}">Accepted</span>`;
    expect(html.split(acceptedChip)).toHaveLength(2);
    expect(byKey['S-1.9']).toContain(acceptedChip);
    expect(byKey['S-1.9']).not.toContain('<p class="mt-1 text-sm text-surface-200">');
    expect(html.replace(acceptedChip, '')).not.toMatch(/emerald|green-/);
  });

  it('shows the planned stack in words, and a satisfied accepted_on_double dependency leaves Start enabled', () => {
    const set = storySet({
      waves: { by_story: { 'S-1.1': 1, 'S-1.2': 2 }, order: [['S-1.1'], ['S-1.2']], external: [], cycle: [] },
      stories: [
        story('S-1.1', { status: 'accepted_on_double', satisfied: true, run_id: 'run-1', reason: { code: 'accepted_on_labelled_double', text: ON_DOUBLE } }),
        story('S-1.2', { wave: 2, depends_on: ['S-1.1'], stack: [planned('S-1.1', 'accepted_on_double', true, 'run-1')] }),
      ],
    });
    const byKey = rows(board(set, { satisfied: storySatisfied([set]) }));
    const line = 'Starts from: the pinned commit plus S-1.1 (Builder-local; nothing is written to your repository).';
    expect(stackPlanText(set.stories[1].stack)).toBe(line);
    expect(byKey['S-1.2']).toContain(`<p class="mt-1 text-sm text-surface-300">${line}</p>`);
    expect(byKey['S-1.2']).toMatch(startLink('S-1.2'));
    expect(byKey['S-1.2']).not.toContain('spec-story-S-1-2-blockers');
    // No stack line without a planned stack (null, or the server's empty list).
    expect(byKey['S-1.1']).not.toContain('Starts from:');
    const empty = rows(board(storySet({ stories: [story('S-1.1', { stack: [] })] })))['S-1.1'];
    expect(empty).not.toContain('Starts from:');
  });

  it('blocks Start on a planned re-verify dependency with its own text, and without a stack with D-A16 text (B-4)', () => {
    const set = storySet({
      waves: { by_story: { 'S-1.1': 1, 'S-1.2': 2, 'S-1.3': 3 }, order: [['S-1.1'], ['S-1.2'], ['S-1.3']], external: [], cycle: [] },
      stories: [
        story('S-1.1', { status: 'accepted', satisfied: true, run_id: 'run-1' }),
        story('S-1.2', { status: 'reverify', satisfied: false, run_id: 'run-2', wave: 2, depends_on: ['S-1.1'] }),
        story('S-1.3', {
          wave: 3,
          depends_on: ['S-1.2'],
          stack: [planned('S-1.1', 'accepted', true, 'run-1'), planned('S-1.2', 'reverify', false, 'run-2')],
        }),
      ],
    });
    const stacked = rows(board(set, { satisfied: storySatisfied([set]) }))['S-1.3'];
    expect(stacked).toContain(
      '<p class="mt-1 text-sm text-surface-300">Starts from: the pinned commit plus S-1.1 and S-1.2 (Builder-local; nothing is written to your repository).</p>',
    );
    expect(stacked).toMatch(startDisabled('spec-story-S-1-3'));
    expect(stacked).toContain(`<ul id="spec-story-S-1-3-blockers" class="mt-2 list-disc space-y-1 pl-5 text-sm text-surface-300"><li>${dependencyReverifyText('S-1.2')}</li></ul>`);
    // Without a planned stack (stacking off), the same unsatisfied re-verify dependency gives D-A16's text.
    const unstacked = storySet({
      stories: [
        story('S-1.1', { status: 'reverify', satisfied: false, run_id: 'run-1' }),
        story('S-1.2', { depends_on: ['S-1.1'], stack: null }),
      ],
    });
    const plain = rows(board(unstacked, { satisfied: storySatisfied([unstacked]) }))['S-1.2'];
    expect(plain).toMatch(startDisabled('spec-story-S-1-2'));
    expect(plain).toContain(`<li>${dependencyNotAcceptedText('S-1.1')}</li>`);
    expect(plain).not.toContain(dependencyReverifyText('S-1.1'));
  });
});

describe('S-9.1: the story actions follow the server policy and the person (B-4)', () => {
  const ALL: StoryStatus[] = [
    'not_ready',
    'ready',
    'planning',
    'awaiting_approval',
    'running',
    'in_review',
    'needs_work',
    'blocked',
    'accepted',
    'changed_since_accepted',
    'needs_refresh',
    'reverify',
    'intent_gap',
    'accepted_kept',
    'accepted_on_double',
  ];
  const everyStatus = storySet({ stories: ALL.map((status, index) => story(`S-1.${index + 1}`, { status, run_id: `run-${index + 1}` })) });

  it('offers task editors the intent-gap report on accepted, in-review and needs-work stories only, never to a non-editor', () => {
    const editor = rows(board(everyStatus));
    ALL.forEach((status, index) => {
      const row = editor[`S-1.${index + 1}`];
      expect({ status, report: button(REPORT_GAP).test(row) }).toEqual({ status, report: ['accepted', 'in_review', 'needs_work'].includes(status) });
    });
    // Each action is an outline button pointing at its story key.
    expect(editor['S-1.9']).toMatch(new RegExp(`<button class="[^"]*border-surface-600[^"]*" type="button" aria-describedby="spec-story-S-1-9">${REPORT_GAP}</button>`));
    expect(board(everyStatus, { canEdit: false })).not.toContain(REPORT_GAP);
    expect(board(everyStatus, { canEdit: false })).not.toContain(KEEP_ACCEPTANCE);
  });

  it('offers the keep action only under editor_may_keep, on re-verify, changed-since-accepted and hidden acceptances', () => {
    const editor = rows(board(everyStatus));
    ALL.forEach((status, index) => {
      const row = editor[`S-1.${index + 1}`];
      expect({ status, keep: button(KEEP_ACCEPTANCE).test(row) }).toEqual({ status, keep: ['reverify', 'changed_since_accepted'].includes(status) });
    });
    expect(editor['S-1.12']).toMatch(new RegExp(`<button class="[^"]*" type="button" aria-describedby="spec-story-S-1-12">${KEEP_ACCEPTANCE}</button>`));
    // A needs-work story whose status run was rejected or sent back (D-B83): the server decides (N-2).
    const hidden = storySet({
      stories: [
        story('S-1.1', { status: 'needs_work', run_id: 'run-1', run_status: 'rejected' }),
        story('S-1.2', { status: 'needs_work', run_id: 'run-2', run_status: 'revision_requested' }),
        story('S-1.3', { status: 'needs_work', run_id: 'run-3', run_status: 'completed_pending_review' }),
      ],
    });
    const byKey = rows(board(hidden));
    expect(byKey['S-1.1']).toMatch(button(KEEP_ACCEPTANCE));
    expect(byKey['S-1.2']).toMatch(button(KEEP_ACCEPTANCE));
    expect(byKey['S-1.3']).not.toContain(KEEP_ACCEPTANCE);
    // Never under block or advisory.
    for (const reverify_policy of ['block', 'advisory']) {
      expect(board(everyStatus, { policy: { ...POLICY, reverify_policy } })).not.toContain(KEEP_ACCEPTANCE);
      expect(board(hidden, { policy: { ...POLICY, reverify_policy } })).not.toContain(KEEP_ACCEPTANCE);
    }
  });

  it('hides both actions (never disabled) without a policy or onAction, on an archived task, an abandoned spec or a set that is not approved', () => {
    for (const html of [
      board(everyStatus, { policy: null }),
      board(everyStatus, { actions: false }),
      board(everyStatus, { archived: true }),
      board(everyStatus, { specStatus: 'abandoned' }),
      board({ ...everyStatus, stories_status: 'proposed' }),
      board({ ...everyStatus, stories_status: 'superseded' }),
    ]) {
      expect(html).not.toContain(REPORT_GAP);
      expect(html).not.toContain(KEEP_ACCEPTANCE);
    }
    const base = { story: { status: 'reverify', run_status: 'accepted_local_review' }, set: { stories_status: 'approved' }, spec: { status: 'active' } };
    expect(storyActions({ ...base, policy: POLICY, canEdit: true, archived: false })).toEqual({ report: false, keep: true });
    expect(storyActions({ ...base, story: { status: 'accepted', run_status: null }, policy: POLICY, canEdit: true, archived: false })).toEqual({ report: true, keep: false });
    expect(storyActions({ ...base, policy: undefined, canEdit: true, archived: false })).toEqual({ report: false, keep: false });
    expect(storyActions({ ...base, policy: POLICY, canEdit: false, archived: false })).toEqual({ report: false, keep: false });
  });

  it('calls onAction with the story key and the mode (source pin: clicks do not run here)', () => {
    const code = source('components/specs/StoryBoard.tsx');
    expect(code).toContain("onClick={() => onAction(story.key, 'report')}");
    expect(code).toContain("onClick={() => onAction(story.key, 'keep')}");
  });

  it("links a kept story's run as the run whose acceptance was kept, and every other status as before (D-B104, review F1-2)", () => {
    // The text of each row's run link (`/coding?run=`; the Start story run link has no run id).
    const links = Object.fromEntries(
      Object.entries(rows(board(everyStatus))).map(([key, row]) => [key, decode(/<a href="#\/coding\?run=run-\d+"[^>]*>([^<]*)<\/a>/.exec(row)?.[1] ?? '')]),
    );
    ALL.forEach((status, index) => {
      const want = status === 'accepted_kept' ? KEPT_RUN_LINK : status === 'changed_since_accepted' ? EARLIER_RUN_LINK : LATEST_RUN_LINK;
      expect({ status, link: links[`S-1.${index + 1}`] }).toEqual({ status, link: want });
    });
    expect(KEPT_RUN_LINK).toBe('Open the run whose acceptance was kept');
    expect(LATEST_RUN_LINK).toBe("Open the story's latest run");
    expect(EARLIER_RUN_LINK).toBe('Open the run accepted for its earlier content');
    // A kept row (D-B83 b: an accepted run that a later rejected attempt hid) links its kept run, never as the latest.
    const kept = rows(
      board(storySet({ stories: [story('S-1.1', { status: 'accepted_kept', run_id: 'run-1a2b', run_status: 'accepted_local_review', reason: { code: 'kept_by_person', text: KEPT } })] })),
    )['S-1.1'];
    expect(kept).toMatch(new RegExp(`<a href="#/coding\\?run=run-1a2b"[^>]*aria-describedby="spec-story-S-1-1">${escape(KEPT_RUN_LINK)}</a>`));
    expect(kept).not.toContain('latest run');
    expect(storyRunLinkText('accepted_kept')).toBe(KEPT_RUN_LINK);
    expect(storyRunLinkText('changed_since_accepted')).toBe(EARLIER_RUN_LINK);
    for (const status of ['accepted', 'in_review', 'needs_work', 'reverify', 'accepted_on_double', 'blocked'])
      expect(storyRunLinkText(status)).toBe(LATEST_RUN_LINK);
  });
});

describe('S-9.1 AC-4 and A-26 CR-12: the switch that hides the report, and what the rows pass to startBlockers', () => {
  it('shows no intent-gap report on any row while intent_gap_reporters is off (A-26 D-B44), and keeps the keep action', () => {
    const set = storySet({
      stories: [
        story('S-1.1', { status: 'accepted', run_id: 'run-1' }),
        story('S-1.2', { status: 'in_review', run_id: 'run-2' }),
        story('S-1.3', { status: 'needs_work', run_id: 'run-3' }),
        story('S-1.4', { status: 'reverify', run_id: 'run-4' }),
      ],
    });
    expect(board(set)).toMatch(button(REPORT_GAP));
    const off = board(set, { policy: { ...POLICY, intent_gap_reporters: 'off' } });
    expect(off).not.toContain(REPORT_GAP);
    expect(rows(off)['S-1.4']).toMatch(button(KEEP_ACCEPTANCE));
    expect(board(set, { policy: { ...POLICY, intent_gap_reporters: 'editors' } })).toMatch(button(REPORT_GAP));
  });

  it("passes the server's satisfied map: an accepted_kept dependency it marks satisfied does not block, and the fallback would", () => {
    const set = storySet({
      stories: [
        story('S-1.1', { status: 'accepted_kept', satisfied: true, run_id: 'run-1', reason: { code: 'kept_by_person', text: KEPT, detail: 'Merged already.' } }),
        story('S-1.2', { depends_on: ['S-1.1'], stack: null }),
      ],
    });
    const withMap = rows(board(set, { satisfied: storySatisfied([set]) }))['S-1.2'];
    expect(withMap).toMatch(startLink('S-1.2'));
    expect(withMap).not.toContain(dependencyNotAcceptedText('S-1.1'));
    // Without the map, the fallback (only `accepted` is satisfied) blocks it: the board passes the map.
    const withoutMap = rows(board(set))['S-1.2'];
    expect(withoutMap).toMatch(startDisabled('spec-story-S-1-2'));
    expect(withoutMap).toContain(dependencyNotAcceptedText('S-1.1'));
  });

  it("passes each story's own status: an intent-gap story is blocked with the server's text before any dependency", () => {
    const set = storySet({
      stories: [
        story('S-1.1', { status: 'intent_gap', satisfied: false, run_id: 'run-1', reason: { code: 'intent_gap_reported', text: INTENT_GAP, detail: 'Wrong unit.' } }),
        story('S-1.2', { status: 'ready', depends_on: ['S-1.1'], stack: [planned('S-1.1', 'intent_gap', false, null)] }),
      ],
    });
    const byKey = rows(board(set, { satisfied: storySatisfied([set]) }));
    expect(byKey['S-1.1']).toMatch(startDisabled('spec-story-S-1-1'));
    expect(byKey['S-1.1']).toContain(`<li>${STORY_INTENT_GAP_TEXT}</li>`);
    expect(text(byKey['S-1.2'])).toContain('Story S-1.1 has a reported intent gap. Change it in a new approved stories version first.');
  });
});

describe('S-9.1 AC-2 and AC-3: the story action dialog (A-26 CR-5, B-5)', () => {
  // The props, pinned at compile time: an added or a removed prop fails tsc -b.
  const PROPS: Record<keyof Parameters<typeof StoryActionDialog>[0], true> = {
    id: true,
    mode: true,
    storyKey: true,
    onSend: true,
    onClose: true,
    returnFocus: true,
  };
  const dialog = (mode: 'report' | 'keep') =>
    renderToStaticMarkup(
      <StoryActionDialog id="story-action-test" mode={mode} storyKey="S-1.2" onSend={async () => {}} onClose={() => {}} />,
    ).replace(/<!-- -->/g, '');

  it('has exactly the six CR-5 props', () => {
    expect(Object.keys(PROPS)).toEqual(['id', 'mode', 'storyKey', 'onSend', 'onClose', 'returnFocus']);
  });

  it('renders each mode with its title, its question in a label, the blocked confirm and the close button', () => {
    for (const [mode, title, question, confirm] of [
      ['report', REPORT_GAP, GAP_QUESTION, GAP_CONFIRM],
      ['keep', KEEP_ACCEPTANCE, KEEP_QUESTION, KEEP_CONFIRM],
    ] as const) {
      const html = dialog(mode);
      expect(html).toContain(`<h2 id="story-action-test-title" class="text-lg font-semibold text-white break-words">${title}</h2>`);
      expect(html).toContain('<div id="story-action-test-description" class="mt-1 text-sm text-surface-400">Story S-1.2.</div>');
      // The question is the label's first text node, then its one field (the browser suites find fields so).
      expect(html).toMatch(new RegExp(`<label class="${escape(FIELD_LABEL_CLASS)}">${escape(question)}<textarea rows="3"[^>]*aria-describedby="story-action-test-hint"[^>]*></textarea></label>`));
      expect(fieldCount(html)).toBe(1);
      expect(unlabelled(html)).toEqual([]);
      expect(html).not.toMatch(/<textarea[^>]*\saria-label=/);
      expect(html).toContain(`<p id="story-action-test-hint" class="mt-1 ${FIELD_HINT_CLASS}">${GAP_REASON_HINT}</p>`);
      // An empty reason keeps the confirm disabled with the 5-to-600 text.
      expect(html).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-describedby="story-action-test-blocker"[^>]*>${escape(confirm)}</button>`));
      expect(html).toContain(`<p id="story-action-test-blocker" class="${FIELD_HINT_CLASS}">${GAP_REASON_TEXT}</p>`);
      expect(html).toMatch(button(ACTION_CLOSE));
      expect(html).not.toMatch(disabledButton(ACTION_CLOSE));
      expect(html).not.toContain('role="alert"');
      expect(html).not.toMatch(/emerald|green-/);
    }
    expect(dialog('report')).not.toContain(KEEP_CONFIRM);
    expect(dialog('keep')).not.toContain(GAP_CONFIRM);
  });

  it('sends the trimmed reason and gives null, or the refusal in the server words with its code', async () => {
    const sent: string[] = [];
    expect(await sendReason(async (reason) => void sent.push(reason), '  It asks for floats.  ')).toBeNull();
    expect(sent).toEqual(['It asks for floats.']);
    const off = async () => {
      throw new ApiError(503, GAPS_OFF, { code: 'feature_disabled' });
    };
    expect(await sendReason(off, 'It asks for floats.')).toBe(`${GAPS_OFF} (feature_disabled)`);
    // The server decides whether a hidden acceptance can be kept; its text shows whole (D-B95 N-2).
    const refused = async () => {
      throw new ApiError(409, NOT_REVERIFY, { code: 'story_not_reverify' });
    };
    expect(await sendReason(refused, 'Its change is merged.')).toBe(`${NOT_REVERIFY} (story_not_reverify)`);
    expect(await sendReason(() => Promise.reject('not an error'), 'Its change is merged.')).toBe('Request failed. Reload to check its outcome.');
  });

  it('calls no service: its only service import is errorText, and it names no API call', () => {
    const code = source('components/specs/StoryActionDialog.tsx');
    const imports = code.match(/^import [^;]*;$/gm) ?? [];
    expect(imports.filter((line) => line.includes('services/'))).toEqual(["import { errorText } from '../../services/coding';"]);
    expect(code.split('services/')).toHaveLength(2);
    for (const name of ['specsApi', 'codingApi', 'apiRequest', 'apiBlobRequest', 'fetch(']) expect({ name, found: code.includes(name) }).toEqual({ name, found: false });
  });

  it('blocks with gapReasonProblem, closes itself after onSend resolves and shows a throw in role="alert" (source pin: clicks do not run here)', () => {
    const code = source('components/specs/StoryActionDialog.tsx');
    expect(code).toContain('const blocker = gapReasonProblem(reason);');
    expect(code).toContain('const failure = await sendReason(onSend, reason);');
    expect(code).toContain('if (failure === null) onClose();');
    expect(code).toContain('else setError(failure);');
    expect(code).toMatch(/<p role="alert" className=\{`break-words text-sm \$\{toneText\.error\}`\}>\n\s*\{error\}/);
    expect(code).toMatch(/loading=\{busy\}\n\s*disabled=\{!!blocker\}/);
    // B-5: the close button is disabled while sending (busy only changes after a click).
    expect(code).toContain('<Button type="button" variant="outline" disabled={busy} onClick={onClose}>');
  });

  it('takes no colour of its own: no success tone and no raw colour in the dialog or the board', () => {
    const COLOUR =
      /emerald|green-|(?<![\w-])dark:|#[0-9a-fA-F]{3,8}(?![\w-])|\b(?:rgba?|hsla?)\(|\.success\b|(?<![\w-])(?:bg|text|border|ring)-(?:amber|rose|red|orange|yellow|lime|green|emerald|teal)-\d/;
    for (const file of ['components/specs/StoryActionDialog.tsx', 'components/specs/StoryBoard.tsx']) {
      const offenders = source(file)
        .split('\n')
        .map((line, index) => ({ line, at: `${file}:${index + 1}` }))
        .filter(({ line }) => COLOUR.test(line))
        .map(({ at }) => at);
      expect(offenders).toEqual([]);
    }
  });
});
