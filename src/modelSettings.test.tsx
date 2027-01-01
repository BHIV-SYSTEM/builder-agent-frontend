// WS16 model providers, frontend S-6.2 (architecture A-20 with packet P6 Amendment B): static renders of
// the Settings "Model providers" view in each state and of the data-use card for a newer and an older
// server, the AI provider status for Claude and OpenAI, the top bar tones, the Claude and OpenAI data-use
// texts and the end-of-day text sources. No jsdom, no server, no model provider and no browser here.
// Keys never appear: the seeds name key settings only, plus a placeholder that must never be shown.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Button } from './components/common/Button';
import { dataUseText } from './components/coding/honesty';
import { textSourceText } from './components/daily/EodTaskCard';
import { AI_TONE } from './components/layout/TopNav';
import { CONFIGURED_TEXT, CREDITS_TEXT, NOT_CONFIGURED_TEXT, NOT_VERIFIED_TEXT, normalizeProvidersView } from './components/models/modelText';
import {
  DATA_USE_NOTICE,
  ModelDataUseView,
  NO_CONSENT_TEXT,
  NOT_ATTESTED_TEXT,
  providerNotAttestedText,
  PROVIDERS_CONSENT_CAVEAT_TEXT,
  PROVIDERS_CONSENT_LABEL,
  PROVIDERS_DATA_USE_FOOTER,
  PROVIDERS_NO_CONSENT_TEXT,
  PROVIDERS_NOT_ATTESTED_TEXT,
  PROVIDERS_SCOPE_TEXT,
  PROVIDERS_SYNTHETIC_DATA_TEXT,
  PROVIDERS_SYNTHETIC_MARK_TEXT,
  SYNTHETIC_DATA_TEXT,
  SYNTHETIC_MARK_TEXT,
} from './components/settings/ModelDataUseCard';
import {
  loadProvidersState,
  ModelProvidersCard,
  ModelProvidersView,
  PROVIDERS_FOOTER_TEXT,
  PROVIDERS_UNAVAILABLE_TEXT,
  providersFailure,
  type ModelProvidersState,
} from './components/settings/ModelProvidersCard';
import { ApiError, setApiBaseUrl } from './services/api';
import { errorText } from './services/coding';
import { SettingsPage } from './pages/SettingsPage';
import { getAiProviderStatus } from './utils/aiWorkflow';
import type { HealthData } from './types';
import type { DataUseView } from './types/agentRuntime';
import type { ModelDataUse } from './types/coding';
import type { ModelProvidersView as ProvidersViewData } from './types/models';

const mockUseAuth = vi.fn();
const mockUseHealth = vi.fn();
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockUseAuth() }));
vi.mock('./hooks/useHealth', () => ({ useHealth: () => mockUseHealth() }));

const BUILDER = { id: 'builder-1', email: 'builder@example.com', role: 'builder' };
const PLACEHOLDER = 'placeholder-not-a-key-0123456789';
const GREEN = /success|emerald|green|#14532d|#bbf7d0/i;
const PASSED_TEXT =
  'Live check passed on 24 Dec 2026 with the key set at that time (synthetic task, run by the operator). Builder does not re-check keys; a replaced key is not covered.';

const decode = (html: string) =>
  html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ''));
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
/** A source file under src/, read as text. */
const source = (file: string) => readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), file), 'utf8');

type Element = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}

beforeEach(() => {
  vi.clearAllMocks();
  mockUseAuth.mockReturnValue({ user: BUILDER, logout: vi.fn() });
  mockUseHealth.mockReturnValue({ health: null, loading: true, error: null, refetch: vi.fn() });
});

// ------------------------------------------------------------------ the model-providers view (A-20, B-3)

/** One credential as backend app/ai/provider_view.py builds it, plus a stray field the page must never show. */
const credential = (overrides: Record<string, unknown>) => ({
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
  value: PLACEHOLDER,
  ...overrides,
});
const GEMINI = credential({
  provider: 'gemini', provider_name: 'Google Gemini', key_label: null, key_label_name: null, key_setting: 'GEMINI_API_KEY',
  workspace_setting: null, source: 'dotenv',
});
const CLAUDE_PLAN = credential({
  source: 'environment',
  environment_conflicts: ['ANTHROPIC_LOG'],
  live_check: {
    status: 'passed', checked_at: '2026-12-24T10:00:00+00:00', requested_model: 'claude-opus-5-5', resolved_model: 'claude-opus-5-5',
    checks: ['guidance', 'source_proposal'],
  },
});
const CLAUDE_STANDARD = credential({
  key_label: 'standard', key_label_name: 'Standard', key_setting: 'CLAUDE_STANDARD_API_KEY', configured: false, source: 'none',
  workspace_setting: 'CLAUDE_STANDARD_WORKSPACE_ID', workspace_set: true,
});
const OPENAI = credential({
  provider: 'openai', provider_name: 'OpenAI', key_label: 'standard', key_label_name: 'Standard', key_setting: 'OPENAI_STANDARD_API_KEY',
  workspace_setting: null, source: 'dotenv', ignored_environment: true,
});
const CLAUDE_GLOBAL = {
  provider: 'anthropic', provider_name: 'Claude (Anthropic)', model: 'claude-opus-5-5', key_label: 'plan_credits', key_label_name: 'Plan credits',
  effort: 'medium', configured: true, call_types: ['guidance', 'source_proposal', 'spec_draft', 'daily_eod'],
};
const NOTE = 'Configured means the key setting has a value on the server. Builder never shows keys and never calls a provider to check them.';
const providersView = (overrides: Record<string, unknown> = {}): ProvidersViewData =>
  normalizeProvidersView({
    schema: 'model-providers/1',
    model_key_source: 'environment_first',
    global: CLAUDE_GLOBAL,
    credentials: [GEMINI, CLAUDE_PLAN, CLAUDE_STANDARD, OPENAI],
    verified: false,
    note: NOTE,
    ...overrides,
  });
/** SF-1 (P6 verifier): every render of the two views is scanned for a success tone. */
const scanned = (html: string) => {
  expect(html).not.toMatch(GREEN);
  return html;
};
const providersHtml = (state: ModelProvidersState) =>
  scanned(renderToStaticMarkup(<ModelProvidersView state={state} onRetry={() => {}} />));
const ready = (overrides: Record<string, unknown> = {}) => providersHtml({ status: 'ready', view: providersView(overrides) });

