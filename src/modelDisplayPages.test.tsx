// WS16 plan P7, story S-7.2: every other place a model was used names its provider, key label and
// model — guidance attempts, Workspace proposals, spec drafts and versions, end-of-day drafts — and
// Builder Studio lists Claude and OpenAI profiles like the intake. Without a record every text is
// today's. Static renders with seed props only: no jsdom, no server and no model provider.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { EodTaskCard } from './components/daily/EodTaskCard';
import { CREDITS_TEXT } from './components/models/modelText';
import { ArtifactCard, type CardActions, type CardBlocks } from './components/specs/ArtifactCard';
import { draftOutcome } from './components/specs/SpecPanel';
import { VersionEditor } from './pages/BuilderStudioPage';
import { guidanceModelText, TaskWorkspace } from './pages/TaskDetailPage';
import { PendingProposalCard } from './pages/WorkspacePage';
import type { GenerationJobItem, ProposedChange } from './types';
import type { AgentVersion } from './types/agents';
import type { CodingCapabilities, CodingModelProfile } from './types/coding';
import type { EodTaskDraft } from './types/daily';
import type { ModelCallRecord } from './types/models';
import type { DraftAttempt, VersionSummary } from './types/specs';
import { emptyPlan, type BuilderTask, type GuidanceAttempt, type Registry } from './types/tasks';
import type { TaskPeople } from './types/users';

const mockAuth = vi.fn();
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockAuth() }));

/** A source file under src/, read as text, with LF line ends. */
const source = (file: string) => readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), file), 'utf8').replace(/\r\n/g, '\n');
/** Markup without React's text separators. */
const bare = (html: string) => html.replace(/<!-- -->/g, '');
/** Never the success colour for a model's record (A-19). */
const SUCCESS_TONE = /success|emerald|green|#14532d|#bbf7d0/i;

const OWNER = 'owner-0001-aaaa';

const record = (overrides: Partial<ModelCallRecord> = {}): ModelCallRecord => ({
  schema: 'model-call/1', origin: 'provider_api', provider: 'anthropic', key_label: 'plan_credits', key_setting: 'CLAUDE_PLAN_CREDITS_API_KEY',
  profile_id: null, call_type: 'task_guidance', requested_model: 'claude-opus-5-5', resolved_model: 'claude-opus-5-5', effort: 'medium',
  refusal_fallbacks: ['claude-opus-5'], fallback_used: false, workspace_header_sent: false,
  usage: { input_tokens: 900, output_tokens: 400, total_tokens: 1300, reasoning_tokens: null }, attempts: 1, outcome: 'succeeded',
  request_id: 'req_fixture_0003',
  ...overrides,
});
const OPENAI_CALL = record({
  provider: 'openai', key_label: 'standard', key_setting: 'OPENAI_STANDARD_API_KEY', requested_model: 'gpt-6.3-astra',
  resolved_model: 'gpt-6.3-astra-2026-11-01', refusal_fallbacks: [],
});
const CLAUDE_SUMMARY = 'Claude (Anthropic) · Plan credits · claude-opus-5-5';
const OPENAI_SUMMARY = 'OpenAI · Standard · gpt-6.3-astra-2026-11-01';
/** D-W77: Claude Opus 5.5 declined and the server-side fallback answered. */
const FALLBACK_CALL = record({ resolved_model: 'claude-opus-5', fallback_used: true });
const FALLBACK_SUMMARY = 'Claude (Anthropic) · Plan credits · claude-opus-5 (fallback model answered after claude-opus-5-5 declined)';

// ---------------------------------------------------------------- task guidance

