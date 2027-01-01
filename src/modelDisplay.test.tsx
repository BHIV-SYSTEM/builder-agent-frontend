// WS16 plan P7, story S-7.1: the coding intake's model profiles, the task-text rule of a newer server
// (decision 9a, A-26.7), a run's model-call record and the provider failure causes. Static renders
// only (no jsdom); every text comes from src/components/models/modelText.ts (P6). The real browser
// walk is tests/model_providers_workflow.mjs (node tests/browser_smoke.mjs --models).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import {
  IntakeForm, offeredProviders, StoryRunNotice, STORY_TEXT_UNREAD_NOTE, STORY_TEXT_WITHHELD_ALL_PROVIDERS_NOTE, STORY_TEXT_WITHHELD_NIYANTRAN_NOTE, STORY_TEXT_WITHHELD_NOTE,
  TASK_TEXT_NIYANTRAN_NOTE, TASK_TEXT_PROVIDER_BLOCKED_TEXT, TASK_TEXT_UNREAD_NOTE, TASK_TEXT_WITHHELD_ALL_PROVIDERS_NOTE, TASK_TEXT_WITHHELD_NOTE,
  taskTextAllowed, taskTextDecision, taskTextProviderBlocked, taskTextWithheldNote,
  type IntakeSeed,
} from './components/coding/IntakeForm';
import * as intakeForm from './components/coding/IntakeForm';
import { taskPrefill, type StoryLoad } from './components/coding/intake';
import { AgentIdentity } from './components/coding/RunActivity';
import { attemptFacts, modelContextSuffix, timelineItems } from './components/coding/activity';
import { CodingEvidence, CodingFailureNotice, CodingPlanPanel } from './components/editor/CodingEvidence';
import {
  CONFIGURED_TEXT, CREDITS_TEXT, MODEL_KEY_SOURCE_TEXTS, modelCallLines, NOT_CONFIGURED_TEXT, NOT_VERIFIED_TEXT, profileOptionText,
} from './components/models/modelText';
import { ApiError } from './services/api';
import { definiteRefusal, describeFailure, NOTHING_SENT_CODES, outcomeUncertain } from './services/coding';
import type { DataUseView } from './types/agentRuntime';
import type { CodingCapabilities, CodingModelProfile, CodingPlanningAttempt, CodingRun } from './types/coding';
import type { DataUseProvider, ModelCallRecord } from './types/models';
import type { StoryPrefill } from './types/specs';
import { emptyPlan, type BuilderTask } from './types/tasks';

/** A source file under src/, read as text, with LF line ends. */
const source = (file: string) => readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), file), 'utf8').replace(/\r\n/g, '\n');
/** React's escaping of text in static markup. */
const esc = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const decode = (html: string) =>
  html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** Markup without React's text separators. */
const bare = (html: string) => html.replace(/<!-- -->/g, '');
/** Never the success colour for a configured state, a double or a model's record (A-19). */
const SUCCESS_TONE = /success|emerald|green|#14532d|#bbf7d0/i;

// ---------------------------------------------------------------- profiles, as GET /coding/capabilities sends them

const GEMINI: CodingModelProfile = { id: 'gemini', provider: 'gemini', model: 'fixture-model', version: 'fixture-version', configured: true, live_check: { status: 'not_verified' } };
const CLAUDE: CodingModelProfile = {
  id: 'claude-plan-credits', provider: 'anthropic', model: 'claude-opus-5-5', version: 'claude-opus-5-5', configured: true,
  provider_name: 'Claude (Anthropic)', key_label: 'plan_credits', key_label_name: 'Plan credits', key_setting: 'CLAUDE_PLAN_CREDITS_API_KEY',
  live_check: { status: 'not_verified' }, effort: 'high', effort_effective: 'high', refusal_fallbacks: ['claude-opus-5'],
  refusal_fallbacks_effective: ['claude-opus-5'], max_output_tokens: 16000, timeout_seconds: 240,
};
const OPENAI: CodingModelProfile = {
  id: 'openai-standard', provider: 'openai', model: 'gpt-6.3-astra', version: 'gpt-6.3-astra', configured: false,
  provider_name: 'OpenAI', key_label: 'standard', key_label_name: 'Standard', key_setting: 'OPENAI_STANDARD_API_KEY',
  live_check: { status: 'not_verified' }, effort: 'high', effort_effective: 'high', refusal_fallbacks_effective: [],
  max_output_tokens: 25000, timeout_seconds: 240,
};

const capabilities = (models: CodingModelProfile[]) => ({
  contract_version: 'coding-runtime/0.1-proposed', mode: 'manual_test', enabled: true, real_world_execution: false,
  repositories: [{
    id: 'arithmetic', name: 'Arithmetic', commit: 'f'.repeat(40), read_paths: [], write_paths: ['calculator.py', 'calculator.js', 'calculator.ts'],
    reviewer_ids: ['reviewer-1'], can_create: true, allow_external_context: true, commands: [],
  }],
  models,
  agent: { id: 'dev:coding-agent', version: '0.1', supervisor: 'Fixture', registry_status: 'development_identity_not_registry_approved' },
  agents: [], toolchains: [], integration_status: [], blockers: [],
}) as unknown as CodingCapabilities;

const intake = (seed: IntakeSeed = {}, models: CodingModelProfile[] = [GEMINI, CLAUDE, OPENAI], location = '/coding') =>
  renderToStaticMarkup(
    <StaticRouter location={location}>
      <IntakeForm capabilities={capabilities(models)} userId="owner-1" busy={false} onSubmit={() => undefined} initial={seed} />
    </StaticRouter>,
  );

// ---------------------------------------------------------------- data-use views (GET /agent/data-use)

const SETTING: Record<string, string> = { gemini: 'GEMINI_PAID_TIER_ATTESTED', anthropic: 'CLAUDE_DATA_USE_ATTESTED', openai: 'OPENAI_DATA_USE_ATTESTED' };
const NAME: Record<string, string> = { gemini: 'Google Gemini', anthropic: 'Claude (Anthropic)', openai: 'OpenAI' };
const SCOPE: Record<string, string> = { gemini: 'all_gemini_calls', anthropic: 'all_claude_calls', openai: 'all_openai_calls' };
const entry = (provider: string, attested = false): DataUseProvider => ({
  provider, name: NAME[provider], gate_scope: SCOPE[provider], attested, attestation: attested ? 'Confirmed by the operator (fixture).' : null,
  attestation_setting: SETTING[provider],
});
/** An older server: no `providers`. */
const olderView = (overrides: Partial<DataUseView> = {}): DataUseView => ({
  provider: 'gemini', paid_tier_attested: false, attestation: null, external_data_classes: [], gate_scope: 'all_gemini_calls',
  synthetic_repositories: ['arithmetic'], synthetic_data_classes: [], notice: '', ...overrides,
});
/** A newer server (WS16): each gated provider's own attestation, Gemini first. */
const newerView = (attested: { gemini?: boolean; anthropic?: boolean; openai?: boolean } = {}, overrides: Partial<DataUseView> = {}): DataUseView =>
  olderView({
    paid_tier_attested: attested.gemini === true,
    providers: [entry('gemini', attested.gemini), entry('anthropic', attested.anthropic), entry('openai', attested.openai)],
    ...overrides,
  });