describe('the Model providers view (S-6.2 AC-1)', () => {
  it('shows the loading and error states, and Retry asks again', () => {
    const loading = providersHtml({ status: 'loading' });
    expect(loading).toBe('<p class="text-sm text-surface-400">Loading the model providers…</p>');
    const failed = providersHtml({ status: 'error', message: 'Forbidden (403)' });
    expect(failed).toMatch(/<p role="alert" class="break-words text-sm text-rose-300">The model providers could not load: (?:<!-- -->)?Forbidden \(403\)<\/p>/);
    expect(text(failed)).toContain('Retry');
    const onRetry = vi.fn();
    const retry = elements(ModelProvidersView({ state: { status: 'error', message: 'Offline' }, onRetry })).find(
      (element) => element.type === Button && element.props.children === 'Retry',
    );
    (retry?.props.onClick as () => void)();
    expect(onRetry).toHaveBeenCalledTimes(1);
    for (const html of [loading, failed]) expect(html).not.toMatch(GREEN);
  });

  it('reads a 404 as a server without the view, never as an error (D-W55)', () => {
    const html = providersHtml({ status: 'unavailable' });
    expect(PROVIDERS_UNAVAILABLE_TEXT).toBe('This server does not report model providers.');
    expect(html).toBe(`<p class="text-sm text-surface-300">${PROVIDERS_UNAVAILABLE_TEXT}</p>`);
    expect(html).not.toMatch(GREEN);
    expect(providersFailure(new ApiError(404, 'Not Found'))).toEqual({ status: 'unavailable' });
    const forbidden = new ApiError(403, 'Forbidden');
    expect(providersFailure(forbidden)).toEqual({ status: 'error', message: errorText(forbidden) });
    expect(providersFailure(new Error('Offline')).status).toBe('error');
  });

  it('loads the card’s state through loadProvidersState over a stubbed fetch: 404 unavailable, 403 an error (D-W80)', async () => {
    const API = 'http://providers.test/api/v1';
    const answer = (body: unknown, status: number) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    setApiBaseUrl(API);
    try {
      vi.stubGlobal('fetch', vi.fn(async () => answer({ detail: 'Not Found' }, 404)));
      expect(await loadProvidersState()).toEqual({ status: 'unavailable' });
      vi.stubGlobal('fetch', vi.fn(async () => answer({ detail: 'Builders only.', code: 'forbidden' }, 403)));
      expect(await loadProvidersState()).toEqual({ status: 'error', message: 'Builders only. (forbidden)' });
      // A lost answer is an error with Retry, never "this server does not report".
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
      expect((await loadProvidersState()).status).toBe('error');
      const fetcher = vi.fn(async (_url: string) =>
        answer({ schema: 'model-providers/1', model_key_source: 'dotenv_only', global: CLAUDE_GLOBAL, credentials: [GEMINI], verified: true, note: NOTE }, 200),
      );
      vi.stubGlobal('fetch', fetcher);
      const ready = await loadProvidersState();
      expect(fetcher.mock.calls[0][0]).toBe(`${API}/agent/model-providers`);
      expect(ready).toEqual({ status: 'ready', view: providersView({ model_key_source: 'dotenv_only', credentials: [GEMINI] }) });
      expect(JSON.stringify(ready)).not.toContain(PLACEHOLDER);
    } finally {
      vi.unstubAllGlobals();
      setApiBaseUrl('');
    }
    // The card loads through it (a static render runs no effect, so the line is pinned as source).
    expect(source('components/settings/ModelProvidersCard.tsx')).toContain('const next = await loadProvidersState();');
  });

  it('names the checked model only when the pass text shows (D-W54)', () => {
    for (const checked_at of [null, 'not a date', 0]) {
      const unreadable = credential({
        live_check: { status: 'passed', checked_at, requested_model: 'claude-opus-5-5', resolved_model: null, checks: [] },
      });
      const shown = text(ready({ credentials: [unreadable] }));
      expect(shown).toContain(NOT_VERIFIED_TEXT);
      expect(shown).not.toContain('Model checked');
      expect(shown).not.toContain('Live check passed');
    }
  });

  it('lists every key setting by name and label with its honest state, source, workspace, live check and conflicts', () => {
    const html = ready();
    const shown = text(html);
    // The global routing first: provider, key label, model and effort (the default medium, D-W16).
    expect(shown).toContain('Global AI calls');
    expect(shown).toContain('Claude (Anthropic) · Plan credits · claude-opus-5-5 · effort medium');
    expect(shown).toContain(
      'Used for task guidance, Workspace proposals, spec drafts and end-of-day drafts. Coding runs use the profile chosen for each run.',
    );
    expect(shown).not.toContain('is not configured.');
    // Then where the keys come from.
    expect(shown).toContain('Key sourceOperating-system variables win over the backend .env.');
    // One row per key setting, in the server's order, labelled by provider and key label.
    const labels = ['Google Gemini — key', 'Claude (Anthropic) — Plan credits', 'Claude (Anthropic) — Standard', 'OpenAI — Standard'];
    const at = labels.map((label) => shown.indexOf(label));
    expect(at.every((index) => index > shown.indexOf('Key source'))).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // Configured is a setting in ink, never a verified state.
    expect(count(shown, CONFIGURED_TEXT)).toBe(3);
    expect(count(html, `<p class="text-surface-100">${CONFIGURED_TEXT}</p>`)).toBe(3);
    expect(count(shown, `${NOT_CONFIGURED_TEXT}CLAUDE_STANDARD_API_KEY`)).toBe(1);
    // "verified" only ever appears as "not verified".
    expect(shown.match(/(?<!not |Not )verified/g)).toBeNull();
    expect(count(shown, 'verified')).toBe(7);
    // The key setting names in mono spans; no key value anywhere.
    for (const name of ['GEMINI_API_KEY', 'CLAUDE_PLAN_CREDITS_API_KEY', 'CLAUDE_STANDARD_API_KEY', 'OPENAI_STANDARD_API_KEY'])
      expect(html).toContain(`<span class="font-mono text-[13px]">${name}</span>`);
    expect(html).not.toContain(PLACEHOLDER);
    // The source of each key (A-27.4), and the ignored variable in plain secondary text.
    expect(count(shown, 'Source: backend .env')).toBe(2);
    expect(count(shown, 'Source: operating-system environment')).toBe(1);
    expect(count(shown, 'Source: not set')).toBe(1);
    expect(html).toContain('<p class="text-surface-400">An operating-system variable with this name is ignored.</p>');
    expect(count(shown, 'An operating-system variable with this name is ignored.')).toBe(1);
    // The workspace header lines, for the two Claude keys only.
    expect(count(shown, 'Workspace header')).toBe(2);
    expect(shown).toContain('Workspace header: not set (needed only for a key scoped to the organization)');
    expect(shown).toContain('Workspace header: set (CLAUDE_STANDARD_WORKSPACE_ID)');
    // Only the passed record says "Live check passed", with its date and the model it checked.
    expect(count(shown, PASSED_TEXT)).toBe(1);
    expect(count(shown, NOT_VERIFIED_TEXT)).toBe(3);
    expect(count(shown, 'Model checked: claude-opus-5-5.')).toBe(1);
    expect(shown.indexOf('Model checked: claude-opus-5-5.')).toBeGreaterThan(shown.indexOf(PASSED_TEXT));
    // An SDK switch set for the server process, in amber.
    expect(html).toContain(
      '<p class="break-words text-amber-300">Claude requests are refused while ANTHROPIC_LOG is set for the server process.</p>',
    );
    // The fixed footer; the view's own note is not shown.
    expect(shown).toContain(
      "The operator sets these in the backend .env; they cannot be changed here. Configured is not verified: only the operator's live check (scripts/check_live_ai.py) records a pass.",
    );
    expect(PROVIDERS_FOOTER_TEXT).toBe(
      "The operator sets these in the backend .env; they cannot be changed here. Configured is not verified: only the operator's live check (scripts/check_live_ai.py) records a pass.",
    );
    expect(shown).not.toContain(NOTE);
    expect(html).not.toMatch(GREEN);
    expect(html).not.toMatch(/<h1[ >]/);
  });

  it('writes the lines of one key in the order of Amendment B-3', () => {
    const shown = text(ready());
    const row = shown.slice(shown.indexOf('Claude (Anthropic) — Plan credits'), shown.indexOf('Claude (Anthropic) — Standard'));
    const order = [
      CONFIGURED_TEXT,
      'CLAUDE_PLAN_CREDITS_API_KEY',
      'Source: operating-system environment',
      'Workspace header: not set',
      PASSED_TEXT,
      'Model checked: claude-opus-5-5.',
      'Claude requests are refused while ANTHROPIC_LOG is set for the server process.',
    ].map((part) => row.indexOf(part));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const openai = shown.slice(shown.indexOf('OpenAI — Standard'));
    expect(openai.indexOf('Source: backend .env')).toBeLessThan(openai.indexOf('An operating-system variable with this name is ignored.'));
    expect(openai.indexOf('An operating-system variable with this name is ignored.')).toBeLessThan(openai.indexOf(NOT_VERIFIED_TEXT));
  });

  it('shows the key source mode in all three modes, and says when the server does not report it', () => {
    const mode = (value: unknown) => {
      const shown = text(ready({ model_key_source: value }));
      return shown.slice(shown.indexOf('Key source') + 'Key source'.length, shown.indexOf('Google Gemini — key'));
    };
    expect(mode('dotenv_only')).toBe('Keys come from the backend .env only.');
    expect(mode('dotenv_first')).toBe('Keys come from the backend .env first, then the operating-system environment.');
    expect(mode('environment_first')).toBe('Operating-system variables win over the backend .env.');
    expect(mode(null)).toBe('Not reported by this server.');
    expect(mode('process_environment')).toBe('Not reported by this server.');
  });

  it('shows the global row for anthropic, openai, gemini and none, with the amber missing-key text only when it applies', () => {
    const globalRow = (global: unknown) => {
      const html = ready({ global });
      const shown = text(html);
      return { html, value: shown.slice(shown.indexOf('Global AI calls') + 'Global AI calls'.length, shown.indexOf('Key source')) };
    };
    const used = 'Used for task guidance, Workspace proposals, spec drafts and end-of-day drafts. Coding runs use the profile chosen for each run.';
    expect(globalRow(CLAUDE_GLOBAL).value).toBe(`Claude (Anthropic) · Plan credits · claude-opus-5-5 · effort medium${used}`);
    const off = globalRow({ provider: 'none', provider_name: null, model: null, key_label: null, key_label_name: null, effort: null, configured: false, call_types: [] });
    expect(off.value).toBe(`Off (AI_PROVIDER=none)${used}`);
    expect(off.html).not.toContain('text-amber-300">The');
    const claudeMissing = globalRow({ ...CLAUDE_GLOBAL, configured: false });
    expect(claudeMissing.html).toContain('<p class="text-amber-300">The key for this provider and key label is not configured.</p>');
    const openai = globalRow({ provider: 'openai', provider_name: 'OpenAI', model: 'gpt-6.3-astra', key_label: 'standard', key_label_name: 'Standard', effort: 'medium', configured: false, call_types: [] });
    expect(openai.value).toBe(`OpenAI · Standard · gpt-6.3-astra · effort medium${used}The key for this provider and key label is not configured.`);
    // Gemini has no key label or effort; a missing model is named with the key (Amendment B-13).
    const gemini = globalRow({ provider: 'gemini', provider_name: 'Google Gemini', model: 'gemini-2.5-flash', key_label: null, key_label_name: null, effort: null, configured: true, call_types: [] });
    expect(gemini.value).toBe(`Google Gemini · gemini-2.5-flash${used}`);
    const geminiMissing = globalRow({ provider: 'gemini', provider_name: 'Google Gemini', model: null, key_label: null, key_label_name: null, effort: null, configured: false, call_types: [] });
    expect(geminiMissing.value).toBe(`Google Gemini${used}The Gemini key or model is not configured (GEMINI_API_KEY, GEMINI_MODEL).`);
    expect(geminiMissing.html).toContain('<p class="text-amber-300">The Gemini key or model is not configured (GEMINI_API_KEY, GEMINI_MODEL).</p>');
    for (const row of [off, claudeMissing, openai, gemini, geminiMissing]) expect(row.html).not.toMatch(GREEN);
  });

  it('renders model and provider text as inert text, and an empty view without inventing keys', () => {
    const html = ready({ global: { ...CLAUDE_GLOBAL, model: '<img src=x onerror=alert(1)>' }, credentials: [credential({ provider_name: '<b>x</b>' })] });
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    const empty = text(providersHtml({ status: 'ready', view: normalizeProvidersView({}) }));
    expect(empty).toContain('Off (AI_PROVIDER=none)');
    expect(empty).toContain('Not reported by this server.');
    expect(empty).not.toContain('Source:');
    expect(empty).not.toContain('Configured (');
  });

  it('keeps the three new source files free of the tone words, comments included (S-6.2 AC-5; Amendment B-12)', () => {
    for (const file of ['types/models.ts', 'components/models/modelText.ts', 'components/settings/ModelProvidersCard.tsx']) {
      const body = source(file);
      expect(body.length).toBeGreaterThan(1000);
      expect(body).not.toMatch(GREEN);
      // Model and provider text stays inert: nothing here writes HTML.
      expect(body).not.toContain('dangerouslySetInnerHTML');
    }
  });

  it('is shown to builder accounts; candidates are told it is for builders', () => {
    expect(renderToStaticMarkup(<ModelProvidersCard />)).toBe('<p class="text-sm text-surface-400">Loading the model providers…</p>');
    mockUseAuth.mockReturnValue({ user: { id: 'cand', role: 'candidate' }, logout: vi.fn() });
    expect(renderToStaticMarkup(<ModelProvidersCard />)).toBe('<p class="text-sm text-surface-300">Model providers are shown to builder accounts.</p>');
  });
});

