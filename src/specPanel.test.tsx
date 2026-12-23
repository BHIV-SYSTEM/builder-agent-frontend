// WS15 step A, frontend S-4.2 (architecture A-16): static renders of the Spec tab in each state
// (Direct, the triage question, a draft, waiting for approval, approved by its author, stale,
// readiness FAIL and PASS), the field and label rules, inert Markdown, and ?tab=spec on the task
// page. No jsdom: components render with seed records (renderToStaticMarkup); no server, model or
// browser here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { ApiError, setApiBaseUrl } from './services/api';
import {
  ABANDONED_TEXT,
  ARCHIVED_TEXT,
  CANDIDATE_NOTE,
  LOADING_TEXT,
  PLAN_NOT_APPROVED_TEXT,
  SPEC_DRAFTING_REASON_ID,
  STORIES_TEMPLATE_TEXT,
  SpecPanel,
  UNCERTAIN_TEXT,
  actorName,
  cardBlocks,
  draftConflict,
  draftOutcome,
  failureText,
  specCards,
  startOutcome,
  startSpecAfterChoice,
  type SpecPanelSeed,
} from './components/specs/SpecPanel';
import {
  CHECK_TRACK_AGAIN,
  DIRECT_NOTE,
  NO_DECISION_TEXT,
  QUESTION_TEXT,
  STARTED_FROM_LABEL,
  TRIAGE_READ_ONLY,
  TrackDialog,
  trackChangeText,
} from './components/specs/TriageCard';
import {
  APPLY_EDITS,
  ArtifactEditor,
  CLOSE_EDITOR,
  COPY_EDITS,
  DraftConflict,
  SAVE_DRAFT,
  canApplyTo,
  conflictText,
} from './components/specs/ArtifactEditor';
import { CONFIRM_REACTIVATE, KEEP_ABANDONED, REACTIVATE_SPEC, ReactivateDialog } from './components/specs/ReactivateDialog';
import { BOARD_NOTE, EARLIER_RUN_LINK, START_STORY_RUN } from './components/specs/StoryBoard';
import { NO_FINDINGS_TEXT } from './components/specs/ReadinessCard';
import { ORIGIN_LABELS, SELF_APPROVED_LABEL, STALE_LABEL, TRACK_LABELS } from './components/specs/labels';
import { normalizeDocument } from './components/specs/editing';
import { TaskWorkspace } from './pages/TaskDetailPage';
import type {
  ArtifactEntry,
  SpecConfig,
  SpecState,
  StoryEntry,
  StorySetView,
  TriageView,
  VersionSummary,
  VersionView,
} from './types/specs';
import { emptyPlan, type BuilderTask, type Registry } from './types/tasks';
import type { TaskPeople } from './types/users';

const mockAuth = vi.fn();
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockAuth() }));
afterEach(() => {
  vi.unstubAllGlobals();
  setApiBaseUrl('');
});

const OWNER = 'owner-0001';
const MENTOR = 'mentor-0002';
const READER = 'reader-0003';
const SHA = 'b'.repeat(64);
const OFF_TEXT = 'Model drafting is off on this server. Use a template draft.';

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
const button = (label: string) => new RegExp(`<button[^>]*>${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</button>`);
const disabledButton = (label: string) => new RegExp(`<button[^>]*disabled=""[^>]*>${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</button>`);

const config = (available = false): SpecConfig => ({
  enabled: true,
  drafting: available
    ? { available: true, reason: null, budget_remaining: 3 }
    : { available: false, reason: { code: 'spec_drafting_off', text: OFF_TEXT }, budget_remaining: 0 },
  packet: { soft: 6000, hard: 12000 },
  rules_version: '2026-12-22.1',
});
const decision = (overrides: Partial<TriageView> = {}): TriageView => ({
  id: 'tri-1',
  task_id: 'task-1',
  input_sha256: SHA,
  rules_version: '2026-12-22.1',
  score: 1,
  margin: 3,
  rule_track: 'direct',
  signals: [],
  question: false,
  options: ['direct', 'light', 'full'],
  final_track: 'direct',
  decided_by: 'rules',
  override_reason: null,
  created_by: OWNER,
  created_at: '2026-12-23T09:00:00Z',
  model_call_estimate: { full: 5, light: 2, epics: null, epics_assumed: true, basis: 'One model call per AI draft.' },
  ...overrides,
});
const version = (overrides: Partial<VersionSummary> = {}): VersionSummary => ({
  id: 'ver-req-1',
  spec_id: 'spec-1',
  kind: 'requirements',
  epic_key: '',
  version: 1,
  status: 'draft',
  origin: 'template',
  provider: null,
  content_sha256: SHA,
  revision: 1,
  stale: false,
  stale_reasons: [],
  lint: { errors: 0, warnings: 1 },
  required_roles: ['editor'],
  approvals: [],
  author_ids: [OWNER],
  created_by: OWNER,
  created_at: '2026-12-23T09:00:00Z',
  updated_at: '2026-12-23T09:00:00Z',
  ...overrides,
});
const entry = (latest: VersionSummary, approved: VersionSummary | null = null): ArtifactEntry => ({
  kind: latest.kind,
  epic_key: latest.epic_key,
  latest,
  approved,
});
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
  waves: { by_story: { 'S-1.1': 1 }, order: [['S-1.1']], external: [], cycle: [] },
  stories: [story('S-1.1')],
  dropped: [],
  ...overrides,
});
const state = (overrides: Partial<SpecState> = {}): SpecState => ({
  schema_version: 'spec-state/1.0',
  as_of: '2026-12-23T09:00:00Z',
  task: { id: 'task-1', title: 'Calculator', plan_approved: true, plan_sha256: SHA },
  spec: {
    id: 'spec-1',
    task_id: 'task-1',
    track: 'light',
    status: 'active',
    revision: 3,
    triage_id: 'tri-2',
    task_plan_sha256: SHA,
    created_by: OWNER,
    created_at: '2026-12-23T09:00:00Z',
    updated_at: '2026-12-23T09:00:00Z',
    plan_current: true,
  },
  track: 'light',
  triage: {
    spec_decision: decision({ id: 'tri-2', final_track: 'light', decided_by: 'user', override_reason: 'Two modules change.' }),
    latest: null,
  },
  artifacts: [],
  story_sets: [],
  next_actions: [],
  counts: null,
  model_call_estimate: { full: 5, light: 2, epics: null, epics_assumed: true, basis: 'One model call per AI draft.' },
  ...overrides,
});
const approval = (user: string, role: string, selfAuthored: boolean) => ({
  user_id: user,
  role,
  decision: 'approve',
  sha256: SHA,
  self_authored: selfAuthored,
  note: null,
  at: '2026-12-23T10:00:00Z',
});

function panel(
  initial: SpecPanelSeed,
  props: { canEdit?: boolean; archived?: boolean; isMentor?: boolean; nameOf?: (accountId: string) => string | null } = {},
  viewer: { id: string; role: 'builder' | 'candidate' } = { id: OWNER, role: 'builder' },
) {
  mockAuth.mockReturnValue({ user: { email: `${viewer.id}@example.com`, full_name: null, ...viewer } });
  return renderToStaticMarkup(
    <SpecPanel
      taskId="task-1"
      canEdit={props.canEdit ?? true}
      archived={props.archived ?? false}
      isMentor={props.isMentor}
      nameOf={props.nameOf}
      initial={initial}
    />,
  ).replace(/<!-- -->/g, '');
}