const attempt = (overrides: Partial<GuidanceAttempt> = {}): GuidanceAttempt => ({
  id: 'attempt-1', task_id: 'task-1', status: 'succeeded', provider: 'gemini', model: 'gemini-2.5-flash', schema_version: 'guidance/1',
  template_version: 'seven-section/1', base_revision: 7, input_snapshot: {}, output: null, error_code: null, error_message: null,
  duration_ms: 1200, created_at: '2026-12-24T09:00:00Z', completed_at: '2026-12-24T09:00:01Z', model_call: null,
  ...overrides,
});
const task = (): BuilderTask => ({
  id: 'task-1', title: 'Fix arithmetic addition', description: 'Correct the add helpers so the unchanged tests pass.', owner: 'Fixture',
  module_ids: ['m1'], due_date: null, creator_id: OWNER, assignee_id: null, mentor_id: null, status: 'in_progress', archived: false,
  revision: 7, plan: { ...emptyPlan(), execution_plan: 'Change add() only.' }, review_status: 'draft', active_generation_id: null,
  project_id: null, created_at: '2026-12-08T09:00:00Z', updated_at: '2026-12-09T16:32:00Z',
});
const registry = {
  registry_version: 'fixture', schema_version: '1', scope: 'demo',
  modules: [{
    id: 'm1', name: 'Builder workflow', purpose: 'Tasks', current_state: 'LOCAL_IMPLEMENTATION', owner: 'Fixture owner', owner_source: 'registry',
    verification: 'local', inputs: [], outputs: [], dependencies: [], boundaries: [],
  }],
} as Registry;
const people: TaskPeople = {
  creator: { id: OWNER, email: 'olivia@example.com', display_name: 'Olivia Owner', role: 'builder' },
  assignee: null,
  mentor: null,
};
const workspace = (attempts: GuidanceAttempt[]) => {
  mockAuth.mockReturnValue({ user: { id: OWNER, role: 'builder', email: 'olivia@example.com', full_name: null } });
  return renderToStaticMarkup(
    <StaticRouter location="/tasks/task-1">
      <TaskWorkspace id="task-1" seed={{ task: task(), registry, people, events: [], runs: { status: 'ready', runs: [] }, projects: [], attempts }} />
    </StaticRouter>,
  );
};
const provenance = (html: string) =>
  /<dt class="text-surface-400">Provider and model<\/dt><dd class="min-w-0 break-words text-surface-200">([^<]*)<\/dd>/.exec(bare(html))?.[1];

describe('guidance attempts name the model that answered (S-7.2 AC-1, B-8)', () => {
  it('gives the record’s summary, else the provider and model as before with either fallback', () => {
    expect(guidanceModelText(attempt(), 'not configured')).toBe('gemini / gemini-2.5-flash');
    expect(guidanceModelText(attempt({ model: null }), 'not configured')).toBe('gemini / not configured');
    expect(guidanceModelText(attempt({ model: '' }), 'no model')).toBe('gemini / no model');
    expect(guidanceModelText(attempt({ model_call: undefined }), 'no model')).toBe('gemini / gemini-2.5-flash');
    const claude = attempt({ provider: 'anthropic', model: 'claude-opus-5-5', model_call: record() });
    expect(guidanceModelText(claude, 'not configured')).toBe(CLAUDE_SUMMARY);
    expect(guidanceModelText(claude, 'no model')).toBe(CLAUDE_SUMMARY);
    expect(guidanceModelText(attempt({ provider: 'openai', model: 'gpt-6.3-astra', model_call: OPENAI_CALL }), 'no model')).toBe(OPENAI_SUMMARY);
    // The model column may be cut to 160 characters (D-W41); the record keeps the whole id.
    const long = `claude-${'x'.repeat(170)}`;
    const cut = attempt({ provider: 'anthropic', model: long.slice(0, 160), model_call: record({ requested_model: long, resolved_model: null }) });
    expect(guidanceModelText(cut, 'no model')).toBe(`Claude (Anthropic) · Plan credits · ${long}`);
    // A failed call keeps its record (D-W28), so the provenance still names its model.
    expect(guidanceModelText(attempt({ status: 'failed', provider: 'anthropic', model_call: record({ outcome: 'credits_exhausted', resolved_model: null }) }), 'no model')).toBe(CLAUDE_SUMMARY);
  });

  it('shows it in the guidance provenance, and today’s text without a record', () => {
    expect(provenance(workspace([attempt({ provider: 'anthropic', model: 'claude-opus-5-5', model_call: record() })]))).toBe(CLAUDE_SUMMARY);
    expect(provenance(workspace([attempt()]))).toBe('gemini / gemini-2.5-flash');
    expect(provenance(workspace([attempt({ model: null })]))).toBe('gemini / not configured');
    expect(workspace([attempt({ provider: 'anthropic', model_call: record() })]).match(/<dd class="min-w-0 break-words text-surface-200">Claude[^<]*<\/dd>/)?.[0]).not.toMatch(SUCCESS_TONE);
  });

  it('builds the History tab’s attempt line from the same text (pinned as source: a static render opens Records)', () => {
    expect(source('pages/TaskDetailPage.tsx')).toContain("{`${ATTEMPT_WORDS[a.status] ?? sentenceCase(a.status)}: ${guidanceModelText(a, 'no model')}`}");
    expect(source('pages/TaskDetailPage.tsx')).toContain("{guidanceModelText(attempts[0], 'not configured')}");
  });
});

