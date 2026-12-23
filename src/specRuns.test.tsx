// WS15 step A, frontend S-5.1 (architecture A-16; REQ-19, REQ-20, REQ-31): a story run from the
// coding intake form (/coding?task=<id>&story=<key>), the story packet digest and the uncited
// acceptance criteria on the Plan tab, and the browser commands /triage, /spec and /stories.
// Static renders with seed props and stubbed fetch only: no server, no model and no browser here.
// The real browser walk is tests/spec_workflow.mjs (node tests/browser_smoke.mjs --specs).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { setApiBaseUrl } from './services/api';
import { notificationKindLabel } from './services/notifications';
import {
  IntakeForm,
  loadStoryPrefill,
  NO_SPEC_TEXT,
  STORY_BLOCKERS_ID,
  STORY_PREFILL_FILES_ONLY_NOTE,
  STORY_PREFILL_NOTE,
  STORY_TEXT_WITHHELD_NOTE,
  StoryRunNotice,
} from './components/coding/IntakeForm';
import {
  buildAssignment,
  STORY_BLOCKED_REASON,
  STORY_FAILED_REASON,
  STORY_LOADING_REASON,
  STORY_SCOPE_TEXT,
  storyBlockedReason,
  storyFields,
  storyNote,
  storyOutsideRepository,
  storyScope,
  taskPrefill,
  type IntakeDraft,
  type StoryLoad,
} from './components/coding/intake';
import { CodingPlanPanel, uncitedCriteriaText } from './components/editor/CodingEvidence';
import { PaletteDetail } from './components/commands/CommandPalette';
import { planInput, submitInput } from './components/commands/parse';
import { TaskCommandBarView } from './components/commands/TaskCommandBar';
import {
  handleSpecInput,
  hasSpecTarget,
  isSpecCommand,
  registerSpecTarget,
  runSpecCommand,
  SPEC_COMMAND_NOTE,
  SPEC_COMMAND_REFUSAL,
  SPEC_COMMANDS,
  SPEC_PROMPT_NOTE,
  specCommandRefusal,
  type SpecCommand,
  type SpecInputMessage,
} from './components/specs/specCommands';
import { SPEC_TITLE_ID, SpecPanel } from './components/specs/SpecPanel';
import { chipTone } from './components/coding/ui';
import type { CodingCapabilities, CodingRun } from './types/coding';
import type { CommandInfo } from './types/commands';
import type { StoryPrefill } from './types/specs';
import { emptyPlan, type BuilderTask } from './types/tasks';

const mockUseAuth = vi.fn();
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockUseAuth() }));

const API = 'http://spec-runs.test/api/v1';
beforeEach(() => {
  mockUseAuth.mockReturnValue({ user: { id: 'owner-1', email: 'owner@example.com', role: 'builder' }, logout: vi.fn() });
  setApiBaseUrl(API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setApiBaseUrl('');
});

const decode = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ''));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
/** A source file under src/, read as text (the accessibility guard's pattern), with LF line ends. */
const source = (file: string) => readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), file), 'utf8').replace(/\r\n/g, '\n');

// ---------------------------------------------------------------- fixtures (A-12 prefill, A-13 run details)

const SHA = '0123456789abcdef'.repeat(4);
const PLANNED = ['calculator.py', 'calculator.js', 'calculator.ts'];
const PREFILL: StoryPrefill = {
  task_id: 'task-1',
  story_key: 'S-1.1',
  goal: 'Story S-1.1: Correct the arithmetic addition\nadd() returns the sum of both inputs.',
  acceptance_criteria: 'AC-1 Builder shall return the sum of both inputs from add().',
  non_goals: 'Do not edit, skip or delete the tests.',
  write_paths: PLANNED,
  packet_sha256: SHA,
  tokens: 412,
  blockers: [],
};
const BLOCKERS = [
  { code: 'readiness_fail', text: "The story set's readiness check fails. Resolve its findings first." },
  { code: 'dependency_not_accepted', text: 'Story S-1.0 is not accepted yet.' },
];