const task = (overrides: Partial<BuilderTask & { project_id: string | null; external_ref: string | null }> = {}) =>
  ({
    id: 'task-1', title: 'Correct the arithmetic addition', description: 'Addition returns the sum for all inputs.', owner: 'Owner',
    module_ids: [], due_date: null, creator_id: 'owner-1', assignee_id: null, mentor_id: 'reviewer-1', status: 'in_progress',
    archived: false, revision: 4,
    plan: { ...emptyPlan(), execution_plan: 'Correct add() in the three source files.', what_not_to_do: 'Do not touch the tests.' },
    review_status: 'approved', active_generation_id: null, created_at: '', updated_at: '', project_id: 'project-9', external_ref: null,
    ...overrides,
  }) as BuilderTask & { project_id: string | null; external_ref: string | null };
const linkedTask = (includeTaskText: boolean) => {
  const value = taskPrefill(task(), 'owner-1', { includeTaskText });
  if (!value.ok) throw new Error('expected a linked prefill');
  return value;
};
const STORY: StoryPrefill = {
  task_id: 'task-1', story_key: 'S-1.1', goal: 'Story S-1.1: Correct the arithmetic addition', acceptance_criteria: 'AC-1 add() returns the sum.',
  non_goals: 'Do not edit the tests.', write_paths: ['calculator.py'], packet_sha256: '0123456789abcdef'.repeat(4), tokens: 412, blockers: [],
};

// ---------------------------------------------------------------- model-call/1 records and runs

const record = (overrides: Partial<ModelCallRecord> = {}): ModelCallRecord => ({
  schema: 'model-call/1', origin: 'provider_api', provider: 'anthropic', key_label: 'plan_credits', key_setting: 'CLAUDE_PLAN_CREDITS_API_KEY',
  profile_id: 'claude-plan-credits', call_type: 'coding_plan', requested_model: 'claude-opus-5-5', resolved_model: 'claude-opus-5-5',
  effort: 'high', refusal_fallbacks: ['claude-opus-5'], fallback_used: false, workspace_header_sent: false,
  usage: { input_tokens: 1200, output_tokens: 340, total_tokens: 1540, reasoning_tokens: null }, attempts: 1, outcome: 'succeeded',
  request_id: 'req_fixture_0001',
  ...overrides,
});
const DOUBLE_USAGE = { input_tokens: null, output_tokens: null, total_tokens: 150, reasoning_tokens: null };
/** The backend browser fixture's labelled double (tests/coding_browser_fixture.py double_record). */
const CLAUDE_DOUBLE = record({ origin: 'offline_test_double', resolved_model: 'offline-browser-model-double', usage: DOUBLE_USAGE, request_id: null });
const OPENAI_DOUBLE = record({
  origin: 'offline_test_double', provider: 'openai', key_label: 'standard', key_setting: 'OPENAI_STANDARD_API_KEY', profile_id: 'openai-standard',
  requested_model: 'gpt-6.3-astra', resolved_model: 'offline-browser-model-double', refusal_fallbacks: [], usage: DOUBLE_USAGE, request_id: null,
});
/** A server-side fallback answered (A-26.4's usage). */
const FALLBACK = record({ resolved_model: 'claude-opus-5', fallback_used: true, usage: { input_tokens: 947, output_tokens: 264, total_tokens: 1211, reasoning_tokens: null } });
/** A credits failure: nothing was reported. */
const CREDITS = record({ resolved_model: null, usage: null, outcome: 'credits_exhausted', request_id: 'req_fixture_0002' });

const CLAUDE_DOUBLE_LINES = [
  'Provider: Claude (Anthropic)',
  'Key: Plan credits (CLAUDE_PLAN_CREDITS_API_KEY)',
  'Model: claude-opus-5-5 requested; offline-browser-model-double reported by the offline test double',
  'Effort: high',
  'Tokens: 150 total',
  'Offline test double: no provider was called.',
];
const OPENAI_DOUBLE_LINES = [
  'Provider: OpenAI',
  'Key: Standard (OPENAI_STANDARD_API_KEY)',
  'Model: gpt-6.3-astra requested; offline-browser-model-double reported by the offline test double',
  'Effort: high',
  'Tokens: 150 total',
  'Offline test double: no provider was called.',
];

const CLAUDE_MODEL = { id: 'claude-plan-credits', provider: 'anthropic', model: 'claude-opus-5-5', version: 'claude-opus-5-5', key_label: 'plan_credits' };
const run = (details: Record<string, unknown> = {}, model: Record<string, unknown> = {}) =>
  ({
    id: 'run-1', revision: 4, owner_id: 'owner-1', reviewer_id: 'reviewer-1', status: 'awaiting_approval',
    created_at: '2026-12-24T09:00:00Z', updated_at: '2026-12-24T09:01:00Z',
    details: {
      assignment: { model_attempt_budget: 2, repository_id: 'arithmetic', write_paths: ['calculator.py'] },
      agent: { id: 'dev:coding-agent', version: '0.1', supervisor: 'Fixture', registry_status: 'development_identity_not_registry_approved' },
      model: { id: 'gemini', provider: 'gemini', model: 'fixture-model', version: 'fixture-version', configured: true, ...model },
      snapshot: { commit: 'a'.repeat(40), sha256: 'b'.repeat(64), files: {} },
      resolved_model: 'offline-browser-model-double',
      model_attempts: 1, tokens_used: 150, cost: null, commands: [], events: [], planning_attempts: [],
      independent_validation: { authority: 'PARIKSHAK', status: 'pending' },
      canonical_evidence: { authority: 'BUCKET', status: 'not_submitted' }, pmc_closure: 'not_performed',
      ...details,
    },
  }) as unknown as CodingRun;

/** The lines of the Activity panel's model-call block, or null without one. */
function activityLines(html: string): string[] | null {
  const block = /<div data-testid="activity-model-call" class="space-y-0\.5">((?:<p class="break-words text-surface-300">[^<]*<\/p>)*)<\/div>/.exec(html);
  return block ? [...block[1].matchAll(/<p class="break-words text-surface-300">([^<]*)<\/p>/g)].map(match => decode(match[1])) : null;
}
/** The lines of the Evidence tab's "Model call" fact, or null without one. */
function evidenceLines(html: string): string[] | null {
  const block = /<span data-testid="coding-model-call" class="block space-y-0\.5">((?:<span class="block">[^<]*<\/span>)*)<\/span>/.exec(html);
  return block ? [...block[1].matchAll(/<span class="block">([^<]*)<\/span>/g)].map(match => decode(match[1])) : null;
}
const identity = (value: CodingRun) => renderToStaticMarkup(<AgentIdentity run={value} />);
const evidence = (value: CodingRun) => renderToStaticMarkup(<CodingEvidence run={value} />);

// ---------------------------------------------------------------- S-7.1 AC-1: the intake