describe('Spec panel states (S-4.2 AC-1)', () => {
  it('shows Direct with no spec, the rules check for a task editor and a note for everyone else', () => {
    const html = panel({ config: config(), triage: { latest: null, history: [] }, state: null });
    const words = text(html);
    expect(words).toContain(TRACK_LABELS.direct);
    expect(words).toContain(NO_DECISION_TEXT);
    expect(words).toContain(DIRECT_NOTE);
    expect(html).toMatch(button('Check the track'));
    expect(html).toMatch(button('Use a different track'));
    expect(html).not.toContain('Start the light spec');
    // No spec, so no artifact cards and no Draft with AI.
    expect(html).not.toContain('Draft with AI');
    const reader = panel({ config: config(), triage: { latest: null, history: [] }, state: null }, { canEdit: false }, { id: READER, role: 'builder' });
    expect(reader).not.toContain('Check the track');
    expect(text(reader)).toContain(TRIAGE_READ_ONLY);
    // A rules decision of Direct reads the same: no spec, no model call.
    const decided = panel({ config: config(), triage: { latest: decision(), history: [decision()] }, state: null });
    expect(text(decided)).toContain(TRACK_LABELS.direct);
    expect(text(decided)).toContain('Chosen by the rules.');
    expect(decided).not.toMatch(button('Check the track'));
    // IR-1: with a decision and no spec, the rules can run again (the way out of 409 triage_outdated).
    expect(decided).toMatch(button(CHECK_TRACK_AGAIN));
    const light = decision({ rule_track: 'light', final_track: 'light' });
    const outdated = panel({ config: config(), triage: { latest: light, history: [light] }, state: null });
    expect(outdated).toMatch(button('Start the light spec'));
    expect(outdated).toMatch(button(CHECK_TRACK_AGAIN));
    expect(outdated.indexOf(`>${CHECK_TRACK_AGAIN}</button>`)).toBeGreaterThan(outdated.indexOf('>Start the light spec</button>'));
    const readerDecided = panel({ config: config(), triage: { latest: light, history: [light] }, state: null }, { canEdit: false }, { id: READER, role: 'builder' });
    expect(readerDecided).not.toContain(CHECK_TRACK_AGAIN);
  });

  it('asks the triage question with the three tracks, the rules track first, and shows the full track estimate', () => {
    const asking = decision({
      rule_track: 'light',
      final_track: 'light',
      score: 4,
      margin: 1,
      question: true,
      options: ['light', 'direct', 'full'],
      signals: [{ id: 'new_module', weight: 2, count: 1, matched: ['new service'] }],
    });
    const html = panel({ config: config(), triage: { latest: asking, history: [asking] }, state: null });
    const words = text(html);
    expect(words).toContain(QUESTION_TEXT);
    const at = (label: string) => html.indexOf(`>${label}</button>`);
    expect(at(TRACK_LABELS.light)).toBeGreaterThan(-1);
    expect(at(TRACK_LABELS.light)).toBeLessThan(at(TRACK_LABELS.direct));
    expect(at(TRACK_LABELS.direct)).toBeLessThan(at(TRACK_LABELS.full));
    expect(words).toContain("(the rules' track)");
    expect(words).toContain('New module: counted 1 × weight 2 (matched new service )');
    expect(words).toContain('the full track takes about 5 model calls');
    // While the rules ask, the person answers the question; no separate start button.
    expect(html).not.toContain('Start the light spec');
    // A person's recorded override is not asked again: it offers to start that spec.
    const chosen = decision({ rule_track: 'light', final_track: 'full', question: true, decided_by: 'user', override_reason: 'Needs an architecture.' });
    const started = panel({ config: config(), triage: { latest: chosen, history: [chosen] }, state: null });
    expect(started).not.toContain(QUESTION_TEXT.slice(0, 30));
    expect(started).toMatch(button('Start the full spec'));
    expect(text(started)).toContain('Chosen by a person. Reason: Needs an architecture.');
  });

  it('shows a draft with Edit draft and Send for approval, and the honest drafting-off reason', () => {
    const html = panel({
      config: config(),
      triage: { latest: null, history: [] },
      state: state({ artifacts: [entry(version())], next_actions: ['Propose the requirements (version 1).'] }),
    });
    const words = text(html);
    expect(words).toContain(TRACK_LABELS.light);
    expect(words).toContain('Chosen by a person. Reason: Two modules change.');
    expect(words).toContain('Propose the requirements (version 1).');
    // A spec exists: the track changes only through the reasoned dialog (IR-1 is for no spec).
    expect(html).not.toContain(CHECK_TRACK_AGAIN);
    expect(html).toMatch(/<h4[^>]*>Requirements<\/h4>/);
    expect(words).toContain('Version 1 Draft');
    expect(words).toContain(ORIGIN_LABELS.template);
    expect(words).toContain('EARS lint: 0 errors, 1 warning.');
    expect(html).toContain(`data-digest="${SHA}"`);
    expect(html).toMatch(button('Edit draft'));
    expect(html).toMatch(button('Send for approval'));
    // The stories card waits for approved requirements; Draft with AI waits for the operator.
    expect(html).toMatch(disabledButton('Start from template'));
    expect(words).toContain(STORIES_TEMPLATE_TEXT);
    expect(html).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-describedby="${SPEC_DRAFTING_REASON_ID}"[^>]*>Draft with AI</button>`));
    expect(words).toContain(`Draft with AI: ${OFF_TEXT}`);
  });

  it('shows a version waiting for approval with Approve and Reject for its approvers only', () => {
    const proposed = version({ status: 'proposed', revision: 2 });
    const seed = { config: config(), triage: { latest: null, history: [] }, state: state({ artifacts: [entry(proposed)] }) };
    const editor = panel(seed);
    expect(text(editor)).toContain('Version 1 Waiting for approval');
    expect(editor).toMatch(button('Approve version 1'));
    expect(editor).toMatch(button('Reject version 1'));
    expect(text(editor)).toContain('Needs approval by a task editor.');
    // Another builder who is neither a task editor nor a required mentor only reads it.
    const reader = panel(seed, { canEdit: false }, { id: READER, role: 'builder' });
    expect(reader).not.toContain('Approve version 1');
    expect(text(reader)).toContain('Waiting for its approvers.');
    // The mentor of a full-track requirements version is asked too (REQ-12).
    const mentorVersion = version({ status: 'proposed', required_roles: ['editor', 'mentor'], approvals: [approval(OWNER, 'editor', true)] });
    const fullSeed = {
      config: config(),
      triage: { latest: null, history: [] },
      state: state({ track: 'full', spec: { ...state().spec, track: 'full' }, artifacts: [entry(mentorVersion)] }),
    };
    const mentor = panel(fullSeed, { canEdit: false, isMentor: true }, { id: MENTOR, role: 'builder' });
    expect(mentor).toMatch(button('Approve version 1'));
    expect(text(mentor)).toContain('A task editor approved it as its author');
    // The owner already decided: no second decision is offered.
    const owner = panel(fullSeed);
    expect(owner).not.toContain('Approve version 1');
    expect(text(owner)).toContain('You approved this version. Needs approval by a task editor and the task mentor.');
  });

  it('labels a version approved only by its author, and a stale version, never in green', () => {
    const selfApproved = version({ status: 'approved', revision: 3, approvals: [approval(OWNER, 'editor', true)] });
    const html = panel({ config: config(), triage: { latest: null, history: [] }, state: state({ artifacts: [entry(selfApproved, selfApproved)] }) });
    expect(text(html)).toContain(SELF_APPROVED_LABEL);
    expect(html).toMatch(/<span class="[^"]*amber[^"]*">Approved by its author \(not independent review\)<\/span>/);
    const stale = version({ status: 'approved', revision: 3, stale: true, stale_reasons: ['task_plan'], approvals: [approval(MENTOR, 'mentor', false)] });
    const staleHtml = panel({ config: config(), triage: { latest: null, history: [] }, state: state({ artifacts: [entry(stale, stale)] }) });
    const words = text(staleHtml);
    expect(words).toContain(STALE_LABEL);
    expect(words).toContain('Changed since the task plan.');
    expect(words).toContain('Version 1 Approved');
    for (const output of [html, staleHtml]) expect(output).not.toContain('emerald');
  });

  it('shows readiness FAIL and PASS with findings and waves, and green only for an accepted story', () => {
    const failing = storySet({
      readiness: {
        verdict: 'FAIL',
        findings: [
          { code: 'no_planned_files', severity: 'FAIL', message: 'S-1.1 has no planned files.', refs: ['S-1.1'] },
          { code: 'ears_warnings', severity: 'CONCERNS', message: 'The EARS lint has findings on REQ-1.', refs: ['REQ-1'] },
        ],
      },
    });
    const base = { config: config(), triage: { latest: null, history: [] } };
    const fail = panel({ ...base, state: state({ story_sets: [failing] }) });
    expect(fail).toMatch(/<h4[^>]*>Readiness<\/h4><span class="[^"]*rose[^"]*">FAIL<\/span>/);
    expect(text(fail)).toContain('S-1.1 has no planned files.');
    expect(text(fail)).toContain('The EARS lint has findings on REQ-1.');
    expect(text(fail)).toContain('Waves: 1: S-1.1');
    // Start story run stays in place, disabled, pointing at the story key and its reasons.
    expect(fail).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="spec-story-S-1-1 spec-story-S-1-1-blockers"[^>]*>(?:(?!<\/button>).)*Start story run<\/button>/);
    expect(fail).toMatch(/<ul id="spec-story-S-1-1-blockers"[^>]*><li>The story set&#x27;s readiness check fails. Resolve its findings first.<\/li><\/ul>/);
    expect(fail).not.toContain('href="#/coding?task=task-1&amp;story=S-1.1"');

    const pass = panel({ ...base, state: state({ story_sets: [storySet()] }) });
    expect(pass).toMatch(/<h4[^>]*>Readiness<\/h4><span class="[^"]*surface[^"]*">PASS<\/span>/);
    expect(text(pass)).toContain(NO_FINDINGS_TEXT);
    expect(text(pass)).toContain(BOARD_NOTE);
    expect(text(pass)).toContain('Size M · risk medium · packet about 840 tokens');
    expect(pass).toMatch(new RegExp(`<a href="#/coding\\?task=task-1&amp;story=S-1.1"[^>]*>(?:(?!</a>).)*${START_STORY_RUN}</a>`));
    for (const output of [fail, pass]) expect(output).not.toContain('emerald');

    const accepted = panel({ ...base, state: state({ story_sets: [storySet({ stories: [story('S-1.1', { status: 'accepted', run_id: 'run-9' })] })] }) });
    expect(accepted.match(/bg-emerald-500\/15/g)).toHaveLength(1);
    expect(accepted).toMatch(/<span class="[^"]*emerald[^"]*">Accepted<\/span>/);
    expect(accepted).toContain('href="#/coding?run=run-9"');
  });

  it('shows the off state, the loading line and a candidate note in the server or page words', () => {
    expect(text(panel({ config: config(), triage: null, state: null }))).toContain(TRACK_LABELS.direct);
    mockAuth.mockReturnValue({ user: { id: OWNER, role: 'builder', email: 'o@example.com' } });
    expect(text(renderToStaticMarkup(<SpecPanel taskId="task-1" canEdit />))).toContain(LOADING_TEXT);
    const candidate = panel({ config: config(), triage: null, state: null }, {}, { id: 'cand-1', role: 'candidate' });
    expect(text(candidate)).toContain(CANDIDATE_NOTE);
    expect(candidate).not.toContain('Track');
    const abandoned = panel({ config: config(), triage: null, state: state({ spec: { ...state().spec, status: 'abandoned' }, artifacts: [entry(version())] }) });
    expect(text(abandoned)).toContain(ABANDONED_TEXT);
    expect(abandoned).toMatch(disabledButton('Edit draft'));
    const unplanned = panel({ config: config(), triage: null, state: state({ task: { ...state().task, plan_approved: false } }) });
    expect(text(unplanned)).toContain(PLAN_NOT_APPROVED_TEXT);
    expect(unplanned).toMatch(disabledButton('Start from template'));
  });
});

describe('fields and labels (S-4.2 AC-2)', () => {
  const fullView = (kind: VersionView['kind'], content: unknown, epic = ''): VersionView => ({
    ...version({ id: `ver-${kind}`, kind, epic_key: epic }),
    content: normalizeDocument(kind, content, epic),
    markdown: `# ${kind}\n`,
  });
  const docs: [VersionView['kind'], unknown][] = [
    [
      'brief',
      {
        problem: 'Sums are wrong.',
        users: ['Builders'],
        objectives: [{ id: 'OBJ-1', text: 'Correct sums', target: '100% of fixtures' }],
        constraints: ['No new dependency'],
        out_of_scope: ['Division'],
        questions: [{ id: 'Q-1', text: 'Which locale?', blocking: true, answer: '' }],
      },
    ],
    [
      'requirements',
      {
        summary: 'Calculator',
        requirements: [{ id: 'REQ-1', pattern: 'ubiquitous', text: 'The calculator shall add.', priority: 'must' }],
        invariants: [{ id: 'INV-1', kind: 'never', text: 'Never round silently.' }],
        checks: [{ id: 'CHK-1', text: 'Unit tests pass.', method: 'test' }],
        out_of_scope: ['Division'],
        questions: [{ id: 'Q-1', text: 'Which locale?', blocking: false, answer: 'en' }],
        epics: [{ key: 'E-1', title: 'Arithmetic', goal: 'Add and subtract.', traces: ['REQ-1'] }],
      },
    ],
    [
      'architecture',
      {
        overview: 'One module.',
        external_systems: [{ name: 'None', purpose: 'Offline.' }],
        components: [{ id: 'C-1', name: 'calculator', responsibility: 'Math.', paths: ['calculator.py'] }],
        data_changes: [{ entity: 'None', change: 'No data.' }],
        interfaces: [{ name: 'add', kind: 'module', change: 'Fixed.' }],
        decisions: [{ id: 'D-1', title: 'Keep floats', context: 'Inputs are floats.', options: ['floats', 'decimals'], decision: 'Floats.', consequences: 'Rounding.', status: 'accepted' }],
        risks: [{ id: 'R-1', text: 'Overflow.', likelihood: 'low', impact: 'medium', mitigation: 'Bounds.' }],
      },
    ],
    [
      'stories',
      {
        stories: [
          {
            key: 'S-1.1',
            title: 'Add',
            statement: 'Add numbers.',
            traces: ['REQ-1'],
            enabling_reason: '',
            arch_refs: ['C-1'],
            acceptance: [{ id: 'AC-1', pattern: 'ubiquitous', text: 'The calculator shall add.', verification: 'test', test_hint: '' }],
            planned_files: [{ path: 'calculator.py', change: 'modify', why: 'Fix add.' }],
            depends_on: [],
            size: 'S',
            risk: 'low',
            notes: '',
          },
        ],
        dropped: [{ key: 'S-1.2', reason: 'Merged into S-1.1.' }],
      },
    ],
  ];

  it('wraps every editor field of each kind in a label and uses no textarea[aria-label]', () => {
    for (const [kind, content] of docs) {
      const html = renderToStaticMarkup(<ArtifactEditor version={fullView(kind, content)} onSave={async () => {}} onClose={() => {}} />);
      expect(fieldCount(html)).toBeGreaterThan(5);
      expect(unlabelled(html)).toEqual([]);
      expect(html).not.toMatch(/<textarea[^>]*\saria-label=/);
      expect(html).toContain(`>${SAVE_DRAFT}</button>`);
      expect(html).toContain(`>${CLOSE_EDITOR}</button>`);
      // A valid document can be saved.
      expect(html).not.toMatch(disabledButton(SAVE_DRAFT));
    }
  });

  it('reorders with buttons, offers Add for nested lists and blocks Save with the client checks', () => {
    const [, content] = docs[3];
    const html = renderToStaticMarkup(<ArtifactEditor version={fullView('stories', content)} onSave={async () => {}} onClose={() => {}} />);
    expect(html).toContain('aria-label="Move story S-1.1 up"');
    expect(html).toContain('aria-label="Remove story S-1.1, planned file 1"');
    expect(html).toContain('>Add a planned file to story S-1.1</button>');
    expect(html).toContain('>Add an acceptance criterion to story S-1.1</button>');
    expect(html).toContain('>Add a story</button>');
    expect(html).not.toMatch(/draggable/);
    const broken = renderToStaticMarkup(
      <ArtifactEditor version={fullView('requirements', { summary: '', requirements: [] })} onSave={async () => {}} onClose={() => {}} />,
    );
    expect(text(broken)).toContain('Fix these before saving: Summary is empty. Requirements: at least 1 requirement.');
    expect(broken).toMatch(disabledButton(SAVE_DRAFT));
  });

  it('asks the reason for another track inside labels, with the estimate beside the full track', () => {
    const html = renderToStaticMarkup(
      <TrackDialog
        current="direct"
        choices={['light', 'full']}
        preset="light"
        estimate={{ full: 5, light: 2, epics: null, epics_assumed: true, basis: '' }}
        existingSpec={false}
        onConfirm={async () => {}}
        onClose={() => {}}
      />,
    );
    expect(fieldCount(html)).toBe(3);
    expect(unlabelled(html)).toEqual([]);
    expect(html).not.toMatch(/<textarea[^>]*\saria-label=/);
    expect(html).toMatch(/<input type="radio" name="spec-track"[^>]*checked=""[^>]*value="light"/);
    expect(html).not.toMatch(/<input type="radio" name="spec-track"[^>]*checked=""[^>]*value="full"/);
    expect(text(html)).toContain('the full track takes about 5 model calls');
    expect(html).toMatch(disabledButton('Record this track'));
    expect(text(html)).toContain('Give a reason of 5 to 1000 characters.');
    expect(html).toContain('>Keep the current track</button>');
  });

  it('renders no unlabelled field and no textarea[aria-label] in any panel state', () => {
    const base = { config: config(), triage: { latest: null, history: [] } };
    for (const seed of [
      { ...base, state: null },
      { ...base, state: state({ artifacts: [entry(version())], story_sets: [storySet()] }) },
    ]) {
      const html = panel(seed);
      expect(unlabelled(html)).toEqual([]);
      expect(html).not.toMatch(/<textarea[^>]*\saria-label=/);
    }
  });
});

