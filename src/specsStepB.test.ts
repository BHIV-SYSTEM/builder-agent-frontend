// WS15 step B, frontend S-8.1 (architecture A-18; packet P8 with its Amendment B): the step B
// types and calls over a stubbed fetch. A new field of an existing view is kept only when the
// server sent its key, so a step A answer normalizes to exactly today's object (REQ-35, compared
// with toStrictEqual, which also catches a field added as undefined). The new views always carry
// every key and never read a missing value as enabled, applying, recommended, decided or exported.
// The calls use the A-18 paths, methods, bodies and request keys, and the patch download hands
// its file to a saver. No server, no model and no browser here.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// The coding service first: it must load without the spec service (Amendment B-5, no cycle).
import { codingApi, normalizeRunFocus } from './services/coding';
import { ApiError, setApiBaseUrl } from './services/api';
import { DOWNLOAD_TIMEOUT_MS } from './services/artifacts';
import {
  UNREADABLE_ANSWER,
  downloadPatches,
  impact,
  keepAcceptance,
  normalizeConfig,
  normalizeImpact,
  normalizePatchPreview,
  normalizePrefill,
  normalizeState,
  normalizeTaskFocus,
  patchPreview,
  reportIntentGap,
  switchTrack,
  taskFocus,
} from './services/specs';
import { SPEC_POLICY_KEYS } from './types/specs';

const API = 'http://spec-b-api.test/api/v1';
const SHA = 'b'.repeat(64);
const KEY_PATTERN = /^[A-Za-z0-9_.:-]{8,80}$/;
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const textFile = (body: string) => new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
type Init = RequestInit & { headers: Headers };
const fetchStub = (...answers: (() => Response | Promise<Response>)[]) => {
  const queue = [...answers];
  return vi.fn((_url: string, _init?: RequestInit) => {
    const next = queue.length > 1 ? queue.shift()! : queue[0];
    return Promise.resolve().then(next);
  });
};
const sent = (fetcher: ReturnType<typeof fetchStub>, index = 0) => {
  const [url, init] = fetcher.mock.calls[index] as [string, Init];
  return {
    url,
    method: init.method ?? 'GET',
    key: init.headers.get('Idempotency-Key'),
    accept: init.headers.get('Accept'),
    // FastAPI reads a request body as JSON only under a JSON content type.
    contentType: init.headers.get('Content-Type'),
    body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
  };
};
const offline = () => Promise.reject(new TypeError('offline'));

// ---------------------------------------------------------------- fixtures (server-shaped)

const stepAEntry = () => ({
  key: 'S-1.1',
  title: 'Add numbers',
  status: 'accepted',
  run_id: 'run-a1',
  run_status: 'accepted_local_review',
  wave: 1,
  depends_on: [],
  size: 'S',
  risk: 'low',
  packet_tokens: 800,
});
/** Today's normalized step A entry, written out (never built from the code under test). */
const STEP_A_ENTRY = {
  key: 'S-1.1',
  title: 'Add numbers',
  status: 'accepted',
  run_id: 'run-a1',
  run_status: 'accepted_local_review',
  wave: 1,
  depends_on: [],
  size: 'S',
  risk: 'low',
  packet_tokens: 800,
};
const REVERIFY_BASE =
  "Run run-b2xx was built on story S-1.1's run run-a0xx; S-1.1's accepted run is now run-a1xx. Run the story again on the current base.";
const stepBEntry = (overrides: Record<string, unknown> = {}) => ({
  key: 'S-1.2',
  title: 'Subtract numbers',
  status: 'reverify',
  run_id: 'run-b2',
  run_status: 'accepted_local_review',
  wave: 2,
  depends_on: ['S-1.1'],
  size: 'M',
  risk: 'medium',
  packet_tokens: 900,
  satisfied: false,
  reason: { code: 'base_changed_after_acceptance', text: REVERIFY_BASE },
  evidence_origin: 'actual_container_execution',
  review_decision: 'accept',
  stack: [{ story_key: 'S-1.1', epic_key: '', run_id: 'run-a1', status: 'accepted', satisfied: true }],
  dependency_notes: 'facts',
  ...overrides,
});
const stepAState = (stories: unknown[] = [stepAEntry()], extra: Record<string, unknown> = {}) => ({
  schema_version: 'spec-state/1.0',
  as_of: '2026-12-28T09:00:00Z',
  task: { id: 'task-1', title: 'Calculator', plan_approved: true, plan_sha256: SHA },
  spec: {
    id: 'spec-1',
    task_id: 'task-1',
    track: 'light',
    status: 'active',
    revision: 3,
    triage_id: 'tri-1',
    task_plan_sha256: SHA,
    created_by: 'owner-1',
    created_at: '2026-12-28T08:00:00Z',
    updated_at: '2026-12-28T08:30:00Z',
    plan_current: true,
  },
  track: 'light',
  triage: { spec_decision: null, latest: null, conflicts_with_spec: false },
  artifacts: [],
  story_sets: [
    {
      epic_key: '',
      stories_artifact_id: 'ver-s',
      stories_version: 2,
      stories_status: 'approved',
      stale: false,
      readiness: { verdict: 'PASS', findings: [] },
      waves: { by_story: { 'S-1.1': 1, 'S-1.2': 2 }, order: [['S-1.1'], ['S-1.2']], external: [], cycle: [] },
      stories,
      dropped: [],
    },
  ],
  next_actions: ['Start story S-1.2.'],
  counts: { artifacts: 2, approved: 2, stale: 0, awaiting_approval: 0, drafts: 0, stories: 1, stories_by_status: { accepted: 1 } },
  model_call_estimate: { full: 5, light: 2, epics: null, epics_assumed: true, basis: 'One model call per AI draft.' },
  ...extra,
});
/** Today's normalized step A state, written out. */
const STEP_A_VIEW = {
  schema_version: 'spec-state/1.0',
  as_of: '2026-12-28T09:00:00Z',
  task: { id: 'task-1', title: 'Calculator', plan_approved: true, plan_sha256: SHA },
  spec: {
    id: 'spec-1',
    task_id: 'task-1',
    track: 'light',
    status: 'active',
    revision: 3,
    triage_id: 'tri-1',
    task_plan_sha256: SHA,
    created_by: 'owner-1',
    created_at: '2026-12-28T08:00:00Z',
    updated_at: '2026-12-28T08:30:00Z',
    plan_current: true,
  },
  track: 'light',
  triage: { spec_decision: null, latest: null, conflicts_with_spec: false },
  artifacts: [],
  story_sets: [
    {
      epic_key: '',
      stories_artifact_id: 'ver-s',
      stories_version: 2,
      stories_status: 'approved',
      stale: false,
      readiness: { verdict: 'PASS', findings: [] },
      waves: { by_story: { 'S-1.1': 1, 'S-1.2': 2 }, order: [['S-1.1'], ['S-1.2']], external: [], cycle: [] },
      stories: [STEP_A_ENTRY],
      dropped: [],
    },
  ],
  next_actions: ['Start story S-1.2.'],
  counts: { artifacts: 2, approved: 2, stale: 0, awaiting_approval: 0, drafts: 0, stories: 1, stories_by_status: { accepted: 1 } },
  model_call_estimate: { full: 5, light: 2, epics: null, epics_assumed: true, basis: 'One model call per AI draft.' },
};

