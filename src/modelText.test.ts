// WS16 model providers, frontend S-6.1 (architecture A-19 with packet P6 Amendment B): the pure model
// texts and tolerant readers (src/components/models/modelText.ts), the model-providers service over a
// stubbed fetch, and the spec readers keeping a model-call record. No server, no model provider and no
// browser here. Keys never appear: the seeds name key settings only, plus a placeholder that must not
// be copied.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setApiBaseUrl } from './services/api';
import { agentRuntimeApi } from './services/agentRuntime';
import { modelDraft, normalizeVersion } from './services/specs';
import {
  CONFIGURED_TEXT,
  CREDITS_TEXT,
  IGNORED_ENVIRONMENT_TEXT,
  KEY_LABEL_NAMES,
  KEY_SOURCE_NOT_REPORTED_TEXT,
  MODEL_KEY_SOURCE_TEXTS,
  NOT_CONFIGURED_TEXT,
  NOT_VERIFIED_TEXT,
  PROVIDER_NAMES,
  SOURCE_TEXTS,
  dateText,
  keyLabelName,
  liveCheckText,
  modelCallLines,
  modelCallSummary,
  normalizeLiveCheck,
  normalizeModelCall,
  normalizeProvidersView,
  profileOptionText,
  providerName,
} from './components/models/modelText';
import type { GenerationJobItem, HealthData } from './types';
import type { DataUseView } from './types/agentRuntime';
import type { CodingModelProfile, CodingPlanningAttempt, CodingRun, ModelDataUse } from './types/coding';
import type { EodTaskDraft } from './types/daily';
import type { DraftAttempt, VersionSummary } from './types/specs';
import type { GuidanceAttempt } from './types/tasks';
import type {
  DataUseProvider,
  GlobalModelRouting,
  LiveCheckStatus,
  ModelCallRecord,
  ModelCallUsage,
  ModelProvidersView,
  ProviderCredential,
} from './types/models';

/** True only when every key K is optional on T (an older server may leave it out); checked by tsc -b. */
type OptionalKeys<T, K extends keyof T> = {} extends Pick<T, K> ? true : false;

const API = 'http://models.test/api/v1';
const PLACEHOLDER = 'placeholder-not-a-key-0123456789';
const PASSED_TEXT =
  'Live check passed on 24 Dec 2026 with the key set at that time (synthetic task, run by the operator). Builder does not re-check keys; a replaced key is not covered.';
const A5_KEYS = [
  'schema', 'origin', 'provider', 'key_label', 'key_setting', 'profile_id', 'call_type', 'requested_model', 'resolved_model',
  'effort', 'refusal_fallbacks', 'fallback_used', 'workspace_header_sent', 'usage', 'attempts', 'outcome', 'request_id',
];

/** A Claude plan-credits record as backend structured.record() writes it. */
const claudeCall = (overrides: Partial<ModelCallRecord> = {}): ModelCallRecord => ({
  schema: 'model-call/1',
  origin: 'provider_api',
  provider: 'anthropic',
  key_label: 'plan_credits',
  key_setting: 'CLAUDE_PLAN_CREDITS_API_KEY',
  profile_id: 'claude-plan-credits',
  call_type: 'coding_plan',
  requested_model: 'claude-opus-5-5',
  resolved_model: 'claude-opus-5-5',
  effort: 'high',
  refusal_fallbacks: ['claude-opus-5'],
  fallback_used: false,
  workspace_header_sent: false,
  usage: { input_tokens: 1200, output_tokens: 340, total_tokens: 1540, reasoning_tokens: 90 },
  attempts: 1,
  outcome: 'succeeded',
  request_id: 'req_0123abc',
  ...overrides,
});
/** The browser fixture's labelled double (backend tests/coding_browser_fixture.py double_record). */
const doubleCall = (overrides: Partial<ModelCallRecord> = {}): ModelCallRecord =>
  claudeCall({
    origin: 'offline_test_double',
    resolved_model: 'offline-test-double',
    usage: { input_tokens: null, output_tokens: null, total_tokens: 150, reasoning_tokens: null },
    request_id: null,
    ...overrides,
  });

