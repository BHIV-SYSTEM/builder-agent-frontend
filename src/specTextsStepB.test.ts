// WS15 step B, frontend S-8.2 (architecture A-18, A-19 and A-20; packet P8 with its Amendment B):
// the new story statuses' labels and tones (only `accepted` is ever the success tone, REQ-28), the
// story board's Start blockers that follow the server's `satisfied` and planned stack (A-26 CR-12,
// D-B57, D-B82) while today's calls keep today's results, and the exact texts of every step B
// helper. Pure functions and a source scan; no server, no model and no browser here.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { STORY_STATUS_LABELS, storyStatus } from './components/specs/labels';
import {
  STORY_INTENT_GAP_TEXT,
  dependencyBlocker,
  dependencyIntentGapText,
  dependencyNotAcceptedText,
  dependencyReverifyText,
  startBlockers,
  storySatisfied,
  storyStatuses,
} from './components/specs/board';
import { REASON_CONTROL_TEXT } from './components/specs/editing';
import * as stepB from './components/specs/stepB';
import {
  GAP_REASON_TEXT,
  KEEP_DIRECT_OWN_REASON,
  coverageText,
  downloadSavedText,
  focusDecisionText,
  gapReasonProblem,
  joinKeys,
  patchListText,
  policyRows,
  stackPlanText,
  stackRunText,
  stackedSourceSuffix,
} from './components/specs/stepB';
import { STORY_STATUSES, type PlannedStackEntry, type StoryEntry, type StorySetView } from './types/specs';
import type { StackRecord } from './types/coding';

const NEW_STATUSES = {
  needs_refresh: 'Needs a new run — its intent changed',
  reverify: 'Re-verify — run it again',
  intent_gap: 'Intent gap reported — change the story',
  accepted_kept: 'Kept by a person — not re-verified',
  accepted_on_double: 'Accepted on the test double — not real execution',
};
/**
 * A-18's 14 button labels and D-B104's run link label (each searched in src and tests before it was
 * added: used nowhere yet).
 */
const LABELS = {
  REVIEW_RECOMMENDATION: 'Review the recommendation',
  SWITCH_CONFIRM: 'Switch to this track',
  KEEP_DIRECT: 'Keep Direct for this run',
  SWITCH_CLOSE: 'Not now',
  IMPACT_OPEN: 'What this approval changed',
  IMPACT_CLOSE: 'Close the impact report',
  REPORT_GAP: 'Report an intent gap',
  KEEP_ACCEPTANCE: 'Keep the acceptance',
  GAP_CONFIRM: 'Record the intent gap',
  KEEP_CONFIRM: 'Keep it accepted',
  ACTION_CLOSE: 'Leave the story as it is',
  PATCH_PREVIEW: 'Preview the patch series',
  PATCH_DOWNLOAD: 'Download accepted stories',
  OPEN_SPEC_TAB: "Open this task's Spec tab",
  KEPT_RUN_LINK: 'Open the run whose acceptance was kept',
};

describe('S-8.2 AC-1: the step B story statuses are labelled and never green', () => {
  it('gives each new status its A-18 label and the warning tone; only accepted is success', () => {
    for (const [status, label] of Object.entries(NEW_STATUSES)) {
      expect(storyStatus(status)).toEqual({ label, tone: 'warning' });
      expect(STORY_STATUS_LABELS[status as keyof typeof STORY_STATUS_LABELS]).toBe(label);
      expect(STORY_STATUSES).toContain(status);
    }
    // The five follow the step A statuses, in A-18's order.
    expect(STORY_STATUSES.slice(-5)).toEqual(Object.keys(NEW_STATUSES));
    for (const status of STORY_STATUSES) expect(storyStatus(status).tone === 'success').toBe(status === 'accepted');
    expect(storyStatus('accepted')).toEqual({ label: 'Accepted', tone: 'success' });
    expect(storyStatus('accepted_somewhere_else')).toEqual({ label: 'Accepted somewhere else', tone: 'neutral' });
    // The step A labels stay as they were.
    expect(storyStatus('changed_since_accepted')).toEqual({ label: 'Changed since accepted — run it again', tone: 'warning' });
    expect(storyStatus('dropped')).toEqual({ label: 'Dropped', tone: 'neutral' });
  });
});

