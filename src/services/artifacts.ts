import { ApiError, apiBlobRequest, apiRequest, getApiBaseUrl } from './api';
import { safeDownloadName, saveBlob } from './saveFile';
import type { ArtifactPage, ArtifactQuery, ArtifactScope, ArtifactView } from '../types/artifacts';

/**
 * Stored documents (WS7 step 1a; Stage 2 part 1 contract 5.2 and 7): upload, list, download and
 * delete. In this step nothing reads, converts or OCRs a stored file and nothing reaches a model.
 * The server checks every rule again (the type from the file's bytes, the size, access); the
 * browser checks only what it can know before sending (uploadCheck).
 */

const path = (id: string) => `/artifacts/${encodeURIComponent(id)}`;

export const UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
export const UPLOAD_EXTENSIONS = ['.pdf', '.docx', '.png', '.jpg', '.jpeg', '.tif', '.tiff', '.webp'] as const;
/** The file picker's filter. A file dropped on the picker is not filtered by it; uploadCheck still runs. */
export const UPLOAD_ACCEPT = UPLOAD_EXTENSIONS.join(',');
export const UPLOAD_TOO_LARGE = 'Over the 25 MB upload limit.';
export const UPLOAD_TYPE_REFUSED = 'Only PDF, DOCX, PNG, JPEG, TIFF and WebP files can be uploaded.';
/** Deadlines for up to 25 MB each way (the client's default is 15 s). */
export const UPLOAD_TIMEOUT_MS = 120000;
export const DOWNLOAD_TIMEOUT_MS = 120000;

/**
 * Why a file cannot be uploaded, before anything is sent (an empty list: it may be sent). The size
 * and the name's extension only: the server decides the type from the file's bytes and refuses a
 * file whose bytes do not match its extension.
 */
export function uploadCheck(file: Pick<File, 'name' | 'size'>): string[] {
  const reasons: string[] = [];
  if (file.size > UPLOAD_MAX_BYTES) reasons.push(UPLOAD_TOO_LARGE);
  const name = file.name.trim().toLowerCase();
  const dot = name.lastIndexOf('.');
  const extension = dot >= 0 ? name.slice(dot) : '';
  if (!(UPLOAD_EXTENSIONS as readonly string[]).includes(extension)) reasons.push(UPLOAD_TYPE_REFUSED);
  return reasons;
}

// ------------------------------------------------------------------ the upload request key

const TICKET_PREFIX = 'bhiv_artifact_upload:';
const tickets = new Map<string, string>();
const storage = () => {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : undefined;
  } catch {
    return undefined;
  }
};

async function sha256Hex(data: BufferSource): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const digest = await subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * What makes two uploads "the same request": the API, the task or project, and the file's bytes.
 * Without Web Crypto (an insecure origin), or for a file over the limit (never read into memory
 * here; the server refuses it), the file's name, size and date stand in for its bytes.
 */
async function uploadIdentity(file: File, scope: ArtifactScope): Promise<string> {
  const hashable = file.size <= UPLOAD_MAX_BYTES && !!globalThis.crypto?.subtle;
  const bytes = hashable ? await sha256Hex(await file.arrayBuffer()) : null;
  const content = bytes ?? `${file.name}\n${file.size}\n${file.lastModified}`;
  const text = [getApiBaseUrl(), scope.projectId ?? '', scope.taskId ?? '', content].join('\n');
  return (await sha256Hex(new TextEncoder().encode(text))) ?? text;
}

/** A random version-4 UUID; `crypto.randomUUID` exists only on secure origins (HTTPS or localhost). */
function newKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function ticketFor(identity: string): string {
  const storageKey = TICKET_PREFIX + identity;
  let key = tickets.get(storageKey);
  if (!key) {
    try {
      const saved = storage()?.getItem(storageKey);
      if (saved && /^[A-Za-z0-9-]{8,100}$/.test(saved)) key = saved;
    } catch {
      /* unavailable storage still allows the upload */
    }
  }
  key ??= newKey();
  tickets.set(storageKey, key);
  try {
    storage()?.setItem(storageKey, key);
  } catch {
    /* memory fallback */
  }
  return key;
}

function dropTicket(identity: string, key: string) {
  const storageKey = TICKET_PREFIX + identity;
  if (tickets.get(storageKey) !== key) return;
  tickets.delete(storageKey);
  try {
    storage()?.removeItem(storageKey);
  } catch {
    /* memory fallback */
  }
}

/** 5xx codes that are final: the server refused before storing or changing anything. */
const FINAL_SERVER_CODES: ReadonlySet<string> = new Set(['feature_disabled']);