describe('the intake lists each profile by provider, key label and model (S-7.1 AC-1)', () => {
  it('keeps Gemini’s text, enables a configured Claude profile and disables an unconfigured OpenAI one', () => {
    const html = intake();
    expect(html).toContain('<option value="gemini">gemini / fixture-model, version fixture-version</option>');
    expect(html).toContain('<option value="claude-plan-credits">Claude (Anthropic) · Plan credits · claude-opus-5-5 — not verified</option>');
    expect(html).toContain('<option value="openai-standard" disabled="">OpenAI · Standard · gpt-6.3-astra — key not configured</option>');
    // Nothing is chosen yet, so no profile hint; the operator note stays.
    expect(html).not.toContain('coding-model-hint');
    expect(html).toContain('Model profiles and credentials are configured by the backend operator. Keys never belong in this form.');
    // The browser suite finds fields by each label's first text node.
    for (const label of ['Manual test reference', 'Agent version', 'Approved repository', 'Server model profile', 'Assignment', 'Acceptance criteria', 'Deadline \\(your local time\\)']) {
      expect(html).toMatch(new RegExp(`<label[^>]*>${label}<(input|select|textarea)`));
    }
    expect(html).not.toMatch(SUCCESS_TONE);
  });

  it('shows the live-check hint and the credits hint under the select for a chosen Claude profile', () => {
    const html = intake({ modelId: 'claude-plan-credits' });
    expect(html).toContain('<option value="claude-plan-credits" selected="">Claude (Anthropic) · Plan credits · claude-opus-5-5 — not verified</option>');
    const hint = /<div id="coding-model-hint" data-testid="coding-model-hint" class="space-y-1">(.*?)<\/div>/.exec(html)?.[1];
    expect(hint).toBe(
      `<p class="text-sm text-surface-400">${esc(NOT_VERIFIED_TEXT)}</p>`
      + '<p class="text-sm text-surface-400">Credits come from the Plan credits key. When they run out, Builder says so and does not switch profiles.</p>',
    );
    // Right after the select's label, before the operator note.
    expect(html).toMatch(/<\/select><\/label><div id="coding-model-hint" data-testid="coding-model-hint" class="space-y-1">.*?<\/div><p class="text-sm text-surface-400">Model profiles and credentials are configured/);
    // D-W59 (P7 SF-5): the hint describes the select while a Claude or OpenAI profile is chosen.
    expect(html).toMatch(/<select required="" class="[^"]*" aria-describedby="coding-model-hint">/);
    expect(html).not.toMatch(SUCCESS_TONE);
  });

  it('says "live check passed" with its date only for a passed operator-run record', () => {
    const passed: CodingModelProfile = {
      ...CLAUDE,
      live_check: { status: 'passed', checked_at: '2026-12-24T10:00:00+00:00', requested_model: 'claude-opus-5-5', resolved_model: 'claude-opus-5-5', checks: ['coding_plan'] },
    };
    const html = intake({ modelId: 'claude-plan-credits' }, [GEMINI, passed, OPENAI]);
    expect(html).toContain('>Claude (Anthropic) · Plan credits · claude-opus-5-5 — live check passed</option>');
    expect(html).toContain('<p class="text-sm text-surface-400">Live check passed on 24 Dec 2026 with the key set at that time (synthetic task, run by the operator). Builder does not re-check keys; a replaced key is not covered.</p>');
    expect(html).not.toContain(esc(NOT_VERIFIED_TEXT));
    expect(html).not.toMatch(SUCCESS_TONE);
    // A passed record without a readable time is not a pass.
    const undated = intake({ modelId: 'claude-plan-credits' }, [GEMINI, { ...CLAUDE, live_check: { status: 'passed', checked_at: null } }, OPENAI]);
    expect(undated).toContain(`<p class="text-sm text-surface-400">${esc(NOT_VERIFIED_TEXT)}</p>`);
    // D-W58 (P7 SF-4): the option follows the same rule, so it never says "passed" beside "Not verified".
    expect(undated).toContain('>Claude (Anthropic) · Plan credits · claude-opus-5-5 — not verified</option>');
    expect(undated).not.toContain('live check passed');
  });

  it('names the Standard key for an OpenAI profile and shows no hint for Gemini', () => {
    const configured: CodingModelProfile = { ...OPENAI, configured: true };
    const html = intake({ modelId: 'openai-standard' }, [GEMINI, CLAUDE, configured]);
    expect(html).toContain('<option value="openai-standard" selected="">OpenAI · Standard · gpt-6.3-astra — not verified</option>');
    expect(html).toContain('>Credits come from the Standard key. When they run out, Builder says so and does not switch profiles.</p>');
    // A profile without a key label reads as the Standard key.
    expect(intake({ modelId: 'openai-standard' }, [{ ...configured, key_label: null }])).toContain('>Credits come from the Standard key.');
    expect(intake({ modelId: 'gemini' })).not.toContain('coding-model-hint');
    // D-W59: no aria-describedby without the hint.
    expect(intake({ modelId: 'gemini' })).not.toContain('aria-describedby="coding-model-hint"');
  });
});

// ---------------------------------------------------------------- S-7.1 AC-4: task text (decision 9a)