// ------------------------------------------------------------------ Settings (A-20)

const HEALTH: HealthData = {
  status: 'healthy',
  version: '1',
  environment: 'test',
  python_version: '3.11',
  database_url_configured: true,
  ai_provider: 'anthropic',
  require_human_approval: true,
  provider_configured: true,
};

describe('Settings: the Model providers card and the AI provider status (S-6.2 AC-1, AC-3)', () => {
  it('puts the Model providers card right after AI provider, before Model data use, with the new subtitles', () => {
    mockUseHealth.mockReturnValue({ health: HEALTH, loading: false, error: null, refetch: vi.fn() });
    const settings = text(renderToStaticMarkup(<SettingsPage />));
    const order = ['AI provider', 'Model providers', 'Model data use', 'Builder Workspace approval'].map((title) => settings.indexOf(title));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(settings).toContain('Model providersWhich model keys the server has, by name and label. Keys are never shown.');
    expect(settings).toContain('Model data useWhat the operator allows Builder to send to each model provider.');
    expect(settings).not.toContain('What the operator allows Builder to send to Google Gemini.');
    expect(settings).toContain('Loading the model providers…');
    // The AI provider card names Claude, configured but not verified.
    expect(settings).toContain('Configured providerClaude (Anthropic)');
    expect(settings).toContain('Claude (Anthropic) configured (not verified)');
    mockUseAuth.mockReturnValue({ user: { id: 'cand', role: 'candidate' }, logout: vi.fn() });
    expect(text(renderToStaticMarkup(<SettingsPage />))).toContain('Model providers are shown to builder accounts.');
  });

  it('gives Claude and OpenAI a neutral badge and ink text, configured or missing, never verified', () => {
    for (const [provider, name] of [
      ['anthropic', 'Claude (Anthropic)'],
      ['openai', 'OpenAI'],
    ] as const) {
      const configured = getAiProviderStatus({ ...HEALTH, ai_provider: provider }, false, null);
      expect(configured.state).toBe(provider);
      expect(configured.badgeLabel).toBe(name);
      expect(configured.badgeVariant).toBe('neutral');
      expect(configured.gateLabel).toBe(`${name} configured (not verified)`);
      expect(configured.gateTextClass).toBe('text-surface-100 font-medium');
      expect(configured.navTextClass).toBe('text-surface-100 font-semibold');
      expect(configured.description).toBe(
        `${name} is configured. Configured is not verified: only a successful request or the operator's live check shows that the key works. Changes require human approval.`,
      );
      const missing = getAiProviderStatus({ ...HEALTH, ai_provider: provider, provider_configured: false }, false, null);
      expect(missing.state).toBe(provider);
      expect(missing.badgeVariant).toBe('neutral');
      expect(missing.gateLabel).toBe(`${name} key missing`);
      expect(missing.gateTextClass).toBe('text-surface-100 font-medium');
      expect(missing.navTextClass).toBe('text-surface-100 font-semibold');
      expect(missing.description).toBe(`${name} is selected but the key for the server's key label is missing.`);
      // Never the generic fall-through ("anthropic Active").
      expect(configured.gateLabel).not.toContain('Active');
    }
    // The server's setting in another letter case reaches the same branch.
    expect(getAiProviderStatus({ ...HEALTH, ai_provider: ' Anthropic ' }, false, null).badgeLabel).toBe('Claude (Anthropic)');
    // The top bar keeps both in ink (TopNav and Builder Workspace use this map).
    expect(AI_TONE.anthropic).toBe('text-surface-100');
    expect(AI_TONE.openai).toBe('text-surface-100');
  });

  it('keeps the Gemini branch and the generic fall-through unchanged', () => {
    expect(getAiProviderStatus({ ...HEALTH, ai_provider: 'gemini' }, false, null)).toEqual({
      state: 'gemini',
      badgeLabel: 'Gemini',
      badgeVariant: 'success',
      gateLabel: 'Gemini Configured (Approval Gated)',
      gateTextClass: 'text-surface-100 font-medium',
      navTextClass: 'text-surface-100 font-semibold',
      description: 'Gemini is configured. Provider availability is confirmed only by a successful request. Changes require human approval.',
    });
    const geminiMissing = getAiProviderStatus({ ...HEALTH, ai_provider: 'gemini', provider_configured: false }, false, null);
    expect(geminiMissing.gateLabel).toBe('Gemini key missing');
    expect(geminiMissing.description).toBe('Gemini is selected but its backend key is missing.');
    expect(getAiProviderStatus({ ...HEALTH, ai_provider: 'groq' }, false, null)).toMatchObject({
      state: 'configured',
      badgeLabel: 'groq',
      badgeVariant: 'cyan',
      gateLabel: 'groq Active',
    });
    expect(getAiProviderStatus({ ...HEALTH, ai_provider: 'none' }, false, null).state).toBe('none');
  });
});

