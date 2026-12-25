/**
 * Model texts (WS16, architecture A-19 with packet P6 Amendment B): pure functions that turn the
 * backend's model-call records, live checks and the model-providers view into exact, honest
 * words, and tolerant readers for those server values. Configured means a key setting has a value
 * on the server, never that the key works; only an operator-run live-check record reads "Live check
 * passed", with its date; a record of the offline test double says so. Every function returns plain
 * text, which callers render as inert text, never as HTML. No key value is ever read here.
 */
import type { CodingModelProfile } from '../../types/coding';
import type {
  GlobalModelRouting,
  KeySource,
  LiveCheckStatus,
  ModelCallRecord,
  ModelCallUsage,
  ModelKeySource,
  ModelProvidersView,
  ProviderCredential,
} from '../../types/models';

export const PROVIDER_NAMES: Record<string, string> = {
  gemini: 'Google Gemini',
  anthropic: 'Claude (Anthropic)',
  openai: 'OpenAI',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  uniguru: 'UniGuru-LM',
};
export const KEY_LABEL_NAMES: Record<string, string> = { plan_credits: 'Plan credits', standard: 'Standard' };

/** The fixed text of a credits failure (backend app/ai/structured.py CREDITS_TEXT), always shown whole. */
export const CREDITS_TEXT = "This profile's credits are used up; choose another profile.";
export const CONFIGURED_TEXT = 'Configured (the key setting has a value on the server; not verified)';
export const NOT_CONFIGURED_TEXT = 'Not configured';
export const NOT_VERIFIED_TEXT = 'Not verified: no live check has passed for this key and model.';

/** Where the key value in use came from (A-27.4; packet P6 Amendment B-2). */
export const SOURCE_TEXTS: Record<KeySource, string> = {
  dotenv: 'Source: backend .env',
  environment: 'Source: operating-system environment',
  none: 'Source: not set',
};
export const IGNORED_ENVIRONMENT_TEXT = 'An operating-system variable with this name is ignored.';
/** MODEL_KEY_SOURCE, in words. */
export const MODEL_KEY_SOURCE_TEXTS: Record<ModelKeySource, string> = {
  dotenv_only: 'Keys come from the backend .env only.',
  dotenv_first: 'Keys come from the backend .env first, then the operating-system environment.',
  environment_first: 'Operating-system variables win over the backend .env.',
};
export const KEY_SOURCE_NOT_REPORTED_TEXT = 'Not reported by this server.';

/** The origin of a record written by the backend's labelled offline double. */
const DOUBLE_ORIGIN = 'offline_test_double';
const KEY_SOURCES: readonly string[] = ['dotenv', 'environment', 'none'];
const MODES: readonly string[] = ['dotenv_only', 'dotenv_first', 'environment_first'];

// ------------------------------------------------------------------ tolerant readers

type Json = Record<string, unknown>;
const plain = (value: unknown): Json | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
/** A token count: a finite number of 0 or more, else null. */
const tokens = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
/** A table's own entry only (never an inherited property such as "constructor"). */
const own = (table: Record<string, string>, key: unknown): string | null =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : null;

/** "Claude (Anthropic)" for anthropic; another provider by its own id; "Unknown provider" without one. */
export function providerName(provider: unknown): string {
  return own(PROVIDER_NAMES, provider) ?? (typeof provider === 'string' && provider ? provider : 'Unknown provider');
}

/** "Plan credits" for plan_credits; another label with its underscores as spaces; null without a label. */
export function keyLabelName(label: unknown): string | null {
  return own(KEY_LABEL_NAMES, label) ?? (typeof label === 'string' && label ? label.replace(/_/g, ' ') : null);
}

/** "24 Dec 2026": the day of an ISO time, in UTC. */
export const dateText = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** A time the browser can read: a string that Date.parse accepts (a number or null is no date). */
const isDate = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value));

/**
 * The live-check rule (Amendment B-6): a passed record keeps its time, models and checks; anything
 * else, a malformed record included, is not verified.
 */
export function normalizeLiveCheck(value: unknown): LiveCheckStatus {
  const check = plain(value);
  if (!check || check.status !== 'passed') return { status: 'not_verified' };
  return {
    status: 'passed',
    checked_at: str(check.checked_at),
    requested_model: str(check.requested_model),
    resolved_model: str(check.resolved_model),
    checks: strings(check.checks),
  };
}