describe('task text with a newer server’s data-use view (S-7.1 AC-4, A-26.7)', () => {
  it('counts the gated providers of the configured profiles the intake offers', () => {
    expect(taskTextDecision(newerView({ gemini: true, anthropic: true, openai: true }), null, ['gemini', 'anthropic', 'openai'])).toEqual({ allowed: true, allProviders: true });
    // Gemini attested, Claude not: withheld.
    expect(taskTextDecision(newerView({ gemini: true }), null, ['gemini', 'anthropic'])).toEqual({ allowed: false, allProviders: true });
    // Only Gemini configured, and attested: copied (Gemini keeps working).
    expect(taskTextDecision(newerView({ gemini: true }), null, ['gemini'])).toEqual({ allowed: true, allProviders: true });
    // A configured Claude profile without CLAUDE_DATA_USE_ATTESTED: withheld.
    expect(taskTextDecision(newerView({ gemini: true }), null, ['anthropic'])).toEqual({ allowed: false, allProviders: true });
    expect(taskTextDecision(newerView({ anthropic: true }), null, ['anthropic', 'anthropic'])).toEqual({ allowed: true, allProviders: true });
    // Task text marked synthetic: copied whatever is attested; a Niyantran import also needs Niyantran text.
    expect(taskTextDecision(newerView({}, { synthetic_data_classes: ['task_text'] }), null, ['gemini', 'anthropic', 'openai'])).toEqual({ allowed: true, allProviders: true });
    expect(taskTextDecision(newerView({}, { synthetic_data_classes: ['task_text'] }), 'niyantran:6b19', ['anthropic'])).toEqual({ allowed: false, allProviders: true });
    expect(taskTextDecision(newerView({}, { synthetic_data_classes: ['task_text', 'niyantran_text'] }), 'niyantran:6b19', ['anthropic'])).toEqual({ allowed: true, allProviders: true });
    // No gated profile offered (Groq only, or nothing): the rule of an older server, not the per-provider note.
    expect(taskTextDecision(newerView(), null, ['groq'])).toEqual({ allowed: false, allProviders: false });
    expect(taskTextDecision(newerView({ gemini: true }), null, ['groq'])).toEqual({ allowed: true, allProviders: false });
    expect(taskTextDecision(newerView({}, { synthetic_data_classes: ['task_text'] }), null, [])).toEqual({ allowed: true, allProviders: false });
    // Without an offer, every listed provider counts.
    expect(taskTextDecision(newerView({ gemini: true, anthropic: true }))).toEqual({ allowed: false, allProviders: true });
    expect(taskTextDecision(newerView({ gemini: true, anthropic: true, openai: true }))).toEqual({ allowed: true, allProviders: true });
    // Gemini on a view without a Gemini entry: its paid tier.
    const noGeminiEntry = olderView({ paid_tier_attested: true, providers: [entry('anthropic', true)] });
    expect(taskTextDecision(noGeminiEntry, null, ['gemini', 'anthropic'])).toEqual({ allowed: true, allProviders: true });
    expect(taskTextDecision({ ...noGeminiEntry, paid_tier_attested: false }, null, ['gemini', 'anthropic'])).toEqual({ allowed: false, allProviders: true });
    // taskTextAllowed keeps its name and gives the decision.
    expect(taskTextAllowed(newerView({ gemini: true }), null, ['gemini', 'anthropic'])).toBe(false);
    expect(taskTextAllowed(newerView({ gemini: true }), null, ['gemini'])).toBe(true);
  });

  it('keeps the rule of an older server exactly', () => {
    // D-W78: a view that could not be read is its own state (the neutral note), never a provider's.
    expect(taskTextDecision(null, null, ['anthropic'])).toEqual({ allowed: false, allProviders: false, reason: 'unknown' });
    expect(taskTextDecision(olderView(), null, ['anthropic'])).toEqual({ allowed: false, allProviders: false });
    expect(taskTextDecision(olderView({ paid_tier_attested: true }), null, ['anthropic', 'openai'])).toEqual({ allowed: true, allProviders: false });
    expect(taskTextDecision(olderView({ synthetic_data_classes: ['task_text'] }))).toEqual({ allowed: true, allProviders: false });
    expect(taskTextDecision(olderView({ synthetic_data_classes: ['task_text'] }), 'niyantran:6b19')).toEqual({ allowed: false, allProviders: false });
    expect(taskTextAllowed(olderView({ paid_tier_attested: true }))).toBe(true);
    expect(taskTextAllowed(olderView())).toBe(false);
    expect(taskTextAllowed(null)).toBe(false);
  });

  it('shows the all-providers notes under the per-provider rule, and today’s notes otherwise', () => {
    const withheld = { linked: linkedTask(false), repositoryId: 'arithmetic' };
    const newer = intake({ ...withheld, allProviders: true }, undefined, '/coding?task=task-1');
    expect(newer).toContain(`<p role="note" class="text-sm text-surface-400">${esc(TASK_TEXT_WITHHELD_ALL_PROVIDERS_NOTE)}</p>`);
    expect(newer).not.toContain(esc(TASK_TEXT_WITHHELD_NOTE));
    const older = intake(withheld, undefined, '/coding?task=task-1');
    expect(older).toContain(`<p role="note" class="text-sm text-surface-400">${esc(TASK_TEXT_WITHHELD_NOTE)}</p>`);
    expect(older).not.toContain(esc(TASK_TEXT_WITHHELD_ALL_PROVIDERS_NOTE));
    // A story run: the story note follows the same rule.
    const story: StoryLoad = { status: 'ready', value: STORY };
    const storyNewer = intake({ ...withheld, story, allProviders: true }, undefined, '/coding?task=task-1&story=S-1.1');
    expect(storyNewer).toContain(`<p role="note" class="text-surface-300">${esc(STORY_TEXT_WITHHELD_ALL_PROVIDERS_NOTE)}</p>`);
    expect(storyNewer).not.toContain(esc(STORY_TEXT_WITHHELD_NOTE));
    const storyOlder = intake({ ...withheld, story }, undefined, '/coding?task=task-1&story=S-1.1');
    expect(storyOlder).toContain(`<p role="note" class="text-surface-300">${esc(STORY_TEXT_WITHHELD_NOTE)}</p>`);
    expect(renderToStaticMarkup(<StaticRouter location="/coding"><StoryRunNotice story={story} taskId="task-1" withheld /></StaticRouter>)).toContain(esc(STORY_TEXT_WITHHELD_NOTE));
    // The exact texts (A-21; D-1a, review FR-10: the synthetic mark only on a development or test server).
    expect(TASK_TEXT_WITHHELD_ALL_PROVIDERS_NOTE).toBe('Only the task title was filled in. The approved plan, description and non-goals were not copied, because the operator has not confirmed data use for every model provider on this server (decision 9a), so task text is not copied into a run. Type what the model needs, or ask the operator to confirm data use or (only on a development or test server) mark task text as synthetic.');
    expect(STORY_TEXT_WITHHELD_ALL_PROVIDERS_NOTE).toBe('The story’s text was not copied either, because it is task text (decision 9a). A story run sends the server’s copy of the story to the model as its objective, so its plan is refused until the operator confirms data use for the chosen provider or (only on a development or test server) marks task text as synthetic.');
  });

  it('blocks Create while copied task text would go to a provider the operator has not confirmed', () => {
    const copied = { taskTextWithheld: false, externalRef: null };
    expect(taskTextProviderBlocked(copied, newerView({ gemini: true }), CLAUDE)).toBe(true);
    expect(taskTextProviderBlocked(copied, newerView({ gemini: true }), OPENAI)).toBe(true);
    expect(taskTextProviderBlocked(copied, newerView({ gemini: true, anthropic: true }), CLAUDE)).toBe(false);
    expect(taskTextProviderBlocked(copied, newerView({ gemini: true }), GEMINI)).toBe(false);
    expect(taskTextProviderBlocked(copied, newerView(), GEMINI)).toBe(true);
    expect(taskTextProviderBlocked(copied, newerView({}, { synthetic_data_classes: ['task_text'] }), CLAUDE)).toBe(false);
    expect(taskTextProviderBlocked({ taskTextWithheld: false, externalRef: 'niyantran:6b19' }, newerView({}, { synthetic_data_classes: ['task_text'] }), CLAUDE)).toBe(true);
    // Not blocked: nothing copied, an older server, no view, no link, no profile, a provider outside the gate.
    expect(taskTextProviderBlocked({ taskTextWithheld: true, externalRef: null }, newerView(), CLAUDE)).toBe(false);
    expect(taskTextProviderBlocked(copied, olderView(), CLAUDE)).toBe(false);
    expect(taskTextProviderBlocked(copied, null, CLAUDE)).toBe(false);
    expect(taskTextProviderBlocked(null, newerView(), CLAUDE)).toBe(false);
    expect(taskTextProviderBlocked(copied, newerView(), undefined)).toBe(false);
    expect(taskTextProviderBlocked(copied, newerView(), { provider: 'groq' })).toBe(false);
    expect(TASK_TEXT_PROVIDER_BLOCKED_TEXT).toBe('Task text is filled in, but the operator has not confirmed data use for the chosen profile’s provider (decision 9a). Choose another profile, or use a manual run instead.');

    const seed = { linked: linkedTask(true), repositoryId: 'arithmetic', modelId: 'claude-plan-credits' };
    const blocked = intake({ ...seed, dataUse: newerView({ gemini: true }) }, undefined, '/coding?task=task-1');
    expect(blocked).toMatch(/<button [^>]*disabled=""[^>]*>Inspect approved repository<\/button>/);
    expect(blocked).toContain(`<p id="coding-intake-blocked" class="text-sm text-surface-400">${esc(TASK_TEXT_PROVIDER_BLOCKED_TEXT)}</p>`);
    // With Claude's attestation (or an older server) Create is not held for this reason.
    for (const dataUse of [newerView({ gemini: true, anthropic: true }), olderView({ paid_tier_attested: true })]) {
      const open = intake({ ...seed, dataUse }, undefined, '/coding?task=task-1');
      expect(open).not.toContain(esc(TASK_TEXT_PROVIDER_BLOCKED_TEXT));
      expect(open).not.toMatch(/<button [^>]*disabled=""[^>]*>Inspect approved repository<\/button>/);
    }
  });
});