// ------------------------------------------------------------------ data use per provider (A-20, B-11)

const DATA_USE: DataUseView = {
  provider: 'anthropic',
  paid_tier_attested: false,
  attestation: null,
  external_data_classes: [],
  gate_scope: 'all_gemini_calls',
  synthetic_repositories: ['arithmetic'],
  synthetic_data_classes: [],
  notice: DATA_USE_NOTICE,
};
const PROVIDERS = [
  { provider: 'gemini', name: 'Google Gemini', gate_scope: 'all_gemini_calls', attested: false, attestation: null, attestation_setting: 'GEMINI_PAID_TIER_ATTESTED' },
  { provider: 'anthropic', name: 'Claude (Anthropic)', gate_scope: 'all_claude_calls', attested: false, attestation: null, attestation_setting: 'CLAUDE_DATA_USE_ATTESTED' },
  { provider: 'openai', name: 'OpenAI', gate_scope: 'all_openai_calls', attested: true, attestation: ' Reviewed by the operator on 2026-12-24 ', attestation_setting: 'OPENAI_DATA_USE_ATTESTED' },
];
const OLD_FOOTER =
  'The operator sets these on the server (GEMINI_PAID_TIER_ATTESTED, GEMINI_PAID_TIER_ATTESTATION, MODEL_EXTERNAL_DATA_CLASSES, MODEL_SYNTHETIC_DATA_CLASSES); they cannot be changed here. Other providers keep their own per-repository rule.';