// ---------------------------------------------------------------- Workspace proposals

const job = (overrides: Partial<GenerationJobItem> = {}): GenerationJobItem => ({
  id: 'job-1', project_id: 'p1', status: 'pending_review', ai_provider: 'gemini', model: 'gemini-2.5-flash', explanation: 'Fixture explanation.',
  base_revision: 2, proposal_sha256: 'abc', validation_json: '{}', created_at: '2026-12-24T00:00:00Z', model_call: null,
  ...overrides,
});
const CHANGES: ProposedChange[] = [{ path: '/src/calculator.py', content: 'x = 1\n', language: 'python', action: 'update' }];
const modelLine = (value: GenerationJobItem) => {
  const html = renderToStaticMarkup(
    <PendingProposalCard job={value} changes={CHANGES} selectedPath={null} approving={false} rejecting={false}
      onSelect={() => {}} onApprove={() => {}} onReject={() => {}} />,
  );
  return /<p class="text-surface-300 break-words">(Model: [^<]*)<\/p>/.exec(bare(html))?.[0];
};

describe('a Workspace proposal names its model (S-7.2 AC-1)', () => {
  it('shows "Model: <summary>" with a record and today’s line without one', () => {
    expect(modelLine(job({ ai_provider: 'openai', model: 'gpt-6.3-astra', model_call: OPENAI_CALL }))).toBe(`<p class="text-surface-300 break-words">Model: ${OPENAI_SUMMARY}</p>`);
    expect(modelLine(job({ ai_provider: 'anthropic', model: 'claude-opus-5-5', model_call: record({ call_type: 'source_proposal' }) }))).toBe(`<p class="text-surface-300 break-words">Model: ${CLAUDE_SUMMARY}</p>`);
    expect(modelLine(job())).toBe('<p class="text-surface-300 break-words">Model: gemini-2.5-flash</p>');
    expect(modelLine(job({ model_call: undefined }))).toBe('<p class="text-surface-300 break-words">Model: gemini-2.5-flash</p>');
    expect(modelLine(job({ model: null }))).toBe('<p class="text-surface-300 break-words">Model: gemini</p>');
    expect(modelLine(job({ model: null, ai_provider: '' }))).toBe('<p class="text-surface-300 break-words">Model: not recorded</p>');
    expect(modelLine(job({ model_call: OPENAI_CALL }))).not.toMatch(SUCCESS_TONE);
  });
});

// ---------------------------------------------------------------- spec drafts and versions

const draftAttempt = (overrides: Partial<DraftAttempt> = {}): DraftAttempt => ({
  id: 'draft-1', spec_id: 'spec-1', kind: 'requirements', epic_key: '', status: 'succeeded', error_code: null,
  text: 'Builder stored the AI draft as version 2.', provider: 'anthropic', model: 'claude-opus-5-5', base_revision: 3,
  input_sha256: 'c'.repeat(64), artifact_id: 'artifact-2', tokens_used: 1300, duration_ms: 4100, created_by: OWNER,
  created_at: '2026-12-24T09:00:00Z', finished_at: '2026-12-24T09:00:04Z',
  ...overrides,
});

