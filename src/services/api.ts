// Centralized Typed API Client for BHIV Builder Agent Sandbox
import {
  HealthData,
  User,
  AuthTokenResponse,
  Project,
  ProjectCreatePayload,
  ProjectUpdatePayload,
  ProjectFile,
  FileCreatePayload,
  FileUpdatePayload,
  PromptItem,
  GenerationJobItem,
  ExecutionJobItem,
  TestResultRecord,
  ActivityHistoryRecord,
} from '../types';

const DEFAULT_API_BASE_URL = 'http://localhost:8000/api/v1';
const TOKEN_KEY = 'bhiv_auth_token';

// In-memory fallback for test and non-browser runtimes
let memoryToken: string | null = null;
let memoryApiUrl: string | null = null;

// Callbacks for auth state sync
type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  unauthorizedHandler = handler;
}

export function getApiBaseUrl(): string {
  if (memoryApiUrl) return memoryApiUrl;
  if (typeof window !== 'undefined') {
    const saved = window.localStorage?.getItem('BHIV_API_URL')?.trim();
    if (saved) return saved.replace(/\/+$/, '');
  }
  const envUrl = import.meta.env?.VITE_API_BASE_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined') {
    const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
    const host = window.location.hostname || 'localhost';
    return `${protocol}//${host}:8000/api/v1`;
  }
  return DEFAULT_API_BASE_URL;
}

export function setApiBaseUrl(url: string): void {
  const normalized = url.trim().replace(/\/+$/, '');
  if (!normalized) {
    memoryApiUrl = null;
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem('BHIV_API_URL');
    }
    return;
  }
  memoryApiUrl = normalized;
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem('BHIV_API_URL', normalized);
  }
}

export function getAuthToken(): string | null {
  if (memoryToken) return memoryToken;
  if (typeof window !== 'undefined' && window.sessionStorage) {
    return (
      window.sessionStorage.getItem(TOKEN_KEY) || window.localStorage?.getItem(TOKEN_KEY) || null
    );
  }
  return null;
}

export function setAuthToken(token: string): void {
  memoryToken = token;
  if (typeof window !== 'undefined') {
    window.sessionStorage?.setItem(TOKEN_KEY, token);
    window.localStorage?.setItem(TOKEN_KEY, token);
  }
}

