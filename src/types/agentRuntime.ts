// Read-only views of the agent runtime's fixed layers and the provider data-use gate
// (backend app/api/routes/agent_sessions.py, mounted at /api/v1/agent). Builders only.
import type { DataUseProvider } from './models';

/**
 * GET /agent/base-layer: the Builder base rules (L0). Code puts them first, byte for byte, in
 * every model call; no Studio version, pack or user text can change or remove them. Whether the
 * model follows them is not guaranteed.
 */
export interface BaseLayer {
  /** For example "builder-base/1.0"; a wording change is a reviewed code change with a new version. */
  version: string;
  text: string;
  sha256: string;
  chars: number;
  max_chars: number;
  /** The standards checklist layer (L1) that follows the base rules; null version when absent. */
  standards: { version: string | null; item_count: number };
}

/**
 * GET /agent/data-use: what the operator set for sending content to Gemini. Without the paid-tier
 * attestation, Gemini receives only synthetic repositories and test-harness data.
 */
export interface DataUseView {
  /** The server's AI provider setting (gemini, anthropic, openai or none). */
  provider: string;
  paid_tier_attested: boolean;
  /** The operator's attestation text (it may name a billing project); null when not attested. */
  attestation: string | null;
  /** Consent classes the operator allows (documents, figma, niyantran_text). */
  external_data_classes: string[];
  /** Stage 1 hard-codes "all_gemini_calls" (coding plans, task guidance and source proposals). */
  gate_scope: string;
  /**
   * Repositories the operator marked synthetic that the caller may see; null when the manifest cannot be
   * loaded. A server with backend D-1b sends [] outside development and test, also when the manifest
   * cannot be loaded, because a repository's mark counts only on a development or test server.
   */
  synthetic_repositories: string[] | null;
  /**
   * Newer servers: the classes (task_text, niyantran_text) the operator stated are synthetic test
   * material on this development or test server (MODEL_SYNTHETIC_DATA_CLASSES); absent on older servers.
   */
  synthetic_data_classes?: string[];
  notice: string;
  /**
   * Newer servers (WS16): each gated provider's own data-use attestation (Gemini, Claude, OpenAI, in
   * that order); absent on older servers. The Gemini fields above stay the Gemini entry's source.
   */
  providers?: DataUseProvider[];
}