describe('a spec draft and its version name the model (S-7.2 AC-1)', () => {
  it('appends " Model: <summary>." to the draft outcome only with a record, keeping the tone', () => {
    expect(draftOutcome({ attempt: draftAttempt({ model_call: record({ call_type: 'spec_draft' }) }), artifact: null }, 'Requirements'))
      .toEqual({ tone: 'notice', text: `Requirements: Builder stored the AI draft as version 2. Model: ${CLAUDE_SUMMARY}.` });
    expect(draftOutcome({ attempt: draftAttempt({ model_call: OPENAI_CALL }), artifact: null }, 'Requirements').text)
      .toBe(`Requirements: Builder stored the AI draft as version 2. Model: ${OPENAI_SUMMARY}.`);
    // Gemini and the double send null; an older server sends no key: today's text.
    for (const call of [null, undefined]) {
      expect(draftOutcome({ attempt: draftAttempt({ provider: 'gemini', model: 'gemini-2.5-flash', model_call: call }), artifact: null }, 'Requirements'))
        .toEqual({ tone: 'notice', text: 'Requirements: Builder stored the AI draft as version 2.' });
    }
    // A failed call keeps its record: the error tone stays and the credits text is whole.
    const failed = draftAttempt({ status: 'failed', text: CREDITS_TEXT, model_call: record({ outcome: 'credits_exhausted', resolved_model: null, usage: null }) });
    expect(draftOutcome({ attempt: failed, artifact: null }, 'Requirements'))
      .toEqual({ tone: 'error', text: `Requirements: ${CREDITS_TEXT} Model: ${CLAUDE_SUMMARY}.` });
  });

  const version = (overrides: Partial<VersionSummary> = {}): VersionSummary => ({
    id: 'version-2', spec_id: 'spec-1', kind: 'requirements', epic_key: '', version: 2, status: 'draft', origin: 'model', provider: 'anthropic',
    content_sha256: 'd'.repeat(64), revision: 1, stale: false, stale_reasons: [], lint: { errors: 0, warnings: 0 }, required_roles: ['mentor'],
    approvals: [], author_ids: [OWNER], created_by: OWNER, created_at: '2026-12-24T09:00:04Z', updated_at: '2026-12-24T09:00:04Z',
    ...overrides,
  });
  const BLOCKS: CardBlocks = { write: null, decide: null, draft: null, template: null, drafting: null };
  const ACTIONS: CardActions = { onTemplate: () => {}, onModelDraft: () => {}, onEdit: () => {}, onPropose: () => {}, onDecide: () => {}, onOpenMarkdown: () => {} };
  const card = (latest: VersionSummary | null) =>
    renderToStaticMarkup(
      <ArtifactCard entry={{ kind: 'requirements', epic_key: '', latest, approved: null }} viewerId={OWNER} canEdit isMentor={false}
        blocks={BLOCKS} busy={false} actions={ACTIONS} />,
    );

  it('shows "Drafted with <summary>" under the origin label for a Claude or OpenAI version', () => {
    const html = bare(card(version({ model_call: record({ call_type: 'spec_draft' }) })));
    expect(html).toMatch(new RegExp(`</span></div></div><p class="mt-1 break-words text-sm text-surface-300">Drafted with ${CLAUDE_SUMMARY.replace(/[()]/g, '\\$&')}</p>`));
    expect(bare(card(version({ provider: 'openai', model_call: OPENAI_CALL })))).toContain(`<p class="mt-1 break-words text-sm text-surface-300">Drafted with ${OPENAI_SUMMARY}</p>`);
    expect(html.match(/<p class="mt-1 break-words text-sm text-surface-300">Drafted with[^<]*<\/p>/)?.[0]).not.toMatch(SUCCESS_TONE);
    // D-W77: a fallback answer is named here too.
    expect(bare(card(version({ model_call: FALLBACK_CALL })))).toContain(`<p class="mt-1 break-words text-sm text-surface-300">Drafted with ${FALLBACK_SUMMARY}</p>`);
    // Without a record (a Gemini, template or person version, an older server) and without a version: no line.
    for (const latest of [version({ provider: 'gemini' }), version({ origin: 'template', provider: null }), version({ model_call: null }), null]) {
      expect(card(latest)).not.toContain('Drafted with');
    }
  });
});