export function clearAuthToken(): void {
  memoryToken = null;
  if (typeof window !== 'undefined') {
    window.sessionStorage?.removeItem(TOKEN_KEY);
    window.localStorage?.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  data: any;

  constructor(status: number, message: string, data?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

function formatValidationDetail(detail: unknown): string | null {
  if (typeof detail === 'string' && detail.trim()) {
    return detail.trim();
  }
  if (Array.isArray(detail) && detail.length > 0) {
    const parts = detail.map((entry: any) => {
      if (typeof entry === 'string') return entry;
      const loc = Array.isArray(entry?.loc)
        ? entry.loc.filter((part: unknown) => part !== 'body').join('.')
        : '';
      const msg = entry?.msg || JSON.stringify(entry);
      return loc ? `${loc}: ${msg}` : msg;
    });
    return parts.join(', ');
  }
  return null;
}

export function formatHttpErrorMessage(
  status: number,
  statusText: string,
  responseData: any,
): string {
  const detailMsg = formatValidationDetail(responseData?.detail);
  if (detailMsg) {
    return detailMsg;
  }

  switch (status) {
    case 400:
      return 'Bad request: invalid input or job state.';
    case 403:
      return 'Access forbidden: you do not own this project or resource.';
    case 409:
      return 'Conflict: an active job is already running or target path conflicts with a folder.';
    case 422:
      return 'Validation error: submitted data failed backend schema checks.';
    case 429:
      return 'Rate limit exceeded: please wait before submitting another prompt.';
    default:
      return `HTTP Error ${status}: ${statusText || 'Request failed'}`;
  }
}

interface RequestOptions extends RequestInit {
  skipAuth?: boolean;
  /**
   * The deadline for the whole request, the response body included (15 s by default). File
   * uploads and downloads pass a longer one.
   */
  timeoutMs?: number;
  /**
   * The route signs in to another service on the user's behalf (the Niyantran link). Such a
   * route reports that service's credential failures as 401 with a machine-readable `code`;
   * Builder's own session failures carry none. Only the latter end the Builder session.
   */
  externalAuth?: boolean;
}

const isFormData = (body: unknown): body is FormData =>
  typeof FormData !== 'undefined' && body instanceof FormData;

export async function apiRequest<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  return requestBody<T>(endpoint, options, 'json');
}

export async function apiBlobRequest(
  endpoint: string,
  options: RequestOptions = {},
): Promise<Blob> {
  return requestBody<Blob>(endpoint, options, 'blob');
}

async function requestBody<T>(
  endpoint: string,
  options: RequestOptions,
  bodyType: 'json' | 'blob',
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${endpoint}`;

  const headers = new Headers(options.headers || {});
  // Builder answers in JSON, errors included. A file download asks for its own type (*/*), so a
  // caller's Accept is kept; every other request asks for JSON as before.
  if (!headers.has('Accept')) headers.set('Accept', 'application/json');

  const token = options.skipAuth ? null : getAuthToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (isFormData(options.body)) {
    // A multipart upload: fetch writes the Content-Type together with the part boundary. Any value
    // set here would lose the boundary and the server could not read the parts.
    headers.delete('Content-Type');
  } else if (options.body && typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15000);
  const cancel = () => controller.abort();
  if (options.signal?.aborted) controller.abort();
  options.signal?.addEventListener('abort', cancel, { once: true });
  try {
    const response = await fetch(url, { ...options, headers, signal: controller.signal });
    let failureData: unknown = null;
    let failureRead = false;
    if (response.status === 401 && options.externalAuth) {
      failureRead = true;
      try {
        failureData = await response.json();
      } catch {
        // No readable body: treated as Builder's own session failure below.
      }
    }
    const externalFailure =
      failureRead && typeof (failureData as { code?: unknown } | null)?.code === 'string';
    // An old request must not sign out a user who has since signed in again.
    if (
      response.status === 401 &&
      !options.skipAuth &&
      !externalFailure &&
      token === getAuthToken() &&
      baseUrl === getApiBaseUrl()
    ) {
      clearAuthToken();
      unauthorizedHandler?.();
    }

    if (response.status === 204) return undefined as T;

    if (!response.ok) {
      let data: unknown = failureData;
      try {
        if (!failureRead) data = await response.json();
      } catch {
        // Keep the known HTTP failure, even when a proxy returns HTML or the
        // error body stalls. A 5xx remains uncertain to idempotent callers.
      }
      throw new ApiError(
        response.status,
        formatHttpErrorMessage(response.status, response.statusText, data),
        data,
      );
    }

    try {
      return (bodyType === 'blob' ? await response.blob() : await response.json()) as T;
    } catch (error) {
      if (controller.signal.aborted) throw error;
      throw new ApiError(
        0,
        'The server response was incomplete or invalid. The outcome may still be pending; reload before retrying.',
      );
    }
  } catch (err: unknown) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(
      0,
      controller.signal.aborted
        ? options.signal?.aborted
          ? 'Request cancelled. Its outcome may still be pending; reload to check it.'
          : 'Request timed out. Its outcome may still be pending; reload or retry the same instruction to check it.'
        : 'Network failure. Its outcome may still be pending; reload or retry the same instruction to check it.',
    );
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', cancel);
  }
}

// -------------------------------------------------------------
// API Service Namespaces
// -------------------------------------------------------------

export const authApi = {
  register: (payload: { email: string; password: string; full_name?: string }) =>
    apiRequest<AuthTokenResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuth: true,
    }),

  login: (payload: { email: string; password: string }) =>
    apiRequest<AuthTokenResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuth: true,
    }),

  getMe: () => apiRequest<User>('/auth/me'),
};

export const projectsApi = {
  list: () => apiRequest<Project[]>('/projects'),

  create: (payload: ProjectCreatePayload) =>
    apiRequest<Project>('/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  get: (projectId: string) => apiRequest<Project>(`/projects/${projectId}`),

  update: (projectId: string, payload: ProjectUpdatePayload) =>
    apiRequest<Project>(`/projects/${projectId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  delete: (projectId: string) =>
    apiRequest<void>(`/projects/${projectId}`, {
      method: 'DELETE',
    }),
};

export const filesApi = {
  list: (projectId: string) => apiRequest<ProjectFile[]>(`/projects/${projectId}/files`),

  create: (projectId: string, payload: FileCreatePayload) =>
    apiRequest<ProjectFile>(`/projects/${projectId}/files`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  get: (projectId: string, fileId: string) =>
    apiRequest<ProjectFile>(`/projects/${projectId}/files/${fileId}`),

  update: (projectId: string, fileId: string, payload: FileUpdatePayload) =>
    apiRequest<ProjectFile>(`/projects/${projectId}/files/${fileId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  delete: (projectId: string, fileId: string) =>
    apiRequest<void>(`/projects/${projectId}/files/${fileId}`, {
      method: 'DELETE',
    }),
};

const pendingSubmissions = new Map<string, { fingerprint: string; key: string }>();

async function submitPrompt(projectId: string, text: string): Promise<PromptItem> {
  const storageKey = `bhiv_submission_${projectId}`;
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${getApiBaseUrl()}\n${text.trim()}`),
  );
  const fingerprint = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  let ticket = pendingSubmissions.get(storageKey);
  try {
    ticket = JSON.parse(globalThis.sessionStorage?.getItem(storageKey) || 'null') || ticket;
  } catch {
    /* Storage can be unavailable. */
  }
  if (!ticket || ticket.fingerprint !== fingerprint)
    ticket = { fingerprint, key: crypto.randomUUID() };
  pendingSubmissions.set(storageKey, ticket);
  try {
    globalThis.sessionStorage?.setItem(storageKey, JSON.stringify(ticket));
  } catch {
    /* Memory fallback. */
  }
  const clear = () => {
    // A later submission for this project may already have a different ticket.
    if (pendingSubmissions.get(storageKey)?.key !== ticket.key) return;
    pendingSubmissions.delete(storageKey);
    try {
      globalThis.sessionStorage?.removeItem(storageKey);
    } catch {
      /* Memory fallback. */
    }
  };
  try {
    const response = await apiRequest<PromptItem>(`/projects/${projectId}/prompts`, {
      method: 'POST',
      headers: { 'Idempotency-Key': ticket.key },
      body: JSON.stringify({ text }),
      timeoutMs: 300000,
    });
    if (!['running', 'queued'].includes(response.status)) clear();
    return response;
  } catch (error) {
    if (error instanceof ApiError && [400, 401, 403, 404, 422].includes(error.status)) clear();
    throw error;
  }
}

export const promptsApi = {
  submit: submitPrompt,

  list: (projectId: string) => apiRequest<PromptItem[]>(`/projects/${projectId}/prompts`),
};

export const jobsApi = {
  getEvidence: (jobId: string) =>
    apiRequest<Record<string, unknown>>(`/generation-jobs/${jobId}/evidence`),
  getGenerationJob: (jobId: string) => apiRequest<GenerationJobItem>(`/generation-jobs/${jobId}`),
  approveGenerationJob: (jobId: string) =>
    apiRequest<GenerationJobItem>(`/generation-jobs/${jobId}/approve`, {
      method: 'POST',
    }),
  rejectGenerationJob: (jobId: string) =>
    apiRequest<GenerationJobItem>(`/generation-jobs/${jobId}/reject`, {
      method: 'POST',
    }),
  getExecutionJob: (jobId: string) => apiRequest<ExecutionJobItem>(`/execution-jobs/${jobId}`),
};

export const testingApi = {
  getResults: (projectId: string) =>
    apiRequest<TestResultRecord[]>(`/projects/${projectId}/test-results`),
};

export const historyApi = {
  list: (projectId: string) =>
    apiRequest<ActivityHistoryRecord[]>(`/projects/${projectId}/history`),
};

export async function fetchHealth(): Promise<HealthData> {
  return apiRequest<HealthData>('/health', { skipAuth: true });
}

export async function fetchReadiness(): Promise<{
  status: string;
  database: boolean;
  code: string;
}> {
  return apiRequest('/ready', { skipAuth: true });
}