describe('inert text (S-4.2 AC-3)', () => {
  it('renders Markdown and model-written document text only as text inside pre elements', () => {
    const hostile = '# Requirements\n\n<script>alert("x")</script> **REQ-1** <img src=x onerror=alert(1)>';
    const latest = version({ origin: 'model', provider: 'gemini' });
    const view: VersionView = { ...latest, markdown: hostile, content: normalizeDocument('requirements', { summary: 'x' }) };
    const html = panel({
      config: config(),
      triage: { latest: null, history: [] },
      versions: [view],
      state: state({
        artifacts: [entry(latest)],
        story_sets: [
          storySet({
            stories: [story('S-1.1', { title: '<b>Calculator</b> & **co**' })],
            dropped: [{ key: 'S-1.2', reason: '<i>merged</i>', status: 'dropped' }],
          }),
        ],
      }),
    });
    expect(html).not.toMatch(/<script|<img|<b>|<i>/);
    expect(text(html)).toContain(ORIGIN_LABELS.model);
    const escaped = ['&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; **REQ-1**', '&lt;b&gt;Calculator&lt;/b&gt; &amp; **co**', '&lt;i&gt;merged&lt;/i&gt;'];
    for (const value of escaped) {
      const at = html.indexOf(value);
      expect(at).toBeGreaterThan(-1);
      // Each occurs once, inside a <pre class="... whitespace-pre-wrap ...">.
      expect(html.indexOf(value, at + 1)).toBe(-1);
      const open = html.lastIndexOf('<pre', at);
      expect(open).toBeGreaterThan(-1);
      expect(html.slice(open, at)).toMatch(/^<pre class="[^"]*whitespace-pre-wrap[^"]*">[^<]*$/);
      expect(html.indexOf('</pre>', at)).toBeLessThan(html.indexOf('<', at + value.length) + 1);
    }
  });
});