const profile = (overrides: Partial<CodingModelProfile> = {}): CodingModelProfile => ({
  id: 'gemini-default',
  provider: 'gemini',
  model: 'gemini-2.5-flash',
  version: '2.5',
  configured: true,
  native_inference_verified: null,
  ...overrides,
});
const passed = { status: 'passed' as const, checked_at: '2026-12-24T10:00:00+00:00', requested_model: 'claude-opus-5-5', resolved_model: 'claude-opus-5-5', checks: ['guidance', 'source_proposal'] };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => setApiBaseUrl(API));
afterEach(() => {
  vi.unstubAllGlobals();
  setApiBaseUrl('');
});

describe('the A-19 types (S-6.1 AC-1)', () => {
  it('exist, and every new field on an existing type is optional, so older servers still type-check', () => {
    // Compile-time checks: tsc -b reads this file, and a required field would make a line false.
    const optional: true[] = [
      true satisfies OptionalKeys<HealthData, 'model_keys_configured'>,
      true satisfies OptionalKeys<GenerationJobItem, 'model_call'>,
      true satisfies OptionalKeys<GuidanceAttempt, 'model_call'>,
      true satisfies OptionalKeys<DraftAttempt, 'model_call'>,
      true satisfies OptionalKeys<VersionSummary, 'model_call'>,
      true satisfies OptionalKeys<EodTaskDraft, 'generation'>,
      true satisfies OptionalKeys<DataUseView, 'providers'>,
      true satisfies OptionalKeys<CodingPlanningAttempt, 'model_call'>,
      true satisfies OptionalKeys<CodingRun['details'], 'model_call'>,
      true satisfies OptionalKeys<ModelDataUse, 'paid_tier_attested' | 'data_use_attested'>,
      true satisfies OptionalKeys<
        CodingModelProfile,
        | 'provider_name' | 'key_setting' | 'live_check' | 'max_output_tokens' | 'timeout_seconds' | 'key_label' | 'key_label_name'
        | 'effort' | 'effort_effective' | 'refusal_fallbacks' | 'refusal_fallbacks_effective'
      >,
    ];
    expect(optional.every(Boolean)).toBe(true);
    // An older capabilities entry, data-use record and health body, without any new field.
    const older: CodingModelProfile = { id: 'gemini-default', provider: 'gemini', model: 'gemini-2.5-flash', version: '2.5', configured: true };
    const record: ModelDataUse = { schema: 'model-data-use/1', provider: 'anthropic', classes: ['repository_source'], basis: 'data_use_attested', synthetic_repository: null, data_use_attested: true, consented_classes: [] };
    const health: HealthData = { status: 'healthy', version: '1', environment: 'test', python_version: '3', database_url_configured: true, ai_provider: 'anthropic', require_human_approval: true, model_keys_configured: null };
    expect(profileOptionText(older)).toBe('gemini / gemini-2.5-flash, version 2.5');
    expect(record.basis).toBe('data_use_attested');
    expect(health.model_keys_configured).toBeNull();
    // The new types, as the backend shapes them.
    const usage: ModelCallUsage = { input_tokens: 1, output_tokens: 2, total_tokens: 3, reasoning_tokens: null };
    const check: LiveCheckStatus = { status: 'not_verified' };
    const routing: GlobalModelRouting = { provider: 'none', provider_name: null, model: null, key_label: null, key_label_name: null, effort: null, configured: false, call_types: [] };
    const credential: ProviderCredential = {
      provider: 'openai', provider_name: 'OpenAI', key_label: 'standard', key_label_name: 'Standard', key_setting: 'OPENAI_STANDARD_API_KEY', configured: false,
      source: 'none', ignored_environment: false, workspace_setting: null, workspace_set: false, environment_conflicts: [], live_check: check,
    };
    const view: ModelProvidersView = { schema: 'model-providers/1', model_key_source: 'dotenv_only', global: routing, credentials: [credential], verified: false, note: '' };
    const provider: DataUseProvider = { provider: 'openai', name: 'OpenAI', gate_scope: 'all_openai_calls', attested: false, attestation: null, attestation_setting: 'OPENAI_DATA_USE_ATTESTED' };
    expect(normalizeProvidersView(view)).toEqual(view);
    expect(normalizeModelCall(claudeCall({ usage }))?.usage).toEqual(usage);
    expect(provider.attestation).toBeNull();
  });
});

