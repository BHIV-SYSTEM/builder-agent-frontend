/**
 * WS16 model providers (architecture A-19 with packet P6 Amendment B-2): the model-call record of a
 * Claude or OpenAI call, the operator-run live-check status, the builder-only model-providers view
 * and one gated provider's data-use entry, field for field as the backend sends them (snake_case
 * kept). Names, labels, booleans and models only: no route sends a key value, and a configured key
 * is never a verified one. Read every server value through src/components/models/modelText.ts.
 */

/** Token counts the provider reported; null for a count it did not report. */
export interface ModelCallUsage {
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
  reasoning_tokens: number | null;
}

/**
 * The model-call/1 record of one Claude or OpenAI call (backend app/ai/structured.py record():
 * exactly these keys). It names the key setting, never the key. Attempt, job and spec draft attempt
 * bodies send null for Gemini and for Builder's offline doubles of those calls; the browser
 * fixture's coding-plan double sends a record whose origin is offline_test_double.
 */
export interface ModelCallRecord {
  schema: string;
  /** provider_api for a real provider call; offline_test_double for the labelled double. */
  origin: string;
  provider: string;
  key_label: string | null;
  key_setting: string | null;
  profile_id: string | null;
  call_type: string;
  /** The model Builder asked for (the whole id; a model column may be cut to its length). */
  requested_model: string;
  /** The model the provider reported; null when none was reported. */
  resolved_model: string | null;
  effort: string | null;
  refusal_fallbacks: string[];
  fallback_used: boolean;
  workspace_header_sent: boolean;
  usage: ModelCallUsage | null;
  attempts: number;
  /** succeeded, or the failure code (for example credits_exhausted). */
  outcome: string;
  request_id: string | null;
}

/**
 * An operator-run live check (backend app/ai/live_checks.py): "passed" only for a valid record that
 * the operator's scripts/check_live_ai.py wrote for this key label (and, on a profile, this model);
 * anything else is "not_verified". Builder itself never calls a provider to check a key.
 */
export interface LiveCheckStatus {
  status: 'passed' | 'not_verified';
  /** The aware ISO time of the check, for example 2026-12-24T10:00:00+00:00. */
  checked_at?: string | null;
  requested_model?: string | null;
  resolved_model?: string | null;
  checks?: string[];
}

/** Where the key value in use came from (A-27.4): the backend .env, the process environment, or unset. */
export type KeySource = 'dotenv' | 'environment' | 'none';
/** MODEL_KEY_SOURCE as the server applies it (the view sends the canonical mode). */
export type ModelKeySource = 'dotenv_only' | 'dotenv_first' | 'environment_first';

/** One key setting in the model-providers view, by name only. */
export interface ProviderCredential {
  provider: string;
  provider_name: string;
  key_label: string | null;
  key_label_name: string | null;
  key_setting: string;
  /** The key setting has a value on the server; never "verified". */
  configured: boolean;
  source: KeySource;
  /** A process variable with this name exists but Builder does not use it. */
  ignored_environment: boolean;
  /** The workspace setting of a Claude key label; null for the other keys. */
  workspace_setting: string | null;
  workspace_set: boolean;
  /** SDK switch variables set for the server process (by name; only Claude entries list one). */
  environment_conflicts: string[];
  live_check: LiveCheckStatus;
}

/** The provider, key label, model and effort of task guidance, Workspace proposals, spec drafts and end-of-day drafts. */
export interface GlobalModelRouting {
  /** gemini, anthropic, openai or none (AI_PROVIDER). */
  provider: string;
  provider_name: string | null;
  model: string | null;
  key_label: string | null;
  key_label_name: string | null;
  effort: string | null;
  configured: boolean;
  call_types: string[];
}

/** GET /agent/model-providers (builders only; backend app/ai/provider_view.py, schema model-providers/1). */
export interface ModelProvidersView {
  schema: string;
  /** Null when the server did not report the mode. */
  model_key_source: ModelKeySource | null;
  global: GlobalModelRouting;
  credentials: ProviderCredential[];
  verified: false;
  note: string;
}

/** One gated provider in GET /agent/data-use `providers` (backend app/core/data_use.py provider_view). */
export interface DataUseProvider {
  provider: string;
  name: string;
  gate_scope: string;
  attested: boolean;
  /** The operator's attestation text; null unless attested with a text. */
  attestation: string | null;
  attestation_setting: string;
}