// ---------------------------------------------------------------- review fixes D-W73 and D-W78 (decision 9a)

describe('a Niyantran task under an attestation, the offered providers and an unread view (D-W73, D-W78)', () => {
  const NIYANTRAN_REF = 'niyantran:6b19';
  const niyantranTask = task({ external_ref: NIYANTRAN_REF });
  const prefillOf = (includeTaskText: boolean) => {
    const value = taskPrefill(niyantranTask, 'owner-1', { includeTaskText });
    if (!value.ok) throw new Error('expected a linked prefill');
    return value;
  };
  const consent = { external_data_classes: ['niyantran_text'] };

  it('copies a Niyantran task’s text under a confirmation only with the niyantran_text consent or its synthetic mark', () => {
    // Newer server: Claude confirmed, Niyantran text neither consented nor marked synthetic.
    expect(taskTextDecision(newerView({ anthropic: true }), NIYANTRAN_REF, ['anthropic'])).toEqual({ allowed: false, allProviders: true, reason: 'niyantran_consent' });
    expect(taskTextDecision(newerView({ anthropic: true }, consent), NIYANTRAN_REF, ['anthropic'])).toEqual({ allowed: true, allProviders: true });
    expect(taskTextDecision(newerView({ anthropic: true }, { synthetic_data_classes: ['niyantran_text'] }), NIYANTRAN_REF, ['anthropic'])).toEqual({ allowed: true, allProviders: true });
    // Every offered provider must still be confirmed: a missing confirmation keeps the provider note.
    expect(taskTextDecision(newerView({ anthropic: true }, consent), NIYANTRAN_REF, ['gemini', 'anthropic'])).toEqual({ allowed: false, allProviders: true });
    expect(taskTextDecision(newerView({ gemini: true }), NIYANTRAN_REF, ['gemini', 'anthropic'])).toEqual({ allowed: false, allProviders: true });
    // A task that did not come from Niyantran needs no consent.
    expect(taskTextDecision(newerView({ anthropic: true }), null, ['anthropic'])).toEqual({ allowed: true, allProviders: true });
    expect(taskTextDecision(newerView({ anthropic: true }), 'PMC-17', ['anthropic'])).toEqual({ allowed: true, allProviders: true });
    // Older server (the paid tier): the same gap is closed for Gemini.
    expect(taskTextDecision(olderView({ paid_tier_attested: true }), NIYANTRAN_REF)).toEqual({ allowed: false, allProviders: false, reason: 'niyantran_consent' });
    expect(taskTextDecision(olderView({ paid_tier_attested: true, ...consent }), NIYANTRAN_REF)).toEqual({ allowed: true, allProviders: false });
    expect(taskTextDecision(olderView({ paid_tier_attested: true }), null)).toEqual({ allowed: true, allProviders: false });
    // Both marks still allow it without any confirmation, as before.
    expect(taskTextDecision(newerView({}, { synthetic_data_classes: ['task_text', 'niyantran_text'] }), NIYANTRAN_REF, ['anthropic'])).toEqual({ allowed: true, allProviders: true });
  });

  it('blocks Create for copied Niyantran text when the chosen provider is confirmed but the consent is missing', () => {
    const copied = { taskTextWithheld: false, externalRef: NIYANTRAN_REF };
    expect(taskTextProviderBlocked(copied, newerView({ anthropic: true }), CLAUDE)).toBe(true);
    expect(taskTextProviderBlocked(copied, newerView({ anthropic: true }, consent), CLAUDE)).toBe(false);
    expect(taskTextProviderBlocked(copied, newerView({ anthropic: true }, { synthetic_data_classes: ['niyantran_text'] }), CLAUDE)).toBe(false);
    expect(taskTextProviderBlocked({ taskTextWithheld: false, externalRef: null }, newerView({ anthropic: true }), CLAUDE)).toBe(false);
  });

  it('an attested Claude-only configuration copies only the title of a Niyantran task without the consent, and the text with it', () => {
    const claudeOnly = capabilities([CLAUDE]);
    expect(offeredProviders(claudeOnly)).toEqual(['anthropic']);
    // Without the consent: the title only, and the note names the missing consent.
    const withoutConsent = newerView({ anthropic: true });
    const refused = taskTextDecision(withoutConsent, niyantranTask.external_ref, offeredProviders(claudeOnly));
    expect(refused).toEqual({ allowed: false, allProviders: true, reason: 'niyantran_consent' });
    const titleOnly = prefillOf(refused.allowed);
    expect(titleOnly.taskTextWithheld).toBe(true);
    expect(titleOnly.goal).toBe('Correct the arithmetic addition');
    expect(titleOnly.acceptanceCriteria).toBe('');
    const html = intake(
      { linked: titleOnly, repositoryId: 'arithmetic', dataUse: withoutConsent, allProviders: refused.allProviders, reason: refused.reason },
      [CLAUDE], '/coding?task=task-1',
    );
    expect(html).toContain(`<p role="note" class="text-sm text-surface-400">${esc(TASK_TEXT_NIYANTRAN_NOTE)}</p>`);
    expect(html).not.toContain(esc(TASK_TEXT_WITHHELD_ALL_PROVIDERS_NOTE));
    expect(html).not.toContain('Approved execution plan');
    expect(TASK_TEXT_NIYANTRAN_NOTE).toBe('Only the task title was filled in. The approved plan, description and non-goals were not copied, because this task came from Niyantran and the operator has not consented to sending Niyantran text to model providers (niyantran_text in MODEL_EXTERNAL_DATA_CLASSES; decision 9a), so task text is not copied into a run. Type what the model needs, or ask the operator to give that consent or (only on a development or test server) mark Niyantran text as synthetic.');
    // A story run of that task says why its plan would be refused.
    const story: StoryLoad = { status: 'ready', value: STORY };
    const storyHtml = intake(
      { linked: titleOnly, story, repositoryId: 'arithmetic', allProviders: true, reason: 'niyantran_consent' },
      [CLAUDE], '/coding?task=task-1&story=S-1.1',
    );
    expect(storyHtml).toContain(`<p role="note" class="text-surface-300">${esc(STORY_TEXT_WITHHELD_NIYANTRAN_NOTE)}</p>`);
    expect(storyHtml).not.toContain(esc(STORY_TEXT_WITHHELD_ALL_PROVIDERS_NOTE));
    // With the consent: the approved plan, description and non-goals are copied.
    const withConsent = newerView({ anthropic: true }, consent);
    const copied = taskTextDecision(withConsent, niyantranTask.external_ref, offeredProviders(claudeOnly));
    expect(copied).toEqual({ allowed: true, allProviders: true });
    const full = prefillOf(copied.allowed);
    expect(full.taskTextWithheld).toBe(false);
    expect(full.goal).toContain('Approved execution plan:');
    expect(full.goal).toContain('Correct add() in the three source files.');
    expect(taskTextProviderBlocked(full, withConsent, CLAUDE)).toBe(false);
  });

  it('offeredProviders counts only configured profiles, each gated provider once (F3-1)', () => {
    const unconfiguredClaude: CodingModelProfile = { ...CLAUDE, configured: false };
    expect(offeredProviders(capabilities([GEMINI, unconfiguredClaude]))).toEqual(['gemini']);
    expect(offeredProviders(capabilities([GEMINI, CLAUDE, OPENAI]))).toEqual(['gemini', 'anthropic']);
    expect(offeredProviders(capabilities([CLAUDE, { ...CLAUDE, id: 'claude-standard', key_label: 'standard' }, GEMINI]))).toEqual(['gemini', 'anthropic']);
    const groq: CodingModelProfile = { id: 'groq', provider: 'groq', model: 'llama', version: '1', configured: true };
    expect(offeredProviders(capabilities([groq]))).toEqual([]);
    expect(offeredProviders(capabilities([]))).toEqual([]);
    // A Gemini-only manifest with an attested Gemini entry copies task text, although the view also
    // lists the unattested Claude and OpenAI entries (A-26.7).
    const geminiOnly = capabilities([GEMINI]);
    expect(offeredProviders(geminiOnly)).toEqual(['gemini']);
    expect(taskTextDecision(newerView({ gemini: true }), null, offeredProviders(geminiOnly))).toEqual({ allowed: true, allProviders: true });
    // An unconfigured Claude profile beside it does not count either.
    expect(taskTextDecision(newerView({ gemini: true }), null, offeredProviders(capabilities([GEMINI, unconfiguredClaude])))).toEqual({ allowed: true, allProviders: true });
    // The prefill passes exactly this offer and keeps the decision's reason (a static render runs no effect).
    const form = source('components/coding/IntakeForm.tsx');
    expect(form).toContain('const decision = taskTextDecision(view, task.external_ref, offeredProviders(capabilities));');
    expect(form).toContain('setWithheldReason(decision.reason);');
  });

  it('gives a neutral note when the data-use view could not be read (D-W78)', () => {
    expect(TASK_TEXT_UNREAD_NOTE).toBe("Only the task title was filled in: Builder could not read the server's data-use settings, so task text was not copied (decision 9a). Reload to try again.");
    const unread = taskTextDecision(null, NIYANTRAN_REF, ['anthropic']);
    expect(unread).toEqual({ allowed: false, allProviders: false, reason: 'unknown' });
    expect(taskTextWithheldNote(unread)).toBe(TASK_TEXT_UNREAD_NOTE);
    const html = intake({ linked: linkedTask(false), repositoryId: 'arithmetic', reason: 'unknown' }, undefined, '/coding?task=task-1');
    expect(html).toContain(`<p role="note" class="text-sm text-surface-400">${esc(TASK_TEXT_UNREAD_NOTE)}</p>`);
    expect(html).not.toContain(esc(TASK_TEXT_WITHHELD_NOTE));
    expect(html).not.toContain('paid Gemini tier');
    // Review SF-1: a story run's note is neutral too.
    const story: StoryLoad = { status: 'ready', value: STORY };
    const storyHtml = renderToStaticMarkup(<StaticRouter location="/coding"><StoryRunNotice story={story} taskId="task-1" withheld reason="unknown" /></StaticRouter>);
    expect(storyHtml).toContain(`<p role="note" class="text-surface-300">${esc(STORY_TEXT_UNREAD_NOTE)}</p>`);
    expect(storyHtml).not.toContain(esc(STORY_TEXT_WITHHELD_NOTE));
    expect(storyHtml).not.toContain('Gemini');
    // The other states keep their notes.
    expect(taskTextWithheldNote({ allProviders: false })).toBe(TASK_TEXT_WITHHELD_NOTE);
    expect(taskTextWithheldNote({ allProviders: true })).toBe(TASK_TEXT_WITHHELD_ALL_PROVIDERS_NOTE);
    expect(taskTextWithheldNote({ allProviders: true, reason: 'niyantran_consent' })).toBe(TASK_TEXT_NIYANTRAN_NOTE);
    expect(taskTextWithheldNote({ allProviders: false, reason: 'niyantran_consent' })).toBe(TASK_TEXT_NIYANTRAN_NOTE);
  });
});