const task = (overrides: Partial<BuilderTask> = {}) =>
  ({
    id: 'task-1', title: 'Correct the arithmetic addition', description: 'Addition returns the sum for all inputs.', owner: 'Owner',
    module_ids: [], due_date: null, creator_id: 'owner-1', assignee_id: null, mentor_id: 'reviewer-1', status: 'in_progress',
    archived: false, revision: 4,
    plan: { ...emptyPlan(), execution_plan: 'Correct add() in the three source files.', what_not_to_do: 'Do not touch the plan section.' },
    review_status: 'approved', active_generation_id: null, created_at: '', updated_at: '', project_id: 'project-9', external_ref: null,
    ...overrides,
  }) as BuilderTask & { project_id: string | null; external_ref: string | null };

const linkedTask = (includeTaskText = true) => {
  const linked = taskPrefill(task(), 'owner-1', { includeTaskText });
  if (!linked.ok) throw new Error('expected a linked prefill');
  return linked;
};

const capabilities = {
  contract_version: 'coding-runtime/0.1-proposed', mode: 'manual_test', enabled: true, real_world_execution: false,
  repositories: [{
    id: 'arithmetic', name: 'Arithmetic', commit: 'f'.repeat(40), read_paths: [], write_paths: [...PLANNED, 'README.md'],
    reviewer_ids: ['reviewer-1'], can_create: true, allow_external_context: true, commands: [],
  }],
  models: [{ id: 'gemini', provider: 'gemini', model: 'fixture', version: '1', configured: true }],
  toolchains: [], integration_status: [], blockers: [],
} as unknown as CodingCapabilities;

const intake = (story: StoryLoad, includeTaskText = true) =>
  renderToStaticMarkup(
    <StaticRouter location="/coding?task=task-1&story=S-1.1">
      <IntakeForm capabilities={capabilities} userId="owner-1" busy={false} onSubmit={() => undefined}
        initial={{ linked: linkedTask(includeTaskText), story, repositoryId: 'arithmetic' }} />
    </StaticRouter>,
  );
/** The text of the textarea a label wraps (the browser suite finds fields by each label's first text node). */
const areaValue = (html: string, label: string) => {
  const match = new RegExp(`<label[^>]*>${label}<textarea[^>]*>([^<]*)</textarea>`).exec(html);
  if (!match) throw new Error(`Missing field ${label}`);
  return decode(match[1]);
};
const checkbox = (html: string, path: string) => {
  const match = new RegExp(`<input type="checkbox"([^>]*)/><span[^>]*>${path.replace(/\./g, '\\.')}</span>`).exec(html);
  if (!match) throw new Error(`Missing checkbox ${path}`);
  return match[1].includes('checked=""');
};
const submitTag = (html: string) => {
  const match = /<button[^>]*type="submit"[^>]*>/.exec(html);
  if (!match) throw new Error('Missing the submit button');
  return match[0];
};

const DRAFT: IntakeDraft = {
  taskRef: 'task:task-1@r4', repositoryId: 'arithmetic', modelId: 'gemini', reviewerId: 'reviewer-1',
  goal: PREFILL.goal, criteria: PREFILL.acceptance_criteria, nonGoals: PREFILL.non_goals, scope: PLANNED,
  deadline: '2026-12-23T18:00',
};
const LINK = { taskId: 'task-1', projectId: 'project-9' };

// ---------------------------------------------------------------- AC-1: the intake form fills from the prefill