const STEP_A_CONFIG = {
  enabled: true,
  drafting: { available: true, reason: null, budget_remaining: 7 },
  packet: { soft: 6000, hard: 12000 },
  rules_version: '2026-12-22.1',
};
/** The 25 step B switches as GET /specs/config sends them (the backend defaults), in its order. */
const POLICY = {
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
const DEVIATION = {
  setting: 'SPEC_DONE_GATE',
  value: 'one_verified_run',
  text: 'Operator-only deviation from D-A15: on this server, Done (verified run) does not need every story of the spec accepted.',
};

const PREFILL_A = {
  task_id: 'task-1',
  story_key: 'S-1.2',
  goal: 'Story S-1.2: Subtract numbers\nSubtract two numbers.',
  acceptance_criteria: 'AC-1 The calculator shall subtract.',
  non_goals: 'Nothing outside the story.',
  write_paths: ['calculator.py'],
  packet_sha256: SHA,
  tokens: 900,
  blockers: [],
};
const STACK_TEXT =
  "This run starts from the repository's pinned commit plus Builder's own copy of the accepted changes of S-1.1. Nothing is written to your repository.";

const NOTE = 'It is a recommendation only: nothing changes until a person decides.';
const RUN_OFF = {
  schema: 'spec-focus/1',
  enabled: false,
  rules_version: null,
  run_id: 'run-d1',
  kind: null,
  applies: false,
  reason: { code: 'focus_monitor_off', text: 'The focus monitor is switched off on this server.' },
  recommendation: null,
  suggested_reason: null,
  actions: [],
  signals: [],
  facts: {},
  note: NOTE,
  decision: null,
  spec: null,
};
const SUGGESTED =
  "The focus monitor recommended the Full spec track after run run-d1xx: The plan changes 9 files (more than 8); The plan changes 1 public-interface files; The task plan was shortened to fit the model's context.";
const RUN_DIRECT = {
  schema: 'spec-focus/1',
  enabled: true,
  rules_version: '2026-12-24.1',
  run_id: 'run-d1xxxxxxxx',
  kind: 'direct',
  applies: true,
  reason: null,
  recommendation: {
    action: 'switch_track',
    track: 'full',
    text: "This run looks larger than one agent should handle. Builder's focus monitor recommends the Full spec track.",
  },
  suggested_reason: SUGGESTED,
  actions: ['switch_track'],
  signals: [
    { code: 'many_files', value: 9, threshold: 8, text: 'The plan changes 9 files (more than 8).' },
    { code: 'public_interface', value: 1, threshold: null, text: 'The plan changes a public interface: api/routes.py.' },
    { code: 'task_plan_truncated', value: true, threshold: null, text: "The task plan was shortened to fit the model's context." },
  ],
  facts: { changed_files: 9, modules: 2, task_plan_truncated: true },
  note: NOTE,
  decision: { triage_id: 'tri-9', final_track: 'full', reason: 'Two modules and a public API change.', created_by: 'owner-1', created_at: '2026-12-28T09:10:00Z' },
  spec: { id: 'spec-9', status: 'abandoned' },
};

const TASK_FOCUS = {
  enabled: true,
  rules_version: '2026-12-24.1',
  direct: {
    run_id: 'run-d1xxxxxxxx',
    recommendation: {
      action: 'switch_track',
      track: 'light',
      text: "This run looks larger than one agent should handle. Builder's focus monitor recommends the Light spec track.",
    },
    suggested_reason: 'The focus monitor recommended the Light spec track after run run-d1xx: The plan changes 9 files (more than 8).',
    signals: [{ code: 'many_files', text: 'The plan changes 9 files (more than 8).' }],
    decision: null,
    spec_status: 'abandoned',
  },
  // A full-track story: the server lists recommendations for the task's spec, abandoned too, each with its epic key.
  stories: [{ story_key: 'S-1.2', epic_key: 'E-1', run_id: 'run-b2', actions: ['change_spec'], codes: ['uncited_criteria'] }],
};
const TASK_FOCUS_OFF = { enabled: false, rules_version: null, direct: null, stories: [] };

// The backend's impact NOTE (app/specs/impact.py, as D-B96 words it), written out.
const IMPACT_NOTE =
  'Builder reopened and closed nothing. Runs listed under needs refresh stop at their next step. Accepted stories listed under re-verify (re-verify, or changed since accepted) need a new run of the current story, or, where this server allows it (SPEC_REVERIFY_POLICY=editor_may_keep), a task editor keeps the acceptance with a reason. That setting also lets a task editor keep the acceptance of a story whose newest run of its current content was rejected or revision-requested, naming its run accepted on real evidence (of its current content, else of earlier content). No other acceptance can be kept.';
const IMPACT = {
  schema: 'spec-impact/1',
  artifact_id: 'ver-r3',
  kind: 'requirements',
  epic_key: '',
  version: 3,
  status: 'approved',
  replaces: { id: 'ver-r2', version: 2 },
  ids: { added: [], changed: ['REQ-1'], removed: ['E-2'], sections: ['summary'] },
  stories: {
    intent_changed: [{ story_key: 'S-1.1', epic_key: 'E-1' }],
    needs_refresh: [
      { story_key: 'S-1.1', run_id: 'run-o1', stops_with: 'story_changed' },
      { story_key: 'S-1.2', run_id: 'run-o2', stops_with: 'stack_outdated' },
    ],
    reverify: [
      { story_key: 'S-1.1', run_id: 'run-a1', reason: 'intent_changed_after_acceptance' },
      { story_key: 'S-1.2', run_id: 'run-b2', reason: 'dependency_not_satisfied' },
    ],
    removed_with_epic: [{ story_key: 'S-2.1', epic_key: 'E-2' }],
    stale: ['stories@E-1'],
  },
  note: IMPACT_NOTE,
  computed_at: '2026-12-28T09:20:00Z',
};

const COMMIT = 'c'.repeat(40);
const PREVIEW = {
  schema: 'spec-patch-series/1',
  enabled: true,
  default_format: 'mbox',
  repository_id: 'arithmetic',
  commit: COMMIT,
  patches: [
    {
      n: 1,
      story_key: 'S-1.1',
      // A full-track story's patch names its epic.
      epic_key: 'E-1',
      run_id: 'run-a1',
      evidence_origin: 'actual_container_execution',
      files: [{ path: 'calculator.py', action: 'modify' }],
    },
  ],
  already_present: [{ story_key: 'S-1.3', run_id: 'run-c3' }],
  left_out: [
    {
      story_key: 'S-1.2',
      code: 'reverify',
      text: 'Story S-1.2 must be verified again (its approved intent or its stacked base changed), so Builder does not export it.',
    },
    // D-B84: a newer left-out code passes through with the server's text.
    { story_key: 'S-1.4', code: 'set_stale', text: 'The stories are out of date (an approval is pending), so Builder does not export story S-1.4.' },
  ],
  crlf: false,
  bytes: 1234,
  max_bytes: 4194304,
  apply_note: `Builder applied this to no repository. In your own clone at commit ${COMMIT}: git am --keep-cr <file> for the patch series, or git apply <file> for the combined diff. Independent validation is pending.`,
};

const TRIAGE = {
  id: 'tri-9',
  task_id: 'task-sw1',
  input_sha256: SHA,
  rules_version: '2026-12-22.1',
  score: 1,
  margin: 0.5,
  rule_track: 'direct',
  signals: [],
  question: false,
  options: ['direct', 'light', 'full'],
  final_track: 'light',
  decided_by: 'user',
  override_reason: 'Two modules change.',
  created_by: 'owner-1',
  created_at: '2026-12-28T09:30:00Z',
};

beforeEach(() => setApiBaseUrl(API));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setApiBaseUrl('');
});