describe('the task page Spec tab (S-4.2 AC-4)', () => {
  const PEOPLE: TaskPeople = {
    creator: { id: OWNER, email: 'olivia@example.com', display_name: 'Olivia Owner', role: 'builder' },
    assignee: null,
    mentor: { id: MENTOR, email: 'priya@example.com', display_name: 'Priya Rao', role: 'builder' },
  } as TaskPeople;
  const task: BuilderTask = {
    id: 'task-1',
    title: 'Fix arithmetic addition',
    description: 'Correct the add helpers.',
    owner: 'Fixture',
    module_ids: ['m1'],
    due_date: null,
    creator_id: OWNER,
    assignee_id: null,
    mentor_id: MENTOR,
    status: 'in_progress',
    archived: false,
    revision: 7,
    plan: { ...emptyPlan(), task_understanding: 'Fix add.', execution_plan: 'Change add() only.' },
    review_status: 'approved',
    active_generation_id: null,
    project_id: null,
    created_at: '2026-12-08T09:00:00Z',
    updated_at: '2026-12-09T16:32:00Z',
  } as BuilderTask;
  const registry = {
    registry_version: 'fixture',
    schema_version: '1',
    scope: 'demo',
    modules: [
      {
        id: 'm1',
        name: 'Builder workflow',
        purpose: 'Tasks',
        current_state: 'LOCAL_IMPLEMENTATION',
        owner: 'Fixture owner',
        owner_source: 'registry',
        verification: 'local',
        inputs: [],
        outputs: [],
        dependencies: [],
        boundaries: [],
      },
    ],
  } as Registry;
  const page = (location: string) => {
    mockAuth.mockReturnValue({ user: { id: OWNER, role: 'builder', email: 'olivia@example.com', full_name: null } });
    return renderToStaticMarkup(
      <StaticRouter location={location}>
        <TaskWorkspace id="task-1" seed={{ task, registry, people: PEOPLE, events: [], runs: { status: 'ready', runs: [] }, projects: [] }} />
      </StaticRouter>,
    ).replace(/<!-- -->/g, '');
  };

  it('opens the Spec tab when ?tab=spec is in the task URL, and keeps Evidence & mentoring as the default', () => {
    const linked = page('/tasks/task-1?tab=spec');
    expect(linked).toMatch(/<button[^>]*role="tab" id="tab-spec" aria-selected="true" aria-controls="panel-spec"[^>]*>Spec<\/button>/);
    expect(linked).toMatch(/id="panel-spec" role="tabpanel" aria-labelledby="tab-spec"/);
    expect(text(linked)).toContain(LOADING_TEXT);
    expect(linked).toMatch(/<h3 id="spec-title"[^>]*>Spec<\/h3>/);
    // The page keeps exactly its seven plan textareas with an aria-label (the foundation check).
    expect(linked.match(/<textarea aria-label="/g)).toHaveLength(7);

    const plain = page('/tasks/task-1');
    expect(plain).toMatch(/<button[^>]*role="tab" id="tab-spec" aria-selected="false"[^>]*>Spec<\/button>/);
    expect(plain).toMatch(/<button[^>]*role="tab" id="tab-records" aria-selected="true"/);
    expect(plain).not.toContain(LOADING_TEXT);
    expect(page('/tasks/task-1?tab=documents')).toMatch(/id="tab-records" aria-selected="true"/);
  });
});

describe('panel rules', () => {
  it('lists the cards in work order for each track', () => {
    const light = specCards(state(), []);
    expect(light.map((card) => card.kind)).toEqual(['requirements', 'stories']);
    const brief = specCards(state({ artifacts: [entry(version({ kind: 'brief', id: 'b' }))] }), []);
    expect(brief.map((card) => card.kind)).toEqual(['brief', 'requirements', 'stories']);
    const full = specCards(
      state({ track: 'full', artifacts: [entry(version({ kind: 'stories', epic_key: 'E-3', id: 's3' }))] }),
      ['E-1', 'E-2'],
    );
    expect(full.map((card) => `${card.kind}${card.epic_key ? `@${card.epic_key}` : ''}`)).toEqual([
      'brief',
      'requirements',
      'architecture',
      'stories@E-1',
      'stories@E-2',
      'stories@E-3',
    ]);
    expect(full[0].optional).toBe(true);
  });

  it('gives each blocked control its reason, the server reason for drafting', () => {
    const blocks = cardBlocks({ entry: { kind: 'stories' }, state: state(), config: config(), canEdit: false, archived: false });
    expect(blocks.write).toBe('Only the task creator or its assigned builder can change this spec.');
    expect(blocks.decide).toBeNull();
    expect(blocks.template).toBe(STORIES_TEMPLATE_TEXT);
    expect(blocks.drafting).toEqual({ text: OFF_TEXT, id: SPEC_DRAFTING_REASON_ID });
    expect(cardBlocks({ entry: { kind: 'requirements' }, state: state(), config: config(true), canEdit: true, archived: true })).toMatchObject({
      write: 'Restore the archived task first.',
      decide: 'Restore the archived task first.',
      template: null,
      drafting: null,
    });
  });

  it('words failures with their refs and says when an outcome is not confirmed', () => {
    const ears = new ApiError(409, 'Fix the EARS errors before proposing this version.', { code: 'ears_errors', refs: ['REQ-2', 'S-1.1/AC-1'] });
    expect(failureText(ears)).toBe('Fix the EARS errors before proposing this version. (REQ-2, S-1.1/AC-1)');
    expect(failureText(new ApiError(500, 'Internal Server Error', {}))).toBe(`Internal Server Error ${UNCERTAIN_TEXT}`);
    expect(failureText(new ApiError(503, OFF_TEXT, { code: 'spec_drafting_off' }))).toBe(OFF_TEXT);
    const invalid = new ApiError(422, 'The requirements document does not match its schema.', {
      code: 'spec_document_invalid',
      fields: [['content', 'requirements', 0, 'text'], ['content', 'summary']],
    });
    expect(failureText(invalid)).toBe('The requirements document does not match its schema. Fields: requirements.0.text, summary.');
    const attempt = { id: 'a', spec_id: 's', kind: 'requirements', epic_key: '', error_code: null, provider: null, model: null, base_revision: 1, input_sha256: null, artifact_id: null, tokens_used: null, duration_ms: null, created_by: OWNER, created_at: null, finished_at: null };
    expect(draftOutcome({ attempt: { ...attempt, status: 'failed', text: 'The model draft did not match. Nothing was stored.' }, artifact: null }, 'Requirements')).toEqual({
      tone: 'error',
      text: 'Requirements: The model draft did not match. Nothing was stored.',
    });
    expect(draftOutcome({ attempt: { ...attempt, status: 'succeeded', text: null }, artifact: null }, 'Requirements').tone).toBe('notice');
  });

  it('shows the new refusals in the server words and does not repeat refs the words already name', () => {
    const duplicate = new ApiError(
      409,
      "Story keys must be unique across the spec's epics; another epic's stories already use S-1.1 and S-1.2. Rename them first.",
      { code: 'duplicate_story_key', refs: ['S-1.1', 'S-1.2'] },
    );
    expect(failureText(duplicate)).toBe(duplicate.message);
    // A ref is named only as a whole token: S-1.1 in the words does not name S-1.10.
    const partly = new ApiError(409, 'Another epic already uses S-1.1.', { code: 'duplicate_story_key', refs: ['S-1.1', 'S-1.10'] });
    expect(failureText(partly)).toBe('Another epic already uses S-1.1. (S-1.10)');
    for (const [code, words] of [
      ['kind_not_in_track', 'A light spec has no architecture. Switch the spec to the full track first.'],
      ['version_superseded', 'A newer version of this artifact is approved, so this one can no longer be decided.'],
      ['dependency_not_accepted', 'Story S-1.1 has no accepted run of its current content with real evidence on this repository yet.'],
    ])
      expect(failureText(new ApiError(409, words, { code }))).toBe(words);
  });
});

// ---------------------------------------------------------------- review fixes FE-1 to FE-6 and the D-A11 to D-A16 states

const PANEL_API = 'http://spec-panel.test/api/v1';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
/** Answers in order; the last one repeats. */
const answers = (...replies: (() => Response | Promise<Response>)[]) => {
  const queue = [...replies];
  return vi.fn((_url: string, _init?: RequestInit) => Promise.resolve().then(queue.length > 1 ? queue.shift()! : queue[0]));
};
const offline = () => Promise.reject(new TypeError('offline'));
const stateBody = (track: 'light' | 'full' = 'light') => ({
  schema_version: 'spec-state/1.0',
  spec: { id: 'spec-9', task_id: 'task-9', track, status: 'active', revision: 1 },
  task: {},
  triage: {},
  artifacts: [],
  story_sets: [],
  next_actions: [],
});

describe('FE-1: a failed start after "Use a different track" says only what is known', () => {
  it('says "did not start" only for a definite refusal', () => {
    const refusal = new ApiError(409, 'The task changed since its triage. Check the track again.', { code: 'triage_outdated' });
    expect(startOutcome('light', refusal)).toEqual({
      tone: 'error',
      text: 'Your choice of the light track is recorded, but the spec did not start: The task changed since its triage. Check the track again.',
    });
    // An open outcome is decided after the reload, from whether the task has a spec.
    const lost = new ApiError(0, 'Network failure. Its outcome may still be pending; reload or retry the same instruction to check it.');
    const started = startOutcome('full', lost, { spec: { track: 'full' } } as unknown as SpecState);
    expect(started.tone).toBe('notice');
    expect(started.text).toBe(
      `Your choice of the full track is recorded. Starting the spec had no final answer (${lost.message}); read again, the task now has a spec: ${TRACK_LABELS.full}.`,
    );
    const none = startOutcome('light', new ApiError(500, 'Internal Server Error', {}), null);
    expect(none).toEqual({
      tone: 'error',
      text: 'Your choice of the light track is recorded. Starting the spec had no final answer (Internal Server Error); read again, the task has no spec yet. Start it again from the Track card.',
    });
    const unknown = startOutcome('light', new ApiError(503, 'Database is unavailable.', { code: 'storage_unavailable' }), undefined);
    expect(unknown.tone).toBe('error');
    expect(unknown.text).toContain('the spec could not be read again, so whether it started is not confirmed.');
    for (const message of [started, none, unknown]) {
      expect(message.text).not.toContain('did not start');
      expect(message.text).not.toContain(UNCERTAIN_TEXT);
    }
  });

  it('reads the task spec again after an open outcome, and not after a definite refusal (stubbed fetch)', async () => {
    setApiBaseUrl(PANEL_API);
    const refused = answers(() => json({ detail: 'The task changed since its triage. Check the track again.', code: 'triage_outdated' }, 409));
    vi.stubGlobal('fetch', refused);
    const definite = await startSpecAfterChoice('task-a', 'light', 'tri-a');
    expect(definite).toMatchObject({ tone: 'error', text: expect.stringContaining('but the spec did not start') });
    expect(refused).toHaveBeenCalledTimes(1);

    const recorded = answers(() => json({ detail: 'Internal Server Error' }, 500), () => json({ spec: stateBody() }));
    vi.stubGlobal('fetch', recorded);
    const found = await startSpecAfterChoice('task-b', 'light', 'tri-b');
    expect(found).toMatchObject({ tone: 'notice', text: expect.stringContaining(`read again, the task now has a spec: ${TRACK_LABELS.light}.`) });
    expect(recorded.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${url}`)).toEqual([
      `POST ${PANEL_API}/specs`,
      `GET ${PANEL_API}/specs?task_id=task-b`,
    ]);

    vi.stubGlobal('fetch', answers(offline, () => json({ spec: null })));
    expect(await startSpecAfterChoice('task-c', 'full', 'tri-c')).toMatchObject({ tone: 'error', text: expect.stringContaining('the task has no spec yet') });
    vi.stubGlobal('fetch', answers(() => json({ detail: 'Internal Server Error' }, 500), offline));
    expect(await startSpecAfterChoice('task-d', 'full', 'tri-d')).toMatchObject({ tone: 'error', text: expect.stringContaining('whether it started is not confirmed') });
    vi.stubGlobal('fetch', answers(() => json(stateBody(), 201)));
    expect(await startSpecAfterChoice('task-e', 'light', 'tri-e')).toBe(`${TRACK_LABELS.light} is recorded as your choice and the spec is started.`);
  });
});

describe('FE-2: "Needs approval by" only while a version waits', () => {
  it('words a decided version as the rule and keeps "Needs approval by" for drafts and proposed versions', () => {
    const base = { config: config(), triage: { latest: null, history: [] } };
    const approvedVersion = version({ status: 'approved', revision: 3, approvals: [approval(MENTOR, 'editor', false)] });
    const approvedHtml = text(panel({ ...base, state: state({ artifacts: [entry(approvedVersion, approvedVersion)] }) }));
    expect(approvedHtml).toContain('Required approvers: a task editor.');
    expect(approvedHtml).not.toContain('Needs approval by');
    const rejected = version({ status: 'rejected', revision: 3, approvals: [{ ...approval(OWNER, 'editor', true), decision: 'reject' }] });
    const rejectedHtml = text(panel({ ...base, state: state({ artifacts: [entry(rejected)] }) }));
    expect(rejectedHtml).toContain('Required approvers: a task editor.');
    expect(rejectedHtml).not.toContain('Needs approval by');
    const superseded = version({ status: 'superseded', required_roles: ['editor', 'mentor'] });
    expect(text(panel({ ...base, state: state({ artifacts: [entry(superseded)] }) }))).toContain('Required approvers: a task editor and the task mentor.');
    expect(text(panel({ ...base, state: state({ artifacts: [entry(version())] }) }))).toContain('Needs approval by a task editor.');
  });
});

describe('FE-3: the Track card names a later track change', () => {
  const PRIYA = 'Priya Rao <priya@example.com>';
  const nameOf = (id: string) => (id === MENTOR ? PRIYA : null);
  const changed = (trackChange: SpecPanelSeed['trackChange']) =>
    panel(
      {
        config: config(),
        triage: { latest: null, history: [] },
        state: state({ track: 'full', spec: { ...state().spec, track: 'full' } }),
        trackChange,
      },
      { nameOf },
    );

  it('labels the decision the spec started from and says who changed the track and why', () => {
    const html = changed({ status: 'ready', change: { actor_id: MENTOR, from: 'light', to: 'full', reason: 'Needs an architecture.', at: null } });
    const words = text(html);
    expect(words).toContain(`${STARTED_FROM_LABEL} ${TRACK_LABELS.light}. Chosen by a person. Reason: Two modules change.`);
    expect(words).toContain(`Track changed later by ${PRIYA}: Needs an architecture.`);
    expect(html).not.toMatch(/<dt[^>]*>Decision<\/dt>/);
    // The viewer's own change, an account the page cannot name, the loading line and a failed read.
    expect(text(changed({ status: 'ready', change: { actor_id: OWNER, from: 'light', to: 'full', reason: 'Two epics now.', at: null } }))).toContain(
      'Track changed later by you: Two epics now.',
    );
    expect(text(changed({ status: 'ready', change: { actor_id: 'abcdef1234567890', from: 'light', to: 'full', reason: 'Bigger.', at: null } }))).toContain(
      'Track changed later by account abcdef12: Bigger.',
    );
    expect(changed({ status: 'loading' })).toMatch(/<p role="status"[^>]*>Track changed later; loading who changed it…<\/p>/);
    expect(text(changed({ status: 'error', message: 'Server unavailable.' }))).toContain('Track changed later; who changed it could not load: Server unavailable.');
    expect(text(changed({ status: 'ready', change: null }))).toContain('Track changed later; the spec’s events hold no record of the change.');
  });

  it('keeps "Decision" while the spec is on the decision track, and shows no change line', () => {
    const html = panel({
      config: config(),
      triage: { latest: null, history: [] },
      state: state(),
      trackChange: { status: 'ready', change: { actor_id: MENTOR, from: 'full', to: 'light', reason: 'Old change.', at: null } },
    });
    expect(html).toMatch(/<dt[^>]*>Decision<\/dt>/);
    expect(text(html)).not.toContain('Track changed later');
    expect(text(html)).not.toContain(STARTED_FROM_LABEL);
  });

  it('words each load state and names people the way the task page does', () => {
    const name = (id: string) => actorName(id, OWNER, nameOf);
    expect(name(MENTOR)).toBe(PRIYA);
    expect(name(OWNER)).toBe('you');
    expect(name('zz-unknown-account')).toBe('account zz-unkno');
    expect(trackChangeText({ status: 'ready', change: { actor_id: MENTOR, from: 'light', to: 'full', reason: '', at: null } }, name)).toBe(
      `Track changed later by ${PRIYA}.`,
    );
  });

  it('notes a newer triage decision that chose another track, without changing anything (B14)', () => {
    const newer = decision({ id: 'tri-9', final_track: 'direct', decided_by: 'rules' });
    const html = panel({
      config: config(),
      triage: { latest: newer, history: [newer] },
      state: state({ triage: { ...state().triage, latest: newer, conflicts_with_spec: true } }),
    });
    expect(html).toMatch(
      new RegExp(`<p role="note" class="[^"]*amber[^"]*">The latest triage decision chose ${TRACK_LABELS.direct}, but this spec stays ${TRACK_LABELS.light} until a task editor changes it\\.`),
    );
    const quiet = panel({ config: config(), triage: { latest: newer, history: [newer] }, state: state({ triage: { ...state().triage, latest: newer } }) });
    expect(text(quiet)).not.toContain('The latest triage decision chose');
  });
});

describe('FE-4: a save refused because the draft moved on keeps the edits and offers to apply them', () => {
  const content = normalizeDocument('requirements', {
    summary: 'Calculator',
    requirements: [{ id: 'REQ-1', pattern: 'ubiquitous', text: 'The calculator shall add.', priority: 'must' }],
  });
  const open: VersionView = { ...version({ revision: 2 }), content, markdown: '# Requirements\n' };
  const conflictError = new ApiError(409, 'This spec changed. Reload it before saving; your changes were not applied.', {
    code: 'revision_conflict',
    current_revision: 4,
  });

  it('reads the current version after a revision conflict or a version that is no draft, and nothing after other failures', async () => {
    setApiBaseUrl(PANEL_API);
    const reader = answers(() => json({ ...open, revision: 4, content }));
    vi.stubGlobal('fetch', reader);
    const moved = await draftConflict(open, conflictError);
    expect(moved).toBeInstanceOf(DraftConflict);
    expect(moved?.current?.revision).toBe(4);
    expect(moved?.message).toBe(conflictError.message);
    expect(reader.mock.calls.map(([url]) => url)).toEqual([`${PANEL_API}/specs/spec-1/artifacts/ver-req-1`]);
    const proposed = answers(() => json({ ...open, status: 'proposed', revision: 5 }));
    vi.stubGlobal('fetch', proposed);
    expect((await draftConflict(open, new ApiError(409, 'This version is not a draft.', { code: 'not_draft' })))?.current?.status).toBe('proposed');
    const untouched = answers(() => json({}));
    vi.stubGlobal('fetch', untouched);
    expect(await draftConflict(open, new ApiError(422, 'Spec request failed schema validation.', { code: 'invalid_request' }))).toBeNull();
    expect(untouched).not.toHaveBeenCalled();
    vi.stubGlobal('fetch', answers(offline));
    const unread = await draftConflict(open, conflictError);
    expect(unread?.current).toBeNull();
    expect(unread?.readError).toContain('Network failure');
  });

  const editor = (conflict: DraftConflict) =>
    renderToStaticMarkup(
      <ArtifactEditor version={open} onSave={async () => {}} onRebase={() => {}} onClose={() => {}} initialConflict={conflict} />,
    ).replace(/<!-- -->/g, '');

  it('offers "Apply my edits to the current version" for a newer revision of the draft and blocks the stale Save', () => {
    const conflict = new DraftConflict(conflictError.message, { ...open, revision: 4 });
    expect(canApplyTo(conflict.current)).toBe(true);
    const html = editor(conflict);
    expect(html).toMatch(button(APPLY_EDITS));
    expect(html).toContain(COPY_EDITS);
    expect(html).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-describedby="spec-editor-conflict"[^>]*>${SAVE_DRAFT}</button>`));
    expect(html).toMatch(/<div id="spec-editor-conflict" role="alert"/);
    expect(text(html)).toContain(
      'Version 1 was saved by someone else after you opened it (it is now at revision 4). Your edits are kept here. Apply them to the current version, then save: your document replaces what was saved meanwhile.',
    );
    // The edited fields are still there (the dialog stays open with the edits).
    expect(html).toContain('The calculator shall add.');
    expect(unlabelled(html)).toEqual([]);
  });

  it('says plainly when the draft can no longer be saved, keeps Copy my edits, and lets Save retry an unread version', () => {
    const gone = editor(new DraftConflict('This version is not a draft.', { ...open, status: 'proposed', revision: 5 }));
    expect(gone).not.toContain(APPLY_EDITS);
    expect(gone).toContain(COPY_EDITS);
    expect(gone).toMatch(disabledButton(SAVE_DRAFT));
    expect(text(gone)).toContain(
      'Version 1 is no longer a draft (now waiting for approval), so these edits cannot be saved to it. Your edits are kept here: copy them before you close the editor.',
    );
    const unread = editor(new DraftConflict(conflictError.message, null, 'Network failure.'));
    expect(unread).not.toContain(APPLY_EDITS);
    expect(unread).not.toMatch(disabledButton(SAVE_DRAFT));
    expect(text(unread)).toContain('The current version could not be read: Network failure. Your edits are kept here: save again to retry');
    // Only the version's revision changed under a spec write that raced the save.
    expect(conflictText(open, new DraftConflict(conflictError.message, { ...open }))).toContain('Version 1 itself is unchanged (revision 2).');
  });

  it('keys the editor by the version, so applying the edits to a newer revision keeps them (source pin: effects do not run here)', () => {
    const source = readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), 'components/specs/SpecPanel.tsx'), 'utf8').replace(/\r\n/g, '\n');
    expect(source).toContain('key={editing.id}');
    expect(source).toContain('const moved = await draftConflict(editing, error);');
    expect(source).toMatch(/onRebase=\{\(current\) => \{\n\s*setVersions\(\(cache\) => \(\{ \.\.\.cache, \[versionKey\(current\)\]: current \}\)\);\n\s*setEditing\(current\);/);
  });
});