// ---------------------------------------------------------------- end of day

const eodTask = (overrides: Partial<EodTaskDraft> = {}): EodTaskDraft => ({
  task_id: 'task-local', title: 'Write the parser notes', imported: false, niyantran_task_id: null, niyantran_display_id: null,
  can_post: false, cannot_post_reasons: ['not_imported'],
  draft: { notes: 'Worked on the parser notes.', achievements: 'Notes drafted.', blockers: 'None', suggested_percentage: 20, claims: [] },
  evidence: [], niyantran_current_progress: null, niyantran_progress_observed_at: null, already_posted_today: false,
  progress_link: 'http://127.0.0.1:5174/progress', copy_texts: { notes: 'n', achievements: 'a', blockers: 'None' }, warnings: [],
  ...overrides,
});
const eodCard = (value: EodTaskDraft) =>
  renderToStaticMarkup(
    <EodTaskCard task={value} eodState="drafted" actorId={OWNER} workDay="2026-12-24" webUrl="http://127.0.0.1:5174" fillHelper
      aimKnownMissing={false} onPosted={() => {}} onStateChanged={() => {}} />,
  );

describe('an end-of-day draft names the model that drafted it (S-7.2 AC-1, B-8)', () => {
  it('shows "Drafted by <summary>" in the card’s header, after the badge row', () => {
    const html = bare(eodCard(eodTask({ generation: { model_call: record({ call_type: 'eod_draft' }), facts_sha256: 'e'.repeat(64) } })));
    expect(html).toMatch(new RegExp(`<span data-testid="eod-state">[^<]*</span></p><p class="break-words text-sm text-surface-300">Drafted by ${CLAUDE_SUMMARY.replace(/[()]/g, '\\$&')}</p></div>`));
    expect(bare(eodCard(eodTask({ generation: { model_call: OPENAI_CALL } })))).toContain(`>Drafted by ${OPENAI_SUMMARY}</p>`);
    expect(html.match(/<p class="break-words text-sm text-surface-300">Drafted by[^<]*<\/p>/)?.[0]).not.toMatch(SUCCESS_TONE);
    // A template entry, a Gemini model draft (no record) and an older server: no line.
    for (const value of [eodTask(), eodTask({ generation: { facts_sha256: 'e'.repeat(64) } }), eodTask({ generation: { model_call: null } })]) {
      expect(eodCard(value)).not.toContain('Drafted by');
    }
  });
});

describe('a fallback answer shows wherever the summary does (D-W77, D-9/D-W9)', () => {
  it('names the declining model on guidance, Workspace proposals, spec drafts and end-of-day drafts', () => {
    expect(guidanceModelText(attempt({ provider: 'anthropic', model: 'claude-opus-5-5', model_call: FALLBACK_CALL }), 'no model')).toBe(FALLBACK_SUMMARY);
    expect(provenance(workspace([attempt({ provider: 'anthropic', model: 'claude-opus-5-5', model_call: FALLBACK_CALL })]))).toBe(FALLBACK_SUMMARY);
    expect(modelLine(job({ ai_provider: 'anthropic', model: 'claude-opus-5-5', model_call: { ...FALLBACK_CALL, call_type: 'source_proposal' } })))
      .toBe(`<p class="text-surface-300 break-words">Model: ${FALLBACK_SUMMARY}</p>`);
    expect(draftOutcome({ attempt: draftAttempt({ model_call: FALLBACK_CALL }), artifact: null }, 'Requirements').text)
      .toBe(`Requirements: Builder stored the AI draft as version 2. Model: ${FALLBACK_SUMMARY}.`);
    expect(bare(eodCard(eodTask({ generation: { model_call: { ...FALLBACK_CALL, call_type: 'eod_draft' } } })))).toContain(`>Drafted by ${FALLBACK_SUMMARY}</p>`);
  });
});

