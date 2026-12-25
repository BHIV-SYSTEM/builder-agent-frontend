import { apiRequest } from './api';
import { normalizeProvidersView } from '../components/models/modelText';
import type { BaseLayer, DataUseView } from '../types/agentRuntime';
import type { ModelProvidersView } from '../types/models';

/** Read-only routes of /api/v1/agent (builder accounts; candidates get 403). */
export const agentRuntimeApi = {
  /** The Builder base rules (L0) with their version and SHA-256. */
  baseLayer: () => apiRequest<BaseLayer>('/agent/base-layer'),
  /** The provider data-use gate as the operator set it (paid-tier attestation, consent classes). */
  dataUse: () => apiRequest<DataUseView>('/agent/data-use'),
  /**
   * WS16: the model keys by name and label (configured, never verified; never a value), where each
   * comes from, and the global routing; read tolerantly, so only the view's own fields reach the page.
   */
  modelProviders: (): Promise<ModelProvidersView> => apiRequest<unknown>('/agent/model-providers').then(normalizeProvidersView),
};