/**
 * The server answered deliberately and finally: a 4xx (refused, too large, no access, a key
 * conflict) or a 5xx whose code is final (503 feature_disabled: the tools are off). Any other 5xx
 * is not final, even with Builder's code: 503 storage_unavailable can follow a commit whose answer
 * was lost, and the server asks for a retry with the same request key (review finding F3).
 */
export function answerDefinite(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status < 400) return false;
  return error.status < 500 || FINAL_SERVER_CODES.has(String(error.data?.code ?? ''));
}

/**
 * A definite answer to an upload: nothing more can come of its request key, so the next upload of
 * the same file is a new request.
 */
export const uploadAnswerDefinite = answerDefinite;

/**
 * A lost answer (no response, a timeout) or a 5xx that is not final: the file may have been
 * stored. Its request key is kept, so choosing the same file again for the same task is answered
 * from the server's record (the stored document) instead of storing it twice.
 */
export const uploadOutcomeUncertain = (error: unknown) => !uploadAnswerDefinite(error);

/** The pre-check rule a 422 upload_refused names (for example `polyglot`), when the server sent one. */
export function refusalRule(error: unknown): string | null {
  return error instanceof ApiError && typeof error.data?.rule === 'string' ? error.data.rule : null;
}

// ------------------------------------------------------------------ API

/**
 * POST /artifacts as multipart (`file`, optional `project_id` and `task_id`) with an
 * Idempotency-Key and a 120 s deadline. 201 stores a new document; 200 answers a replay of the
 * same key and file with the stored one.
 */
export async function uploadArtifact(file: File, scope: ArtifactScope = {}): Promise<ArtifactView> {
  const identity = await uploadIdentity(file, scope);
  const key = ticketFor(identity);
  const form = new FormData();
  form.append('file', file, file.name);
  if (scope.projectId) form.append('project_id', scope.projectId);
  if (scope.taskId) form.append('task_id', scope.taskId);
  try {
    const artifact = await apiRequest<ArtifactView>('/artifacts', {
      method: 'POST',
      body: form,
      headers: { 'Idempotency-Key': key },
      timeoutMs: UPLOAD_TIMEOUT_MS,
    });
    dropTicket(identity, key);
    return artifact;
  } catch (error) {
    if (uploadAnswerDefinite(error)) dropTicket(identity, key);
    throw error;
  }
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** A page as the server sent it; entries without an id are dropped. */
function pageOf(raw: unknown): ArtifactPage {
  const value = record(raw);
  const listed: unknown = value?.items;
  const items = Array.isArray(listed)
    ? listed.filter((item): item is ArtifactView => typeof record(item)?.id === 'string')
    : [];
  const next = value?.next_cursor;
  return { items, next_cursor: typeof next === 'string' && next ? next : null };
}

/**
 * GET /artifacts?project_id=&task_id=&kind=&cursor=&limit= (deleted documents are not listed).
 * Without a project or task it lists the caller's own unscoped documents.
 */
export async function listArtifacts(query: ArtifactQuery = {}, signal?: AbortSignal): Promise<ArtifactPage> {
  const params = new URLSearchParams();
  if (query.projectId) params.set('project_id', query.projectId);
  if (query.taskId) params.set('task_id', query.taskId);
  if (query.kind) params.set('kind', query.kind);
  if (query.cursor) params.set('cursor', query.cursor);
  if (query.limit) params.set('limit', String(query.limit));
  const search = params.toString();
  return pageOf(await apiRequest<unknown>(`/artifacts${search ? `?${search}` : ''}`, { signal }));
}

export const getArtifact = (id: string) => apiRequest<ArtifactView>(path(id));

/**
 * GET /artifacts/{id}/content through the shared blob request (the server always sends it as an
 * attachment with nosniff and no-store), saved under the document's stored name.
 */
export async function downloadArtifact(
  artifact: Pick<ArtifactView, 'id' | 'original_name'>,
  save: (blob: Blob, filename: string) => void = saveBlob,
): Promise<Blob> {
  const blob = await apiBlobRequest(`${path(artifact.id)}/content`, {
    headers: { Accept: '*/*' },
    timeoutMs: DOWNLOAD_TIMEOUT_MS,
  });
  save(blob, safeDownloadName(artifact.original_name));
  return blob;
}

/** DELETE /artifacts/{id}: a soft delete (204); the document leaves every list. */
export const deleteArtifact = (id: string) => apiRequest<void>(path(id), { method: 'DELETE' });