// ---------------------------------------------------------------- Builder Studio

const studioCapabilities = (models: CodingModelProfile[]) => ({
  contract_version: 'coding-runtime/0.1-proposed', mode: 'manual_test', enabled: true,
  repositories: [{ id: 'demo-repo', name: 'Demo repository', commit: 'abc123', read_paths: [], write_paths: [], reviewer_ids: ['reviewer-1'], can_create: true, allow_external_context: false, commands: [] }],
  models, toolchains: [], integration_status: [], blockers: [],
}) as unknown as CodingCapabilities;
const agentVersion = (): AgentVersion => ({
  id: 'ver-1', agent_id: 'agent-1', version_no: 1, status: 'draft', instruction_text: 'Stay on the approved objective and cite the files you change.',
  instruction_sha256: 'a'.repeat(64), model_profile_ids: ['gemini-dev', 'claude-plan-credits'], operations: ['read', 'propose'],
  repository_ids: ['demo-repo'], test_evidence: null, created_by: OWNER, approved_by: null, approved_at: null, activated_by: null,
  activated_at: null, revision: 1, created_at: '2026-12-09T08:00:00Z', updated_at: '2026-12-09T08:00:00Z',
});
const STUDIO_MODELS: CodingModelProfile[] = [
  { id: 'gemini-dev', provider: 'gemini', model: 'fixture-model', version: 'declared', configured: true },
  { id: 'claude-plan-credits', provider: 'anthropic', model: 'claude-opus-5-5', version: 'claude-opus-5-5', configured: true, key_label: 'plan_credits', live_check: { status: 'not_verified' } },
  { id: 'openai-standard', provider: 'openai', model: 'gpt-6.3-astra', version: 'gpt-6.3-astra', configured: false, key_label: 'standard', live_check: { status: 'not_verified' } },
];
const editor = () =>
  renderToStaticMarkup(
    <VersionEditor version={agentVersion()} capabilities={studioCapabilities(STUDIO_MODELS)} capabilityError="" busy={false} onSave={async () => true} />,
  );

describe('Builder Studio lists Claude and OpenAI profiles like the intake (S-7.2 AC-2, B-8)', () => {
  it('labels them with profileOptionText and its mono id, and keeps every other label as before', () => {
    const html = editor();
    expect(bare(html)).toContain('<span class="min-w-0 break-words">Claude (Anthropic) · Plan credits · claude-opus-5-5 — not verified <span class="font-mono text-surface-400">(claude-plan-credits)</span></span>');
    expect(bare(html)).toContain(
      '<span class="min-w-0 break-words">OpenAI · Standard · gpt-6.3-astra — key not configured <span class="font-mono text-surface-400">(openai-standard)</span>'
      + '<span class="block text-amber-300">Credentials are not configured on this server.</span></span>',
    );
    // Today's Gemini label, markup and all (tests/platform_workflow.mjs picks a profile by its first .font-mono span).
    expect(html).toContain('<span class="min-w-0 break-words">gemini / fixture-model, version declared <span class="font-mono text-surface-400">(gemini-dev)</span></span>');
    // Each model label's first .font-mono element is its "(id)" span.
    const labels = (html.match(/<label [^>]*>.*?<\/label>/g) ?? []).map(bare);
    for (const id of ['gemini-dev', 'claude-plan-credits', 'openai-standard']) {
      const label = labels.find((item) => item.includes(`(${id})</span>`)) ?? '';
      expect(label.indexOf('font-mono')).toBe(label.indexOf(`<span class="font-mono text-surface-400">(${id})</span>`) + '<span class="'.length);
      expect(label).not.toMatch(SUCCESS_TONE);
    }
  });
});