describe('S-5.1 AC-1: a story run fills the intake form from the server prefill and sends story_key', () => {
  it('fills the assignment, criteria, non-goals and the planned files, with the story note', () => {
    const html = intake({ status: 'ready', value: PREFILL });
    expect(areaValue(html, 'Assignment')).toBe(PREFILL.goal);
    expect(areaValue(html, 'Acceptance criteria')).toBe(PREFILL.acceptance_criteria);
    expect(areaValue(html, 'Out of scope')).toBe(PREFILL.non_goals);
    // The write paths are the story's planned files that the repository permits; nothing else.
    for (const path of PLANNED) expect(checkbox(html, path)).toBe(true);
    expect(checkbox(html, 'README.md')).toBe(false);
    const plain = text(html);
    expect(plain).toContain('Story S-1.1 · packet 0123456789ab · about 412 tokens');
    expect(plain).toContain(STORY_PREFILL_NOTE);
    expect(plain).toContain('Story S-1.1 of the task’s approved spec prefilled the assignment; edit it as needed.');
    expect(plain).not.toContain('The approved plan prefilled the assignment');
    expect(html).toContain('href="/tasks/task-1?tab=spec"');
    // Ready with no blockers: Create is not disabled by the story.
    expect(submitTag(html)).not.toContain('disabled=""');
    expect(plain).not.toContain(STORY_BLOCKED_REASON);
  });

  it('writes the note the A-16 way and reads a missing size or digest as not reported', () => {
    expect(storyNote(PREFILL)).toBe('Story S-1.1 · packet 0123456789ab · about 412 tokens');
    expect(storyNote({ ...PREFILL, tokens: null, packet_sha256: '' })).toBe('Story S-1.1 · packet not reported · about an unreported number of tokens');
  });

  it('sends story_key only for a story run linked to its task, and other bodies stay as before', () => {
    expect(buildAssignment(DRAFT, LINK, null, 'S-1.1')).toMatchObject({ task_id: 'task-1', project_id: 'project-9', story_key: 'S-1.1', write_paths: PLANNED });
    // Without a story, or without the task link (a story run needs task_id), no story_key key at all.
    expect('story_key' in buildAssignment(DRAFT, LINK)).toBe(false);
    expect('story_key' in buildAssignment(DRAFT, LINK, null, null)).toBe(false);
    expect('story_key' in buildAssignment(DRAFT, null, null, 'S-1.1')).toBe(false);
    expect(JSON.stringify(buildAssignment(DRAFT, LINK))).toBe(JSON.stringify(buildAssignment(DRAFT, LINK, undefined, undefined)));
  });

  it('clips the story fields to the assignment limits and keeps them out while task text is withheld (decision 9a)', () => {
    expect(storyFields(PREFILL, true)).toEqual({ goal: PREFILL.goal, criteria: PREFILL.acceptance_criteria, nonGoals: PREFILL.non_goals });
    const long = storyFields({ ...PREFILL, goal: 'x'.repeat(7000), non_goals: '  ' }, true);
    expect(long?.goal.length).toBe(6000);
    expect(long?.nonGoals).toBeNull();
    expect(storyFields(PREFILL, false)).toBeNull();
    // In the form: the task title only, a note that says why, and the planned files still fill the scope.
    const html = intake({ status: 'ready', value: PREFILL }, false);
    expect(areaValue(html, 'Assignment')).toBe('Correct the arithmetic addition');
    expect(areaValue(html, 'Acceptance criteria')).toBe('');
    expect(text(html)).toContain(STORY_TEXT_WITHHELD_NOTE);
    for (const path of PLANNED) expect(checkbox(html, path)).toBe(true);
    // The notes say only what was filled in: the planned files, not the assignment (P5 SF-1).
    expect(text(html)).toContain(STORY_PREFILL_FILES_ONLY_NOTE);
    expect(text(html)).not.toContain(STORY_PREFILL_NOTE);
    expect(text(html)).toContain('Story S-1.1 of the task’s approved spec filled in its planned files; the assignment keeps the task title.');
    expect(text(html)).not.toContain('prefilled the assignment');
  });

  it('keeps the run scope to planned files the repository permits, and names the ones it cannot change', () => {
    expect(storyScope(['b.py', 'a.py', 'b.py', 'x.py'], ['a.py', 'b.py'])).toEqual(['b.py', 'a.py']);
    expect(storyOutsideRepository(['b.py', 'x.py'], ['a.py', 'b.py'])).toEqual(['x.py']);
    const html = intake({ status: 'ready', value: { ...PREFILL, write_paths: [...PLANNED, 'docs/notes.md'] } });
    expect(text(html)).toContain('Story S-1.1 also plans files this repository does not permit, so this run cannot change them: docs/notes.md.');
  });

  it('reads the spec of the task, then its story prefill, at their routes', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ spec: { schema_version: 'spec-state/1.0', spec: { id: 'spec-9', task_id: 'task-1', track: 'light', status: 'active', revision: 3 }, task: {}, triage: {}, artifacts: [], story_sets: [], next_actions: [] } }))
      .mockResolvedValueOnce(json({ ...PREFILL, blockers: [...BLOCKERS, { code: 'broken' }] }));
    vi.stubGlobal('fetch', fetcher);
    const value = await loadStoryPrefill('task-1', 'S-1.1');
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([`${API}/specs?task_id=task-1`, `${API}/specs/spec-9/stories/S-1.1/prefill`]);
    expect(fetcher.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true);
    expect(value).toEqual({ ...PREFILL, blockers: BLOCKERS });
  });

  it('says so when the task has no spec, and asks for no prefill', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json({ spec: null }));
    vi.stubGlobal('fetch', fetcher);
    await expect(loadStoryPrefill('task-1', 'S-1.1')).rejects.toThrow(NO_SPEC_TEXT);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------- AC-2: blockers disable Create

