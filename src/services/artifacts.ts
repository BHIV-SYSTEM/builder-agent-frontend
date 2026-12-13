import { ApiError, apiBlobRequest, apiRequest, getApiBaseUrl } from './api';
import { requestTickets, sha256Hex } from './requestTickets';
import { safeDownloadName, saveBlob } from './saveFile';
import type { ArtifactPage, ArtifactQuery, ArtifactScope, ArtifactView } from '../types/artifacts';
import type { ArtifactRead, DocumentManifest, ReadQuery } from '../types/documents';

/**
 * Stored documents (WS7; Stage 2 part 1 contract 5.2 and 7): upload, list, download and delete
 * (step 1a), and the stored manifest and paged text reads (step 1b). The document container writes
 * manifests and text in document jobs (services/documents.ts); reads never start a job and nothing
 * here reaches a model. The server checks every rule again (the type from the file's bytes, the
 * size, access); the browser checks only what it can know before sending (uploadCheck).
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

const uploadTickets = requestTickets('bhiv_artifact_upload:');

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
  const key = uploadTickets.take(identity);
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
    uploadTickets.drop(identity, key);
    return artifact;
  } catch (error) {
    if (uploadAnswerDefinite(error)) uploadTickets.drop(identity, key);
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

/**
 * GET /artifacts/{id}/content as text: a converted Markdown or OCR text the browser shows as plain
 * text (Import document's preview). Never rendered as HTML.
 */
export async function artifactText(id: string): Promise<string> {
  const blob = await apiBlobRequest(`${path(id)}/content`, {
    headers: { Accept: '*/*' },
    timeoutMs: DOWNLOAD_TIMEOUT_MS,
  });
  return blob.text();
}

// ------------------------------------------------------------------ step 1b: manifest and paged reads

/**
 * GET /artifacts/{id}/manifest: the manifest a document job stored (never a new job). Before a
 * read, the server answers 409 manifest_not_ready, "Read the document first."
 */
export async function getManifest(id: string): Promise<DocumentManifest> {
  const value: unknown = await apiRequest<unknown>(`${path(id)}/manifest`);
  return record(value) ? (value as DocumentManifest) : {};
}

/** A read answer as the server sent it, with safe defaults for anything missing. */
function readOf(raw: unknown): ArtifactRead {
  const value = record(raw) ?? {};
  const anchors = Array.isArray(value.anchors) ? value.anchors.filter((item): item is string => typeof item === 'string') : [];
  const estimate = value.token_estimate;
  return {
    anchor: typeof value.anchor === 'string' ? value.anchor : null,
    anchors,
    text: typeof value.text === 'string' ? value.text : '',
    next_cursor: typeof value.next_cursor === 'string' && value.next_cursor ? value.next_cursor : null,
    token_estimate: typeof estimate === 'number' && Number.isFinite(estimate) && estimate >= 0 ? estimate : 0,
  };
}

/**
 * GET /artifacts/{id}/read?anchor=&cursor=&max_tokens=: one part of the stored text (the server's
 * default is 2,000 tokens and its cap 8,000). Follow `next_cursor` with the SAME anchor until it is
 * null; another anchor with a cursor is 422 "This cursor is not valid." Before the text is stored
 * the server answers 409 not_extracted, "Read the document first.", and an anchor the document does
 * not have is 404 anchor_not_found. Reads never create a document job.
 */
export async function readArtifact(id: string, query: ReadQuery = {}): Promise<ArtifactRead> {
  const params = new URLSearchParams();
  if (query.anchor) params.set('anchor', query.anchor);
  if (query.cursor) params.set('cursor', query.cursor);
  if (query.maxTokens) params.set('max_tokens', String(query.maxTokens));
  const search = params.toString();
  return readOf(await apiRequest<unknown>(`${path(id)}/read${search ? `?${search}` : ''}`));
}