// ---------------------------------------------------------------- AC-2: tolerant normalizers

describe('S-8.1 AC-2: a step A answer keeps exactly today’s objects', () => {
  it('normalizes a step A state, config and prefill to today’s objects (toStrictEqual)', () => {
    const state = normalizeState(stepAState());
    expect(state).toStrictEqual(STEP_A_VIEW);
    for (const key of ['spine', 'coverage', 'recommendations']) expect(Object.prototype.hasOwnProperty.call(state, key)).toBe(false);
    for (const key of ['satisfied', 'reason', 'evidence_origin', 'review_decision', 'stack', 'dependency_notes'])
      expect(Object.prototype.hasOwnProperty.call(state!.story_sets[0].stories[0], key)).toBe(false);

    expect(normalizeConfig(STEP_A_CONFIG)).toStrictEqual(STEP_A_CONFIG);
    // The object src/specs.test.ts pins for an empty answer, unchanged.
    expect(normalizeConfig({})).toStrictEqual({
      enabled: false,
      drafting: {
        available: false,
        reason: { code: 'not_reported', text: 'This server did not report model drafting as available. Use a template draft.' },
        budget_remaining: null,
      },
      packet: { soft: null, hard: null },
      rules_version: null,
    });
    // A value that is not a policy object or a list is not a field.
    expect(normalizeConfig({ ...STEP_A_CONFIG, policy: null, policy_deviations: null })).toStrictEqual(STEP_A_CONFIG);
    expect(normalizeConfig({ ...STEP_A_CONFIG, policy: ['stacked_base'], policy_deviations: { setting: 'x' } })).toStrictEqual(STEP_A_CONFIG);

    expect(normalizePrefill(PREFILL_A)).toStrictEqual(PREFILL_A);
    expect(normalizePrefill({ ...PREFILL_A, stack: null })).toStrictEqual(PREFILL_A);
    expect(normalizePrefill({ ...PREFILL_A, stack: { text: STACK_TEXT } })).toStrictEqual(PREFILL_A);
  });
});

