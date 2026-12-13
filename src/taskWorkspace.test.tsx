import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { tasksApi } from './services/tasks';
import { setApiBaseUrl } from './services/api';
import { TaskRecords } from './components/tasks/TaskRecords';
import { TaskFields, moduleFacts } from './components/tasks/TaskFields';
import { dayText, sentenceCase, shortName, whenText } from './components/tasks/format';
import { TaskWorkspace, type TaskWorkspaceSeed } from './pages/TaskDetailPage';
import {
  PLAN_SECTIONS,
  emptyPlan,
  type BuilderTask,
  type Plan,
  Registry,
  type TaskCodingRun,
  type TaskEvent,
  TaskRecord,
} from './types/tasks';
import type { TaskPeople } from './types/users';

const mockAuth = vi.fn();
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockAuth() }));

afterEach(() => {
  vi.unstubAllGlobals();
  setApiBaseUrl('');
});
const response = (data: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => data,
});

describe('Foundation task contracts', () => {
  it('retains request key and original revision after an uncertain outcome', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValue(response({ id: 'attempt', status: 'succeeded' }));
    vi.stubGlobal('fetch', fetcher);
    await expect(tasksApi.generate('uncertain-task', 1)).rejects.toThrow('Network failure');
    await tasksApi.generate('uncertain-task', 2);
    await tasksApi.generate('uncertain-task', 4);
    const requests = fetcher.mock.calls.map(([, opts]) => opts);
    expect(requests[0].headers.get('Idempotency-Key')).toBe(
      requests[1].headers.get('Idempotency-Key'),
    );
    expect(JSON.parse(requests[1].body).expected_revision).toBe(1);
    expect(requests[2].headers.get('Idempotency-Key')).not.toBe(
      requests[1].headers.get('Idempotency-Key'),
    );
    expect(JSON.parse(requests[2].body).expected_revision).toBe(4);
  });

  it('retains a running request and clears a known conflict', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(response({ status: 'running' }))
      .mockResolvedValueOnce(response({ detail: 'Task changed' }, 409))
      .mockResolvedValue(response({ status: 'succeeded' }));
    vi.stubGlobal('fetch', fetcher);
    await tasksApi.generate('running-task', 3);
    await expect(tasksApi.generate('running-task', 4)).rejects.toThrow('Task changed');
    await tasksApi.generate('running-task', 5);
    const keys = fetcher.mock.calls.map(([, opts]) => opts.headers.get('Idempotency-Key'));
    expect(keys[0]).toBe(keys[1]);
    expect(keys[1]).not.toBe(keys[2]);
  });

  it('sends record and task revisions for edits', async () => {
    const fetcher = vi.fn().mockResolvedValue(response({ id: 'record' }));
    vi.stubGlobal('fetch', fetcher);
    await tasksApi.editRecord(
      { id: 'task', revision: 4 } as never,
      { id: 'record', revision: 2 } as never,
      { kind: 'submission', title: 'Observed', summary: 'Done', evidence: 'Fixture' },
    );
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({
      expected_revision: 4,
      expected_record_revision: 2,
    });
  });

  it('defines exactly seven required plan sections and no pre-filled completion', () => {
    expect(Object.keys(PLAN_SECTIONS)).toHaveLength(7);
    expect(Object.values(emptyPlan()).filter(Boolean)).toEqual(['builder-guidance/1.0']);
  });

  it('keeps candidate records inert and hides mentor controls', () => {
    const record = {
      id: 'r',
      task_id: 't',
      author_id: 'candidate',
      kind: 'submission',
      revision: 1,
      review_status: 'unreviewed',
      created_at: '2026-12-02T00:00:00Z',
      updated_at: '2026-12-02T00:00:00Z',
      data: {
        kind: 'submission',
        title: '<script>attack()</script>',
        summary: 'Observed',
        evidence: 'Fixture',
      },
    } as TaskRecord;
    const html = renderToStaticMarkup(
      <TaskRecords
        records={[record]}
        userId="candidate"
        canReview={false}
        disabled={false}
        onSave={async () => true}
        onReview={async () => true}
      />,
    );
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('Accept submission');
    expect(html.split('</select>')[0]).not.toContain('value="mentor_comment"');
    expect(html).toContain('unreviewed');
  });

  it('shows unknown registry ownership without inventing readiness', () => {
    const registry = {
      registry_version: 'fixture',
      modules: [
        {
          id: 'future',
          name: 'Future module',
          purpose: 'Notes only',
          owner: 'UNKNOWN',
          current_state: 'UNVERIFIED',
        },
      ],
    } as Registry;
    const html = renderToStaticMarkup(
      <TaskFields
        value={{ title: '', description: '', owner: '', module_ids: [], due_date: null }}
        onChange={() => {}}
        registry={registry}
      />,
    );
    // Sentence case instead of caps tags, and the unknown facts are still said (in amber).
    expect(html).toContain('<span class="mt-1 block text-sm text-amber-300">Unverified. Owner unknown.</span>');
    expect(html).not.toContain('UNVERIFIED · UNKNOWN');
    expect(html).not.toContain('deployed');
  });

  it('describes a registry module state and owner in plain sentence case', () => {
    expect(moduleFacts({ current_state: 'LOCAL_IMPLEMENTATION', owner: 'Riddhi Khatate (workflow), Hemanth (API/platform)' })).toEqual({
      text: 'Local implementation. Owners: Riddhi Khatate (workflow), Hemanth (API/platform)',
      unverified: false,
    });
    expect(moduleFacts({ current_state: 'UNVERIFIED', owner: 'UNKNOWN' })).toEqual({
      text: 'Unverified. Owner unknown.',
      unverified: true,
    });
    expect(moduleFacts({ current_state: 'VERIFIED', owner: 'Builder' }).text).toBe('Verified. Owner: Builder');
    // A known owner does not hide an unverified state.
    expect(moduleFacts({ current_state: 'UNVERIFIED', owner: 'Builder' }).unverified).toBe(true);
  });

  it('labels the owner field as a name only, not access', () => {
    const html = renderToStaticMarkup(
      <TaskFields
        value={{ title: '', description: '', owner: 'Visual check fixture', module_ids: [], due_date: null }}
        onChange={() => {}}
        registry={{ registry_version: 'fixture', modules: [] } as unknown as Registry}
      />,
    );
    // The label still starts with "Owner" (the browser checks fill fields by it).
    expect(html).toMatch(/<label[^>]*>Owner<input[^>]*aria-describedby="([^"]+)"/);
    const hintId = /<label[^>]*>Owner<input[^>]*aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(html).toContain(`<p id="${hintId}" class="text-sm text-surface-400">A name shown on task cards. It gives nobody access`);
  });

  it('formats task dates and names for people, never as raw locale strings', () => {
    const at = new Date('2026-12-09T16:32:00Z');
    const day = at.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    const time = at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    // Server times without an offset are UTC (SQLite).
    expect(whenText('2026-12-09T16:32:00')).toBe(`${day} at ${time}`);
    expect(whenText('2026-12-09T16:32:00Z')).toBe(`${day} at ${time}`);
    expect(whenText('not a time')).toBe('not a time');
    // A due date is a calendar day: no time-zone shift.
    expect(dayText('2026-12-16')).toBe(new Date(2026, 11, 16).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }));
    expect(dayText(null)).toBeNull();
    expect(shortName('Priya Rao <priya@example.com>')).toBe('Priya Rao');
    expect(shortName('priya@example.com')).toBe('priya@example.com');
    expect(shortName('Account 1234abcd')).toBe('Account 1234abcd');
    expect(sentenceCase('LOCAL_IMPLEMENTATION')).toBe('Local implementation');
    expect(sentenceCase('in_progress')).toBe('In progress');
  });
});