/** "Live check passed on 24 Dec 2026 …" only for a passed record with a readable time; else "Not verified …". */
export function liveCheckText(check: unknown): string {
  const read = normalizeLiveCheck(check);
  if (read.status === 'passed' && isDate(read.checked_at))
    return `Live check passed on ${dateText(read.checked_at)} with the key set at that time (synthetic task, run by the operator). Builder does not re-check keys; a replaced key is not covered.`;
  return NOT_VERIFIED_TEXT;
}

/**
 * A model profile in plain words. Claude and OpenAI: provider, key label and model, then whether
 * the key is configured and whether a live check passed for it. Every other provider keeps the
 * intake's text of before WS16 word for word ("gemini / gemini-2.5-flash, version 2.5 (not
 * configured)"), so existing checks keep matching.
 */
export function profileOptionText(profile: CodingModelProfile): string {
  if (profile.provider === 'anthropic' || profile.provider === 'openai') {
    // A profile without a label reads as the standard key (an OpenAI profile's default).
    const head = `${providerName(profile.provider)} · ${keyLabelName(profile.key_label) ?? KEY_LABEL_NAMES.standard} · ${profile.model}`;
    if (!profile.configured) return `${head} — key not configured`;
    // D-W58: the same rule as liveCheckText (a passed record with a readable time), so the option and
    // the intake hint never disagree.
    return liveCheckText(profile.live_check) !== NOT_VERIFIED_TEXT ? `${head} — live check passed` : `${head} — not verified`;
  }
  const caveats = [
    !profile.configured && 'not configured',
    profile.native_inference_verified === false && 'native inference not verified',
  ].filter(Boolean);
  return `${profile.provider} / ${profile.model}, version ${profile.version}${caveats.length ? ` (${caveats.join('; ')})` : ''}`;
}

function usageOf(value: unknown): ModelCallUsage | null {
  const usage = plain(value);
  if (!usage) return null;
  return {
    input_tokens: tokens(usage.input_tokens),
    output_tokens: tokens(usage.output_tokens),
    total_tokens: tokens(usage.total_tokens),
    reasoning_tokens: tokens(usage.reasoning_tokens),
  };
}

/**
 * A model-call/1 record as the server sent it (Amendment B-9): null for anything that is not an
 * object with a string provider and a string requested model (the null that Gemini and the offline
 * doubles send included). Only the record's own keys are copied, each checked by type.
 */
export function normalizeModelCall(value: unknown): ModelCallRecord | null {
  const call = plain(value);
  if (!call || typeof call.provider !== 'string' || typeof call.requested_model !== 'string') return null;
  const attempts = call.attempts;
  return {
    schema: text(call.schema),
    origin: text(call.origin),
    provider: call.provider,
    key_label: str(call.key_label),
    key_setting: str(call.key_setting),
    profile_id: str(call.profile_id),
    call_type: text(call.call_type),
    requested_model: call.requested_model,
    resolved_model: str(call.resolved_model),
    effort: str(call.effort),
    refusal_fallbacks: strings(call.refusal_fallbacks),
    fallback_used: call.fallback_used === true,
    workspace_header_sent: call.workspace_header_sent === true,
    usage: usageOf(call.usage),
    attempts: typeof attempts === 'number' && Number.isInteger(attempts) && attempts >= 0 ? attempts : 0,
    outcome: text(call.outcome),
    request_id: str(call.request_id),
  };
}

/**
 * "Claude (Anthropic) · Plan credits · claude-opus-5-5": one line for a record; null without one.
 * D-W77 (D-9, D-W9): when a fallback model answered, the line says so wherever a model was used,
 * "… · claude-opus-5 (fallback model answered after claude-opus-5-5 declined)".
 */
export function modelCallSummary(value: unknown): string | null {
  const call = normalizeModelCall(value);
  if (!call) return null;
  let summary = `${providerName(call.provider)} · ${keyLabelName(call.key_label) ?? 'key'} · ${call.resolved_model ?? call.requested_model}`;
  if (call.fallback_used && call.requested_model) summary += ` (fallback model answered after ${call.requested_model} declined)`;
  return call.origin === DOUBLE_ORIGIN ? `${summary} (offline test double)` : summary;
}