describe('model names and fixed texts (S-6.1 AC-4)', () => {
  it('names providers and key labels, and falls back to the raw value', () => {
    expect(PROVIDER_NAMES).toEqual({
      gemini: 'Google Gemini',
      anthropic: 'Claude (Anthropic)',
      openai: 'OpenAI',
      groq: 'Groq',
      openrouter: 'OpenRouter',
      uniguru: 'UniGuru-LM',
    });
    expect(KEY_LABEL_NAMES).toEqual({ plan_credits: 'Plan credits', standard: 'Standard' });
    expect(providerName('anthropic')).toBe('Claude (Anthropic)');
    expect(providerName('openai')).toBe('OpenAI');
    expect(providerName('gemini')).toBe('Google Gemini');
    expect(providerName('mistral')).toBe('mistral');
    // An inherited property is never a name.
    expect(providerName('constructor')).toBe('constructor');
    for (const value of ['', null, undefined, 5]) expect(providerName(value)).toBe('Unknown provider');
    expect(keyLabelName('plan_credits')).toBe('Plan credits');
    expect(keyLabelName('standard')).toBe('Standard');
    expect(keyLabelName('team_key_two')).toBe('team key two');
    expect(keyLabelName('toString')).toBe('toString');
    for (const value of ['', null, undefined, 7]) expect(keyLabelName(value)).toBeNull();
  });

  it('keeps every fixed text exact; the credits text equals the backend fixed text', () => {
    expect(CREDITS_TEXT).toBe("This profile's credits are used up; choose another profile.");
    expect(CONFIGURED_TEXT).toBe('Configured (the key setting has a value on the server; not verified)');
    expect(NOT_CONFIGURED_TEXT).toBe('Not configured');
    expect(NOT_VERIFIED_TEXT).toBe('Not verified: no live check has passed for this key and model.');
    expect(SOURCE_TEXTS).toEqual({
      dotenv: 'Source: backend .env',
      environment: 'Source: operating-system environment',
      none: 'Source: not set',
    });
    expect(IGNORED_ENVIRONMENT_TEXT).toBe('An operating-system variable with this name is ignored.');
    expect(MODEL_KEY_SOURCE_TEXTS).toEqual({
      dotenv_only: 'Keys come from the backend .env only.',
      dotenv_first: 'Keys come from the backend .env first, then the operating-system environment.',
      environment_first: 'Operating-system variables win over the backend .env.',
    });
    expect(KEY_SOURCE_NOT_REPORTED_TEXT).toBe('Not reported by this server.');
    // Configured is never shown as verified.
    expect(CONFIGURED_TEXT).toContain('not verified');
  });
});

describe('live checks (S-6.1 AC-4; Amendment B-6)', () => {
  it('writes the date of an ISO time in UTC', () => {
    expect(dateText('2026-12-24T10:00:00+00:00')).toBe('24 Dec 2026');
    // The backend's isoformat() may carry microseconds; the day is the UTC day.
    expect(dateText('2026-12-24T10:00:00.123456+00:00')).toBe('24 Dec 2026');
    expect(dateText('2026-12-25T02:00:00+04:00')).toBe('24 Dec 2026');
  });

  it('says "Live check passed" with its date only for a passed record with a readable time', () => {
    expect(liveCheckText(passed)).toBe(PASSED_TEXT);
    expect(liveCheckText({ ...passed, checked_at: '2026-12-24T10:00:00.654321+00:00' })).toBe(PASSED_TEXT);
    expect(liveCheckText({ status: 'not_verified' })).toBe(NOT_VERIFIED_TEXT);
    // A missing, numeric, null or unreadable time is no date (new Date(0) would read as 1970).
    const { checked_at: _dropped, ...undated } = passed;
    expect(_dropped).toBeTruthy();
    expect(liveCheckText(undated)).toBe(NOT_VERIFIED_TEXT);
    for (const checkedAt of [0, null, 'not a date']) expect(liveCheckText({ ...passed, checked_at: checkedAt })).toBe(NOT_VERIFIED_TEXT);
    for (const value of [undefined, null, 'passed', [], { status: 'failed', checked_at: passed.checked_at }, { status: 'PASSED', checked_at: passed.checked_at }])
      expect(liveCheckText(value)).toBe(NOT_VERIFIED_TEXT);
  });

  it('keeps a passed record with its fields and reads anything else as not verified', () => {
    expect(normalizeLiveCheck(passed)).toEqual(passed);
    expect(normalizeLiveCheck({ status: 'passed', checked_at: 5, requested_model: ['x'], checks: ['guidance', 3], extra: PLACEHOLDER })).toEqual({
      status: 'passed',
      checked_at: null,
      requested_model: null,
      resolved_model: null,
      checks: ['guidance'],
    });
    expect(normalizeLiveCheck({ status: 'not_verified', checked_at: passed.checked_at })).toEqual({ status: 'not_verified' });
    expect(normalizeLiveCheck('passed')).toEqual({ status: 'not_verified' });
  });
});