// ---------------------------------------------------------------- AC-2: the Start blockers

const entry = (key: string, overrides: Partial<StoryEntry> = {}): StoryEntry => ({
  key,
  title: `Story ${key}`,
  status: 'ready',
  run_id: null,
  run_status: null,
  wave: null,
  depends_on: [],
  size: 'M',
  risk: 'medium',
  packet_tokens: 900,
  ...overrides,
});
const SET: Pick<StorySetView, 'stories_status' | 'stale' | 'readiness'> = {
  stories_status: 'approved',
  stale: false,
  readiness: { verdict: 'PASS', findings: [] },
};
const BASE = { set: SET, spec: { status: 'active' }, hardCap: 1000, canEdit: true, archived: false };
const planned = (key: string, status: string, satisfied: boolean): PlannedStackEntry => ({
  story_key: key,
  epic_key: '',
  run_id: satisfied ? `run-${key}` : null,
  status,
  satisfied,
});
const notAccepted = (key: string) => ({ code: 'dependency_not_accepted', text: dependencyNotAcceptedText(key) });

describe('S-8.2 AC-2: startBlockers stays call-compatible and follows the server (A-26 CR-12)', () => {
  it('gives today’s results to today’s calls (no satisfied, no stack, step A statuses or none)', () => {
    const statuses = { 'S-1.1': 'ready' };
    expect(startBlockers({ ...BASE, story: entry('S-1.1'), statuses })).toEqual([]);
    expect(startBlockers({ ...BASE, story: entry('S-1.2', { depends_on: ['S-1.1'] }), statuses })).toEqual([
      { code: 'dependency_not_accepted', text: 'Story S-1.1 has no accepted run of its current content with real evidence on this repository yet.' },
    ]);
    // A story given without a status or a stack (the Pick today's type asked for) compiles and works.
    expect(startBlockers({ ...BASE, story: { packet_tokens: 900, depends_on: ['S-1.1'] }, statuses: { 'S-1.1': 'accepted' } })).toEqual([]);
    for (const [status, blocked] of [['changed_since_accepted', true], ['accepted', false], ['accepted_on_double', true], ['reverify', true]] as const) {
      const codes = startBlockers({ ...BASE, story: { packet_tokens: 900, depends_on: ['S-1.1'] }, statuses: { 'S-1.1': status } }).map((item) => item.code);
      expect(codes).toEqual(blocked ? ['dependency_not_accepted'] : []);
    }
    expect(
      startBlockers({
        ...BASE,
        set: { ...SET, readiness: { verdict: 'FAIL', findings: [] }, stale: true },
        spec: { status: 'abandoned' },
        story: entry('S-1.1', { packet_tokens: 1500, depends_on: ['S-1.0'] }),
        statuses,
        canEdit: false,
        archived: true,
      }).map((item) => item.code),
    ).toEqual(['not_task_editor', 'task_archived', 'spec_abandoned', 'readiness_fail', 'spec_stale', 'packet_over_hard_cap', 'dependency_not_accepted']);
  });

  it('puts the story’s own intent gap after the packet cap and before the dependency blockers', () => {
    const blockers = startBlockers({
      ...BASE,
      story: entry('S-1.2', { status: 'intent_gap', packet_tokens: 1500, depends_on: ['S-1.1'] }),
      statuses: { 'S-1.1': 'ready' },
    });
    expect(blockers.map((item) => item.code)).toEqual(['packet_over_hard_cap', 'story_intent_gap', 'dependency_not_accepted']);
    expect(blockers[1]).toEqual({
      code: 'story_intent_gap',
      text: 'A person reported an intent gap on this story. Change it in a new approved stories version before starting a run.',
    });
    expect(STORY_INTENT_GAP_TEXT).toBe(blockers[1].text);
    // With a planned stack too, and with nothing else in the way.
    expect(startBlockers({ ...BASE, story: entry('S-1.2', { status: 'intent_gap', stack: [] }), statuses: {} })).toEqual([
      { code: 'story_intent_gap', text: STORY_INTENT_GAP_TEXT },
    ]);
  });

  it('takes a planned stack’s unsatisfied entries, in its order, with the server’s text for each status', () => {
    const story = entry('S-1.4', {
      depends_on: ['S-1.3'],
      stack: [planned('S-1.1', 'reverify', false), planned('S-1.2', 'intent_gap', false), planned('S-1.3', 'accepted', true)],
    });
    expect(startBlockers({ ...BASE, story, statuses: { 'S-1.3': 'accepted' }, satisfied: { 'S-1.3': true } })).toEqual([
      {
        code: 'dependency_reverify',
        text: 'Story S-1.1 must be verified again before stories that depend on it start (its approved intent or its base changed).',
      },
      { code: 'dependency_intent_gap', text: 'Story S-1.2 has a reported intent gap. Change it in a new approved stories version first.' },
    ]);
    // An unsatisfied entry two levels down blocks, though the direct dependency is satisfied.
    const deep = entry('S-1.3', { depends_on: ['S-1.2'], stack: [planned('S-1.1', 'not_started', false), planned('S-1.2', 'accepted', true)] });
    expect(startBlockers({ ...BASE, story: deep, statuses: { 'S-1.2': 'accepted' }, satisfied: { 'S-1.1': true, 'S-1.2': true } })).toEqual([
      notAccepted('S-1.1'),
    ]);
    // The planned stack wins over the map: an accepted-on-the-double entry the server calls satisfied does not block.
    const double = entry('S-1.2', { depends_on: ['S-1.1'], stack: [planned('S-1.1', 'accepted_on_double', true)] });
    expect(startBlockers({ ...BASE, story: double, statuses: { 'S-1.1': 'accepted_on_double' }, satisfied: { 'S-1.1': false } })).toEqual([]);
  });

  it('blocks every depends_on key the planned stack does not hold (D-B57), and every key of an empty stack (D-B66)', () => {
    const story = entry('S-1.3', { depends_on: ['S-1.2', 'S-2.1'], stack: [planned('S-1.2', 'accepted', true)] });
    expect(startBlockers({ ...BASE, story, statuses: { 'S-2.1': 'accepted' }, satisfied: { 'S-2.1': true } })).toEqual([notAccepted('S-2.1')]);
    const empty = entry('S-1.3', { depends_on: ['S-1.1', 'S-1.2'], stack: [] });
    expect(startBlockers({ ...BASE, story: empty, statuses: { 'S-1.1': 'accepted', 'S-1.2': 'accepted' }, satisfied: { 'S-1.1': true, 'S-1.2': true } })).toEqual([
      notAccepted('S-1.1'),
      notAccepted('S-1.2'),
    ]);
  });

  it('without a planned stack, follows satisfied when the map has the key, else the accepted status, always with D-A16’s text (D-B82)', () => {
    const story = entry('S-1.2', { depends_on: ['S-1.1'] });
    expect(startBlockers({ ...BASE, story, statuses: { 'S-1.1': 'accepted_on_double' }, satisfied: { 'S-1.1': true } })).toEqual([]);
    expect(startBlockers({ ...BASE, story, statuses: { 'S-1.1': 'accepted' }, satisfied: { 'S-1.1': false } })).toEqual([notAccepted('S-1.1')]);
    // A re-verify or intent-gap dependency gets D-A16's text, as the server's prefill with stacking off.
    for (const status of ['reverify', 'intent_gap'])
      expect(startBlockers({ ...BASE, story, statuses: { 'S-1.1': status }, satisfied: { 'S-1.1': false } })).toEqual([notAccepted('S-1.1')]);
    // A map without the key falls back to the status.
    expect(startBlockers({ ...BASE, story, statuses: { 'S-1.1': 'accepted' }, satisfied: {} })).toEqual([]);
    expect(startBlockers({ ...BASE, story, statuses: { 'S-1.1': 'accepted_kept' }, satisfied: { 'S-9.9': true } })).toEqual([notAccepted('S-1.1')]);
    // Stacking off: the server sends null, which is no planned stack.
    expect(startBlockers({ ...BASE, story: entry('S-1.2', { depends_on: ['S-1.1'], stack: null }), statuses: {}, satisfied: { 'S-1.1': true } })).toEqual([]);
  });

  it('gives the server’s dependency blocker for each status, and the satisfied map from the state', () => {
    expect(dependencyBlocker('S-1.1', 'intent_gap')).toEqual({ code: 'dependency_intent_gap', text: dependencyIntentGapText('S-1.1') });
    expect(dependencyBlocker('S-1.1', 'reverify')).toEqual({ code: 'dependency_reverify', text: dependencyReverifyText('S-1.1') });
    for (const status of ['not_started', 'needs_work', 'accepted_kept', 'accepted'])
      expect(dependencyBlocker('S-1.1', status)).toEqual(notAccepted('S-1.1'));
    expect(dependencyIntentGapText('S-2.1')).toBe('Story S-2.1 has a reported intent gap. Change it in a new approved stories version first.');
    expect(dependencyReverifyText('S-2.1')).toBe(
      'Story S-2.1 must be verified again before stories that depend on it start (its approved intent or its base changed).',
    );

    const sets = [
      {
        stories: [
          entry('S-1.1', { status: 'accepted' }),
          entry('S-1.2', { status: 'accepted_on_double', satisfied: true }),
          entry('S-1.3', { status: 'accepted', satisfied: false }),
          entry('S-1.4', { status: 'reverify' }),
        ],
      },
      { stories: [entry('S-1.1', { status: 'needs_work', satisfied: false })] },
    ];
    // The server's value when sent, else accepted; a later repeat wins (as storyStatuses).
    expect(storySatisfied(sets)).toEqual({ 'S-1.1': false, 'S-1.2': true, 'S-1.3': false, 'S-1.4': false });
    expect(storyStatuses(sets)['S-1.1']).toBe('needs_work');
    expect(storySatisfied([])).toEqual({});
  });
});