describe('S-8.1 AC-1 and AC-2: the step B fields are kept as the server sent them', () => {
  it('keeps the six entry fields, a null stack as null, and leaves out a satisfied that is not a boolean', () => {
    const state = normalizeState(stepAState([stepAEntry(), stepBEntry()]));
    expect(state?.story_sets[0].stories).toStrictEqual([
      STEP_A_ENTRY,
      {
        key: 'S-1.2',
        title: 'Subtract numbers',
        status: 'reverify',
        run_id: 'run-b2',
        run_status: 'accepted_local_review',
        wave: 2,
        depends_on: ['S-1.1'],
        size: 'M',
        risk: 'medium',
        packet_tokens: 900,
        satisfied: false,
        reason: { code: 'base_changed_after_acceptance', text: REVERIFY_BASE },
        evidence_origin: 'actual_container_execution',
        review_decision: 'accept',
        stack: [{ story_key: 'S-1.1', epic_key: '', run_id: 'run-a1', status: 'accepted', satisfied: true }],
        dependency_notes: 'facts',
      },
    ]);
    const entry = (overrides: Record<string, unknown>) => normalizeState(stepAState([stepBEntry(overrides)]))!.story_sets[0].stories[0];
    // Stacking off or no dependency: the server sends null, which stays null.
    expect(entry({ stack: null }).stack).toBeNull();
    // An empty planned stack (D-B66) stays an empty list.
    expect(entry({ stack: [] }).stack).toStrictEqual([]);
    // A malformed stack fails closed as [] (the board then blocks every dependency).
    expect(entry({ stack: 'S-1.1' }).stack).toStrictEqual([]);
    expect(entry({ stack: { story_key: 'S-1.1' } }).stack).toStrictEqual([]);
    expect(entry({ stack: [{ story_key: 7 }, { story_key: 'S-1.1', status: 5, satisfied: 'yes', run_id: 3 }] }).stack).toStrictEqual([
      { story_key: 'S-1.1', epic_key: '', run_id: null, status: 'not_started', satisfied: false },
    ]);
    for (const value of ['true', 1, null]) expect(Object.prototype.hasOwnProperty.call(entry({ satisfied: value }), 'satisfied')).toBe(false);
    expect(entry({ satisfied: true }).satisfied).toBe(true);
    // A person's reason text is kept as detail; a reason without a text is null.
    const gap = { code: 'intent_gap_reported', text: 'A person reported an intent gap: what the story asks for needs to change. Change it in a new approved stories version.', detail: 'It asks for floats, the users need integers.' };
    expect(entry({ status: 'intent_gap', reason: gap }).reason).toStrictEqual(gap);
    expect(entry({ reason: { code: 'x', text: 'Shown.', detail: 4 } }).reason).toStrictEqual({ code: 'x', text: 'Shown.' });
    for (const reason of [null, 'text', { code: 'x' }, { code: 'x', text: '  ' }]) expect(entry({ reason }).reason).toBeNull();
    expect(entry({ evidence_origin: 3, review_decision: null })).toMatchObject({ evidence_origin: null, review_decision: null });
    expect(entry({ evidence_origin: 'offline_test_double' }).evidence_origin).toBe('offline_test_double');
    expect(Object.prototype.hasOwnProperty.call(entry({ dependency_notes: 2 }), 'dependency_notes')).toBe(false);
    expect(entry({ dependency_notes: 'status_only_over_cap' }).dependency_notes).toBe('status_only_over_cap');
  });

  it('keeps the spine, the coverage (with and without removed_epics) and the recommendations of the state', () => {
    const spine = {
      questions: [{ id: 'Q-1', source: 'requirements', text: 'Integers only?', blocking: true, answered: false }],
      decisions: [{ id: 'D-1', title: 'Use Python', status: 'accepted' }],
    };
    const coverage = {
      applies: true,
      accepted: 2,
      total: 3,
      text: '2 of 3 stories accepted; epic E-2 was removed from the requirements; its stories no longer count',
      missing_epics: [],
      removed_epics: [{ epic_key: 'E-2', stories: 2 }],
      stale_sets: ['stories@E-1'],
      old_plan_stories: [],
    };
    const recommendations = [{ story_key: 'S-1.2', epic_key: '', run_id: 'run-b2', actions: ['split_story'], codes: ['packet_over_soft'] }];
    const state = normalizeState(stepAState([stepAEntry()], { spine, coverage, recommendations }));
    expect(state).toStrictEqual({ ...STEP_A_VIEW, spine, coverage, recommendations });

    const { removed_epics: _removed, ...older } = coverage;
    const without = normalizeState(stepAState([stepAEntry()], { coverage: older }))!.coverage!;
    expect(without).toStrictEqual(older);
    expect(Object.prototype.hasOwnProperty.call(without, 'removed_epics')).toBe(false);

    // Unknown values become safe defaults: nothing applies, nothing is listed.
    const broken = normalizeState(
      stepAState([stepAEntry()], {
        spine: { questions: [{ id: 'Q-1', text: 'Kept?', blocking: 'yes', answered: 1 }, { id: 3, text: 'No' }], decisions: [{ title: 'No id' }] },
        coverage: { applies: 'yes', accepted: -1, total: '3', text: '', removed_epics: [{ epic_key: 'E-3', stories: 'two' }, 'E-4'] },
        recommendations: [{ story_key: 'S-1.3' }, { story_key: 'S-1.2', run_id: 'run-b2', actions: 'split_story' }],
      }),
    )!;
    expect(broken.spine).toStrictEqual({ questions: [{ id: 'Q-1', source: '', text: 'Kept?', blocking: false, answered: false }], decisions: [] });
    expect(broken.coverage).toStrictEqual({
      applies: false,
      accepted: 0,
      total: 0,
      text: null,
      missing_epics: [],
      removed_epics: [{ epic_key: 'E-3', stories: 0 }],
      stale_sets: [],
      old_plan_stories: [],
    });
    expect(broken.recommendations).toStrictEqual([{ story_key: 'S-1.2', epic_key: '', run_id: 'run-b2', actions: [], codes: [] }]);
    const empty = normalizeState(stepAState([stepAEntry()], { spine: null, coverage: 'x', recommendations: {} }))!;
    expect(empty.spine).toStrictEqual({ questions: [], decisions: [] });
    expect(empty.coverage).toStrictEqual({ applies: false, accepted: 0, total: 0, text: null, missing_epics: [], stale_sets: [], old_plan_stories: [] });
    expect(empty.recommendations).toStrictEqual([]);
  });

  it('keeps the 25 policy keys and the CR-18 deviation, and drops unknown keys and wrong-typed values', () => {
    expect(SPEC_POLICY_KEYS).toEqual(Object.keys(POLICY));
    expect(SPEC_POLICY_KEYS).toHaveLength(25);
    const config = normalizeConfig({ ...STEP_A_CONFIG, policy: POLICY, policy_deviations: [] });
    expect(config).toStrictEqual({ ...STEP_A_CONFIG, policy: POLICY, policy_deviations: [] });
    const odd = normalizeConfig({
      ...STEP_A_CONFIG,
      policy: { ...POLICY, invented_switch: true, stacked_base: { on: true }, patch_max_bytes: null, stack_max_bytes: [128000] },
      policy_deviations: [DEVIATION, { setting: 'SPEC_X', value: 1, text: 'Numbers are not values here.' }, { ...DEVIATION, text: '  ' }, 'SPEC_DONE_GATE'],
    });
    const { stacked_base: _stacked, patch_max_bytes: _patch, stack_max_bytes: _stack, ...kept } = POLICY;
    expect(odd.policy).toStrictEqual(kept);
    expect(Object.keys(odd.policy!)).not.toContain('invented_switch');
    expect(odd.policy_deviations).toStrictEqual([DEVIATION]);
  });

  it('keeps the planned stack of a prefill with the server’s text', () => {
    // A full-track dependency: the server names each entry's own epic (its story set).
    const stack = { runs: [{ story_key: 'S-1.1', epic_key: 'E-1', run_id: 'run-a1', status: 'accepted', satisfied: true }], text: STACK_TEXT };
    expect(normalizePrefill({ ...PREFILL_A, stack })).toStrictEqual({ ...PREFILL_A, stack });
    expect(normalizePrefill({ ...PREFILL_A, stack }).stack?.runs[0].epic_key).toBe('E-1');
    const blockers = [{ code: 'dependency_reverify', text: 'Story S-1.1 must be verified again before stories that depend on it start (its approved intent or its base changed).' }];
    expect(normalizePrefill({ ...PREFILL_A, blockers, stack: { runs: [{ story_key: 'S-1.1' }, 'S-0.1'], text: 5 } })).toStrictEqual({
      ...PREFILL_A,
      blockers,
      stack: { runs: [{ story_key: 'S-1.1', epic_key: '', run_id: null, status: 'not_started', satisfied: false }], text: '' },
    });
  });
});