describe('model profile option texts (S-6.1 AC-3)', () => {
  it('keeps the earlier text word for word for Gemini and every other legacy provider', () => {
    expect(profileOptionText(profile())).toBe('gemini / gemini-2.5-flash, version 2.5');
    expect(profileOptionText(profile({ configured: false }))).toBe('gemini / gemini-2.5-flash, version 2.5 (not configured)');
    // The new capability fields do not change a legacy text.
    expect(profileOptionText(profile({ provider_name: 'Google Gemini', key_setting: 'GEMINI_API_KEY', live_check: passed }))).toBe(
      'gemini / gemini-2.5-flash, version 2.5',
    );
    expect(profileOptionText(profile({ id: 'uni', provider: 'uniguru', model: 'uniguru-lm', version: '0.1', configured: false, native_inference_verified: false }))).toBe(
      'uniguru / uniguru-lm, version 0.1 (not configured; native inference not verified)',
    );
    expect(profileOptionText(profile({ provider: 'groq', model: 'llama-x', version: '1', native_inference_verified: false }))).toBe(
      'groq / llama-x, version 1 (native inference not verified)',
    );
  });

  it('names the provider, key label and model of a Claude or OpenAI profile, then its key and live-check state', () => {
    const claude = profile({
      id: 'claude-plan-credits', provider: 'anthropic', model: 'claude-opus-5-5', version: '5.5', key_label: 'plan_credits', key_label_name: 'Plan credits',
      provider_name: 'Claude (Anthropic)', key_setting: 'CLAUDE_PLAN_CREDITS_API_KEY', live_check: { status: 'not_verified' },
    });
    expect(profileOptionText(claude)).toBe('Claude (Anthropic) · Plan credits · claude-opus-5-5 — not verified');
    expect(profileOptionText({ ...claude, live_check: passed })).toBe('Claude (Anthropic) · Plan credits · claude-opus-5-5 — live check passed');
    // Not configured wins over a passed record: a missing key cannot be used.
    expect(profileOptionText({ ...claude, configured: false, live_check: passed })).toBe('Claude (Anthropic) · Plan credits · claude-opus-5-5 — key not configured');
    expect(profileOptionText({ ...claude, key_label: 'standard' })).toBe('Claude (Anthropic) · Standard · claude-opus-5-5 — not verified');
    // An OpenAI profile without a label uses the standard key; no live check field reads as not verified.
    const openai = profile({ id: 'openai-standard', provider: 'openai', model: 'gpt-6.3-astra', version: '6.3' });
    expect(profileOptionText(openai)).toBe('OpenAI · Standard · gpt-6.3-astra — not verified');
    expect(profileOptionText({ ...openai, key_label: null, configured: false })).toBe('OpenAI · Standard · gpt-6.3-astra — key not configured');
    expect(profileOptionText({ ...openai, key_label: 'standard', live_check: passed })).toBe('OpenAI · Standard · gpt-6.3-astra — live check passed');
  });
});