/** "Tokens: 1,200 in · 340 out · 1,540 total", leaving out a count that was not reported; null without any. */
function tokensLine(usage: ModelCallUsage | null): string | null {
  if (!usage) return null;
  const parts: string[] = [];
  if (usage.input_tokens !== null) parts.push(`${usage.input_tokens.toLocaleString('en-US')} in`);
  if (usage.output_tokens !== null) parts.push(`${usage.output_tokens.toLocaleString('en-US')} out`);
  if (usage.total_tokens !== null) parts.push(`${usage.total_tokens.toLocaleString('en-US')} total`);
  return parts.length ? `Tokens: ${parts.join(' · ')}` : null;
}

/**
 * The facts of one model call, in order, only the lines that apply: provider, key label and setting,
 * requested and reported model, effort, a fallback answer, tokens, the offline double and an outcome
 * other than succeeded (the credits text whole). Empty without a record.
 */
export function modelCallLines(value: unknown): string[] {
  const call = normalizeModelCall(value);
  if (!call) return [];
  const double = call.origin === DOUBLE_ORIGIN;
  const lines = [`Provider: ${providerName(call.provider)}`];
  const label = keyLabelName(call.key_label);
  if (label !== null && call.key_setting !== null) lines.push(`Key: ${label} (${call.key_setting})`);
  if (call.resolved_model === null) lines.push(`Model: ${call.requested_model} requested; no model reported`);
  else if (double) lines.push(`Model: ${call.requested_model} requested; ${call.resolved_model} reported by the offline test double`);
  else lines.push(`Model: ${call.requested_model} requested; ${call.resolved_model} reported by the provider`);
  if (call.effort) lines.push(`Effort: ${call.effort}`);
  if (call.fallback_used) lines.push(`A fallback model answered: ${call.resolved_model ?? 'not reported'} (after ${call.requested_model} declined)`);
  const usage = tokensLine(call.usage);
  if (usage) lines.push(usage);
  if (double) lines.push('Offline test double: no provider was called.');
  if (call.outcome === 'credits_exhausted') lines.push(`Outcome: ${CREDITS_TEXT}`);
  else if (call.outcome && call.outcome !== 'succeeded') lines.push(`Outcome: ${call.outcome.replace(/_/g, ' ')}`);
  return lines;
}

// ------------------------------------------------------------------ the model-providers view

const noGlobal = (): GlobalModelRouting => ({
  provider: 'none',
  provider_name: null,
  model: null,
  key_label: null,
  key_label_name: null,
  effort: null,
  configured: false,
  call_types: [],
});

function globalOf(value: unknown): GlobalModelRouting {
  const routing = plain(value);
  if (!routing) return noGlobal();
  return {
    provider: typeof routing.provider === 'string' && routing.provider ? routing.provider : 'none',
    provider_name: str(routing.provider_name),
    model: str(routing.model),
    key_label: str(routing.key_label),
    key_label_name: str(routing.key_label_name),
    effort: str(routing.effort),
    configured: routing.configured === true,
    call_types: strings(routing.call_types),
  };
}

function credentialOf(value: unknown): ProviderCredential | null {
  const item = plain(value);
  if (!item || typeof item.provider !== 'string' || typeof item.key_setting !== 'string') return null;
  return {
    provider: item.provider,
    provider_name: typeof item.provider_name === 'string' ? item.provider_name : providerName(item.provider),
    key_label: str(item.key_label),
    key_label_name: str(item.key_label_name),
    key_setting: item.key_setting,
    configured: item.configured === true,
    source: KEY_SOURCES.includes(item.source as string) ? (item.source as KeySource) : 'none',
    ignored_environment: item.ignored_environment === true,
    workspace_setting: str(item.workspace_setting),
    workspace_set: item.workspace_set === true,
    environment_conflicts: strings(item.environment_conflicts),
    live_check: normalizeLiveCheck(item.live_check),
  };
}

/**
 * GET /agent/model-providers as the server sent it (Amendment B-2): unknown values become safe
 * defaults, `verified` is always false, and only the view's own keys are copied, so a field the
 * server must never send (a key value) can never reach the page.
 */
export function normalizeProvidersView(value: unknown): ModelProvidersView {
  const view = plain(value) ?? {};
  const mode = view.model_key_source;
  const credentials: ProviderCredential[] = [];
  if (Array.isArray(view.credentials))
    for (const item of view.credentials) {
      const credential = credentialOf(item);
      if (credential) credentials.push(credential);
    }
  return {
    schema: text(view.schema),
    model_key_source: MODES.includes(mode as string) ? (mode as ModelKeySource) : null,
    global: globalOf(view.global),
    credentials,
    verified: false,
    note: text(view.note),
  };
}