describe('S-8.1 AC-1: the new views always carry every key and fail closed', () => {
  it('reads the run focus view: the off view, a direct view with its suggestion, and an empty answer', () => {
    expect(normalizeRunFocus(RUN_OFF)).toStrictEqual(RUN_OFF);
    expect(normalizeRunFocus({ ...RUN_OFF, reason: { code: 'spec_tools_off', text: 'Spec tools are switched off on this server.' } }).reason).toStrictEqual({
      code: 'spec_tools_off',
      text: 'Spec tools are switched off on this server.',
    });
    // A direct recommendation: actions ['switch_track'], threshold null for public_interface and
    // task_plan_truncated, the truncation's value true, the suggested reason kept (A-26 CR-13).
    expect(normalizeRunFocus(RUN_DIRECT)).toStrictEqual(RUN_DIRECT);
    const none = normalizeRunFocus({});
    expect(none).toStrictEqual({
      schema: '',
      enabled: false,
      rules_version: null,
      run_id: '',
      kind: null,
      applies: false,
      reason: null,
      recommendation: null,
      suggested_reason: null,
      actions: [],
      signals: [],
      facts: {},
      note: '',
      decision: null,
      spec: null,
    });
    expect(Object.keys(none)).toHaveLength(15);
    const odd = normalizeRunFocus({
      enabled: 'true',
      applies: 1,
      kind: 'other',
      recommendation: { action: 'switch_track' },
      suggested_reason: 5,
      decision: { final_track: 'full' },
      signals: [{ code: 'many_files' }, { code: 'many_lines', text: 'Lines.', value: '900', threshold: '800' }, 'many_files'],
      spec: { status: 'active' },
      actions: ['switch_track', 3],
      facts: [1],
    });
    expect(odd).toMatchObject({ enabled: false, applies: false, kind: null, recommendation: null, suggested_reason: null, decision: null, spec: null, facts: {} });
    expect(odd.signals).toStrictEqual([{ code: 'many_lines', value: null, threshold: null, text: 'Lines.' }]);
    expect(odd.actions).toStrictEqual(['switch_track']);
    expect(normalizeRunFocus({ recommendation: { action: 'switch_track', track: 'medium', text: 'Larger.' } }).recommendation).toStrictEqual({
      action: 'switch_track',
      track: null,
      text: 'Larger.',
    });
  });

  it('reads the task focus view: the off view, a Direct run of an abandoned spec, and no Direct run', () => {
    expect(normalizeTaskFocus(TASK_FOCUS_OFF)).toStrictEqual(TASK_FOCUS_OFF);
    expect(normalizeTaskFocus(TASK_FOCUS)).toStrictEqual(TASK_FOCUS);
    expect(normalizeTaskFocus(TASK_FOCUS).stories[0].epic_key).toBe('E-1');
    // The spec is active: the server sends direct null.
    expect(normalizeTaskFocus({ ...TASK_FOCUS, direct: null }).direct).toBeNull();
    expect(normalizeTaskFocus({})).toStrictEqual(TASK_FOCUS_OFF);
    const odd = normalizeTaskFocus({
      enabled: 1,
      direct: { ...TASK_FOCUS.direct, spec_status: 'active', suggested_reason: null, signals: [{ code: 'x' }], decision: { reason: 'r' } },
      stories: [{ story_key: 'S-1.2' }],
    });
    expect(odd).toStrictEqual({
      enabled: false,
      rules_version: null,
      direct: { ...TASK_FOCUS.direct, spec_status: null, suggested_reason: null, signals: [], decision: null },
      stories: [],
    });
    expect(normalizeTaskFocus({ direct: { recommendation: null } }).direct).toBeNull();
  });

  it('reads the impact view with stops_with, reason and removed_with_epic, and the patch preview', () => {
    expect(normalizeImpact(IMPACT)).toStrictEqual(IMPACT);
    expect(normalizeImpact({})).toStrictEqual({
      schema: '',
      artifact_id: '',
      kind: '',
      epic_key: '',
      version: 0,
      status: '',
      replaces: null,
      ids: { added: [], changed: [], removed: [], sections: [] },
      stories: { intent_changed: [], needs_refresh: [], reverify: [], removed_with_epic: [], stale: [] },
      note: '',
      computed_at: null,
    });
    expect(
      normalizeImpact({ ...IMPACT, replaces: { version: 2 }, stories: { ...IMPACT.stories, needs_refresh: [{ run_id: 'run-o1' }, { story_key: 'S-1.1' }] } }),
    ).toMatchObject({ replaces: null, stories: { needs_refresh: [{ story_key: 'S-1.1', run_id: '', stops_with: '' }] } });

    expect(normalizePatchPreview(PREVIEW)).toStrictEqual(PREVIEW);
    expect(normalizePatchPreview(PREVIEW).patches[0].epic_key).toBe('E-1');
    expect(normalizePatchPreview({})).toStrictEqual({
      schema: '',
      enabled: false,
      default_format: 'mbox',
      repository_id: null,
      commit: null,
      patches: [],
      already_present: [],
      left_out: [],
      crlf: false,
      bytes: 0,
      max_bytes: null,
      apply_note: null,
    });
    expect(normalizePatchPreview({ ...PREVIEW, default_format: 'diff' }).default_format).toBe('diff');
    expect(normalizePatchPreview({ ...PREVIEW, default_format: 'tar', enabled: 1, crlf: 'yes' })).toMatchObject({
      default_format: 'mbox',
      enabled: false,
      crlf: false,
    });
    expect(normalizePatchPreview({ ...PREVIEW, crlf: true }).crlf).toBe(true);
    expect(
      normalizePatchPreview({ ...PREVIEW, patches: [{ n: 1, story_key: 'S-1.1' }, { ...PREVIEW.patches[0], files: [{ action: 'modify' }] }] }).patches,
    ).toStrictEqual([{ ...PREVIEW.patches[0], files: [] }]);
  });
});