describe('model-call records (S-6.1 AC-2, AC-4; Amendment B-8 and B-9)', () => {
  it('reads a record tolerantly: only the A-5 keys, each checked by type', () => {
    const read = normalizeModelCall({ ...claudeCall(), key: PLACEHOLDER, text: 'provider text' });
    expect(read).toEqual(claudeCall());
    expect(Object.keys(read!)).toEqual(A5_KEYS);
    expect(JSON.stringify(read)).not.toContain(PLACEHOLDER);
    const odd = normalizeModelCall({
      provider: 'openai', requested_model: 'gpt-6.3-astra', schema: 5, origin: null, key_label: 3, key_setting: ['x'], profile_id: {},
      call_type: false, resolved_model: 7, effort: 1, refusal_fallbacks: ['claude-opus-5', 4, null], fallback_used: 'true', workspace_header_sent: 1,
      usage: { input_tokens: -1, output_tokens: '5', total_tokens: Number.NaN, reasoning_tokens: 3.5 }, attempts: 1.5, outcome: 9, request_id: 12,
    });
    expect(odd).toEqual({
      schema: '', origin: '', provider: 'openai', key_label: null, key_setting: null, profile_id: null, call_type: '',
      requested_model: 'gpt-6.3-astra', resolved_model: null, effort: null, refusal_fallbacks: ['claude-opus-5'], fallback_used: false,
      workspace_header_sent: false, usage: { input_tokens: null, output_tokens: null, total_tokens: null, reasoning_tokens: 3.5 },
      attempts: 0, outcome: '', request_id: null,
    });
    for (const attempts of [-1, '2', Number.POSITIVE_INFINITY]) expect(normalizeModelCall({ ...claudeCall(), attempts })?.attempts).toBe(0);
    expect(normalizeModelCall({ ...claudeCall(), attempts: 2 })?.attempts).toBe(2);
    for (const usage of ['x', [], null, 5]) expect(normalizeModelCall({ ...claudeCall(), usage })?.usage).toBeNull();
  });

  it('gives null for anything that is not a record (the null of Gemini and the offline doubles included)', () => {
    for (const value of [null, undefined, 'x', 5, true, [], [claudeCall()], {}, { provider: 'anthropic' }, { requested_model: 'claude-opus-5-5' }, { provider: 5, requested_model: 'm' }, { provider: 'anthropic', requested_model: null }])
      expect(normalizeModelCall(value)).toBeNull();
    expect(modelCallSummary(null)).toBeNull();
    expect(modelCallSummary('x')).toBeNull();
    expect(modelCallLines(undefined)).toEqual([]);
    expect(modelCallLines(null)).toEqual([]);
    expect(modelCallLines({})).toEqual([]);
  });

  it('sums up a call: provider, key label and the reported model, and labels the offline double', () => {
    expect(modelCallSummary(claudeCall())).toBe('Claude (Anthropic) · Plan credits · claude-opus-5-5');
    // D-W77: a fallback answer shows wherever the summary does (guidance, Workspace, spec drafts, end of day).
    expect(modelCallSummary(claudeCall({ resolved_model: 'claude-opus-5', fallback_used: true }))).toBe(
      'Claude (Anthropic) · Plan credits · claude-opus-5 (fallback model answered after claude-opus-5-5 declined)',
    );
    // Only with a requested model to name.
    expect(modelCallSummary(claudeCall({ requested_model: '', resolved_model: 'claude-opus-5', fallback_used: true }))).toBe('Claude (Anthropic) · Plan credits · claude-opus-5');
    expect(modelCallSummary(claudeCall({ resolved_model: 'claude-opus-5' }))).not.toContain('fallback');
    expect(modelCallSummary(claudeCall({ resolved_model: null }))).toBe('Claude (Anthropic) · Plan credits · claude-opus-5-5');
    expect(modelCallSummary(claudeCall({ provider: 'openai', key_label: null }))).toBe('OpenAI · key · claude-opus-5-5');
    expect(modelCallSummary(doubleCall())).toBe('Claude (Anthropic) · Plan credits · offline-test-double (offline test double)');
  });

  it('lists the facts of a call in order, only the lines that apply', () => {
    expect(modelCallLines(claudeCall())).toEqual([
      'Provider: Claude (Anthropic)',
      'Key: Plan credits (CLAUDE_PLAN_CREDITS_API_KEY)',
      'Model: claude-opus-5-5 requested; claude-opus-5-5 reported by the provider',
      'Effort: high',
      'Tokens: 1,200 in · 340 out · 1,540 total',
    ]);
    // The fallback line only when a fallback answered.
    expect(modelCallLines(claudeCall({ resolved_model: 'claude-opus-5', fallback_used: true }))).toEqual([
      'Provider: Claude (Anthropic)',
      'Key: Plan credits (CLAUDE_PLAN_CREDITS_API_KEY)',
      'Model: claude-opus-5-5 requested; claude-opus-5 reported by the provider',
      'Effort: high',
      'A fallback model answered: claude-opus-5 (after claude-opus-5-5 declined)',
      'Tokens: 1,200 in · 340 out · 1,540 total',
    ]);
    expect(modelCallLines(claudeCall({ resolved_model: null, fallback_used: true }))).toContain('A fallback model answered: not reported (after claude-opus-5-5 declined)');
    expect(modelCallLines(claudeCall()).join('\n')).not.toContain('fallback');
    // No model reported (every HTTP error record): never "not reported reported by the provider".
    const failed = modelCallLines(claudeCall({ resolved_model: null, usage: null, outcome: 'provider_timeout', effort: null }));
    expect(failed).toEqual([
      'Provider: Claude (Anthropic)',
      'Key: Plan credits (CLAUDE_PLAN_CREDITS_API_KEY)',
      'Model: claude-opus-5-5 requested; no model reported',
      'Outcome: provider timeout',
    ]);
    // The key line needs both the label and the setting.
    expect(modelCallLines(claudeCall({ key_setting: null })).some((line) => line.startsWith('Key:'))).toBe(false);
    expect(modelCallLines(claudeCall({ key_label: null })).some((line) => line.startsWith('Key:'))).toBe(false);
  });

  it('formats tokens, leaving out the counts that were not reported, and never shows reasoning tokens alone', () => {
    const tokensOf = (usage: ModelCallRecord['usage']) => modelCallLines(claudeCall({ usage })).filter((line) => line.startsWith('Tokens'));
    expect(tokensOf({ input_tokens: 1234567, output_tokens: 0, total_tokens: 1234567, reasoning_tokens: null })).toEqual(['Tokens: 1,234,567 in · 0 out · 1,234,567 total']);
    expect(tokensOf({ input_tokens: null, output_tokens: 264, total_tokens: null, reasoning_tokens: null })).toEqual(['Tokens: 264 out']);
    expect(tokensOf({ input_tokens: 947, output_tokens: null, total_tokens: 1211, reasoning_tokens: null })).toEqual(['Tokens: 947 in · 1,211 total']);
    expect(tokensOf({ input_tokens: null, output_tokens: null, total_tokens: null, reasoning_tokens: 40 })).toEqual([]);
    expect(tokensOf(null)).toEqual([]);
  });

  it('labels the offline double: its model came from the double, and no provider was called', () => {
    expect(modelCallLines(doubleCall())).toEqual([
      'Provider: Claude (Anthropic)',
      'Key: Plan credits (CLAUDE_PLAN_CREDITS_API_KEY)',
      'Model: claude-opus-5-5 requested; offline-test-double reported by the offline test double',
      'Effort: high',
      'Tokens: 150 total',
      'Offline test double: no provider was called.',
    ]);
    expect(modelCallLines(claudeCall()).join('\n')).not.toContain('Offline test double');
  });

  it('shows the credits text whole, humanizes other outcomes and adds no line for succeeded', () => {
    expect(modelCallLines(claudeCall({ outcome: 'credits_exhausted' }))).toContain(
      "Outcome: This profile's credits are used up; choose another profile.",
    );
    expect(modelCallLines(claudeCall({ outcome: 'credits_exhausted' }))).toContain(`Outcome: ${CREDITS_TEXT}`);
    expect(modelCallLines(claudeCall({ outcome: 'provider_refused' }))).toContain('Outcome: provider refused');
    expect(modelCallLines(claudeCall({ outcome: 'invalid_output' }))).toContain('Outcome: invalid output');
    for (const outcome of ['succeeded', '']) expect(modelCallLines(claudeCall({ outcome })).some((line) => line.startsWith('Outcome'))).toBe(false);
    // An OpenAI record: its provider name and its own key setting.
    expect(modelCallLines(claudeCall({ provider: 'openai', key_label: 'standard', key_setting: 'OPENAI_STANDARD_API_KEY', requested_model: 'gpt-6.3-astra', resolved_model: 'gpt-6.3-astra-2026-11-01', effort: 'medium', usage: null })).slice(0, 4)).toEqual([
      'Provider: OpenAI',
      'Key: Standard (OPENAI_STANDARD_API_KEY)',
      'Model: gpt-6.3-astra requested; gpt-6.3-astra-2026-11-01 reported by the provider',
      'Effort: medium',
    ]);
  });
});