describe('S-5.1 AC-2: the server prefill blockers are listed and disable Create', () => {
  it('lists every blocker in the server words and disables the submit button with its reason', () => {
    const html = intake({ status: 'ready', value: { ...PREFILL, blockers: BLOCKERS } });
    const plain = text(html);
    expect(plain).toContain('Story S-1.1 cannot start a run yet:');
    expect(html).toContain(`<ul id="${STORY_BLOCKERS_ID}"`);
    for (const blocker of BLOCKERS) expect(plain).toContain(blocker.text);
    expect(html).toMatch(/<div role="alert"[^>]*><p[^>]*>Story S-1.1 cannot start a run yet:<\/p>/);
    const submit = submitTag(html);
    expect(submit).toContain('disabled=""');
    expect(submit).toContain(`aria-describedby="coding-intake-blocked ${STORY_BLOCKERS_ID}"`);
    expect(html).toContain(`<p id="coding-intake-blocked" class="text-sm text-surface-400">${STORY_BLOCKED_REASON}</p>`);
  });

  it('keeps Create disabled while the story loads or after it failed, and for a file the story does not plan', () => {
    expect(storyBlockedReason({ status: 'none' }, PLANNED)).toBeNull();
    expect(storyBlockedReason({ status: 'loading', key: 'S-1.1' }, PLANNED)).toBe(STORY_LOADING_REASON);
    expect(storyBlockedReason({ status: 'error', key: 'S-1.1', message: 'x' }, PLANNED)).toBe(STORY_FAILED_REASON);
    expect(storyBlockedReason({ status: 'ready', value: { ...PREFILL, blockers: BLOCKERS } }, PLANNED)).toBe(STORY_BLOCKED_REASON);
    expect(storyBlockedReason({ status: 'ready', value: PREFILL }, [...PLANNED, 'README.md'])).toBe(STORY_SCOPE_TEXT);
    expect(STORY_SCOPE_TEXT).toBe('Write paths must be files the story plans to change.');
    expect(storyBlockedReason({ status: 'ready', value: PREFILL }, ['calculator.py'])).toBeNull();
    for (const story of [{ status: 'loading', key: 'S-1.1' }, { status: 'error', key: 'S-1.1', message: 'Server unavailable (feature_disabled)' }] as StoryLoad[]) {
      expect(submitTag(intake(story))).toContain('disabled=""');
    }
  });

  it('shows a failed read in its words with the way back to the Spec tab', () => {
    const html = renderToStaticMarkup(
      <StaticRouter location="/coding?task=task-1&story=S-1.1">
        <StoryRunNotice story={{ status: 'error', key: 'S-1.1', message: 'Approve the stories before building a story packet. (stories_not_approved)' }} taskId="task-1" />
      </StaticRouter>,
    );
    expect(html).toMatch(/^<div role="alert"/);
    expect(text(html)).toContain('Could not load story S-1.1: Approve the stories before building a story packet. (stories_not_approved)');
    expect(html).toContain('href="/tasks/task-1?tab=spec"');
    expect(renderToStaticMarkup(<StoryRunNotice story={{ status: 'loading', key: 'S-1.1' }} taskId="task-1" />)).toContain('role="status"');
    expect(renderToStaticMarkup(<StoryRunNotice story={{ status: 'none' }} taskId="task-1" />)).toBe('');
  });

  it('never colours a story prefill green', () => {
    for (const story of [{ status: 'ready', value: PREFILL }, { status: 'ready', value: { ...PREFILL, blockers: BLOCKERS } }] as StoryLoad[]) {
      expect(intake(story)).not.toMatch(/emerald|green-/);
    }
  });
});