// ---------------------------------------------------------------- D-1a (review FR-10): where the synthetic mark is allowed

describe('the intake notes limit the advice to mark text synthetic to a development or test server (D-1a, review FR-10)', () => {
  // A sandbox server (ENVIRONMENT=sandbox, real users) refuses to start with MODEL_SYNTHETIC_DATA_CLASSES,
  // so a note that suggests the mark says where it is allowed, as the Settings data-use card does.
  const LIMIT = '(only on a development or test server) ';
  it('puts the limit right before each note’s marking advice, the note’s only mention of the mark', () => {
    const notes: [string, string][] = [
      [TASK_TEXT_WITHHELD_ALL_PROVIDERS_NOTE, 'mark task text as synthetic.'],
      [TASK_TEXT_NIYANTRAN_NOTE, 'mark Niyantran text as synthetic.'],
      [STORY_TEXT_WITHHELD_NOTE, 'marks task text as synthetic.'],
      [STORY_TEXT_WITHHELD_ALL_PROVIDERS_NOTE, 'marks task text as synthetic.'],
      [STORY_TEXT_WITHHELD_NIYANTRAN_NOTE, 'marks it as synthetic.'],
    ];
    for (const [note, advice] of notes) {
      expect(note.slice(note.length - LIMIT.length - advice.length)).toBe(`${LIMIT}${advice}`);
      expect(note.split('synthetic').length - 1).toBe(1);
    }
    // The two story notes that no other test pins, word for word.
    expect(STORY_TEXT_WITHHELD_NOTE).toBe('The story’s text was not copied either, because it is task text (decision 9a). A story run sends the server’s copy of the story to the model as its objective, so with Gemini its plan is refused until the operator confirms a paid tier or (only on a development or test server) marks task text as synthetic.');
    expect(STORY_TEXT_WITHHELD_NIYANTRAN_NOTE).toBe('The story’s text was not copied either, because it is task text from a Niyantran task (decision 9a). A story run sends the server’s copy of the story to the model as its objective, so its plan is refused until the operator consents to sending Niyantran text or (only on a development or test server) marks it as synthetic.');
    // The form exports no other text with that advice, so a new note without the limit is caught too.
    const advising = Object.values(intakeForm).filter((value) => typeof value === 'string' && value.includes(' as synthetic'));
    expect(advising.sort()).toEqual(notes.map(([note]) => note).sort());
  });
});

// ---------------------------------------------------------------- S-7.1 AC-2: the run's model-call record