const NEW_FOOTER =
  'The operator sets these on the server (GEMINI_PAID_TIER_ATTESTED, GEMINI_PAID_TIER_ATTESTATION, CLAUDE_DATA_USE_ATTESTED, CLAUDE_DATA_USE_ATTESTATION, OPENAI_DATA_USE_ATTESTED, OPENAI_DATA_USE_ATTESTATION, MODEL_EXTERNAL_DATA_CLASSES, MODEL_SYNTHETIC_DATA_CLASSES); they cannot be changed here. Groq, OpenRouter and UniGuru keep their own per-repository rule.';
const dataUseHtml = (view: DataUseView) =>
  scanned(renderToStaticMarkup(<ModelDataUseView state={{ status: 'ready', view }} onRetry={() => {}} />));

describe('Model data use per provider (S-6.2 AC-2)', () => {
  it('adds a Claude and an OpenAI row after the Gemini tier and the new footer when the server sends providers', () => {
    const html = dataUseHtml({ ...DATA_USE, providers: PROVIDERS });
    const shown = text(html);
    // "(below)" points to the synthetic rows, which say where a mark counts (D-1b).
    expect(shown).toContain(
      'Claude (Anthropic) data useNot confirmed — Claude receives only what the operator marked synthetic (below) and test-harness data; real code, task text, documents and Niyantran text are not sent.',
    );
    expect(shown).toContain('OpenAI data useData use confirmed: Reviewed by the operator on 2026-12-24');
    // No row for Gemini itself: its row stays the Gemini tier.
    expect(shown).not.toContain('Google Gemini data use');
    const at = ['Gemini tier', 'Claude (Anthropic) data use', 'OpenAI data use', 'Checked before'].map((label) => shown.indexOf(label));
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(html).toContain('<p data-testid="data-use-anthropic" class="break-words text-white">Not confirmed — Claude receives only');
    expect(html).toContain('<p data-testid="data-use-openai" class="break-words text-white">Data use confirmed: Reviewed by the operator on 2026-12-24</p>');
    expect(shown).toContain(NEW_FOOTER);
    expect(PROVIDERS_DATA_USE_FOOTER).toBe(NEW_FOOTER);
    expect(shown).not.toContain('Other providers keep their own per-repository rule.');
    // The Gemini texts stay as they were, except for the run sentence's development-or-test limit (D-1b).
    expect(shown).toContain(`Gemini tier${PROVIDERS_NOT_ATTESTED_TEXT}`);
    expect(html).not.toMatch(GREEN);
  });

  it('confirms a provider only with an attestation text, and flags an attested provider without one', () => {
    const view = (entry: Record<string, unknown>) => ({ ...DATA_USE, providers: [{ ...PROVIDERS[1], ...entry }] as DataUseView['providers'] });
    const confirmed = text(dataUseHtml(view({ attested: true, attestation: 'Team A, 2026-12-24' })));
    expect(confirmed).toContain('Claude (Anthropic) data useData use confirmed: Team A, 2026-12-24');
    expect(confirmed).not.toContain('Not confirmed — Claude');
    // A text without the flag is not a confirmation.
    const unflagged = text(dataUseHtml(view({ attested: false, attestation: 'Team A' })));
    expect(unflagged).toContain('Not confirmed — Claude receives only');
    const empty = dataUseHtml(view({ attested: true, attestation: '  ' }));
    expect(text(empty)).toContain('Not confirmed — Claude receives only');
    expect(empty).toContain('<p class="text-amber-300">The server reports confirmed data use but no attestation text; ask the operator to record it.</p>');
    // Another gated provider is named by its entry's name; malformed entries are left out.
    const other = text(dataUseHtml({ ...DATA_USE, providers: [null, 'x', { provider: 'mistral', name: 'Mistral', gate_scope: 'all', attested: false, attestation: null, attestation_setting: 'X' }] as unknown as DataUseView['providers'] }));
    expect(other).toContain('Mistral data useNot confirmed — Mistral receives only');
    // An empty list is still a newer server: the new footer, and no provider rows.
    const none = text(dataUseHtml({ ...DATA_USE, providers: [] }));
    expect(none).toContain(NEW_FOOTER);
    expect(none).not.toContain(' data use');
    for (const html of [empty]) expect(html).not.toMatch(GREEN);
  });

  it('keeps every text of an older server, without providers, as it was', () => {
    const newer = text(dataUseHtml(DATA_USE));
    expect(newer).toContain(OLD_FOOTER);
    expect(newer).not.toContain('data use');
    expect(newer).not.toContain('CLAUDE_DATA_USE_ATTESTED');
    const { synthetic_data_classes: _stated, ...older } = DATA_USE;
    expect(_stated).toEqual([]);
    const oldest = text(dataUseHtml(older));
    expect(oldest).toContain(
      'The operator sets these on the server (GEMINI_PAID_TIER_ATTESTED, GEMINI_PAID_TIER_ATTESTATION, MODEL_EXTERNAL_DATA_CLASSES); they cannot be changed here. Other providers keep their own per-repository rule.',
    );
    expect(oldest).not.toContain('data use');
    for (const html of [dataUseHtml(DATA_USE), dataUseHtml(older)]) expect(html).not.toMatch(GREEN);
  });

  // D-W74 (review F1-1, F2-2): with Claude attested, Gemini not and the Niyantran consent set, the
  // consent reaches Claude now, so the card must not say it waits for Gemini's paid tier.
  const entry = (provider: string, attested: boolean) => ({
    ...PROVIDERS.find((item) => item.provider === provider)!,
    attested,
    attestation: attested ? `${provider} confirmed by the operator on 2026-12-24` : null,
  });
  const claudeOnly = (overrides: Partial<DataUseView> = {}): DataUseView => ({
    ...DATA_USE,
    external_data_classes: ['niyantran_text'],
    providers: [entry('gemini', false), entry('anthropic', true), entry('openai', false)],
    ...overrides,
  });

  it('names each provider’s confirmation for the consent list, the gate and the synthetic marks on a newer server (D-W74)', () => {
    const html = dataUseHtml(claudeOnly());
    const shown = text(html);
    expect(shown).toContain('Claude (Anthropic) data useData use confirmed: anthropic confirmed by the operator on 2026-12-24');
    // The consent row and its caveat name every provider, never "to Gemini" or "the paid tier" alone.
    expect(shown).toContain(`${PROVIDERS_CONSENT_LABEL}Niyantran text${PROVIDERS_CONSENT_CAVEAT_TEXT}`);
    expect(PROVIDERS_CONSENT_LABEL).toBe('Also allowed (MODEL_EXTERNAL_DATA_CLASSES)');
    expect(PROVIDERS_CONSENT_CAVEAT_TEXT).toBe(
      'These apply to each provider once its data use is confirmed (Gemini by its paid tier, Claude and OpenAI by their own confirmation).',
    );
    expect(shown).not.toContain('Also allowed to Gemini');
    expect(shown).not.toContain('These apply only once the paid tier is confirmed.');
    // "Checked before": Gemini's scope, then the same gate for Claude and OpenAI.
    expect(shown).toContain(
      `Checked beforeEvery Gemini call that carries real content: coding plans, task guidance, Builder Workspace source proposals, spec drafts and review reports.${PROVIDERS_SCOPE_TEXT}`,
    );
    expect(PROVIDERS_SCOPE_TEXT).toBe('Every Claude and OpenAI call that carries real content passes the same gate.');
    // Google's notice is the Gemini tier row's text, not the card's unlabelled lead.
    expect(html).toMatch(/^<div class="space-y-3" data-testid="model-data-use"><dl /);
    expect(html).toMatch(
      new RegExp(`>Gemini tier</dt><dd [^>]*><p data-testid="data-use-attestation" [^>]*>[^<]*</p><p data-testid="data-use-gemini-notice" class="max-w-prose text-surface-300">${DATA_USE_NOTICE.replace(/[.()]/g, '\\$&')}</p></dd>`),
    );
    expect(count(shown, DATA_USE_NOTICE)).toBe(1);
    // The synthetic sentences: a marked class may reach any gated provider without its confirmation.
    expect(shown).toContain(PROVIDERS_SYNTHETIC_MARK_TEXT);
    expect(shown).toContain(PROVIDERS_SYNTHETIC_DATA_TEXT);
    expect(PROVIDERS_SYNTHETIC_MARK_TEXT).toContain('may reach a gated provider (Gemini, Claude, OpenAI) without its confirmation');
    expect(PROVIDERS_SYNTHETIC_DATA_TEXT).toContain('may reach a gated provider (Gemini, Claude, OpenAI) without its confirmation');
    expect(shown).not.toContain(SYNTHETIC_MARK_TEXT);
    expect(shown).not.toContain(SYNTHETIC_DATA_TEXT);
    expect(shown).not.toContain('without the paid tier');
    // The Gemini tier row keeps its own words (its run sentence limited to a development or test server,
    // D-1b), and the footer stays.
    expect(shown).toContain(`Gemini tier${PROVIDERS_NOT_ATTESTED_TEXT}`);
    expect(shown).toContain(NEW_FOOTER);
  });

  it('drops the caveat once every provider is confirmed, and says "none" for every gated provider (D-W74)', () => {
    const all = text(dataUseHtml(claudeOnly({ paid_tier_attested: true, attestation: 'Billing fixture', providers: [entry('gemini', true), entry('anthropic', true), entry('openai', true)] })));
    expect(all).toContain(`${PROVIDERS_CONSENT_LABEL}Niyantran text`);
    expect(all).not.toContain(PROVIDERS_CONSENT_CAVEAT_TEXT);
    // A malformed entry counts as not confirmed.
    const odd = text(dataUseHtml(claudeOnly({ providers: [entry('gemini', true), null, entry('openai', true)] as unknown as DataUseView['providers'] })));
    expect(odd).toContain(PROVIDERS_CONSENT_CAVEAT_TEXT);
    const none = text(dataUseHtml(claudeOnly({ external_data_classes: [] })));
    expect(none).toContain(`${PROVIDERS_CONSENT_LABEL}${PROVIDERS_NO_CONSENT_TEXT}`);
    expect(PROVIDERS_NO_CONSENT_TEXT).toBe(
      'None. Builder sends Gemini, Claude and OpenAI no documents, Figma files or Niyantran text, except Niyantran text the operator stated is synthetic (below).',
    );
    expect(none).not.toContain(NO_CONSENT_TEXT);
    expect(none).not.toContain(PROVIDERS_CONSENT_CAVEAT_TEXT);
  });

  // D-1b (29 Dec 2026): a repository's synthetic mark counts only on a development or test server, and a
  // sandbox server refuses MODEL_SYNTHETIC_DATA_CLASSES (D-1a). A newer server's card says so in the
  // mark's sentence and the Gemini tier's run sentence, and the Claude and OpenAI rows point to those rows
  // with "(below)", as the Gemini tier row does; an older server keeps its words (the next test).
  it('limits the repository mark and the Gemini tier’s run sentence to a development or test server (D-1b)', () => {
    expect(PROVIDERS_SYNTHETIC_MARK_TEXT).toBe(
      'The operator marks a repository synthetic when its content is test material: its files and the runs written for it may reach a gated provider (Gemini, Claude, OpenAI) without its confirmation, but only on a development or test server. The mark does not cover a linked task’s text or Niyantran text.',
    );
    expect(PROVIDERS_NOT_ATTESTED_TEXT).toBe(
      'Not confirmed — Gemini receives only what the operator marked synthetic (below) and test-harness data; other real code, task text, documents and Niyantran text are not sent. On a development or test server, a coding run on a synthetic repository leaves its linked task’s text and Niyantran text out unless they are marked synthetic too.',
    );
    expect(providerNotAttestedText('Claude')).toBe(
      'Not confirmed — Claude receives only what the operator marked synthetic (below) and test-harness data; real code, task text, documents and Niyantran text are not sent.',
    );
    // A sandbox server's view before any provider's data use is confirmed: the mark does not count there,
    // so the server lists no synthetic repository.
    const html = dataUseHtml({
      ...DATA_USE,
      synthetic_repositories: [],
      providers: [entry('gemini', false), entry('anthropic', false), entry('openai', false)],
    });
    const shown = text(html);
    expect(shown).toContain(`Gemini tier${PROVIDERS_NOT_ATTESTED_TEXT}`);
    expect(shown).toContain(`Claude (Anthropic) data use${providerNotAttestedText('Claude')}`);
    expect(shown).toContain(`OpenAI data use${providerNotAttestedText('OpenAI')}`);
    expect(shown).toContain(`Synthetic repositoriesNone marked synthetic that you can see.${PROVIDERS_SYNTHETIC_MARK_TEXT}`);
    expect(shown).not.toContain(NOT_ATTESTED_TEXT);
    // Every paragraph there that lets marked content reach a provider without its confirmation names those
    // servers, or points with "(below)" to the rows that do; the list's own value lets nothing through.
    const marked = [...html.matchAll(/<p\b[^>]*>(.*?)<\/p>/g)]
      .map(([, inner]) => text(inner))
      .filter((paragraph) => paragraph.includes('synthetic') && paragraph !== 'None marked synthetic that you can see.');
    expect(marked).toEqual([
      PROVIDERS_NOT_ATTESTED_TEXT,
      providerNotAttestedText('Claude'),
      providerNotAttestedText('OpenAI'),
      PROVIDERS_NO_CONSENT_TEXT,
      PROVIDERS_SYNTHETIC_MARK_TEXT,
      PROVIDERS_SYNTHETIC_DATA_TEXT,
    ]);
    expect(marked.filter((paragraph) => !paragraph.includes('development or test server') && !paragraph.includes('(below)'))).toEqual([]);
    // The rows "(below)" points to name those servers.
    for (const sentence of [PROVIDERS_SYNTHETIC_MARK_TEXT, PROVIDERS_SYNTHETIC_DATA_TEXT]) {
      expect(sentence).toContain('development or test server');
    }
  });

  it('keeps an older server’s markup byte for byte (D-W74)', () => {
    // Captured from this card before D-W74 changed it (the same views, rendered the same way).
    const OLDER_MARKUP = [
      '<div class="space-y-3" data-testid="model-data-use"><p class="max-w-prose text-sm text-surface-200">Builder sends model requests (coding plans, task guidance, drafts and review reports) to Google Gemini. On a paid key Google logs them for a limited time to detect misuse; on an unpaid key Google may use them to improve its products, and people may read them.</p><dl class="divide-y divide-surface-800 border-t border-surface-800">',
      '<div class="grid gap-1 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-4"><dt class="text-sm font-medium text-surface-400">Gemini tier</dt><dd class="min-w-0 space-y-1 text-sm text-surface-100"><p data-testid="data-use-attestation" class="break-words text-white">Not confirmed — Gemini receives only what the operator marked synthetic (below) and test-harness data; other real code, task text, documents and Niyantran text are not sent. A coding run on a synthetic repository leaves its linked task’s text and Niyantran text out unless they are marked synthetic too.</p></dd></div>',
      '<div class="grid gap-1 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-4"><dt class="text-sm font-medium text-surface-400">Checked before</dt><dd class="min-w-0 space-y-1 text-sm text-surface-100"><p>Every Gemini call that carries real content: coding plans, task guidance, Builder Workspace source proposals, spec drafts and review reports.</p></dd></div>',
      '<div class="grid gap-1 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-4"><dt class="text-sm font-medium text-surface-400">Also allowed to Gemini</dt><dd class="min-w-0 space-y-1 text-sm text-surface-100"><p>Niyantran text</p><p class="text-surface-400">These apply only once the paid tier is confirmed.</p></dd></div>',
      '<div class="grid gap-1 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-4"><dt class="text-sm font-medium text-surface-400">Synthetic repositories</dt><dd class="min-w-0 space-y-1 text-sm text-surface-100"><p class="break-words"><span class="font-mono text-[13px]">arithmetic</span></p><p class="text-surface-400">The operator marks a repository synthetic when its content is test material: its files and the runs written for it may reach Gemini without the paid tier. The mark does not cover a linked task’s text or Niyantran text.</p></dd></div>',
      '<div class="grid gap-1 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-4"><dt class="text-sm font-medium text-surface-400">Data stated synthetic</dt><dd class="min-w-0 space-y-1 text-sm text-surface-100"><p data-testid="data-use-synthetic-data">task text</p><p class="text-surface-400">Only on a development or test server, and only as the operator states it (MODEL_SYNTHETIC_DATA_CLASSES); Builder never infers it. Text stated synthetic may reach Gemini without the paid tier.</p></dd></div>',
      '</dl><p class="text-sm text-surface-400">The operator sets these on the server (GEMINI_PAID_TIER_ATTESTED, GEMINI_PAID_TIER_ATTESTATION, MODEL_EXTERNAL_DATA_CLASSES, MODEL_SYNTHETIC_DATA_CLASSES); they cannot be changed here. Other providers keep their own per-repository rule.</p></div>',
    ].join('');
    const OLDEST_MARKUP = [
      '<div class="space-y-3" data-testid="model-data-use"><p class="max-w-prose text-sm text-surface-200">Builder sends model requests (coding plans, task guidance, drafts and review reports) to Google Gemini. On a paid key Google logs them for a limited time to detect misuse; on an unpaid key Google may use them to improve its products, and people may read them.</p><dl class="divide-y divide-surface-800 border-t border-surface-800">',
      '<div class="grid gap-1 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-4"><dt class="text-sm font-medium text-surface-400">Gemini tier</dt><dd class="min-w-0 space-y-1 text-sm text-surface-100"><p data-testid="data-use-attestation" class="break-words text-white">Not confirmed — Gemini receives only test-harness data and coding runs on repositories the operator marked synthetic. Such a run’s request goes whole and may include its linked task’s text and Niyantran text (each run’s Plan tab lists what it carried); other real code, task text, documents and Niyantran text are not sent.</p></dd></div>',
      '<div class="grid gap-1 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-4"><dt class="text-sm font-medium text-surface-400">Checked before</dt><dd class="min-w-0 space-y-1 text-sm text-surface-100"><p>Every Gemini call that carries real content: coding plans, task guidance, Builder Workspace source proposals, spec drafts and review reports.</p></dd></div>',
      '<div class="grid gap-1 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-4"><dt class="text-sm font-medium text-surface-400">Also allowed to Gemini</dt><dd class="min-w-0 space-y-1 text-sm text-surface-100"><p>documents, Niyantran text</p><p class="text-surface-400">These apply only once the paid tier is confirmed.</p></dd></div>',
      '<div class="grid gap-1 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-4"><dt class="text-sm font-medium text-surface-400">Synthetic repositories</dt><dd class="min-w-0 space-y-1 text-sm text-surface-100"><p class="break-words"><span class="font-mono text-[13px]">arithmetic</span></p><p class="text-surface-400">The operator marks a repository synthetic when its content is test material. Its coding runs reach Gemini without the paid tier, and the mark covers the whole run request: the files, the assignment and, for a task-linked run, the task’s approved plan (with Niyantran text when the task came from Niyantran). The mark describes the repository, not the task or what someone types into a run.</p></dd></div>',
      '</dl><p class="text-sm text-surface-400">The operator sets these on the server (GEMINI_PAID_TIER_ATTESTED, GEMINI_PAID_TIER_ATTESTATION, MODEL_EXTERNAL_DATA_CLASSES); they cannot be changed here. Other providers keep their own per-repository rule.</p></div>',
    ].join('');
    const older: DataUseView = {
      provider: 'gemini', paid_tier_attested: false, attestation: null, external_data_classes: ['niyantran_text'], gate_scope: 'all_gemini_calls',
      synthetic_repositories: ['arithmetic'], notice: DATA_USE_NOTICE, synthetic_data_classes: ['task_text'],
    };
    const { synthetic_data_classes: _stated, ...oldest } = { ...older, external_data_classes: ['documents', 'niyantran_text'] };
    expect(_stated).toEqual(['task_text']);
    expect(dataUseHtml(older)).toBe(OLDER_MARKUP);
    expect(dataUseHtml(oldest)).toBe(OLDEST_MARKUP);
  });
});