// ---------------------------------------------------------------- AC-3: the Plan tab

const run = (details: Partial<CodingRun['details']> = {}) =>
  ({
    id: 'run-1', revision: 4, owner_id: 'owner-1', reviewer_id: 'reviewer-1', status: 'awaiting_approval',
    created_at: '2026-12-23T09:00:00Z', updated_at: '2026-12-23T09:01:00Z',
    details: {
      assignment: { model_attempt_budget: 2, repository_id: 'arithmetic', write_paths: PLANNED, task_id: 'task-1', story_key: 'S-1.1' },
      agent: { id: 'builder-dev', version: '1', supervisor: 'owner', registry_status: 'not_registry_approved' },
      model: { provider: 'gemini', model: 'fixture', version: 'declared' },
      snapshot: { commit: 'abc', sha256: 'f'.repeat(64), files: {} },
      plan: { summary: 'Correct add().', steps: ['Edit calculator.py'], risks: [], changes: [{ path: 'calculator.py', content: 'x', action: 'update' }] },
      plan_sha256: 'a'.repeat(64),
      model_attempts: 1, commands: [], events: [],
      independent_validation: { authority: 'PARIKSHAK', status: 'pending' },
      canonical_evidence: { authority: 'BUCKET', status: 'not_submitted' }, pmc_closure: 'not_performed',
      ...details,
    },
  }) as unknown as CodingRun;
const DIGEST_LABEL = 'Story context packet digest (server copy sent to the model)';

describe('S-5.1 AC-3: the Plan tab shows the story packet digest and the uncited criteria', () => {
  it('shows the story packet digest fact when the plan has story_packet_sha256', () => {
    const plan = run().details.plan!;
    const html = renderToStaticMarkup(<CodingPlanPanel run={run({ plan: { ...plan, story_packet_sha256: SHA } })} />);
    expect(html).toContain(`<dt class="text-surface-400">${DIGEST_LABEL}</dt>`);
    expect(html).toContain(`data-digest="${SHA}"`);
    expect(html).toContain('aria-label="Copy story context packet digest"');
    // A run without a story shows no such fact.
    expect(renderToStaticMarkup(<CodingPlanPanel run={run()} />)).not.toContain(DIGEST_LABEL);
  });

  it('shows the uncited acceptance criteria as an amber note, and nothing when every one is cited', () => {
    expect(uncitedCriteriaText({ cited: ['AC-1'], uncited: ['AC-2', 'AC-3'] })).toBe('The plan does not cite AC-2, AC-3.');
    expect(uncitedCriteriaText({ cited: ['AC-1'], uncited: [] })).toBeNull();
    expect(uncitedCriteriaText(null)).toBeNull();
    expect(uncitedCriteriaText(undefined)).toBeNull();
    const html = renderToStaticMarkup(<CodingPlanPanel run={run({ story_checks: { cited: ['AC-1'], uncited: ['AC-2', 'AC-3'] } })} />);
    expect(html).toContain('<p role="note" class="max-w-prose text-amber-300">The plan does not cite AC-2, AC-3.</p>');
    expect(renderToStaticMarkup(<CodingPlanPanel run={run({ story_checks: { cited: ['AC-1', 'AC-2'], uncited: [] } })} />)).not.toContain('does not cite');
    expect(renderToStaticMarkup(<CodingPlanPanel run={run()} />)).not.toContain('does not cite');
  });

  it('keeps the story facts neutral: never green before acceptance', () => {
    const plan = run().details.plan!;
    const html = renderToStaticMarkup(<CodingPlanPanel run={run({ plan: { ...plan, story_packet_sha256: SHA }, story_checks: { cited: [], uncited: ['AC-1'] } })} />);
    expect(html).not.toMatch(/emerald|green-/);
  });
});

// ---------------------------------------------------------------- AC-4: /triage, /spec and /stories