describe('the D-A11 to D-A13 states and Reactivate', () => {
  const base = { config: config(), triage: { latest: null, history: [] } };
  const fullState = (artifacts: ArtifactEntry[], extra: Partial<SpecState> = {}) =>
    state({ track: 'full', spec: { ...state().spec, track: 'full' }, artifacts, ...extra });
  const incomplete = version({
    status: 'approved',
    revision: 3,
    required_roles: ['editor', 'mentor'],
    approvals: [approval(OWNER, 'editor', true)],
    approval_complete: false,
    missing_roles: ['mentor'],
  });

  it('shows an approved but incomplete version in amber with what it still needs, and offers the mentor the decision', () => {
    const owner = panel({ ...base, state: fullState([entry(incomplete, incomplete)]) });
    expect(owner).toMatch(/<span class="[^"]*amber[^"]*">Approved by a task editor — still needs the mentor&#x27;s approval<\/span>/);
    expect(text(owner)).toContain("Still needs the mentor's approval, so it does not count as approved yet.");
    expect(text(owner)).toContain("You approved this version. Waiting for the mentor's approval.");
    expect(owner).not.toContain('Approve version 1');
    const mentor = panel({ ...base, state: fullState([entry(incomplete, incomplete)]) }, { canEdit: false, isMentor: true }, { id: MENTOR, role: 'builder' });
    expect(mentor).toMatch(button('Approve version 1'));
    expect(mentor).toMatch(button('Reject version 1'));
    for (const html of [owner, mentor]) expect(html).not.toContain('emerald');
  });

  it('offers the missing role a decision on an incomplete approved version under a newer draft', () => {
    const draft = version({ id: 'ver-req-2', version: 2, status: 'draft', required_roles: ['editor', 'mentor'] });
    const html = panel({ ...base, state: fullState([entry(draft, incomplete)]) }, { canEdit: false, isMentor: true }, { id: MENTOR, role: 'builder' });
    expect(text(html)).toContain("Version 1 is approved but still needs the mentor's approval, so no version of this artifact counts as approved yet.");
    expect(html).toMatch(button('Approve version 1'));
    expect(html).not.toContain('Approve version 2');
    // An approved version that counts keeps its plain line and offers nothing.
    const counted = { ...incomplete, approval_complete: true, missing_roles: [] };
    const plain = panel({ ...base, state: fullState([entry(draft, counted)]) }, { canEdit: false, isMentor: true }, { id: MENTOR, role: 'builder' });
    expect(text(plain)).toContain('Version 1 stays the approved version until a newer one is approved.');
    expect(plain).not.toContain('Approve version 1');
  });

  it('shows the server label of a mentor who is also the only task editor (D-A12), never green', () => {
    const sole = 'Approved by the mentor, who is also the only task editor (not independent review)';
    const approvedVersion = version({ status: 'approved', revision: 3, required_roles: ['editor', 'mentor'], approvals: [approval(MENTOR, 'mentor', true)], approval_complete: true, missing_roles: [], approval_label: sole });
    const html = panel({ ...base, state: fullState([entry(approvedVersion, approvedVersion)]) });
    expect(html).toMatch(new RegExp(`<span class="[^"]*amber[^"]*">${sole.replace(/[()]/g, '\\$&')}</span>`));
    expect(html).not.toContain('emerald');
  });

  it('keeps stories from a template and the full track epics waiting while the requirements still need a role', () => {
    const blocks = cardBlocks({ entry: { kind: 'stories' }, state: fullState([entry(incomplete, incomplete)]), config: config(), canEdit: true, archived: false });
    expect(blocks.template).toBe(STORIES_TEMPLATE_TEXT);
    const complete = { ...incomplete, approval_complete: true, missing_roles: [] };
    expect(cardBlocks({ entry: { kind: 'stories' }, state: fullState([entry(complete, complete)]), config: config(), canEdit: true, archived: false }).template).toBeNull();
  });

  it('shows a story whose accepted run implemented older content in amber, with a link to that earlier run', () => {
    const changed = storySet({ stories: [story('S-1.1', { status: 'changed_since_accepted', run_id: 'run-old' })] });
    const html = panel({ ...base, state: state({ story_sets: [changed] }) });
    expect(html).toMatch(/<span class="[^"]*amber[^"]*">Changed since accepted — run it again<\/span>/);
    expect(html).toMatch(new RegExp(`<a href="#/coding\\?run=run-old"[^>]*>${EARLIER_RUN_LINK}</a>`));
    expect(html).not.toContain('emerald');
  });

  it('offers task editors Reactivate spec on an abandoned spec, disabled with its reason on an archived task', () => {
    const abandoned = { ...base, state: state({ spec: { ...state().spec, status: 'abandoned' } }) };
    const editorHtml = panel(abandoned);
    expect(editorHtml).toMatch(button(REACTIVATE_SPEC));
    expect(editorHtml).not.toMatch(disabledButton(REACTIVATE_SPEC));
    const archivedHtml = panel(abandoned, { archived: true });
    expect(archivedHtml).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-describedby="spec-reactivate-reason"[^>]*>${REACTIVATE_SPEC}</button>`));
    expect(archivedHtml).toMatch(new RegExp(`<p id="spec-reactivate-reason"[^>]*>${ARCHIVED_TEXT}</p>`));
    expect(panel(abandoned, { canEdit: false }, { id: READER, role: 'builder' })).not.toContain(REACTIVATE_SPEC);
    expect(panel({ ...base, state: state() })).not.toContain(REACTIVATE_SPEC);
  });

  it('asks the reason for reactivating inside a label and blocks the confirmation until it is long enough', () => {
    const html = renderToStaticMarkup(<ReactivateDialog onConfirm={async () => {}} onClose={() => {}} />);
    expect(fieldCount(html)).toBe(1);
    expect(unlabelled(html)).toEqual([]);
    expect(html).not.toMatch(/<textarea[^>]*\saria-label=/);
    expect(html).toMatch(disabledButton(CONFIRM_REACTIVATE));
    expect(text(html)).toContain('Give a reason of 5 to 1000 characters.');
    expect(html).toContain(`>${KEEP_ABANDONED}</button>`);
  });
});