// ---------------------------------------------------------------- AC-3: the step B texts

const RECORD: StackRecord = {
  schema: 'spec-stack/1',
  commit: 'c'.repeat(40),
  base_sha256: 'a'.repeat(64),
  runs: [
    {
      story_key: 'S-1.1',
      epic_key: '',
      run_id: '1a2b3c4d5e6f7a8b',
      owner_id: 'owner-1',
      story_sha256: 'd'.repeat(64),
      plan_sha256: 'e'.repeat(64),
      candidate_sha256: 'f'.repeat(64),
      reviewed_evidence_sha256: '0'.repeat(64),
      evidence_origin: 'actual_container_execution',
      files: [{ path: 'calculator.py', action: 'modify', result: 'applied', sha256: '1'.repeat(64) }],
    },
    {
      story_key: 'S-1.2',
      epic_key: '',
      run_id: '9f8e7d6c5b4a3921',
      owner_id: 'owner-2',
      story_sha256: 'd'.repeat(64),
      plan_sha256: 'e'.repeat(64),
      candidate_sha256: 'f'.repeat(64),
      reviewed_evidence_sha256: '0'.repeat(64),
      evidence_origin: 'offline_test_double',
      files: [],
    },
  ],
  bytes: 2048,
};

describe('S-8.2 AC-3: the stepB.ts labels, texts and helpers are exact (A-18)', () => {
  it('exports exactly the A-18 labels and texts, and no client-built switch reason (A-26 CR-13)', () => {
    expect({
      REVIEW_RECOMMENDATION: stepB.REVIEW_RECOMMENDATION,
      SWITCH_CONFIRM: stepB.SWITCH_CONFIRM,
      KEEP_DIRECT: stepB.KEEP_DIRECT,
      SWITCH_CLOSE: stepB.SWITCH_CLOSE,
      IMPACT_OPEN: stepB.IMPACT_OPEN,
      IMPACT_CLOSE: stepB.IMPACT_CLOSE,
      REPORT_GAP: stepB.REPORT_GAP,
      KEEP_ACCEPTANCE: stepB.KEEP_ACCEPTANCE,
      GAP_CONFIRM: stepB.GAP_CONFIRM,
      KEEP_CONFIRM: stepB.KEEP_CONFIRM,
      ACTION_CLOSE: stepB.ACTION_CLOSE,
      PATCH_PREVIEW: stepB.PATCH_PREVIEW,
      PATCH_DOWNLOAD: stepB.PATCH_DOWNLOAD,
      OPEN_SPEC_TAB: stepB.OPEN_SPEC_TAB,
      KEPT_RUN_LINK: stepB.KEPT_RUN_LINK,
    }).toEqual(LABELS);
    expect({
      FOCUS_NOTE: stepB.FOCUS_NOTE,
      LOWER_BOUND_NOTE: stepB.LOWER_BOUND_NOTE,
      ABANDONED_FOCUS_TEXT: stepB.ABANDONED_FOCUS_TEXT,
      SWITCH_TITLE: stepB.SWITCH_TITLE,
      GAP_QUESTION: stepB.GAP_QUESTION,
      KEEP_QUESTION: stepB.KEEP_QUESTION,
      PATCH_FORMAT_MBOX: stepB.PATCH_FORMAT_MBOX,
      PATCH_FORMAT_DIFF: stepB.PATCH_FORMAT_DIFF,
      SWITCHES_SUMMARY: stepB.SWITCHES_SUMMARY,
      KEEP_DIRECT_OWN_REASON: stepB.KEEP_DIRECT_OWN_REASON,
      GAP_REASON_TEXT: stepB.GAP_REASON_TEXT,
    }).toEqual({
      FOCUS_NOTE: 'It is a recommendation only: nothing changes until a person decides.',
      LOWER_BOUND_NOTE: 'The context share is a lower bound: the task block a run sends is not stored.',
      ABANDONED_FOCUS_TEXT: 'This task has an abandoned spec. Reactivate it to plan with stories.',
      SWITCH_TITLE: 'Switch this task to a spec?',
      GAP_QUESTION: 'What does the story ask for that is wrong?',
      KEEP_QUESTION: 'Why does the acceptance still hold without a new run?',
      PATCH_FORMAT_MBOX: 'Patch series for git am (mbox)',
      PATCH_FORMAT_DIFF: 'Combined diff for git apply',
      SWITCHES_SUMMARY: 'Spec switches on this server',
      KEEP_DIRECT_OWN_REASON: 'To keep Direct, replace the suggested text with your own reason.',
      GAP_REASON_TEXT: 'Give a reason of 5 to 600 characters.',
    });
    expect(KEEP_DIRECT_OWN_REASON).toBe('To keep Direct, replace the suggested text with your own reason.');
    expect(Object.keys(stepB).sort()).toEqual(
      [
        ...Object.keys(LABELS),
        'FOCUS_NOTE',
        'LOWER_BOUND_NOTE',
        'ABANDONED_FOCUS_TEXT',
        'SWITCH_TITLE',
        'GAP_QUESTION',
        'KEEP_QUESTION',
        'PATCH_FORMAT_MBOX',
        'PATCH_FORMAT_DIFF',
        'SWITCHES_SUMMARY',
        'KEEP_DIRECT_OWN_REASON',
        'GAP_REASON_TEXT',
        'joinKeys',
        'stackPlanText',
        'stackRunText',
        'stackedSourceSuffix',
        'gapReasonProblem',
        'focusDecisionText',
        'coverageText',
        'patchListText',
        'downloadSavedText',
        'policyRows',
      ].sort(),
    );
    expect(Object.prototype.hasOwnProperty.call(stepB, 'switchReasonText')).toBe(false);
  });

  it('joins keys and words the planned stack, the stacked run and the Source suffix', () => {
    expect(joinKeys([])).toBe('');
    expect(joinKeys(['S-1.1'])).toBe('S-1.1');
    expect(joinKeys(['S-1.1', 'S-1.2'])).toBe('S-1.1 and S-1.2');
    expect(joinKeys(['S-1.1', 'S-1.2', 'S-1.3'])).toBe('S-1.1, S-1.2 and S-1.3');

    expect(stackPlanText([planned('S-1.1', 'accepted', true)])).toBe(
      'Starts from: the pinned commit plus S-1.1 (Builder-local; nothing is written to your repository).',
    );
    expect(stackPlanText([planned('S-1.1', 'accepted', true), planned('S-1.2', 'accepted', true)])).toBe(
      'Starts from: the pinned commit plus S-1.1 and S-1.2 (Builder-local; nothing is written to your repository).',
    );
    for (const none of [null, undefined, []]) expect(stackPlanText(none)).toBeNull();

    // D-B108: S-1.2's run was accepted on the offline test double, so its entry names the double;
    // S-1.1's real evidence keeps A-18's exact text.
    expect(stackRunText(RECORD)).toBe(
      "The pinned commit plus Builder's copy of the accepted changes of S-1.1 (run 1a2b3c4d) and S-1.2 (run 9f8e7d6c, offline test double). Nothing was written to the repository.",
    );
    expect(stackRunText({ ...RECORD, runs: [RECORD.runs[0]] })).toBe(
      "The pinned commit plus Builder's copy of the accepted changes of S-1.1 (run 1a2b3c4d). Nothing was written to the repository.",
    );
    expect(stackRunText({ ...RECORD, runs: [RECORD.runs[1]] })).toBe(
      "The pinned commit plus Builder's copy of the accepted changes of S-1.2 (run 9f8e7d6c, offline test double). Nothing was written to the repository.",
    );
    // An unknown origin is not the double: A-18's text.
    expect(stackRunText({ ...RECORD, runs: [{ ...RECORD.runs[1], evidence_origin: null }] })).toBe(
      "The pinned commit plus Builder's copy of the accepted changes of S-1.2 (run 9f8e7d6c). Nothing was written to the repository.",
    );
    for (const none of [null, undefined, { ...RECORD, runs: [] }]) expect(stackRunText(none)).toBeNull();

    expect(stackedSourceSuffix(RECORD)).toBe(' + S-1.1, S-1.2 (stacked)');
    expect(stackedSourceSuffix({ ...RECORD, runs: [RECORD.runs[1]] })).toBe(' + S-1.2 (stacked)');
    for (const none of [null, undefined, { ...RECORD, runs: [] }]) expect(stackedSourceSuffix(none)).toBe('');
  });

  it('checks an intent-gap or keep reason with the bounds 5 and 600 (A-26 CR-5)', () => {
    expect(GAP_REASON_TEXT).toBe('Give a reason of 5 to 600 characters.');
    expect(gapReasonProblem('x'.repeat(4))).toBe(GAP_REASON_TEXT);
    expect(gapReasonProblem('x'.repeat(5))).toBeNull();
    expect(gapReasonProblem('x'.repeat(600))).toBeNull();
    expect(gapReasonProblem('x'.repeat(601))).toBe(GAP_REASON_TEXT);
    expect(gapReasonProblem('Bell \u0007 here')).toBe(REASON_CONTROL_TEXT);
    expect(gapReasonProblem('Floats \u000b instead')).toBe(REASON_CONTROL_TEXT);
    // Trimmed first; tabs and line breaks are fine; characters are counted, not UTF-16 units.
    expect(gapReasonProblem('   abcd   ')).toBe(GAP_REASON_TEXT);
    expect(gapReasonProblem('Line one\n\tline two\r\n')).toBeNull();
    expect(gapReasonProblem('\u{1F600}'.repeat(600))).toBeNull();
    expect(gapReasonProblem('\u{1F600}'.repeat(601))).toBe(GAP_REASON_TEXT);
    expect(gapReasonProblem('')).toBe(GAP_REASON_TEXT);
  });

  it('words a recorded decision, the done coverage, a patch, a saved download and the server’s switches', () => {
    expect(focusDecisionText('1a2b3c4d5e6f', { final_track: 'light', reason: 'Two modules change.' }, 'Ana Rao')).toBe(
      'Decided for run 1a2b3c4d: Light spec — one short spec and a few focused runs by Ana Rao: Two modules change.',
    );
    expect(focusDecisionText('1a2b3c4d5e6f', { final_track: 'direct', reason: null }, 'Ana Rao')).toBe(
      'Decided for run 1a2b3c4d: Direct — one agent, no spec by Ana Rao',
    );
    expect(focusDecisionText('1a2b3c4d', { final_track: 'full', reason: '   ' }, 'a builder')).toBe(
      'Decided for run 1a2b3c4d: Full spec — requirements, architecture and stories by a builder',
    );

    const coverage = { applies: true, accepted: 2, total: 3, text: '2 of 3 stories accepted', missing_epics: [], stale_sets: [], old_plan_stories: [] };
    expect(coverageText(coverage)).toBe('Done (verified run): 2 of 3 stories accepted.');
    expect(coverageText({ ...coverage, applies: false })).toBeNull();
    expect(coverageText({ ...coverage, text: null })).toBeNull();
    expect(coverageText(null)).toBeNull();
    expect(coverageText(undefined)).toBeNull();

    const patch = { n: 1, story_key: 'S-1.1', run_id: '1a2b3c4d5e6f', files: [{ path: 'calculator.py', action: 'modify' }] };
    expect(patchListText(patch, 2)).toBe('1/2 S-1.1 · run 1a2b3c4d · 1 file');
    expect(patchListText({ ...patch, n: 2, story_key: 'S-1.2', files: [...patch.files, { path: 'tests/test_calculator.py', action: 'create' }] }, 2)).toBe(
      '2/2 S-1.2 · run 1a2b3c4d · 2 files',
    );
    expect(downloadSavedText('spec-01234567-stories.mbox')).toBe('Saved spec-01234567-stories.mbox. Builder applied it to no repository.');

    const rows = policyRows({
      patch_exporters: 'run_viewers',
      stack_max_bytes: 128000,
      stacked_base: true,
      reverify_policy: 'editor_may_keep',
      done_lists_stories: false,
    });
    // A-7's order, whatever order the object has, with the setting names.
    expect(rows).toEqual([
      { setting: 'SPEC_STACKED_BASE', value: 'true' },
      { setting: 'SPEC_STACK_MAX_BYTES', value: '128000' },
      { setting: 'SPEC_REVERIFY_POLICY', value: 'editor_may_keep' },
      { setting: 'SPEC_DONE_LISTS_STORIES', value: 'false' },
      { setting: 'SPEC_PATCH_EXPORTERS', value: 'run_viewers' },
    ]);
    expect(policyRows(null)).toEqual([]);
    expect(policyRows(undefined)).toEqual([]);
    expect(policyRows({})).toEqual([]);
  });
});