const command = (overrides: Partial<CommandInfo> & Pick<CommandInfo, 'name'>): CommandInfo => ({
  description: `The ${overrides.name} command.`, argument_hint: '', owner_ws: 'WS15', scope: 'task', handler: 'ui', busy: 'immediate',
  side_effects: 'builder_records', button: null, prompt_max: 4000, permission_summary: "Opens the task's Spec tab in your browser.",
  available: true, unavailable_reasons: [], command_sha256: 'c'.repeat(64), ...overrides,
});
const SPEC_OFF = [{ code: 'feature_disabled', feature: 'specs', text: 'Spec tools are switched off on this server.' }];
const COMMANDS: CommandInfo[] = [
  command({ name: 'help' }),
  command({ name: 'review', handler: 'server', scope: 'run' }),
  ...SPEC_COMMANDS.map((name) => command({ name })),
];
const handlers = () => ({ run: vi.fn(async () => true), refuse: vi.fn(), help: vi.fn(), text: vi.fn() });

describe('S-5.1 AC-4: the spec commands open the Spec tab and send nothing', () => {
  let unregister: (() => void) | null = null;
  afterEach(() => {
    unregister?.();
    unregister = null;
  });

  it('plans them as browser commands, before the registry loads too, and refuses them while the spec tools are off', () => {
    expect([...SPEC_COMMANDS]).toEqual(['triage', 'spec', 'stories']);
    for (const name of SPEC_COMMANDS) {
      expect(isSpecCommand(name)).toBe(true);
      expect(planInput(`/${name}`, COMMANDS)).toEqual({ kind: 'ui', name, prompt: '' });
      expect(planInput(`/${name} S-1.2`, COMMANDS)).toEqual({ kind: 'ui', name, prompt: 'S-1.2' });
      expect(planInput(`/${name}`, null)).toEqual({ kind: 'ui', name, prompt: '' });
    }
    expect(isSpecCommand('review')).toBe(false);
    const off = COMMANDS.map((item) => (item.name === 'spec' ? { ...item, available: false, unavailable_reasons: SPEC_OFF } : item));
    expect(planInput('/spec', off)).toEqual({ kind: 'refuse', text: '/spec: Spec tools are switched off on this server. Nothing was sent.' });
  });

  it('on a task page, opens the Spec tab and sends nothing: no command request, no fetch', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const opened: string[] = [];
    unregister = registerSpecTarget((name) => opened.push(name));
    const bar = handlers();
    expect(await submitInput('/spec', COMMANDS, bar)).toBe(true);
    expect(await submitInput('/triage', COMMANDS, bar)).toBe(true);
    expect(await submitInput('/stories', null, bar)).toBe(true);
    expect(opened).toEqual(['spec', 'triage', 'stories']);
    expect(bar.run).not.toHaveBeenCalled();
    expect(bar.text).not.toHaveBeenCalled();
    expect(bar.refuse).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('keeps a prompt in the box with the note: the text is not sent anywhere (a box with no spec handler uses its refusal line)', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const opened: string[] = [];
    unregister = registerSpecTarget((name) => opened.push(name));
    const box = handlers();
    expect(await submitInput('/stories show S-1.2', COMMANDS, box)).toBe(false);
    expect(opened).toEqual(['stories']);
    expect(box.refuse).toHaveBeenCalledWith(SPEC_PROMPT_NOTE);
    expect(box.run).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
    const messages: unknown[] = [];
    expect(handleSpecInput('spec', 'focus on S-1.2', (message) => messages.push(message))).toBe(false);
    expect(handleSpecInput('spec', '', (message) => messages.push(message))).toBe(true);
    expect(messages).toEqual([{ kind: 'notice', text: SPEC_PROMPT_NOTE }, null]);
  });

  it('in the task command bar, shows the note after a prompt as a status and only a refusal as an alert', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const opened: string[] = [];
    unregister = registerSpecTarget((name) => opened.push(name));
    // The bar's own spec handler (TaskCommandBar.tsx): handleSpecInput reporting to the bar's message line.
    const messages: (SpecInputMessage | null)[] = [];
    const bar = { ...handlers(), spec: (name: SpecCommand, prompt: string) => handleSpecInput(name, prompt, (message) => messages.push(message)) };
    expect(await submitInput('/spec focus S-1.2', COMMANDS, bar)).toBe(false);
    expect(await submitInput('/stories', COMMANDS, bar)).toBe(true);
    expect(opened).toEqual(['spec', 'stories']);
    expect(messages).toEqual([{ kind: 'notice', text: SPEC_PROMPT_NOTE }, null]);
    expect(bar.refuse).not.toHaveBeenCalled();
    expect(bar.run).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
    // The bar renders a notice with role=status and an error with role=alert (A-16).
    const shown = (message: SpecInputMessage) => {
      const html = renderToStaticMarkup(
        <StaticRouter location="/tasks/task-1">
          <TaskCommandBarView list={{ status: 'loading' }} busy={null} message={message} day={{ started: null, dashboardUrl: null }} onRun={vi.fn()} onSubmit={vi.fn()} />
        </StaticRouter>,
      );
      const match = /<div role="(status|alert)"[^>]*><p>([^<]*)<\/p>/.exec(html);
      return match ? { role: match[1], text: decode(match[2]) } : null;
    };
    expect(shown({ kind: 'notice', text: SPEC_PROMPT_NOTE })).toEqual({ role: 'status', text: SPEC_PROMPT_NOTE });
    expect(shown({ kind: 'error', text: SPEC_COMMAND_REFUSAL })).toEqual({ role: 'alert', text: SPEC_COMMAND_REFUSAL });
  });

  it('elsewhere, refuses them with "Open a task first." and sends nothing', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    expect(hasSpecTarget()).toBe(false);
    expect(runSpecCommand('spec')).toBe(false);
    expect(SPEC_COMMAND_REFUSAL).toBe('Open a task first.');
    const box = handlers();
    expect(await submitInput('/spec', COMMANDS, box)).toBe(false);
    expect(box.refuse).toHaveBeenLastCalledWith('Open a task first.');
    expect(await submitInput('/triage now', COMMANDS, box)).toBe(false);
    expect(box.refuse).toHaveBeenLastCalledWith(`Open a task first. ${SPEC_PROMPT_NOTE}`);
    expect(specCommandRefusal('x')).toBe(`Open a task first. ${SPEC_PROMPT_NOTE}`);
    expect(box.run).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('uses a page handler when one is given, and the newest mounted task page wins', async () => {
    const bar = { ...handlers(), spec: vi.fn(() => true) };
    expect(await submitInput('/spec', COMMANDS, bar)).toBe(true);
    expect(bar.spec).toHaveBeenCalledWith('spec', '');
    const first: string[] = [];
    const second: string[] = [];
    const offFirst = registerSpecTarget((name) => first.push(name));
    const offSecond = registerSpecTarget((name) => second.push(name));
    expect(runSpecCommand('triage')).toBe(true);
    offSecond();
    expect(runSpecCommand('spec')).toBe(true);
    offFirst();
    expect([first, second]).toEqual([['spec'], ['triage']]);
    expect(hasSpecTarget()).toBe(false);
  });

  it('in the palette, offers Run on a task page and says "Open a task first." elsewhere, with no prompt field', () => {
    const detail = (specTarget: boolean, info: CommandInfo = COMMANDS.find((item) => item.name === 'spec')!) =>
      renderToStaticMarkup(
        <PaletteDetail idBase="d" command={info} context={{ kind: 'task', id: 'task-1' }} prompt="" needsTask={false} tasks={{ status: 'idle' }}
          taskId="" busy={false} message={null} onPrompt={vi.fn()} onTask={vi.fn()} onRun={vi.fn()} onBack={vi.fn()} specTarget={specTarget} />,
      );
    const here = detail(true);
    expect(text(here)).toContain(SPEC_COMMAND_NOTE);
    expect(here).toMatch(/<button[^>]*>.*Run \/spec<\/button>/);
    expect(here).not.toMatch(/<button[^>]*disabled=""[^>]*>.*Run \/spec<\/button>/);
    expect(here).not.toContain('id="d-prompt"');
    const nowhere = detail(false);
    expect(nowhere).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="d-run-reason"[^>]*>.*Run \/spec<\/button>/);
    expect(nowhere).toContain('<span id="d-run-reason" class="text-sm text-surface-400">Open a task first.</span>');
    const off = detail(true, command({ name: 'spec', available: false, unavailable_reasons: SPEC_OFF }));
    expect(off).toContain('<span id="d-run-reason" class="text-sm text-surface-400">Spec tools are switched off on this server.</span>');
  });

  it('moves focus to the Spec heading the task page renders, a heading that can take focus', () => {
    // The page registers SPEC_TITLE_ID as the heading the commands focus (src/pages/TaskDetailPage.tsx).
    expect(SPEC_TITLE_ID).toBe('spec-title');
    // tabindex="-1" lets focusWhenReady move focus there (a heading takes no focus otherwise).
    expect(renderToStaticMarkup(<SpecPanel taskId="task-1" canEdit />)).toMatch(/<h3 id="spec-title" tabindex="-1"[^>]*>Spec<\/h3>/);
  });

  it('keeps the wiring that static renders cannot run (effects): it is read from the source', () => {
    // Without jsdom no effect runs here, so these lines are pinned as text; tests/spec_workflow.mjs
    // walks them in a real browser. The task page registers itself as the target of the commands:
    expect(source('pages/TaskDetailPage.tsx')).toContain("useTaskSpecCommands(() => setTab('spec'), SPEC_TITLE_ID, !candidate);");
    // the task command bar reports a spec command to its own message line (a notice is a status):
    expect(source('components/commands/TaskCommandBar.tsx')).toContain('spec: (name, prompt) => handleSpecInput(name, prompt, runner.setMessage),');
    // the intake form reads the story once its task is linked:
    expect(source('components/coding/IntakeForm.tsx')).toContain('loadStoryPrefill(linkedTaskId, storyParam)');
    // and a story run's page links its story to the task's Spec tab, next to the Task link.
    expect(source('pages/CodingPage.tsx')).toMatch(/run\.details\.story_context\?\.story_key && <li[^\n]*\?tab=spec`\}/);
    // The palette's Run on a spec command closes the palette, remembers the command and hands it to
    // the task page; it returns before runner.run, so nothing is sent (P5 SF-3).
    expect(source('components/commands/CommandPalette.tsx')).toMatch(
      /if \(isSpecCommand\(name\)\) \{\n(?:\s*\/\/[^\n]*\n)*\s*flushSync\(\(\) => setRequest\(null\)\);\n\s*rememberCommand\(name\);\n\s*runSpecCommand\(name\);\n\s*return;\n\s*\}/,
    );
  });
});

// ---------------------------------------------------------------- FE-5: the browser check claims only what it asserts

describe('FE-5: tests/spec_workflow.mjs asserts what its result lines claim', () => {
  const check = () => source('../tests/spec_workflow.mjs');

  it('pins the chip tones it asserts to ui.ts and checks both chips', () => {
    const code = check();
    expect(code).toContain(`const CHIP_NEUTRAL = '${chipTone.neutral}';`);
    expect(code).toContain(`const CHIP_WARNING = '${chipTone.warning}';`);
    expect(code).toContain("await assertChipTone(readiness, 'PASS', CHIP_NEUTRAL, 'neutral');");
    expect(code).toContain(`await assertChipTone('section[aria-labelledby="spec-board-light"]', 'Plan waiting for approval', CHIP_WARNING, 'warning');`);
    // The old lines claimed tones that were never asserted.
    expect(code).not.toMatch(/\(neutral, not green\)|\(amber, not green\)/);
  });

  it('records every request during /spec, reads included, and asserts no write request and no prompt', () => {
    const code = check();
    expect(code).toContain("requests.push({ method: request.method(), url: request.url(), body: request.postData() ?? '' });");
    expect(code).not.toMatch(/if \(request\.method\(\) !== 'GET'/);
    expect(code).toMatch(/assert\.deepEqual\(writes, \[\], `\/spec sent no write request/);
    expect(code).toMatch(/assert\.deepEqual\(prompts, \[\], `\/spec sent no prompt/);
    expect(code).toContain("const PROMPT_ENDPOINT = '/agent/commands/invoke';");
    expect(code).toContain('sends no write request and no prompt');
    expect(code).not.toContain('and sends no request');
  });
});

// ---------------------------------------------------------------- the spec review notification

describe('the spec review notification', () => {
  it('is labelled like the other review requests, in the server title', () => {
    // The server's kind and title (backend app/core/notify.py spec_review_requested).
    expect(notificationKindLabel('spec_review_requested')).toBe('Spec review requested');
    expect(notificationKindLabel('plan_review_requested')).toBe('Plan review requested');
  });
});
