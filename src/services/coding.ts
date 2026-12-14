import { apiRequest, ApiError, getApiBaseUrl } from './api';
import type {
  CodingAssignment,
  CodingEvidenceReport,
  CodingCapabilities,
  CodingRun,
  CodingRunSummary,
  SumScriptDecision,
  SumScriptValidationResult,
} from '../types/coding';

type Pending = { key: string; body: unknown };
const pending = new Map<string, Pending>();
const storage = () => (typeof window !== 'undefined' ? window.sessionStorage : undefined);
const path = (id: string) => `/coding/runs/${encodeURIComponent(id)}`;

function storageKey(actor: string, operation: string) {
  return `bhiv_coding:${getApiBaseUrl()}:${actor}:${operation}`;
}
function clear(key: string) {
  pending.delete(key);
  try { storage()?.removeItem(key); } catch { /* memory fallback */ }
}
async function repeatable(actor: string, operation: string, endpoint: string, body: unknown): Promise<CodingRun> {
  const savedKey = storageKey(actor, operation);
  let request = pending.get(savedKey);
  if (!request) {
    try {
      const value = JSON.parse(storage()?.getItem(savedKey) || 'null');
      if (value && typeof value.key === 'string' && value.body) request = value;
    } catch { /* no persisted request */ }
  }
  request ??= { key: crypto.randomUUID(), body };
  pending.set(savedKey, request);
  try { storage()?.setItem(savedKey, JSON.stringify(request)); } catch { /* memory fallback */ }
  try {
    const result = await apiRequest<CodingRun>(endpoint, {
      method: 'POST', body: JSON.stringify(request.body),
      headers: { 'Idempotency-Key': request.key }, timeoutMs: 300000,
    });
    if (!['planning', 'running'].includes(result.status)) clear(savedKey);
    return result;
  } catch (error) {
    if (error instanceof ApiError && error.status >= 400 && error.status < 500) clear(savedKey);
    throw error;
  }
}
const revision = (run: CodingRun) => ({ expected_revision: run.revision });
const post = (run: CodingRun, action: string, data: unknown) =>
  apiRequest<CodingRun>(path(run.id) + '/' + action, { method: 'POST', body: JSON.stringify(data) });

export const codingApi = {
  capabilities: () => apiRequest<CodingCapabilities>('/coding/capabilities'),
  compileValidateSumScript: (body: SumScriptDecision) =>
    apiRequest<SumScriptValidationResult>('/coding/sumscript/compile-validate', {
      method: 'POST',
      body: JSON.stringify(body),
      // The backend runs up to five sequential loopback stages (max 30s each).
      timeoutMs: 160_000,
    }),
  list: () => apiRequest<CodingRunSummary[]>('/coding/runs'),
  get: (id: string) => apiRequest<CodingRun>(path(id)),
  create: (actor: string, body: CodingAssignment) => repeatable(actor, 'create', '/coding/runs', body),
  plan: (actor: string, run: CodingRun) => repeatable(actor, run.id + ':plan', path(run.id) + '/plan', revision(run)),
  execute: (actor: string, run: CodingRun) => repeatable(actor, run.id + ':execute', path(run.id) + '/execute', revision(run)),
  approve: (run: CodingRun) => post(run, 'approve-plan', { ...revision(run), plan_sha256: run.details.plan_sha256 }),
  cancel: (run: CodingRun) => post(run, 'cancel', revision(run)),
  review: (run: CodingRun, decision: string, comment: string) => post(run, 'review', { ...revision(run), decision, comment }),
  revise: (actor: string, run: CodingRun, goal: string) => repeatable(actor, run.id + ':revise', path(run.id) + '/revise', { ...revision(run), goal }),
  evidence: (run: CodingRun) => apiRequest<CodingEvidenceReport>(path(run.id) + '/evidence'),
  dataset: () => apiRequest<unknown>('/coding/evaluation/dataset'),
};

export function codingStatus(status: string) {
  const labels: Record<string, string> = {
    inspected: 'Repository inspected', planning: 'Generating proposal', awaiting_approval: 'Plan approval required',
    approved: 'Plan approved · ready to run', running: 'Isolated execution in progress',
    completed_pending_review: 'Tests passed · review required', test_failed: 'Tests failed', timed_out: 'Execution timed out',
    blocked: 'Blocked', cancelled: 'Cancelled', revision_requested: 'Revision requested', rejected: 'Rejected',
    accepted_local_review: 'Accepted in local review · BHIV validation pending',
  };
  return labels[status] || status.replace(/_/g, ' ');
}