describe('a run’s model-call record in the Activity panel and the Evidence tab (S-7.1 AC-2)', () => {
  it('shows the double’s six lines, labelled as an offline test double', () => {
    for (const [call, lines, model] of [
      [CLAUDE_DOUBLE, CLAUDE_DOUBLE_LINES, CLAUDE_MODEL],
      [OPENAI_DOUBLE, OPENAI_DOUBLE_LINES, { id: 'openai-standard', provider: 'openai', model: 'gpt-6.3-astra', version: 'gpt-6.3-astra', key_label: 'standard' }],
    ] as const) {
      const value = run({ model_call: call }, model);
      expect(activityLines(identity(value))).toEqual(lines);
      expect(evidenceLines(evidence(value))).toEqual(lines);
      // After the "Provider-reported model" fact, as a wide "Model call" fact.
      expect(bare(evidence(value))).toMatch(/<dt class="text-surface-400">Provider-reported model<\/dt><dd [^>]*>[^<]*<\/dd><\/div><div class="min-w-0 sm:col-span-2"><dt class="text-surface-400">Model call<\/dt>/);
      expect(bare(identity(value))).toMatch(/Provider-reported model: [^<]*<\/p><div data-testid="activity-model-call"/);
      expect(identity(value)).not.toMatch(SUCCESS_TONE);
      expect(evidence(value)).not.toMatch(SUCCESS_TONE);
    }
  });

  it('shows the fallback line when a fallback model answered', () => {
    const lines = [
      'Provider: Claude (Anthropic)',
      'Key: Plan credits (CLAUDE_PLAN_CREDITS_API_KEY)',
      'Model: claude-opus-5-5 requested; claude-opus-5 reported by the provider',
      'Effort: high',
      'A fallback model answered: claude-opus-5 (after claude-opus-5-5 declined)',
      'Tokens: 947 in · 264 out · 1,211 total',
    ];
    const value = run({ model_call: FALLBACK, resolved_model: 'claude-opus-5' }, CLAUDE_MODEL);
    expect(activityLines(identity(value))).toEqual(lines);
    expect(evidenceLines(evidence(value))).toEqual(lines);
  });

  it('shows the credits text whole for a credits failure', () => {
    const lines = [
      'Provider: Claude (Anthropic)',
      'Key: Plan credits (CLAUDE_PLAN_CREDITS_API_KEY)',
      'Model: claude-opus-5-5 requested; no model reported',
      'Effort: high',
      "Outcome: This profile's credits are used up; choose another profile.",
    ];
    const value = run({ model_call: CREDITS, resolved_model: null, status: 'blocked' }, CLAUDE_MODEL);
    expect(activityLines(identity(value))).toEqual(lines);
    expect(evidenceLines(evidence(value))).toEqual(lines);
    // The run's failure notice: the fixed text and the provider's reason.
    const notice = renderToStaticMarkup(<CodingFailureNotice failure={{ code: 'credits_exhausted', message: CREDITS_TEXT, details: { reason: 'credit_balance' } }} />);
    expect(decode(bare(notice))).toContain(`${CREDITS_TEXT} <span class="font-mono text-[13px] font-normal">(credits_exhausted)</span>`);
    expect(decode(notice)).toContain(`Cause: ${CREDITS_TEXT} (credit_balance)`);
  });

  it('renders a run without a record exactly as before (Gemini, older servers, model_call null)', () => {
    const gemini = run();
    for (const render of [identity, evidence]) {
      for (const empty of [run({ model_call: null }), run({ model_call: {} }), run({ model_call: 'not a record' })]) expect(render(empty)).toBe(render(gemini));
      expect(render(gemini)).not.toContain('Provider: ');
      expect(render(gemini)).not.toContain('model-call');
      expect(render(gemini)).not.toContain('Model call');
    }
    // Nothing sits between the model facts and the facts that followed them before.
    expect(bare(identity(gemini))).toContain('<p class="break-words text-surface-300">Provider-reported model: offline-browser-model-double</p><p class="break-all text-surface-300">Source: ');
    expect(bare(evidence(gemini))).toMatch(/<dt class="text-surface-400">Provider-reported model<\/dt><dd [^>]*>offline-browser-model-double<\/dd><\/div><div class="min-w-0"><dt class="text-surface-400">Model attempts<\/dt>/);
  });
});

describe('a planning attempt’s facts (S-7.1 AC-2, B-6)', () => {
  const attempt = (call?: unknown, resolved = 'offline-browser-model-double'): CodingPlanningAttempt =>
    ({ attempt: 1, at: '2026-12-24T09:00:30Z', outcome: 'plan_proposed', tokens_used: 150, resolved_model: resolved, ...(call !== undefined ? { model_call: call } : {}) }) as unknown as CodingPlanningAttempt;

  it('adds the record’s summary, which names a fallback answer once (D-W77)', () => {
    expect(attemptFacts(attempt())).toEqual(['150 tokens', 'model offline-browser-model-double']);
    expect(attemptFacts(attempt(null))).toEqual(['150 tokens', 'model offline-browser-model-double']);
    expect(attemptFacts(attempt(CLAUDE_DOUBLE))).toEqual(['150 tokens', 'model offline-browser-model-double', 'Claude (Anthropic) · Plan credits · offline-browser-model-double (offline test double)']);
    expect(attemptFacts(attempt(OPENAI_DOUBLE))).toEqual(['150 tokens', 'model offline-browser-model-double', 'OpenAI · Standard · offline-browser-model-double (offline test double)']);
    const facts = attemptFacts(attempt(FALLBACK, 'claude-opus-5'));
    expect(facts).toEqual(['150 tokens', 'model claude-opus-5', 'Claude (Anthropic) · Plan credits · claude-opus-5 (fallback model answered after claude-opus-5-5 declined)']);
    expect(facts.join(', ').split('fallback model answered')).toHaveLength(2);
    expect(attemptFacts({ attempt: 2, at: '2026-12-24T09:01:00Z', outcome: 'provider_unavailable' })).toEqual([]);
  });

  it('uses the same facts on the timeline and the Plan tab, and today’s line without a record', () => {
    const fallback = run({ planning_attempts: [attempt(FALLBACK, 'claude-opus-5')] }, CLAUDE_MODEL);
    const line = '150 tokens, model claude-opus-5, Claude (Anthropic) · Plan credits · claude-opus-5 (fallback model answered after claude-opus-5-5 declined)';
    expect(timelineItems(fallback).find(item => item.kind === 'model')?.detail[0]).toBe(line);
    expect(bare(renderToStaticMarkup(<CodingPlanPanel run={fallback} />))).toContain(`<span class="text-surface-300"> (${line})</span>`);
    const gemini = run({ planning_attempts: [attempt()] });
    expect(timelineItems(gemini).find(item => item.kind === 'model')?.detail).toEqual(['150 tokens, model offline-browser-model-double']);
    const plan = bare(renderToStaticMarkup(<CodingPlanPanel run={gemini} />));
    expect(plan).toContain('Attempt 1</span>, <time');
    expect(plan).toContain(': plan proposed<span class="text-surface-300"> (150 tokens, model offline-browser-model-double)</span></li>');
    // An attempt with no facts gets no brackets at all.
    expect(bare(renderToStaticMarkup(<CodingPlanPanel run={run({ planning_attempts: [{ attempt: 1, at: '2026-12-24T09:00:30Z', outcome: 'provider_unavailable' }] })} />)))
      .toContain(': provider unavailable</li>');
  });
});

describe('the Coding page’s Model item names the key label (B-6)', () => {
  it('reads "declared · Plan credits" for a profile with a key label and "declared" without one', () => {
    expect(`declared${modelContextSuffix({ key_label: 'plan_credits' })}`).toBe('declared · Plan credits');
    expect(`declared${modelContextSuffix({ key_label: 'standard' })}`).toBe('declared · Standard');
    expect(modelContextSuffix({})).toBe('');
    expect(modelContextSuffix({ key_label: null })).toBe('');
    expect(modelContextSuffix({ key_label: '' })).toBe('');
    // D-W57 (P7 SF-3): a Claude or OpenAI profile without a label uses the standard key.
    expect(modelContextSuffix({ provider: 'openai' })).toBe(' · Standard');
    expect(modelContextSuffix({ provider: 'anthropic', key_label: null })).toBe(' · Standard');
    expect(modelContextSuffix({ provider: 'openai', key_label: 'plan_credits' })).toBe(' · Plan credits');
    expect(modelContextSuffix({ provider: 'gemini' })).toBe('');
    // A static render of the page has no run, so the item is pinned as source text.
    expect(source('pages/CodingPage.tsx')).toContain('<span className="text-surface-400">{`declared${modelContextSuffix(run.details.model)}`}</span>');
  });
});