describe('the model-providers view (S-6.1 AC-2, AC-5; Amendment B-2)', () => {
  const credential = (overrides: Record<string, unknown> = {}) => ({
    provider: 'anthropic',
    provider_name: 'Claude (Anthropic)',
    key_label: 'plan_credits',
    key_label_name: 'Plan credits',
    key_setting: 'CLAUDE_PLAN_CREDITS_API_KEY',
    configured: true,
    source: 'dotenv',
    ignored_environment: false,
    workspace_setting: 'CLAUDE_PLAN_CREDITS_WORKSPACE_ID',
    workspace_set: false,
    environment_conflicts: [],
    live_check: { status: 'not_verified' },
    ...overrides,
  });
  const view = (overrides: Record<string, unknown> = {}) => ({
    schema: 'model-providers/1',
    model_key_source: 'dotenv_only',
    global: {
      provider: 'anthropic', provider_name: 'Claude (Anthropic)', model: 'claude-opus-5-5', key_label: 'plan_credits', key_label_name: 'Plan credits',
      effort: 'medium', configured: true, call_types: ['guidance', 'source_proposal', 'spec_draft', 'daily_eod'],
    },
    credentials: [credential()],
    verified: false,
    note: 'Configured means the key setting has a value on the server.',
    ...overrides,
  });

  it('keeps the view as built, with verified always false', () => {
    const read = normalizeProvidersView(view({ verified: true }));
    expect(read.verified).toBe(false);
    expect(read.schema).toBe('model-providers/1');
    expect(read.model_key_source).toBe('dotenv_only');
    expect(read.global).toEqual(view().global);
    expect(read.credentials).toEqual([credential()]);
    expect(read.note).toBe('Configured means the key setting has a value on the server.');
    for (const mode of ['dotenv_only', 'dotenv_first', 'environment_first'])
      expect(normalizeProvidersView(view({ model_key_source: mode })).model_key_source).toBe(mode);
  });

  it('turns unknown values into safe defaults and copies only the view own keys', () => {
    const none = { provider: 'none', provider_name: null, model: null, key_label: null, key_label_name: null, effort: null, configured: false, call_types: [] };
    for (const value of [null, undefined, 'x', 5, [], [view()]])
      expect(normalizeProvidersView(value)).toEqual({ schema: '', model_key_source: null, global: none, credentials: [], verified: false, note: '' });
    expect(normalizeProvidersView(view({ model_key_source: 'DOTENV_ONLY' })).model_key_source).toBeNull();
    expect(normalizeProvidersView(view({ model_key_source: 'process_environment' })).model_key_source).toBeNull();
    expect(normalizeProvidersView(view({ credentials: 'x' })).credentials).toEqual([]);
    expect(normalizeProvidersView(view({ credentials: { 0: credential() } })).credentials).toEqual([]);
    expect(normalizeProvidersView(view({ global: 'anthropic' })).global).toEqual(none);
    expect(normalizeProvidersView(view({ global: { provider: '', configured: 'true', call_types: ['guidance', 3], effort: 2 } })).global).toEqual({ ...none, call_types: ['guidance'] });

    const odd = normalizeProvidersView(
      view({
        credentials: [
          null,
          'GEMINI_API_KEY',
          { provider: 'openai' },
          { key_setting: 'OPENAI_STANDARD_API_KEY' },
          credential({
            source: 'backend_env_file', ignored_environment: 'yes', configured: 'true', workspace_set: 1, provider_name: 7, key_label: 3,
            environment_conflicts: ['ANTHROPIC_LOG', 4], live_check: { status: 'passed' }, value: PLACEHOLDER, key: PLACEHOLDER,
          }),
          credential({ source: 'process_environment' }),
          credential({ source: 'not_set', live_check: 'passed' }),
        ],
      }),
    );
    expect(odd.credentials).toHaveLength(3);
    expect(odd.credentials[0]).toEqual({
      provider: 'anthropic', provider_name: 'Claude (Anthropic)', key_label: null, key_label_name: 'Plan credits',
      key_setting: 'CLAUDE_PLAN_CREDITS_API_KEY', configured: false, source: 'none', ignored_environment: false,
      workspace_setting: 'CLAUDE_PLAN_CREDITS_WORKSPACE_ID', workspace_set: false, environment_conflicts: ['ANTHROPIC_LOG'],
      live_check: { status: 'passed', checked_at: null, requested_model: null, resolved_model: null, checks: [] },
    });
    // The packet's process_environment, backend_env_file and not_set are not this server's words.
    expect(odd.credentials.map((item) => item.source)).toEqual(['none', 'none', 'none']);
    expect(odd.credentials[2].live_check).toEqual({ status: 'not_verified' });
    expect(JSON.stringify(odd)).not.toContain(PLACEHOLDER);
    expect(Object.keys(odd.credentials[0])).not.toContain('value');
  });

  it('agentRuntimeApi.modelProviders() reads GET /agent/model-providers through the tolerant reader', async () => {
    // D-W82: a stray key at the view's top level, inside `global` and inside a credential; only the
    // view's own keys are copied, so none of them may reach the page.
    const fetcher = vi.fn((_url: string, _init?: RequestInit) =>
      Promise.resolve(json(view({
        verified: true,
        key: PLACEHOLDER,
        global: { ...view().global, key: PLACEHOLDER },
        credentials: [credential({ value: PLACEHOLDER, source: 'environment' })],
      }))),
    );
    vi.stubGlobal('fetch', fetcher);
    const read = await agentRuntimeApi.modelProviders();
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(`${API}/agent/model-providers`);
    expect(init?.method ?? 'GET').toBe('GET');
    expect(read.verified).toBe(false);
    expect(read.credentials[0].source).toBe('environment');
    expect(read.global).toEqual(view().global);
    expect(JSON.stringify(read)).not.toContain(PLACEHOLDER);
  });
});