// ---------------------------------------------------------------- the source scan

const src = fileURLToPath(new URL('.', import.meta.url));
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}
const relativePath = (path: string) => relative(src, path).split('\\').join('/');
const COLOUR =
  /(?<![\w-])dark:|#[0-9a-fA-F]{3,8}(?![\w-])|\b(?:rgba?|hsla?)\(|(?<![\w-])(?:bg|text|border|ring|from|via|to|fill|stroke|outline|divide)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black|surface|brand)(?![a-z])/;

describe('S-8.2: the source scan', () => {
  it('finds no dark: variant and no raw colour in stepB.ts, labels.ts and board.ts', () => {
    // The pattern catches what it must, and prose colour words are not colours.
    for (const sample of ['text-emerald-300', 'bg-amber-950/40', 'dark:bg-surface-900', '#14532d', 'rgba(0, 0, 0, 0.5)'])
      expect(COLOUR.test(sample)).toBe(true);
    expect(COLOUR.test('never green. Amber means a named person must act')).toBe(false);
    for (const file of ['components/specs/stepB.ts', 'components/specs/labels.ts', 'components/specs/board.ts']) {
      const offenders = readFileSync(join(src, file), 'utf8')
        .split('\n')
        .map((line, index) => ({ line, at: `${file}:${index + 1}` }))
        .filter(({ line }) => COLOUR.test(line))
        .map(({ at, line }) => `${at}: ${line.trim().slice(0, 140)}`);
      expect(offenders).toEqual([]);
    }
  });

  it('reuses no existing button label: each stepB.ts label text is in stepB.ts only (outside the tests)', () => {
    const files = sourceFiles(src).map((path) => ({ path: relativePath(path), text: readFileSync(path, 'utf8') }));
    expect(files.some((file) => file.path === 'components/specs/stepB.ts')).toBe(true);
    for (const label of Object.values(LABELS)) {
      const holders = files.filter((file) => file.text.includes(label)).map((file) => file.path);
      expect({ label, holders }).toEqual({ label, holders: ['components/specs/stepB.ts'] });
    }
  });
});