// ---------------------------------------------------------------- S-7.1 AC-3: failure causes

describe('the failure causes of Claude and OpenAI calls (S-7.1 AC-3, B-7)', () => {
  it('names every reason the backend gives, with the credits text whole', () => {
    const causes: [string, string][] = [
      ['credits_exhausted', CREDITS_TEXT],
      ['billing', CREDITS_TEXT],
      ['credit_balance', CREDITS_TEXT],
      ['spend_limit', CREDITS_TEXT],
      ['usage_limit', CREDITS_TEXT],
      ['insufficient_quota', CREDITS_TEXT],
      ['refusal', 'The model declined the request'],
      ['provider_auth_failed', 'Provider rejected the profile key'],
      ['provider_permission_denied', 'Provider refused the key for this model or workspace'],
      ['provider_model_unavailable', 'Provider did not find the model'],
      ['provider_workspace_required', 'The key needs a workspace setting'],
      ['provider_rate_limited', 'Provider rate limit reached'],
      ['provider_rejected_request', 'Provider rejected the request'],
      ['provider_fallback_not_permitted', 'The model does not accept the configured fallback models'],
      ['provider_not_configured', 'Profile key not configured'],
      ['provider_key_invalid', 'Profile key is malformed'],
      ['provider_environment_conflict', 'A server environment variable blocks Claude requests'],
      ['overloaded', 'Provider overloaded'],
      ['http_5xx', 'Provider server error'],
      ['failed', 'Provider reported the request as failed'],
      ['http_error', 'Provider answered with an unexpected HTTP status'],
      // Already mapped before WS16 (an OpenAI 504 is a timeout, D-W43).
      ['timeout', 'Provider request timed out'],
      ['network', 'Provider could not be reached'],
      ['request_failed', 'Provider request failed'],
    ];
    for (const [reason, text] of causes) expect(describeFailure({ reason })).toEqual([`Cause: ${text} (${reason})`]);
    expect(describeFailure({ reason: 'provider_refused_other' })).toEqual(['Cause: provider refused other (provider_refused_other)']);
  });

  it('treats a 503 data_use_not_attested as a definite refusal: nothing was sent', () => {
    const text = 'The operator has not confirmed Claude data use (CLAUDE_DATA_USE_ATTESTED), so Builder does not send real code, task text, documents or Niyantran text to Claude. Nothing was sent.';
    const error = new ApiError(503, text, { detail: text, code: 'data_use_not_attested' });
    expect(NOTHING_SENT_CODES).toEqual(['paid_tier_required', 'data_use_unclassified', 'data_use_not_attested', 'base_layer_over_cap', 'standards_layer_invalid']);
    expect(definiteRefusal(error)).toBe(true);
    expect(outcomeUncertain(error)).toBe(false);
    // A provider failure after the gate may still have been billed: not definite.
    expect(definiteRefusal(new ApiError(503, 'The model request failed.', { code: 'provider_unavailable' }))).toBe(false);
  });
});

// ---------------------------------------------------------------- S-7.3: the browser workflow's exact texts

describe('tests/model_providers_workflow.mjs checks the texts the app shows (S-7.3 AC-1, B-12)', () => {
  // The real browser walk (node tests/browser_smoke.mjs --models, run by the integrator) asserts these
  // texts; this pins that the workflow holds each of them exactly as the exports build them.
  const workflow = source('../tests/model_providers_workflow.mjs');

  it('holds every exact text it checks', () => {
    const texts = [
      CONFIGURED_TEXT,
      NOT_CONFIGURED_TEXT,
      NOT_VERIFIED_TEXT,
      MODEL_KEY_SOURCE_TEXTS.environment_first,
      profileOptionText(GEMINI),
      profileOptionText(CLAUDE),
      profileOptionText({ ...CLAUDE, id: 'claude-standard', key_label: 'standard', configured: false }),
      profileOptionText({ ...OPENAI, configured: true }),
      'Credits come from the Plan credits key. When they run out, Builder says so and does not switch profiles.',
      ...modelCallLines(CLAUDE_DOUBLE),
      ...modelCallLines(OPENAI_DOUBLE),
      `declared${modelContextSuffix({ key_label: 'plan_credits' })}`,
      `declared${modelContextSuffix({ key_label: 'standard' })}`,
      'Google Gemini — key',
      'Claude (Anthropic) — Plan credits',
      'Claude (Anthropic) — Standard',
      'OpenAI — Standard',
    ];
    expect(texts).toContain('Claude (Anthropic) · Standard · claude-opus-5-5 — key not configured');
    expect(modelCallLines(CLAUDE_DOUBLE)).toEqual(CLAUDE_DOUBLE_LINES);
    expect(modelCallLines(OPENAI_DOUBLE)).toEqual(OPENAI_DOUBLE_LINES);
    for (const value of texts) expect(workflow).toContain(`'${value}'`);
  });

  it('names the double in its results and is wired into the runner and the npm script', () => {
    expect(workflow).toContain('export const MODEL_DOUBLES');
    expect(workflow).toContain('export async function runModelProvidersWorkflow({ page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results })');
    expect(workflow).toContain("'model-providers-desktop.png'");
    expect(workflow).not.toContain('restartApi');
    const runner = source('../tests/browser_smoke.mjs');
    expect(runner).toContain("import { runModelProvidersWorkflow, MODEL_DOUBLES } from './model_providers_workflow.mjs';");
    expect(runner).toContain("const modelsOnly = process.argv.includes('--models');");
    expect(runner).toContain("model_doubles: daily || documentsOnly || specsOnly || terminalOnly ? 'not exercised' : MODEL_DOUBLES,");
    // The full suite runs the model providers workflow last, after the terminal workflow.
    const terminal = runner.lastIndexOf('await runTerminalWorkflow(');
    const models = runner.lastIndexOf('await runModelProvidersWorkflow(');
    expect(models).toBeGreaterThan(terminal);
    expect(runner.indexOf('await runModelProvidersWorkflow(')).toBeLessThan(terminal);
    for (const name of ['CLAUDE_PLAN_CREDITS_API_KEY', 'CLAUDE_STANDARD_API_KEY', 'OPENAI_STANDARD_API_KEY']) expect(runner).toContain(`    ${name}: '',`);
    for (const name of ['CLAUDE_DATA_USE_ATTESTED', 'OPENAI_DATA_USE_ATTESTED']) expect(runner).toContain(`    ${name}: 'false',`);
    // D-W81: the coding model-call cap is pinned in the API's environment, beside the TERMINAL_* pins,
    // so a low CODING_MODEL_CALL_BUDGET in the backend's own .env cannot fail the last workflows.
    const budget = runner.indexOf("    CODING_MODEL_CALL_BUDGET: '50',");
    expect(budget).toBeGreaterThan(runner.indexOf("    TERMINAL_SNAPSHOT_BEFORE_APPROVAL: 'true',"));
    expect(budget).toBeGreaterThan(runner.indexOf('  const apiEnv = {'));
    expect(budget).toBeLessThan(runner.indexOf('  const startApi = '));
    expect(runner.indexOf('  const apiEnv = {')).toBeGreaterThan(0);
    expect(source('../package.json')).toContain('"test:browser:models": "node tests/browser_smoke.mjs --models"');
  });
});