// ---------------------------------------------------------------- AC-3: the calls

describe('S-8.1 AC-3: the calls use the A-18 paths, methods, bodies and keys', () => {
  it('reads the task focus, the impact report, the patch preview and the run focus at their routes', async () => {
    const fetcher = fetchStub(
      () => json(TASK_FOCUS),
      () => json(IMPACT),
      () => json(PREVIEW),
      () => json(PREVIEW),
      () => json(RUN_DIRECT),
    );
    vi.stubGlobal('fetch', fetcher);
    expect(await taskFocus('task 1')).toStrictEqual(TASK_FOCUS);
    expect(await impact('spec-1', 'ver-r3')).toStrictEqual(IMPACT);
    expect(await patchPreview('spec-1')).toStrictEqual(PREVIEW);
    expect((await patchPreview('spec-1', 'S-1.2')).patches).toHaveLength(1);
    expect(await codingApi.focus('run-d1')).toStrictEqual(RUN_DIRECT);
    const requests = fetcher.mock.calls.map((_, index) => sent(fetcher, index));
    expect(requests.map(({ method, url }) => `${method} ${url}`)).toEqual([
      `GET ${API}/specs/focus?task_id=task%201`,
      `GET ${API}/specs/spec-1/artifacts/ver-r3/impact`,
      `GET ${API}/specs/spec-1/patch-series`,
      `GET ${API}/specs/spec-1/patch-series?story_key=S-1.2`,
      `GET ${API}/coding/runs/run-d1/focus`,
    ]);
    for (const request of requests) expect(request.key).toBeNull();
  });

  it('passes a patch preview refusal through as the server’s error', async () => {
    const refusal = { detail: 'The accepted stories were built on different repositories (alpha, beta). Export one story at a time.', code: 'patch_repositories_differ' };
    vi.stubGlobal('fetch', fetchStub(() => json(refusal, 409)));
    const error = await patchPreview('spec-1').catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, data: refusal });
  });

  it('switches with the four body keys and an Idempotency-Key, and reads the decision and the new spec', async () => {
    const fetcher = fetchStub(
      () => json({ triage: TRIAGE, spec: stepAState() }, 201),
      () => json({ triage: { ...TRIAGE, final_track: 'direct' }, spec: null }, 201),
      () => json({ triage: null, spec: null }, 201),
    );
    vi.stubGlobal('fetch', fetcher);
    const result = await switchTrack({ taskId: 'task-sw1', runId: 'run-d1', track: 'light', reason: 'Two modules change.' });
    expect(result.triage).toMatchObject({ id: 'tri-9', final_track: 'light', decided_by: 'user', override_reason: 'Two modules change.' });
    expect(result.spec).toStrictEqual(STEP_A_VIEW);
    const kept = await switchTrack({ taskId: 'task-sw2', runId: 'run-d2', track: 'direct', reason: 'One small change only.' });
    expect(kept.triage.final_track).toBe('direct');
    expect(kept.spec).toBeNull();
    await expect(switchTrack({ taskId: 'task-sw3', runId: 'run-d3', track: 'full', reason: 'Needs an architecture.' })).rejects.toThrow(UNREADABLE_ANSWER);
    const request = sent(fetcher, 0);
    expect(`${request.method} ${request.url}`).toBe(`POST ${API}/specs/switch`);
    expect(request.body).toStrictEqual({ task_id: 'task-sw1', run_id: 'run-d1', track: 'light', reason: 'Two modules change.' });
    expect(request.key).toMatch(KEY_PATTERN);
    expect(sent(fetcher, 1).body).toStrictEqual({ task_id: 'task-sw2', run_id: 'run-d2', track: 'direct', reason: 'One small change only.' });
    for (const index of [0, 1, 2]) expect(sent(fetcher, index).contentType).toBe('application/json');
  });

  it('keeps the switch key after a lost answer and a non-final 5xx, and starts a new one after a 2xx and after a 409', async () => {
    const fetcher = fetchStub(
      offline,
      () => json({ detail: 'Internal Server Error' }, 500),
      () => json({ triage: TRIAGE, spec: null }, 200),
      () => json({ detail: "A decision for this run's recommendation is already recorded.", code: 'focus_decided' }, 409),
      () => json({ triage: TRIAGE, spec: null }, 201),
    );
    vi.stubGlobal('fetch', fetcher);
    const request = { taskId: 'task-keys-b', runId: 'run-k1', track: 'full' as const, reason: 'Needs an architecture.' };
    await expect(switchTrack(request)).rejects.toMatchObject({ status: 0 });
    await expect(switchTrack(request)).rejects.toMatchObject({ status: 500 });
    await switchTrack(request);
    await expect(switchTrack(request)).rejects.toMatchObject({ status: 409 });
    await switchTrack(request);
    const keys = fetcher.mock.calls.map((_, index) => sent(fetcher, index).key);
    for (const key of keys) expect(key).toMatch(KEY_PATTERN);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).toBe(keys[0]);
    // After the 2xx (a replay) the key is done; after the 409 too.
    expect(keys[3]).not.toBe(keys[2]);
    expect(keys[4]).not.toBe(keys[3]);
  });

  it('keys a switch by the API, the task, the run and the track (A-18), not by the reason', async () => {
    const fetcher = vi.fn(offline);
    vi.stubGlobal('fetch', fetcher);
    const base = { taskId: 'task-keys-c', runId: 'run-k2', track: 'light' as const, reason: 'Two modules change.' };
    await switchTrack(base).catch(() => null);
    await switchTrack({ ...base, reason: 'An edited reason for the same switch.' }).catch(() => null);
    await switchTrack({ ...base, track: 'full' }).catch(() => null);
    await switchTrack({ ...base, runId: 'run-k3' }).catch(() => null);
    await switchTrack({ ...base, taskId: 'task-keys-d' }).catch(() => null);
    const keys = fetcher.mock.calls.map((_, index) => sent(fetcher as never, index).key);
    expect(keys[1]).toBe(keys[0]);
    expect(new Set([keys[0], keys[2], keys[3], keys[4]]).size).toBe(4);
  });

  it('reports an intent gap and keeps an acceptance with expected_revision and no Idempotency-Key', async () => {
    const fetcher = fetchStub(
      () => json(stepAState()),
      () => json(stepAState()),
      () => json(stepAState()),
      () => json({ detail: 'This server does not let a person keep an acceptance without a new run (SPEC_REVERIFY_POLICY is not editor_may_keep).', code: 'keep_not_allowed' }, 409),
      () => json({ ok: true }),
    );
    vi.stubGlobal('fetch', fetcher);
    expect(await reportIntentGap({ id: 'spec-1', revision: 4 }, 'S-1.2', { reason: 'It asks for floats.' })).toStrictEqual(STEP_A_VIEW);
    await reportIntentGap({ id: 'spec-1', revision: 5 }, 'S-1.2', { reason: 'It asks for floats.', runId: 'run-b2' });
    expect(await keepAcceptance({ id: 'spec-1', revision: 6 }, 'S-1.1', 'Its change is already in the pinned commit.')).toStrictEqual(STEP_A_VIEW);
    await expect(keepAcceptance({ id: 'spec-1', revision: 7 }, 'S-1.1', 'Its change is already in the pinned commit.')).rejects.toMatchObject({
      status: 409,
      data: { code: 'keep_not_allowed' },
    });
    await expect(keepAcceptance({ id: 'spec-1', revision: 7 }, 'S-1.1', 'Its change is already in the pinned commit.')).rejects.toThrow(UNREADABLE_ANSWER);
    const requests = fetcher.mock.calls.map((_, index) => sent(fetcher, index));
    expect(requests.slice(0, 3).map(({ method, url }) => `${method} ${url}`)).toEqual([
      `POST ${API}/specs/spec-1/stories/S-1.2/intent-gap`,
      `POST ${API}/specs/spec-1/stories/S-1.2/intent-gap`,
      `POST ${API}/specs/spec-1/stories/S-1.1/keep-acceptance`,
    ]);
    expect(requests[0].body).toStrictEqual({ expected_revision: 4, reason: 'It asks for floats.' });
    expect(requests[1].body).toStrictEqual({ expected_revision: 5, reason: 'It asks for floats.', run_id: 'run-b2' });
    expect(requests[2].body).toStrictEqual({ expected_revision: 6, reason: 'Its change is already in the pinned commit.' });
    for (const request of requests) {
      expect(request.key).toBeNull();
      expect(request.contentType).toBe('application/json');
    }
  });

  it('reads the intent-gap answer through the state reader (B-4): an unreadable answer is refused, a raw state comes back read', async () => {
    // The reader changes this raw state: it drops the unknown key and the satisfied that is not a
    // boolean. So the answer must be the reader's object, never the raw answer as sent.
    const raw = stepAState([{ ...stepAEntry(), satisfied: 'true' }], { invented_key: 'not a field' });
    const fetcher = fetchStub(
      () => json(raw),
      () => json({ ok: true }),
    );
    vi.stubGlobal('fetch', fetcher);
    expect(await reportIntentGap({ id: 'spec-1', revision: 8 }, 'S-1.2', { reason: 'It asks for floats.' })).toStrictEqual(STEP_A_VIEW);
    await expect(reportIntentGap({ id: 'spec-1', revision: 9 }, 'S-1.2', { reason: 'It asks for floats.' })).rejects.toThrow(UNREADABLE_ANSWER);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('downloads the patch series through the blob request and hands it to the saver under the server’s name', async () => {
    const mbox = 'From 0000000000000000000000000000000000000000 Mon Sep 17 00:00:00 2001\nSubject: [PATCH 1/1] Story S-1.1: Add numbers\n';
    const diff = 'Builder story export (combined diff) for spec 0123456789abcdef, task task-1.\n';
    const fetcher = fetchStub(
      () => textFile(mbox),
      () => textFile(diff),
      () => json({ detail: 'No accepted story can be exported now. The preview lists why.', code: 'nothing_to_export' }, 409),
    );
    vi.stubGlobal('fetch', fetcher);
    const save = vi.fn((_blob: Blob, _filename: string) => undefined);
    expect(await downloadPatches('0123456789abcdef', { format: 'mbox' }, save)).toBe('spec-01234567-stories.mbox');
    expect(await downloadPatches('0123456789abcdef', { format: 'diff', storyKey: 'S-1.2' }, save)).toBe('spec-01234567-S-1.2.diff');
    await expect(downloadPatches('0123456789abcdef', { format: 'mbox' }, save)).rejects.toMatchObject({ status: 409, data: { code: 'nothing_to_export' } });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls.map(([, name]) => name)).toEqual(['spec-01234567-stories.mbox', 'spec-01234567-S-1.2.diff']);
    expect(await save.mock.calls[0][0].text()).toBe(mbox);
    expect(await save.mock.calls[1][0].text()).toBe(diff);
    const requests = fetcher.mock.calls.map((_, index) => sent(fetcher, index));
    for (const request of requests) {
      expect(`${request.method} ${request.url}`).toBe(`POST ${API}/specs/0123456789abcdef/patch-series`);
      expect(request.key).toBeNull();
      expect(request.accept).toBe('*/*');
      // The answer is a file, but PatchRequest is still read from a JSON body.
      expect(request.contentType).toBe('application/json');
    }
    // Both keys always: PatchRequest accepts a null story key.
    expect(requests[0].body).toStrictEqual({ format: 'mbox', story_key: null });
    expect(requests[1].body).toStrictEqual({ format: 'diff', story_key: 'S-1.2' });
  });

  it('reports an intent gap from a run with the reason only, and no Idempotency-Key', async () => {
    const answer = { story_key: 'S-1.2', epic_key: '', status: 'intent_gap', reported_at: '2026-12-28T09:40:00Z' };
    const fetcher = fetchStub(() => json(answer));
    vi.stubGlobal('fetch', fetcher);
    expect(await codingApi.reportIntentGap('run-b2', 'The story asks for floats.')).toStrictEqual(answer);
    const request = sent(fetcher);
    expect(`${request.method} ${request.url}`).toBe(`POST ${API}/coding/runs/run-b2/intent-gap`);
    // IntentGapReport is strict with extra="forbid": exactly { reason }.
    expect(request.body).toStrictEqual({ reason: 'The story asks for floats.' });
    expect(request.key).toBeNull();
    expect(request.contentType).toBe('application/json');
  });

  /** The request is still open after the 15 s default and ends at the 120 s download deadline. */
  async function expectDownloadDeadline(call: () => Promise<unknown>) {
    expect(DOWNLOAD_TIMEOUT_MS).toBe(120000);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let signal: AbortSignal | undefined;
    const fetcher = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          signal = init.signal ?? undefined;
          signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    vi.stubGlobal('fetch', fetcher);
    const outcome = call().catch((error) => error);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());
    vi.advanceTimersByTime(15001);
    expect(signal?.aborted).toBe(false);
    vi.advanceTimersByTime(DOWNLOAD_TIMEOUT_MS - 15001);
    expect(signal?.aborted).toBe(true);
    expect(await outcome).toMatchObject({ status: 0 });
  }

  it('gives the patch preview the 120 s download deadline instead of the 15 s default', async () => {
    await expectDownloadDeadline(() => patchPreview('spec-slow'));
  });

  it('gives the patch download the 120 s download deadline instead of the 15 s default', async () => {
    await expectDownloadDeadline(() => downloadPatches('spec-slow', { format: 'mbox' }, () => undefined));
  });

  /**
   * The caller's signal (B-4) reaches the request: aborting it while the answer is pending ends the
   * call as cancelled at once. Without it the request would stay open until the 15 s default.
   */
  async function expectCallerAbort(call: (signal: AbortSignal) => Promise<unknown>) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let requestSignal: AbortSignal | undefined;
    const fetcher = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          requestSignal = init.signal ?? undefined;
          requestSignal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    vi.stubGlobal('fetch', fetcher);
    const caller = new AbortController();
    const outcome = call(caller.signal).catch((error) => error);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    expect(requestSignal?.aborted).toBe(false);
    caller.abort();
    expect(requestSignal?.aborted).toBe(true);
    const error = await outcome;
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
    expect((error as ApiError).message).toMatch(/^Request cancelled\./);
  }

  it('ends a pending task focus read when the caller aborts its signal', async () => {
    await expectCallerAbort((signal) => taskFocus('task-abort', signal));
  });

  it('ends a pending run focus read when the caller aborts its signal', async () => {
    await expectCallerAbort((signal) => codingApi.focus('run-abort', signal));
  });
});