// ------------------------------------------------------------------ data-use texts (A-20, B-7)

const claudeUse = (overrides: Partial<ModelDataUse> = {}): ModelDataUse => ({
  schema: 'model-data-use/1',
  provider: 'anthropic',
  classes: ['repository_source'],
  basis: 'data_use_attested',
  synthetic_repository: null,
  data_use_attested: true,
  consented_classes: [],
  synthetic_data_classes: [],
  withheld_classes: [],
  withheld_reason: null,
  ...overrides,
});

describe('the Plan tab data-use text for Claude and OpenAI (S-6.2 AC-4)', () => {
  it('names Claude or OpenAI and their own data-use confirmation', () => {
    expect(dataUseText(claudeUse())).toBe('Sent to Claude under the operator’s data-use confirmation. The request carried repository source.');
    expect(
      dataUseText(claudeUse({ withheld_classes: ['niyantran_text', 'task_text'], withheld_reason: 'external_context_denied' })),
    ).toBe(
      'Sent to Claude under the operator’s data-use confirmation. The request carried repository source. Left out of this request: the Niyantran text and task text, because the operator has not consented to send them to Claude.',
    );
    expect(
      dataUseText(claudeUse({ basis: 'synthetic_repository', synthetic_repository: 'arithmetic', data_use_attested: false, withheld_classes: ['task_text'], withheld_reason: 'data_use_not_attested' })),
    ).toBe(
      'Sent to Claude without the data-use confirmation: the operator marked the repository arithmetic synthetic. The request carried repository source. Left out of this request: the task text, because the operator has not confirmed data use for this provider.',
    );
    expect(dataUseText(claudeUse({ provider: 'openai', basis: 'synthetic_data', data_use_attested: false, classes: ['task_text'], synthetic_data_classes: ['task_text'] }))).toBe(
      'Sent to OpenAI without the data-use confirmation: the operator stated this data is synthetic test material. The request carried task text. The operator stated that the task text on this server is synthetic test material.',
    );
    expect(dataUseText(claudeUse({ provider: 'openai', classes: ['repository_source', 'task_text'] }))).toBe(
      'Sent to OpenAI under the operator’s data-use confirmation. The request carried repository source and task text.',
    );
    expect(dataUseText(claudeUse({ provider: 'openai', withheld_classes: ['task_text'], withheld_reason: 'external_context_denied' }))).toBe(
      'Sent to OpenAI under the operator’s data-use confirmation. The request carried repository source. Left out of this request: the task text, because the operator has not consented to send them to OpenAI.',
    );
  });

  it('keeps the Gemini and Groq texts unchanged', () => {
    const gemini = { schema: 'model-data-use/1', provider: 'gemini', synthetic_repository: null, paid_tier_attested: false, consented_classes: [] };
    expect(dataUseText({ ...gemini, basis: 'synthetic_repository', synthetic_repository: 'arithmetic', classes: ['repository_source'], synthetic_data_classes: [], withheld_classes: ['task_text'], withheld_reason: 'paid_tier_required' })).toBe(
      'Sent to Gemini without the paid-tier confirmation: the operator marked the repository arithmetic synthetic. The request carried repository source. Left out of this request: the task text, because the paid tier is not confirmed.',
    );
    expect(dataUseText({ ...gemini, basis: 'paid_tier_attested', paid_tier_attested: true, classes: ['repository_source'], synthetic_data_classes: [], withheld_classes: ['niyantran_text'], withheld_reason: 'external_context_denied' })).toBe(
      'Sent to Gemini under the operator’s paid-tier confirmation. The request carried repository source. Left out of this request: the Niyantran text, because the operator has not consented to send them to Gemini.',
    );
    expect(dataUseText({ ...gemini, basis: 'synthetic_data', classes: ['task_text'], synthetic_data_classes: ['task_text'] })).toBe(
      'Sent to Gemini without the paid-tier confirmation: the operator stated this data is synthetic test material. The request carried task text. The operator stated that the task text on this server is synthetic test material.',
    );
    expect(dataUseText({ ...gemini, provider: 'groq', basis: 'provider_not_gated', classes: ['repository_source', 'task_text'] })).toBe(
      'Provider groq is not covered by the Gemini data-use gate (its own per-repository rule applies). The request carried repository source and task text.',
    );
  });
});