// ---------------------------------------------------------------- the task page, in route order

const OWNER = 'owner-0001-aaaa';
const MENTOR = 'mentor-0002-bbbb';
const CANDIDATE = 'cand-0003-cccc';
const PEOPLE: TaskPeople = {
  creator: { id: OWNER, email: 'olivia@example.com', display_name: 'Olivia Owner', role: 'builder' },
  assignee: { id: CANDIDATE, email: 'cara@example.com', display_name: 'Cara Candidate', role: 'candidate' },
  mentor: { id: MENTOR, email: 'priya@example.com', display_name: 'Priya Rao', role: 'builder' },
};
const FILLED: Plan = {
  ...emptyPlan(),
  task_understanding: 'Fix the addition helpers.',
  module_context: 'Calculator module.',
  execution_plan: 'Change add() only.',
  risks_failure_points: 'Overflow.',
  what_not_to_do: 'Do not touch subtraction.',
  integration_notes: 'None.',
  ai_augmented_workflow: 'Review the diff by hand.',
};
const pageTask = (overrides: Partial<BuilderTask> = {}): BuilderTask => ({
  id: 'task-1',
  title: 'Fix arithmetic addition',
  description: 'Correct the add helpers so the unchanged tests pass.',
  owner: 'Visual check fixture',
  module_ids: ['m1'],
  due_date: '2026-12-16',
  creator_id: OWNER,
  assignee_id: CANDIDATE,
  mentor_id: MENTOR,
  status: 'in_progress',
  archived: false,
  revision: 7,
  plan: FILLED,
  review_status: 'pending_review',
  active_generation_id: null,
  project_id: null,
  created_at: '2026-12-08T09:00:00Z',
  updated_at: '2026-12-09T16:32:00Z',
  ...overrides,
});
const pageRegistry = {
  registry_version: 'fixture',
  schema_version: '1',
  scope: 'demo',
  modules: [
    {
      id: 'm1',
      name: 'Builder workflow',
      purpose: 'Tasks',
      current_state: 'LOCAL_IMPLEMENTATION',
      owner: 'Riddhi Khatate (workflow)',
      owner_source: 'registry',
      verification: 'local',
      inputs: [],
      outputs: [],
      dependencies: [],
      boundaries: [],
    },
  ],
} as Registry;
const event = (action: string, actor: string, revision: number, data: Record<string, unknown> = {}): TaskEvent => ({
  id: `${action}-${revision}`,
  actor_id: actor,
  action,
  task_revision: revision,
  data,
  created_at: '2026-12-09T10:00:00Z',
});
const CREATED = event('task_created', OWNER, 1, { archived: false, status: 'draft' });
const PLAN_SAVED = event('plan_edited', OWNER, 5);