describe('the spec readers keep a model-call record (S-6.1 AC-5; Amendment B-9)', () => {
  const versionJson = (overrides: Record<string, unknown> = {}) => ({
    id: 'ver-1', spec_id: 'spec-1', kind: 'requirements', epic_key: '', version: 1, status: 'draft', origin: 'model', provider: 'anthropic',
    content_sha256: 'a'.repeat(64), revision: 1, stale: false, stale_reasons: [], lint: { errors: 0, warnings: 0 }, required_roles: ['editor'],
    approvals: [], author_ids: ['owner-1'], created_by: 'owner-1', created_at: '2026-12-24T09:00:00Z', updated_at: '2026-12-24T09:00:00Z',
    ...overrides,
  });

  it('normalizeVersion keeps a valid record and drops an invalid one', () => {
    const call = claudeCall({ call_type: 'spec_draft', profile_id: null });
    expect(normalizeVersion(versionJson({ model_call: { ...call, key: PLACEHOLDER } }))?.model_call).toEqual(call);
    for (const invalid of ['x', null, 5, [], {}])
      expect(normalizeVersion(versionJson({ model_call: invalid }))).not.toHaveProperty('model_call');
    // A Gemini, double or older version has no such key at all.
    expect(normalizeVersion(versionJson({ provider: 'gemini' }))).not.toHaveProperty('model_call');
  });

  it('modelDraft keeps the attempt record, and an attempt with model_call null has none', async () => {
    const call = claudeCall({ call_type: 'spec_draft', profile_id: null, outcome: 'credits_exhausted', resolved_model: null, usage: null });
    const answers = [
      { attempt: { id: 'att-1', status: 'failed', model_call: call }, artifact: null },
      { attempt: { id: 'att-2', status: 'failed', model_call: null }, artifact: null },
      { attempt: { id: 'att-3', status: 'succeeded', model_call: 'x' }, artifact: versionJson({ model_call: call }) },
    ];
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json(answers.shift(), 201))));
    const first = await modelDraft({ id: 'spec-model', revision: 1 }, { kind: 'requirements' });
    expect(first.attempt.model_call).toEqual(call);
    const second = await modelDraft({ id: 'spec-model', revision: 2 }, { kind: 'requirements' });
    expect(second.attempt).not.toHaveProperty('model_call');
    const third = await modelDraft({ id: 'spec-model', revision: 3 }, { kind: 'requirements' });
    expect(third.attempt).not.toHaveProperty('model_call');
    expect(third.artifact?.model_call).toEqual(call);
  });
});