// ------------------------------------------------------------------ end-of-day text sources (A-20)

describe('end-of-day text sources (S-6.2 AC-4)', () => {
  it('says why a draft is template text, with the credits text whole', () => {
    expect(textSourceText('template', 'ai_provider_not_gemini')).toBe('Template text (the server has no AI provider set).');
    expect(textSourceText('template', 'data_use_not_attested')).toBe('Template text (data use is not confirmed for the server’s model provider).');
    expect(textSourceText('template', 'credits_exhausted')).toBe("Template text. This profile's credits are used up; choose another profile.");
    expect(textSourceText('template', 'credits_exhausted')).toBe(`Template text. ${CREDITS_TEXT}`);
    // D-W76 (the backend's D-W67): the account's shared AI lease was held by another AI request.
    expect(textSourceText('template', 'generation_busy')).toBe('Template text (another AI request of this account was running).');
    // The other texts are unchanged.
    expect(textSourceText('template', 'paid_tier_required')).toBe('Template text (paid tier not confirmed).');
    expect(textSourceText('template', 'model_failed')).toBe('Template text (the model draft did not pass Builder’s checks).');
    expect(textSourceText('template', null)).toBe('Template text.');
    expect(textSourceText('model', null)).toBe(
      'Drafted by the model and checked against Builder’s evidence (AI-drafted text): read and edit it before posting.',
    );
  });
});