function page(viewer: { id: string; role: 'builder' | 'candidate' }, seed: Partial<TaskWorkspaceSeed> = {}) {
  mockAuth.mockReturnValue({ user: { email: `${viewer.id}@example.com`, full_name: null, ...viewer } });
  return renderToStaticMarkup(
    <StaticRouter location="/tasks/task-1">
      <TaskWorkspace
        id="task-1"
        seed={{
          task: pageTask(),
          registry: pageRegistry,
          people: PEOPLE,
          events: [CREATED, PLAN_SAVED],
          runs: { status: 'ready', runs: [] },
          projects: [],
          ...seed,
        }}
      />
    </StaticRouter>,
  ).replace(/<!-- -->/g, '');
}
const order = (html: string, needles: string[]) => needles.map((needle) => html.indexOf(needle));

describe('Task page follows the route', () => {
  it('keeps the DOM the browser checks rely on: the brief is the first details, seven plan fields, scope first', () => {
    const html = page({ id: OWNER, role: 'builder' });
    // foundation_workflow opens document.querySelector('details'): it must be the brief.
    const firstDetails = html.indexOf('<details');
    expect(html.slice(firstDetails, html.indexOf('</summary>', firstDetails))).toContain('Task brief &amp; assignment');
    // Exactly seven plan textareas carry an aria-label, in Title Case.
    expect(html.match(/<textarea aria-label="/g)).toHaveLength(7);
    for (const title of Object.values(PLAN_SECTIONS)) expect(html).toContain(`<textarea aria-label="${title}"`);
    // Each plan label's first child is the section title (fill by label first-child text).
    expect(html).toMatch(/<label class="[^"]*"><span class="[^"]*">Execution Plan<\/span><textarea aria-label="Execution Plan"/);
    // The first 6000-character textarea is the scope (textarea[maxlength="6000"]).
    const firstLong = html.indexOf('maxLength="6000"');
    expect(html.slice(firstLong, html.indexOf('>', firstLong))).toContain('placeholder="Objective');
    // The first 160-character input is the task title.
    expect(html.slice(html.lastIndexOf('<label', html.indexOf('maxLength="160"')), html.indexOf('maxLength="160"'))).toContain('Task title');
    // "Review comment" is a label whose first child is its text (field() in platform_workflow).
    expect(html).toMatch(/<label class="[^"]*">Review comment<textarea/);
    // One Save plan, one Reload saved task.
    expect(html.match(/>Save plan<\/button>/g)).toHaveLength(1);
    expect(html.match(/>Reload saved task<\/button>/g)).toHaveLength(1);
  });

  it('puts the stations in route order, each heading a jump target, then the records', () => {
    const html = page({ id: OWNER, role: 'builder' });
    const positions = order(html, [
      'id="turn-band-title"',
      'id="station-brief"',
      'id="station-plan"',
      'id="station-signoff"',
      'id="station-project"',
      'id="station-coding"',
      'id="station-review"',
      'id="station-handover"',
      'id="task-records-title"',
    ]);
    expect(positions.every((at) => at > -1)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    // Seven numbered stations, numbers from the real sequence.
    // A space keeps "2 A plan you can inspect and edit" apart in the heading text.
    expect(html).toMatch(/<h2 id="station-plan"[^>]*><span[^>]*>2<\/span> <span[^>]*>A plan you can inspect and edit<\/span>/);
    // The rail (xl) and the phone strip both name the route.
    expect(html.match(/<ol aria-label="Task route"/g)).toHaveLength(2);
    // The exports moved into Hand-over, with their labels unchanged.
    const handover = html.indexOf('id="station-handover"');
    for (const label of ['Export brief', 'Export packet', 'Status snapshot (proposed BIQOS contract)'])
      expect(html.indexOf(`${label}</button>`)).toBeGreaterThan(handover);
    // Records keep their three tabs; Plan & review is no longer a tab (the plan is always shown).
    for (const label of ['Module context', 'Evidence &amp; mentoring', 'History &amp; provenance'])
      expect(html).toMatch(new RegExp(`role="tab"[^>]*>${label}</button>`));
    expect(html).not.toContain('>Plan &amp; review<');
    expect(html).toMatch(/aria-selected="true"[^>]*>Evidence &amp; mentoring</);
  });

  it('adds the document formats to the Hand-over exports and a Documents tab to the records (WS7 steps 1a and 1b)', () => {
    const html = page({ id: OWNER, role: 'builder' });
    const handover = html.indexOf('id="station-handover"');
    const records = html.indexOf('id="task-records-title"');
    for (const label of ['Brief as DOCX', 'Packet as HTML', 'Brief as PDF']) {
      const at = html.indexOf(`${label}</button>`);
      expect(at).toBeGreaterThan(handover);
      expect(at).toBeLessThan(records);
    }
    // Beside the existing exports, whose labels are unchanged.
    expect(html.indexOf('Brief as DOCX</button>')).toBeGreaterThan(
      html.indexOf('Status snapshot (proposed BIQOS contract)</button>'),
    );
    // Step 1b: Brief as PDF waits for GET /documents/runtime (never answered in a static render),
    // and says so; the 1a reason is gone.
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="brief-pdf-reason"[^>]*>(?:<span[^>]*>.*?<\/span>)?Brief as PDF<\/button>/);
    expect(html).toContain('id="brief-pdf-reason" class="text-sm text-surface-400">Checking whether the document container is available…</span>');
    expect(html).not.toContain('Needs the document container (coming in the next step).');
    // The registry's DOCX, PDF, OCR and HTML buttons are gone: Brief as PDF and the Editor's actions replace them.
    expect(html).not.toMatch(/data-command="(?:docx|pdf|ocr|html)"/);
    expect(html).not.toContain('aria-label="Document tools"');
    // G34: the "nothing is sent anywhere" hint sits under the three buttons it describes, before
    // the document formats; Brief as PDF has its own line about what it keeps (once it can run).
    const hint = html.indexOf('Each downloads to your computer: nothing is sent');
    expect(hint).toBeGreaterThan(html.indexOf('Status snapshot (proposed BIQOS contract)</button>'));
    expect(hint).toBeLessThan(html.indexOf('Brief as DOCX</button>'));
    // The fourth records tab; Evidence & mentoring stays the one open first. The Documents panel
    // mounts when its tab is first opened, then stays mounted while hidden (G29).
    expect(html).toMatch(/role="tab" id="tab-documents" aria-selected="false"[^>]*tabindex="-1"[^>]*>Documents<\/button>/);
    expect(html).not.toContain('id="documents-title"');
    // A candidate cannot start document jobs: Brief as PDF says so (Brief as DOCX stays as it was).
    const candidate = page({ id: 'cand-1', role: 'candidate' });
    expect(candidate).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="brief-pdf-reason"[^>]*>(?:<span[^>]*>.*?<\/span>)?Brief as PDF<\/button>/);
    expect(candidate).toContain('>Brief as PDF is available to builder accounts.</span>');
  });

  it('says whose turn it is, by name, with one jump to the station', () => {
    const html = page({ id: OWNER, role: 'builder' });
    const band = html.slice(html.indexOf('data-turn='), html.indexOf('id="station-brief"'));
    expect(band).toContain('data-turn="theirs"');
    expect(band).toContain('>With Priya Rao (mentor)</h2>');
    expect(band).toContain('Sign off the plan.');
    expect(band).toMatch(/<button[^>]*>Go to sign-off<\/button>/);
    // The mentor sees the same step as their own turn.
    const mentor = page({ id: MENTOR, role: 'builder' });
    expect(mentor).toContain('data-turn="yours"');
    expect(mentor).toContain('>Your turn</h2>');
    // Changes requested: the next step is the plan, so the jump goes there, not to sign-off.
    const sentBack = page(
      { id: OWNER, role: 'builder' },
      {
        task: pageTask({ review_status: 'changes_requested' }),
        events: [
          CREATED,
          PLAN_SAVED,
          event('plan_reviewed', MENTOR, 6, { decision: 'changes_requested', reviewer_role: 'mentor', self_review: false, comment: 'Name the rollback step.' }),
        ],
      },
    );
    const sentBand = sentBack.slice(sentBack.indexOf('data-turn='), sentBack.indexOf('id="station-brief"'));
    expect(sentBand).toContain('data-turn="yours"');
    expect(sentBand).toMatch(/<button[^>]*>Go to the plan<\/button>/);
    expect(sentBand).not.toContain('Go to sign-off');
  });

  it('shows revision and time in words and facts as label/value pairs, without middle dots', () => {
    const html = page({ id: OWNER, role: 'builder' });
    const header = html.slice(0, html.indexOf('Task route'));
    expect(header).toContain(`Revision 7, saved ${whenText('2026-12-09T16:32:00Z')}`);
    expect(header).toMatch(/<dt[^>]*>Owner<\/dt><dd[^>]*>Visual check fixture<\/dd>/);
    expect(header).toMatch(new RegExp(`<dt[^>]*>Due</dt><dd[^>]*>${dayText('2026-12-16')}</dd>`));
    // Absent facts are plain statements, not "Label: none".
    expect(header).toContain('<p data-testid="task-external-ref" class="text-surface-400">Not linked to a SETU or Niyantran task</p>');
    const linked = page({ id: OWNER, role: 'builder' }, { task: pageTask({ due_date: null, external_ref: 'niyantran:T-TSK-MXFXZX76-SZ1J' }) });
    const linkedHeader = linked.slice(0, linked.indexOf('Task route'));
    expect(linkedHeader).toContain('<p class="text-surface-400">No due date</p>');
    expect(linkedHeader).not.toContain('>Due</dt>');
    expect(linkedHeader).toMatch(
      /data-testid="task-external-ref"[^>]*><dt[^>]*>SETU PMC \/ Niyantran task ID<\/dt><dd[^>]*><span class="break-all font-mono text-white">niyantran:T-TSK-MXFXZX76-SZ1J<\/span>/,
    );
    expect(header).toContain('data-testid="plan-review-status"');
    expect(header).toContain('Plan: pending review');
    expect(header).not.toContain(' · ');
    // The page title is an h2 under the top bar's h1.
    expect(html).not.toContain('<h1');
    expect(html).toMatch(/<h2 class="[^"]*text-3xl[^"]*">Fix arithmetic addition<\/h2>/);
  });

  it('names the signer and explains a disabled review, and flags a self-approval', () => {
    // Not a reviewer: who signs off, by name.
    expect(page({ id: CANDIDATE, role: 'candidate' })).toContain('Priya Rao (mentor) signs off this plan.');
    // The reviewer's buttons say why they are disabled, next to them.
    const mentor = page({ id: MENTOR, role: 'builder' });
    expect(mentor).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="plan-review-hint"[^>]*>Approve plan<\/button>/);
    expect(mentor).toContain('<p id="plan-review-hint" class="text-sm text-surface-300">Write a review comment to approve the plan or request changes.</p>');
    // The creator may review, but it is recorded as a self-approval: said before they act.
    expect(page({ id: OWNER, role: 'builder' })).toContain('You created this task, so approving it yourself is recorded as a self-approval.');
    const self = page(
      { id: OWNER, role: 'builder' },
      {
        task: pageTask({ review_status: 'approved' }),
        events: [CREATED, PLAN_SAVED, event('plan_reviewed', OWNER, 6, { decision: 'approved', reviewer_role: 'creator', self_review: true, comment: 'Looks right.' })],
      },
    );
    const provenance = self.slice(self.indexOf('data-testid="plan-review-provenance"'), self.indexOf('Review comment<textarea'));
    expect(provenance).toMatch(/<dt[^>]*>Reviewer<\/dt><dd[^>]*>You \(task creator\)<\/dd>/);
    expect(provenance).toMatch(/<dt[^>]*>Comment<\/dt><dd[^>]*>Looks right\.<\/dd>/);
    expect(provenance).toContain('role="note"');
    expect(provenance).toContain('Self-approval: the task creator approved their own plan.');
    expect(provenance).toContain('The task is at revision 7 now. This approval still applies');
  });

  it('shows a distinct mentor approval with its role and no self-approval note', () => {
    const html = page(
      { id: MENTOR, role: 'builder' },
      {
        task: pageTask({ review_status: 'approved' }),
        events: [CREATED, PLAN_SAVED, event('plan_reviewed', MENTOR, 6, { decision: 'approved', reviewer_role: 'mentor', self_review: false })],
      },
    );
    const provenance = html.slice(html.indexOf('data-testid="plan-review-provenance"'), html.indexOf('Review comment<textarea'));
    expect(provenance).toContain('(assigned mentor)');
    expect(provenance).not.toContain('role="note"');
    // An approval that a later change reset is said to no longer apply.
    const reset = page(
      { id: MENTOR, role: 'builder' },
      { events: [CREATED, PLAN_SAVED, event('plan_reviewed', MENTOR, 6, { decision: 'approved', reviewer_role: 'mentor' })] },
    );
    expect(reset).toContain('This approval no longer applies: the task changed after revision 6, so the plan needs a new sign-off.');
  });

  it('gives candidates no generation, review or editing controls, and no invented coding-run claims', () => {
    const html = page({ id: CANDIDATE, role: 'candidate' });
    expect(html).not.toContain('Generate guidance');
    expect(html).not.toContain('Approve plan');
    expect(html).not.toContain('>Save plan<');
    expect(html.match(/<textarea aria-label="[^"]*"[^>]*readonly=""/g)).toHaveLength(7);
    expect(html).toContain('Builder accounts start coding runs. Each run is visible only to its owner and its reviewer');
    expect(html).not.toContain('No coding runs have been started from this task yet.');
  });

  it('says plainly when the history records a run the viewer cannot list', () => {
    const html = page(
      { id: MENTOR, role: 'builder' },
      {
        task: pageTask({ review_status: 'approved', project_id: 'p1' }),
        events: [CREATED, PLAN_SAVED, event('coding_run_started', OWNER, 8, { run_id: 'hidden-run', attempt_number: 1 })],
      },
    );
    expect(html).toContain('No coding runs that you own or review yet.');
    expect(html).toContain('This task&#x27;s history records a coding run that you neither own nor review.');
    // Its review is not known here because the run is hidden, not because nothing loaded.
    const review = html.slice(html.indexOf('id="station-review"'), html.indexOf('id="station-handover"'));
    expect(review).toContain('Not known here: the run is visible only to its owner and reviewer.');
    expect(review).not.toContain('not loaded');
  });

  const band = (html: string) => html.slice(html.indexOf('data-turn='), html.indexOf('id="station-brief"'));
  const codingRun = (overrides: Partial<TaskCodingRun> = {}): TaskCodingRun => ({
    id: 'run-1',
    owner_id: OWNER,
    reviewer_id: MENTOR,
    revision: 4,
    status: 'accepted_local_review',
    created_at: '2026-12-09T11:00:00Z',
    updated_at: '2026-12-09T12:00:00Z',
    task_ref: 'task:task-1@r6',
    repository_id: 'arithmetic',
    goal: 'Correct the add helpers.',
    task_id: 'task-1',
    project_id: 'p1',
    attempt_number: 1,
    review_decision: 'accept',
    task_revision: 6,
    ...overrides,
  });

  it('asks for a new coding run once the plan changed after the accepted one', () => {
    const OLD: Plan = { ...FILLED, execution_plan: 'Change add() and sub().' };
    const html = page(
      { id: OWNER, role: 'builder' },
      {
        task: pageTask({ review_status: 'approved', project_id: 'p1', revision: 9 }),
        events: [
          CREATED,
          event('plan_edited', OWNER, 2, { plan: OLD }),
          event('plan_reviewed', MENTOR, 3, { decision: 'approved', reviewer_role: 'mentor', self_review: false, plan: OLD }),
          event('project_linked', OWNER, 4, { project_id: 'p1', project_name: 'Arithmetic' }),
          event('coding_run_started', OWNER, 5, { run_id: 'run-1', attempt_number: 1 }),
          event('plan_edited', OWNER, 6, { plan: FILLED }),
          event('plan_reviewed', MENTOR, 7, { decision: 'approved', reviewer_role: 'mentor', self_review: false, plan: FILLED }),
        ],
        runs: { status: 'ready', runs: [codingRun({ task_revision: 4 })] },
      },
    );
    const turn = band(html);
    expect(turn).toContain('data-turn="yours"');
    expect(turn).toContain(
      'Start a coding run from the delivery project. The earlier coding run implements an earlier version of the plan, so it doesn’t count for this one.',
    );
    expect(turn).toMatch(/<button[^>]*>Go to the project<\/button>/);
    expect(turn).not.toContain('Nothing is waiting in Builder');
    expect(html).toContain('Started for an earlier version of the plan, so it doesn’t count for the current one.');
  });

  it('gives the reviewer of a stopped run the turn to reject it or ask for a revision', () => {
    const html = page(
      { id: MENTOR, role: 'builder' },
      {
        task: pageTask({ review_status: 'approved', project_id: 'p1' }),
        events: [CREATED, PLAN_SAVED, event('plan_reviewed', MENTOR, 6, { decision: 'approved', reviewer_role: 'mentor', self_review: false })],
        runs: { status: 'ready', runs: [codingRun({ status: 'test_failed', review_decision: null })] },
      },
    );
    const turn = band(html);
    expect(turn).toContain('data-turn="yours"');
    expect(turn).toContain(
      'Reject this attempt or request a revision. The tests did not pass, so it can’t be accepted. The run owner, Olivia Owner, can also start a revised attempt.',
    );
    expect(turn).toMatch(/<a [^>]*href="\/coding\?run=run-1"[^>]*>Open the coding run<\/a>/);
    const review = html.slice(html.indexOf('id="station-review"'), html.indexOf('id="station-handover"'));
    expect(review).toContain('Your turn: reject this attempt or request a revision.');
    expect(review).toContain('The run owner, Olivia Owner, can also start a revised attempt.');
  });

  it('settles a task marked done: no turn, and only its editors are pointed to the status', () => {
    const done = { task: pageTask({ status: 'done', review_status: 'approved' }) };
    const owner = page({ id: OWNER, role: 'builder' }, done);
    const turn = band(owner);
    expect(turn).toContain('data-turn="none"');
    expect(turn).toContain('>Marked done</h2>');
    expect(turn).toContain('Nothing waits in Builder. To work on it again, change its status in the brief.');
    expect(turn).toMatch(/<button[^>]*>Go to the task status<\/button>/);
    expect(owner).not.toMatch(/data-marker="(your-turn|their-turn|correction|machine)"/);
    expect(owner).toMatch(/<select id="task-status" class="[^"]*scroll-mt-20/);
    const mentor = page({ id: MENTOR, role: 'builder' }, done);
    expect(band(mentor)).toContain('Only the task owner or the assigned builder can reopen it.');
    expect(band(mentor)).not.toContain('<button');
  });

  it('settles an archived task, and offers Restore only to its editors', () => {
    const archived = { task: pageTask({ archived: true }) };
    const mentor = page({ id: MENTOR, role: 'builder' }, archived);
    expect(band(mentor)).toContain('>Archived</h2>');
    expect(band(mentor)).toContain('Only the task owner or the assigned builder can restore it.');
    expect(band(mentor)).not.toContain('<button');
    // The mentor's sign-off waited when the task was archived: no turn is left on the route.
    expect(mentor).not.toMatch(/data-marker="(your-turn|their-turn|correction|machine)"/);
    const owner = page({ id: OWNER, role: 'builder' }, archived);
    expect(band(owner)).toContain('Restore the task to continue its route.');
    expect(band(owner)).toMatch(/<button[^>]*>Go to the brief<\/button>/);
    // The jump target is the Restore task button itself (inside the brief, opened first).
    expect(owner).toMatch(/<button (?=[^>]*id="restore-task")(?=[^>]*scroll-mt-20)[^>]*>Restore task<\/button>/);
  });

  it('points the owner of a task without a mentor to the assignment, and says whose comment it is', () => {
    const noMentor = page(
      { id: OWNER, role: 'builder' },
      { task: pageTask({ mentor_id: null }), people: { ...PEOPLE, mentor: null } },
    );
    expect(band(noMentor)).toMatch(/<button[^>]*>Go to the assignment<\/button>/);
    expect(noMentor).toMatch(/<h3 id="task-assignment" class="[^"]*scroll-mt-20/);
    // Changes requested: the mentor reads her own comment as hers.
    const sentBack = {
      task: pageTask({ review_status: 'changes_requested' }),
      events: [
        CREATED,
        PLAN_SAVED,
        event('plan_reviewed', MENTOR, 6, { decision: 'changes_requested', reviewer_role: 'mentor', self_review: false, comment: 'Name the rollback step.' }),
      ],
    };
    expect(band(page({ id: MENTOR, role: 'builder' }, sentBack))).toContain('Your comment: “Name the rollback step.”');
    expect(band(page({ id: OWNER, role: 'builder' }, sentBack))).toContain('Their comment: “Name the rollback step.”');
  });

  it('asks for a reload while guidance is drafting: the task page does not poll', () => {
    const html = page({ id: OWNER, role: 'builder' }, { task: pageTask({ active_generation_id: 'attempt-1' }) });
    expect(band(html)).toContain('Builder is drafting guidance. Reload to see the outcome.');
    expect(html).not.toContain('updates when it finishes');
  });

  it('opens the brief while there is no plan, and says so without claiming one', () => {
    const html = page({ id: OWNER, role: 'builder' }, { task: pageTask({ plan: null, review_status: 'draft' }), events: [CREATED] });
    expect(html).toMatch(/<details class="[^"]*" open="">/);
    expect(html).toContain('No plan saved yet.');
    expect(html).toContain('No section is written yet.');
    // Generate guidance is the primary action only while there is no plan.
    expect(html).toMatch(/<button class="[^"]*bg-brand-600[^"]*"[^>]*><span[^>]*><svg[^>]*lucide-sparkles/);
    const withPlan = page({ id: OWNER, role: 'builder' });
    expect(withPlan).not.toMatch(/<details class="[^"]*" open="">/);
    expect(withPlan).not.toContain('No plan saved yet.');
    expect(withPlan).toContain('All seven sections are written.');
  });
});
