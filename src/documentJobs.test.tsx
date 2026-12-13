// WS7 step 1b, frontend (Stage 2 part 1 contract 5.4, 7, 9 D1 and 13; integrator decisions C1-C4):
// the documents service (request shapes, the Idempotency-Key and the F3 keep/end rule), the manifest
// and paged reads, the exact job status texts, the honest output labels, hidden generation sources,
// the type filter, the job poller, the document command target, and static renders of Brief as PDF,
// the Documents panel, its rows and reader, and the Editor's document actions. Stubbed fetch only:
// no container, no model, no browser (the browser checks are tests/documents_workflow.mjs).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError, clearAuthToken, setApiBaseUrl } from './services/api';
import { artifactText, getManifest, readArtifact } from './services/artifacts';
import {
  cancelJob,
  createJob,
  generateDocument,
  getJob,
  MARKDOWN_SOURCE_MAX_BYTES,
  normalizeJob,
  normalizeRuntime,
  runtimeStatus,
  SOURCE_TOO_LARGE,
} from './services/documents';
import {
  CACHED_NOTE,
  DOUBLE_LABEL,
  DOUBLE_RUNTIME_NOTE,
  JOB_POLL_MS,
  jobOutputLabel,
  jobStatusText,
  OCR_LABEL,
  outputLabel,
  RUNTIME_CHECKING,
  runtimeBlock,
  warningTexts,
  watchJob,
} from './components/docs/jobs';
import {
  COMMAND_FILTERS,
  currentDocumentTarget,
  DOCUMENT_FILTERS,
  DOCUMENT_PROMPT_NOTE,
  documentCommandRefusal,
  handleDocumentInput,
  registerDocumentTarget,
  runDocumentCommand,
} from './components/docs/documentCommands';
import { isGenerationSource, kindLabel, matchesFilter, pagesText } from './components/docs/format';
import { ExportFormats } from './components/docs/ExportFormats';
import { DocumentsPanel, FILTER_EMPTY, TOOLS_REASON_ID, toolsBlock } from './components/docs/DocumentsPanel';
import {
  ACTION_LABELS,
  DocumentRow,
  jobRequestFor,
  NOT_TASK_EDITOR,
  OCR_NOTHING_STORED,
  readNeedsJob,
  rowActions,
} from './components/docs/DocumentRow';
import { DocumentReader, IMAGE_NOTE, manifestFacts, manifestParts } from './components/docs/DocumentReader';
import {
  EditorDocActions,
  EXPORT_SCOPE_NOTE,
  exportFileName,
  IMPORT_DIRTY_REASON,
  importPath,
  ImportDocumentDialog,
  NO_MARKDOWN_REASON,
  NO_PROJECT_REASON,
} from './components/docs/EditorDocActions';
import { EditorState } from '@codemirror/state';
import { externalSync, isUserEdit } from './components/editor/CodeMirrorEditor';
import type { ArtifactView } from './types/artifacts';
import type { DocumentJobView, DocumentRuntime } from './types/documents';
import type { ProjectFile } from './types';

const BASE = 'http://documents.test/api/v1';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const NOT_CONFIGURED = 'The document container is not configured on this server.';
const UNAVAILABLE = 'The document container is not available (Docker is not running or not reachable).';
const KEY_PATTERN = /^[A-Za-z0-9_.:-]{8,100}$/;

const runtime = (overrides: Partial<DocumentRuntime['container']> = {}): DocumentRuntime => ({
  enabled: true,
  container: { configured: true, image: 'sha256:' + 'a'.repeat(64), reachable: true, origin: 'container', reason: null, ...overrides },
});
const DOUBLE = runtime({ image: null, origin: 'offline_test_double' });
const DOWN = runtime({ reachable: false, reason: { code: 'document_runtime_unavailable', text: UNAVAILABLE } });
const UNCONFIGURED = runtime({ configured: false, image: null, reachable: false, reason: { code: 'document_container_not_configured', text: NOT_CONFIGURED } });

const view = (overrides: Partial<ArtifactView> = {}): ArtifactView => ({
  id: 'art-0001',
  sha256: 'a'.repeat(64),
  bytes: 12700,
  media_type: 'application/pdf',
  original_name: 'site-survey.pdf',
  kind: 'upload',
  status: 'ready',
  project_id: null,
  task_id: 'task-1',
  run_id: null,
  parent_artifact_id: null,
  tool: null,
  tool_version: null,
  created_by: 'owner-1',
  created_at: '2026-12-13T09:00:00Z',
  expires_at: null,
  pages: null,
  manifest_ready: false,
  extracted: false,
  ...overrides,
});
const job = (overrides: Partial<DocumentJobView> = {}): DocumentJobView => ({
  id: 'job-1',
  operation: 'convert',
  status: 'succeeded',
  input_artifact_id: 'art-0001',
  output_artifact_ids: ['out-1'],
  outputs: [{ id: 'out-1', kind: 'derived', media_type: 'text/markdown; charset=utf-8', original_name: 'site-survey.md', bytes: 120 }],
  evidence: { origin: 'actual_container_execution', cached: false, warnings: [] },
  error_code: null,
  error_text: null,
  created_at: '2026-12-13T09:00:00Z',
  started_at: '2026-12-13T09:00:01Z',
  finished_at: '2026-12-13T09:00:03Z',
  ...overrides,
});
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const headersOf = (call: unknown[]) => new Headers((call[1] as RequestInit).headers);
const keyOf = (call: unknown[]) => headersOf(call).get('Idempotency-Key');
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));
const decode = (html: string) =>
  html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
const button = (html: string, label: string) =>
  html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? '';

beforeEach(() => {
  setApiBaseUrl(BASE);
  clearAuthToken();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setApiBaseUrl('');
});

// ---------------------------------------------------------------- the service (contract 5.4, F3)

describe('documents service (contract 5.4 and 7)', () => {
  it('reads the runtime, and never takes a missing field for an available container', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => json({ enabled: true, container: { configured: true, image: null, reachable: true, origin: 'offline_test_double', reason: null } }));
    vi.stubGlobal('fetch', fetcher);
    expect(await runtimeStatus()).toEqual(DOUBLE);
    expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/documents/runtime`);
    expect(normalizeRuntime({})).toEqual({
      enabled: false,
      container: { configured: false, image: null, reachable: false, origin: 'container', reason: null },
    });
    expect(normalizeRuntime({ container: { reachable: false, reason: { code: 'document_runtime_unavailable', text: UNAVAILABLE } } }).container.reason).toEqual({
      code: 'document_runtime_unavailable',
      text: UNAVAILABLE,
    });
  });

  it('starts a job with POST /documents/jobs, the request body and an Idempotency-Key', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => json({ job_id: 'job-1', status: 'queued', replayed: false }, 202));
    vi.stubGlobal('fetch', fetcher);
    const accepted = await createJob({ artifact_id: 'art-0001', operation: 'convert', params: { target: 'markdown' } });
    expect(accepted).toEqual({ job_id: 'job-1', status: 'queued', replayed: false });
    const [call] = fetcher.mock.calls;
    expect(call[0]).toBe(`${BASE}/documents/jobs`);
    expect((call[1] as RequestInit).method).toBe('POST');
    expect(bodyOf(call)).toEqual({ artifact_id: 'art-0001', operation: 'convert', params: { target: 'markdown' } });
    expect(keyOf(call)).toMatch(KEY_PATTERN);
    expect(headersOf(call).get('Content-Type')).toBe('application/json');
    // A job without params sends an empty object (the server's schema).
    await createJob({ artifact_id: 'art-0002', operation: 'extract' });
    expect(bodyOf(fetcher.mock.calls[1])).toEqual({ artifact_id: 'art-0002', operation: 'extract', params: {} });
  });

  it('keeps the request key after a lost answer and starts a new one after a definite answer', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockImplementationOnce(async () => json({ job_id: 'job-1', status: 'succeeded', replayed: true }, 202))
      .mockImplementationOnce(async () => json({ job_id: 'job-2', status: 'queued', replayed: false }, 202));
    vi.stubGlobal('fetch', fetcher);
    const request = { artifact_id: 'art-lost', operation: 'ocr' as const, params: {} };
    await expect(createJob(request)).rejects.toMatchObject({ status: 0 });
    expect((await createJob(request)).replayed).toBe(true);
    await createJob(request);
    const keys = fetcher.mock.calls.map(keyOf);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  it.each([
    { status: 403, body: { detail: NOT_TASK_EDITOR, code: 'not_task_editor' }, kept: false },
    { status: 409, body: { detail: 'Restore the archived task first.', code: 'task_archived' }, kept: false },
    { status: 409, body: { detail: 'This Idempotency-Key was already used for a different document request.', code: 'request_key_conflict' }, kept: false },
    { status: 413, body: { detail: 'The Markdown source is over the 200 KB limit.', code: 'source_too_large' }, kept: false },
    { status: 422, body: { detail: 'This operation is not supported for this file type.', code: 'operation_not_supported' }, kept: false },
    { status: 428, body: { detail: 'Send an Idempotency-Key header with this document request.', code: 'idempotency_key_required' }, kept: false },
    { status: 429, body: { detail: 'You have 10 document jobs waiting. Wait for one to finish.', code: 'document_jobs_busy' }, kept: false },
    { status: 503, body: { detail: 'Document tools are switched off on this server.', code: 'feature_disabled', feature: 'documents' }, kept: false },
    // F3: a storage failure can follow a commit, so the key is kept and the retry is answered from the record.
    { status: 503, body: { detail: 'Storage is temporarily unavailable. Retry with the same request key.', code: 'storage_unavailable' }, kept: true },
  ])('a $status $body.code answer keeps the key: $kept (generate, F3)', async ({ status, body, kept }) => {
    const fetcher = vi
      .fn()
      .mockImplementationOnce(async () => json(body, status))
      .mockImplementationOnce(async () => json({ job_id: 'job-9', status: 'queued', replayed: false }, 202));
    vi.stubGlobal('fetch', fetcher);
    const request = { format: 'pdf' as const, source: { task_brief: `task-${status}-${body.code}` } };
    const failure = await generateDocument(request).catch((error) => error);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure.message).toBe(body.detail);
    await generateDocument(request);
    const [first, second] = fetcher.mock.calls.map(keyOf);
    expect(second === first).toBe(kept);
  });

  it('generates Brief as PDF from the task brief with no task or project scope (C3), and Markdown inline', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => json({ job_id: 'job-3', status: 'queued', replayed: false }, 202));
    vi.stubGlobal('fetch', fetcher);
    await generateDocument({ format: 'pdf', source: { task_brief: 'task-1' } });
    const [brief] = fetcher.mock.calls;
    expect(brief[0]).toBe(`${BASE}/documents/generate`);
    expect(bodyOf(brief)).toEqual({ format: 'pdf', source: { task_brief: 'task-1' } });
    expect(keyOf(brief)).toMatch(KEY_PATTERN);
    await generateDocument({ format: 'docx', source: { markdown: '# Notes\n\nHello' } });
    expect(bodyOf(fetcher.mock.calls[1])).toEqual({ format: 'docx', source: { markdown: '# Notes\n\nHello' } });
    // The same Markdown is one request identity; other text is another (both answered 202 here, so new keys).
    expect(keyOf(fetcher.mock.calls[1])).not.toBe(keyOf(brief));
    expect(MARKDOWN_SOURCE_MAX_BYTES).toBe(204800);
    expect(SOURCE_TOO_LARGE).toBe('The Markdown source is over the 200 KB limit.');
  });

  it('reads a job, cancels it without a body or key, and reads views tolerantly', async () => {
    const fetcher = vi
      .fn()
      .mockImplementationOnce(async () => json(job({ id: 'job/1', status: 'running', evidence: null, outputs: [], output_artifact_ids: [] })))
      .mockImplementationOnce(async () => json(job({ status: 'cancelled', outputs: [], output_artifact_ids: [] })));
    vi.stubGlobal('fetch', fetcher);
    expect((await getJob('job/1')).status).toBe('running');
    expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/documents/jobs/job%2F1`);
    expect((await cancelJob('job/1')).status).toBe('cancelled');
    const [, cancel] = fetcher.mock.calls;
    expect(cancel[0]).toBe(`${BASE}/documents/jobs/job%2F1/cancel`);
    expect((cancel[1] as RequestInit).method).toBe('POST');
    expect((cancel[1] as RequestInit).body).toBeUndefined();
    expect(keyOf(cancel)).toBeNull();
    expect(normalizeJob({ id: 'j', status: 'queued', evidence: null, outputs: [{ name: 'no id' }, { id: 'o1' }] })).toMatchObject({
      status: 'queued',
      evidence: null,
      outputs: [{ id: 'o1', kind: '', media_type: '', original_name: 'document', bytes: 0 }],
      error_text: null,
    });
  });

  it('reads the manifest and paged text, keeping the anchor with the cursor', async () => {
    const fetcher = vi
      .fn()
      .mockImplementationOnce(async () => json({ type: 'docx', sections: 3, outline: [['s1', 1, 'Scope']] }))
      .mockImplementationOnce(async () => json({ anchor: 's1', anchors: ['s1', 's1.1'], text: 'Scope text', next_cursor: 'c2', token_estimate: 3 }))
      .mockImplementationOnce(async () => json({ detail: 'Read the document first.', code: 'manifest_not_ready' }, 409))
      .mockImplementationOnce(async () => new Response('# Converted\n', { status: 200 }));
    vi.stubGlobal('fetch', fetcher);
    expect(await getManifest('art 1')).toEqual({ type: 'docx', sections: 3, outline: [['s1', 1, 'Scope']] });
    expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/artifacts/art%201/manifest`);
    expect(await readArtifact('art 1', { anchor: 's1', cursor: 'c1', maxTokens: 2000 })).toEqual({
      anchor: 's1',
      anchors: ['s1', 's1.1'],
      text: 'Scope text',
      next_cursor: 'c2',
      token_estimate: 3,
    });
    expect(fetcher.mock.calls[1][0]).toBe(`${BASE}/artifacts/art%201/read?anchor=s1&cursor=c1&max_tokens=2000`);
    await expect(getManifest('art-2')).rejects.toMatchObject({ status: 409, message: 'Read the document first.' });
    expect(await artifactText('out-1')).toBe('# Converted\n');
    expect(fetcher.mock.calls[3][0]).toBe(`${BASE}/artifacts/out-1/content`);
    expect(headersOf(fetcher.mock.calls[3]).get('Accept')).toBe('*/*');
  });
});

// ---------------------------------------------------------------- wording (contract 7, C1, C2)

describe('job status texts (contract 7 and C1)', () => {
  const double = { origin: 'offline_test_double', cached: false, warnings: [] };
  const container = { origin: 'actual_container_execution', cached: false, warnings: [] };

  it('names every status exactly, for both origins', () => {
    expect(jobStatusText(job({ status: 'queued', evidence: null }), 'container')).toBe('Queued');
    expect(jobStatusText(job({ status: 'queued', evidence: null }), 'offline_test_double')).toBe('Queued');
    expect(jobStatusText(job({ status: 'running', evidence: null }), 'container')).toBe('Running in the document container');
    // C1: while the runtime is the offline double, a running job is not in a container.
    expect(jobStatusText(job({ status: 'running', evidence: null }), 'offline_test_double')).toBe('Running in the offline test double');
    expect(jobStatusText(job({ status: 'succeeded', evidence: container }), 'container')).toBe('Done');
    expect(jobStatusText(job({ status: 'succeeded', evidence: double }), 'offline_test_double')).toBe('Done (offline test double)');
    // The evidence decides "Done": a double's result is never plain "Done", whatever the runtime says now.
    expect(jobStatusText(job({ status: 'succeeded', evidence: double }), 'container')).toBe('Done (offline test double)');
    expect(jobStatusText(job({ status: 'failed', error_code: 'document_runtime_unavailable', error_text: UNAVAILABLE }), 'container')).toBe(
      `Failed: ${UNAVAILABLE}`,
    );
    expect(jobStatusText(job({ status: 'failed', error_text: null }))).toBe('Failed: the server gave no reason.');
    expect(jobStatusText(job({ status: 'timed_out' }))).toBe('Timed out');
    expect(jobStatusText(job({ status: 'cancelled' }))).toBe('Cancelled');
    expect(jobStatusText(job({ status: 'paused_somewhere' }))).toBe('Paused somewhere');
  });

  it('shows a cached result with the same text as its original run', () => {
    expect(jobStatusText(job({ status: 'succeeded', evidence: { ...double, cached: true } }), 'offline_test_double')).toBe('Done (offline test double)');
    expect(jobStatusText(job({ status: 'succeeded', evidence: { ...container, cached: true } }), 'container')).toBe('Done');
    expect(CACHED_NOTE).toBe('Reused the stored result of an earlier identical job.');
  });

  it('labels outputs honestly (C2): OCR text from the container, anything the double made', () => {
    expect(OCR_LABEL).toBe('OCR text from RapidOCR (PP-OCR models). Accuracy is not checked for this document.');
    expect(DOUBLE_LABEL).toBe('Made by the offline test double: fixed test text, not a reading, conversion or OCR of your document.');
    const container = 'bhiv-docs/1.0.0+r.1ee42a88.m.f2353565.c.92dbeff7';
    expect(outputLabel({ kind: 'ocr_text', tool_version: container })).toBe(OCR_LABEL);
    expect(outputLabel({ kind: 'ocr_text', tool_version: 'bhiv-docs-offline-double/1' })).toBe(DOUBLE_LABEL);
    expect(outputLabel({ kind: 'derived', tool_version: 'bhiv-docs-offline-double/1' })).toBe(DOUBLE_LABEL);
    expect(outputLabel({ kind: 'derived', tool_version: container })).toBeNull();
    expect(outputLabel({ kind: 'upload', tool_version: null })).toBeNull();
    const ocr = [{ id: 'o', kind: 'ocr_text', media_type: 'text/plain; charset=utf-8', original_name: 'scan-ocr.txt', bytes: 9 }];
    expect(jobOutputLabel(job({ operation: 'ocr', outputs: ocr, evidence: { origin: 'actual_container_execution' } }))).toBe(OCR_LABEL);
    expect(jobOutputLabel(job({ operation: 'ocr', outputs: ocr, evidence: { origin: 'offline_test_double' } }))).toBe(DOUBLE_LABEL);
    expect(jobOutputLabel(job({ status: 'running', evidence: { origin: 'offline_test_double' } }))).toBeNull();
    expect(warningTexts(job({ evidence: { warnings: [{ code: 'ocr_not_needed', text: 'Every page already has a text layer; nothing was OCRed.' }, { code: 'x' } as never] } }))).toEqual([
      'Every page already has a text layer; nothing was OCRed.',
    ]);
  });

  it('gives the runtime reason verbatim, or says the check is running', () => {
    expect(runtimeBlock({ status: 'ready', runtime: DOUBLE })).toBeNull();
    expect(runtimeBlock({ status: 'ready', runtime: runtime() })).toBeNull();
    expect(runtimeBlock({ status: 'ready', runtime: DOWN })).toBe(UNAVAILABLE);
    expect(runtimeBlock({ status: 'ready', runtime: UNCONFIGURED })).toBe(NOT_CONFIGURED);
    expect(runtimeBlock({ status: 'loading' })).toBe(RUNTIME_CHECKING);
    expect(runtimeBlock({ status: 'error', message: 'Document tools are switched off on this server.', code: 'feature_disabled' })).toBe(
      'Document tools are switched off on this server.',
    );
    expect(runtimeBlock({ status: 'error', message: 'Network failure.', code: null })).toBe('The document container could not be checked: Network failure.');
  });
});

describe('the Documents list (C4, the filter, kinds and pages)', () => {
  const pdf = view();
  const docx = view({ id: 'd1', media_type: DOCX, original_name: 'spec.docx' });
  const png = view({ id: 'i1', media_type: 'image/png', original_name: 'scan.png' });
  const html = view({ id: 'h1', media_type: 'text/html; charset=utf-8', original_name: 'spec.html', kind: 'derived', parent_artifact_id: 'd1' });
  const md = view({ id: 'm1', media_type: 'text/markdown; charset=utf-8', original_name: 'spec.md', kind: 'derived', parent_artifact_id: 'd1' });
  const ocr = view({ id: 'o1', media_type: 'text/plain; charset=utf-8', original_name: 'scan-ocr.txt', kind: 'ocr_text', parent_artifact_id: 'i1' });

  it('hides generation sources (C4) and names kinds and pages', () => {
    expect(isGenerationSource(view({ kind: 'derived', tool: 'inline_source' }))).toBe(true);
    expect(isGenerationSource(view({ kind: 'derived', tool: 'task_brief' }))).toBe(true);
    expect(isGenerationSource(view({ kind: 'derived', tool: 'bhiv-docs' }))).toBe(false);
    expect(['upload', 'derived', 'ocr_text', 'generated', 'export', 'page_image', 'later_kind'].map(kindLabel)).toEqual([
      'Upload', 'Converted', 'OCR text', 'Generated', 'Export', 'Page image', 'Later kind',
    ]);
    expect([2, 0, null, undefined].map(pagesText)).toEqual(['2', '0', '—', '—']);
  });

  it('filters by type, or by the type of the listed document an output was made from', () => {
    expect(DOCUMENT_FILTERS.map(([, label]) => label)).toEqual(['All', 'PDF', 'DOCX', 'Images', 'Images and PDFs', 'HTML']);
    expect(COMMAND_FILTERS).toEqual({ docx: 'docx', pdf: 'pdf', ocr: 'images_pdfs', html: 'html' });
    const shown = (filter: Parameters<typeof matchesFilter>[1]) =>
      [pdf, docx, png, html, md, ocr]
        .filter((item) => matchesFilter(item, filter, [pdf, docx, png].find((parent) => parent.id === item.parent_artifact_id) ?? null))
        .map((item) => item.original_name);
    expect(shown('all')).toEqual(['site-survey.pdf', 'spec.docx', 'scan.png', 'spec.html', 'spec.md', 'scan-ocr.txt']);
    expect(shown('pdf')).toEqual(['site-survey.pdf']);
    expect(shown('docx')).toEqual(['spec.docx', 'spec.html', 'spec.md']);
    expect(shown('images')).toEqual(['scan.png', 'scan-ocr.txt']);
    expect(shown('images_pdfs')).toEqual(['site-survey.pdf', 'scan.png', 'scan-ocr.txt']);
    expect(shown('html')).toEqual(['spec.html']);
  });

  it('offers the document tools by type and starts the right job', () => {
    expect(rowActions(pdf)).toEqual(['read', 'convert', 'ocr']);
    expect(rowActions(docx)).toEqual(['read', 'convert']);
    expect(rowActions(png)).toEqual(['read', 'ocr']);
    expect(rowActions(md)).toEqual([]);
    expect(rowActions(ocr)).toEqual([]);
    expect(rowActions({ ...ocr, extracted: true })).toEqual(['read']);
    expect(ACTION_LABELS).toEqual({ read: 'Read', convert: 'Convert to Markdown', ocr: 'OCR' });
    // Read starts a job only when nothing is stored yet (extract; manifest for an image).
    expect(readNeedsJob(pdf)).toBe(true);
    expect(readNeedsJob({ ...pdf, extracted: true })).toBe(false);
    expect(readNeedsJob({ ...png, manifest_ready: true })).toBe(false);
    expect(readNeedsJob({ ...png, extracted: true })).toBe(true);
    expect(readNeedsJob(ocr)).toBe(false);
    expect(jobRequestFor(pdf, 'read')).toEqual({ artifact_id: 'art-0001', operation: 'extract', params: {} });
    expect(jobRequestFor(png, 'read')).toEqual({ artifact_id: 'i1', operation: 'manifest', params: {} });
    expect(jobRequestFor(docx, 'convert')).toEqual({ artifact_id: 'd1', operation: 'convert', params: { target: 'markdown' } });
    expect(jobRequestFor(png, 'ocr')).toEqual({ artifact_id: 'i1', operation: 'ocr', params: {} });
  });

  it('says why document jobs cannot start, mentor first, then archived, then the container', () => {
    const ready = { status: 'ready' as const, runtime: DOUBLE };
    expect(toolsBlock(false, true, { status: 'ready', runtime: DOWN })).toEqual({ text: NOT_TASK_EDITOR, id: TOOLS_REASON_ID });
    expect(NOT_TASK_EDITOR).toBe("Only the task creator or its assigned builder can run document tools on this task's documents.");
    expect(toolsBlock(true, true, ready)).toEqual({ text: 'Restore the archived task first.', id: 'documents-archived' });
    expect(toolsBlock(true, false, { status: 'ready', runtime: DOWN })).toEqual({ text: UNAVAILABLE, id: TOOLS_REASON_ID });
    expect(toolsBlock(true, false, ready)).toBeNull();
  });
});

// ---------------------------------------------------------------- the poller

describe('job polling (every 1.5 s while queued or running)', () => {
  it('polls at once, then every 1.5 s, and stops on a final status', async () => {
    vi.useFakeTimers();
    const answers = [job({ status: 'queued', evidence: null }), job({ status: 'running', evidence: null }), job({ status: 'succeeded' })];
    const get = vi.fn(async () => answers.shift()!);
    const seen: string[] = [];
    watchJob('job-1', { onJob: (value) => seen.push(value.status), onError: vi.fn() }, { get });
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toEqual(['queued']);
    await vi.advanceTimersByTimeAsync(JOB_POLL_MS - 1);
    expect(get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(seen).toEqual(['queued', 'running']);
    await vi.advanceTimersByTimeAsync(JOB_POLL_MS);
    expect(seen).toEqual(['queued', 'running', 'succeeded']);
    await vi.advanceTimersByTimeAsync(JOB_POLL_MS * 5);
    expect(get).toHaveBeenCalledTimes(3);
    expect(JOB_POLL_MS).toBe(1500);
  });

  it('survives a transient poll error without claiming a result, and stops on a definite refusal', async () => {
    vi.useFakeTimers();
    const get = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, 'Network failure.'))
      .mockRejectedValueOnce(new ApiError(503, 'Storage is temporarily unavailable.', { code: 'storage_unavailable' }))
      .mockResolvedValueOnce(job({ status: 'running', evidence: null }))
      .mockRejectedValueOnce(new ApiError(404, 'Document job not found.', { code: 'not_found' }));
    const jobs: string[] = [];
    const errors: [string, boolean][] = [];
    watchJob('job-1', { onJob: (value) => jobs.push(value.status), onError: (error, final) => errors.push([(error as Error).message, final]) }, { get });
    await vi.advanceTimersByTimeAsync(JOB_POLL_MS * 6);
    expect(jobs).toEqual(['running']);
    expect(errors).toEqual([
      ['Network failure.', false],
      ['Storage is temporarily unavailable.', false],
      ['Document job not found.', true],
    ]);
    expect(get).toHaveBeenCalledTimes(4);
  });

  it('stops when told to (unmount)', async () => {
    vi.useFakeTimers();
    const get = vi.fn(async () => job({ status: 'queued', evidence: null }));
    const stop = watchJob('job-1', { onJob: vi.fn(), onError: vi.fn() }, { get });
    await vi.advanceTimersByTimeAsync(JOB_POLL_MS * 2);
    expect(get).toHaveBeenCalledTimes(3);
    stop();
    await vi.advanceTimersByTimeAsync(JOB_POLL_MS * 4);
    expect(get).toHaveBeenCalledTimes(3);
  });
});

// ---------------------------------------------------------------- the document commands (D1)

describe('the document command target (D1)', () => {
  it('hands a command to the mounted page, newest first, and refuses where none is mounted', () => {
    expect(currentDocumentTarget()).toBeNull();
    expect(runDocumentCommand('pdf')).toBeNull();
    const task = vi.fn();
    const editor = vi.fn();
    const offTask = registerDocumentTarget('task', task);
    expect(currentDocumentTarget()).toBe('task');
    const offEditor = registerDocumentTarget('editor', editor);
    expect(runDocumentCommand('ocr')).toBe('editor');
    expect(editor).toHaveBeenCalledWith('ocr');
    offEditor();
    expect(runDocumentCommand('docx')).toBe('task');
    expect(task).toHaveBeenCalledWith('docx');
    offTask();
    expect(currentDocumentTarget()).toBeNull();
  });

  it('acts on a typed command, shows the note after a prompt and refuses without a page', () => {
    const report = vi.fn();
    const handle = vi.fn();
    const off = registerDocumentTarget('task', handle);
    expect(handleDocumentInput('pdf', '', report)).toBe(true);
    expect(report).toHaveBeenLastCalledWith(null);
    // A prompt: the page still opens, the note is shown, the prompt stays in the box, nothing is sent.
    expect(handleDocumentInput('pdf', 'export the plan', report)).toBe(false);
    expect(report).toHaveBeenLastCalledWith({ kind: 'notice', text: 'Document prompts need the agent runtime (WS0). Use the buttons for now.' });
    expect(handle.mock.calls).toEqual([['pdf'], ['pdf']]);
    off();
    expect(handleDocumentInput('ocr', '', report)).toBe(false);
    expect(report).toHaveBeenLastCalledWith({ kind: 'error', text: '/ocr works on a task page (its Documents tab) or in the Code Editor. Nothing was sent.' });
    expect(documentCommandRefusal('html', 'make a page')).toBe(
      `/html works on a task page (its Documents tab) or in the Code Editor. Nothing was sent. ${DOCUMENT_PROMPT_NOTE}`,
    );
  });
});

// ---------------------------------------------------------------- static renders

describe('Brief as PDF (static render, AT-WS7-17)', () => {
  const pdfButton = (html: string) => html.match(/<button[^>]*id="export-brief-pdf"[^>]*>/)?.[0] ?? '';

  it('is enabled when the runtime is reachable (the container or the labelled double)', () => {
    for (const value of [runtime(), DOUBLE]) {
      const html = renderToStaticMarkup(<ExportFormats taskId="task-1" initialRuntime={value} />);
      expect(pdfButton(html)).not.toContain('disabled=""');
      expect(pdfButton(html)).not.toContain('aria-describedby');
      expect(html).not.toContain('id="brief-pdf-reason"');
      // The job line is a polite live region, empty until a job starts.
      expect(html).toContain('id="brief-pdf-status" role="status" aria-live="polite"');
    }
  });

  it.each([
    [UNAVAILABLE, DOWN],
    [NOT_CONFIGURED, UNCONFIGURED],
  ])('is disabled with the server reason, verbatim: %s', (reason, value) => {
    const html = renderToStaticMarkup(<ExportFormats taskId="task-1" initialRuntime={value} />);
    expect(pdfButton(html)).toMatch(/disabled=""[^>]*aria-describedby="brief-pdf-reason"/);
    expect(html).toContain(`<span id="brief-pdf-reason" class="text-sm text-surface-400">${reason}</span>`);
    // Brief as DOCX and Packet as HTML never need the container.
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*id="export-brief-docx"/);
  });

  it('tells a candidate it is for builder accounts', () => {
    const html = renderToStaticMarkup(<ExportFormats taskId="task-1" candidate />);
    expect(pdfButton(html)).toContain('disabled=""');
    expect(html).toContain('>Brief as PDF is available to builder accounts.</span>');
  });
});

describe('Documents panel (static render, step 1b)', () => {
  const items = [
    view({ pages: 4, extracted: true, manifest_ready: true }),
    view({ id: 'd1', media_type: DOCX, original_name: 'spec.docx' }),
    view({ id: 'i1', media_type: 'image/png', original_name: 'scan.png', pages: 1, manifest_ready: true }),
    view({
      id: 'o1', media_type: 'text/plain; charset=utf-8', original_name: 'scan-ocr.txt', kind: 'ocr_text', parent_artifact_id: 'i1',
      tool: 'bhiv-docs', tool_version: 'bhiv-docs/1.0.0+r.1ee42a88.m.f2353565.c.92dbeff7', extracted: true,
    }),
    view({
      id: 'm1', media_type: 'text/markdown; charset=utf-8', original_name: 'spec.md', kind: 'derived', parent_artifact_id: 'd1',
      tool: 'bhiv-docs-offline-double', tool_version: 'bhiv-docs-offline-double/1',
    }),
    view({ id: 'src', media_type: 'text/markdown', original_name: 'document.md', kind: 'derived', tool: 'inline_source' }),
    view({ id: 'brief', media_type: 'text/html', original_name: 'task-1a2b3c4d-brief.html', kind: 'derived', tool: 'task_brief' }),
  ];
  const panel = (props: Partial<Parameters<typeof DocumentsPanel>[0]> = {}) =>
    renderToStaticMarkup(<DocumentsPanel taskId="task-1" canEdit initialItems={items} initialRuntime={runtime()} {...props} />);

  it('lists pages and the tools of each type, hides generation sources and names what an output came from', () => {
    const html = panel();
    const rows = text(html);
    expect(rows).toContain('site-survey.pdf Type PDF Size 12 KB Pages 4 Status Stored');
    expect(rows).toContain('spec.docx Type DOCX Size 12 KB Pages — Status Stored');
    expect(rows).toContain('scan-ocr.txt Type Text Size 12 KB Pages — Status Stored Kind OCR text From scan.png');
    expect(rows).toContain('spec.md Type Markdown Size 12 KB Pages — Status Stored Kind Converted From spec.docx');
    // C4: the stored generation sources are not listed.
    expect(html).not.toContain('document.md');
    expect(html).not.toContain('task-1a2b3c4d-brief.html');
    // PDF: Read, Convert to Markdown, OCR; DOCX: Read, Convert to Markdown; image: Read, OCR; OCR text: Read.
    for (const label of ['Read site-survey.pdf', 'Convert to Markdown site-survey.pdf', 'OCR site-survey.pdf', 'Read spec.docx', 'Convert to Markdown spec.docx', 'Read scan.png', 'OCR scan.png', 'Read scan-ocr.txt']) {
      expect(button(html, label)).toMatch(/^<button/);
      expect(button(html, label)).not.toContain('disabled=""');
    }
    for (const label of ['OCR spec.docx', 'Convert to Markdown scan.png', 'Read spec.md', 'OCR scan-ocr.txt']) expect(button(html, label)).toBe('');
    // C2: the container's OCR text and the double's output carry their labels; nothing is green.
    expect(rows).toContain(`scan-ocr.txt Type Text Size 12 KB Pages — Status Stored Kind OCR text From scan.png ${OCR_LABEL}`);
    expect(rows).toContain(`From spec.docx ${DOUBLE_LABEL}`);
    expect(html.split(OCR_LABEL)).toHaveLength(2);
    expect(html).not.toMatch(/emerald|green/);
    // The visible type filter, set to All.
    expect(html).toMatch(/<label for="documents-filter"[^>]*>Show<\/label><select id="documents-filter"/);
    expect(text(html.match(/<select id="documents-filter"[\s\S]*?<\/select>/)![0]).trim()).toBe('All PDF DOCX Images Images and PDFs HTML');
    expect(html).toMatch(/<option value="all" selected="">All<\/option>/);
  });

  it('applies the filter the commands set, and says when it hides everything', () => {
    const html = panel({ filter: 'docx' });
    expect(html).toMatch(/<option value="docx" selected="">DOCX<\/option>/);
    expect(text(html)).toContain('spec.docx');
    expect(text(html)).toContain('spec.md');
    expect(text(html)).not.toContain('site-survey.pdf');
    expect(text(html)).not.toContain('scan.png');
    expect(text(panel({ filter: 'html' }))).toContain(FILTER_EMPTY);
  });

  it('disables the document jobs with the server reason while the container is unavailable; stored text still reads', () => {
    const html = panel({ initialRuntime: DOWN });
    expect(html).toContain(`<p id="${TOOLS_REASON_ID}" class="mt-3 max-w-prose text-sm text-surface-300">${UNAVAILABLE}</p>`);
    for (const label of ['Convert to Markdown site-survey.pdf', 'OCR site-survey.pdf', 'Read spec.docx', 'OCR scan.png'])
      expect(button(html, label)).toMatch(new RegExp(`disabled=""[^>]*aria-describedby="${TOOLS_REASON_ID}"`));
    // Reading stored text needs no container.
    for (const label of ['Read site-survey.pdf', 'Read scan.png', 'Read scan-ocr.txt']) expect(button(html, label)).not.toContain('disabled=""');
    const unconfigured = panel({ initialRuntime: UNCONFIGURED });
    expect(text(unconfigured)).toContain(NOT_CONFIGURED);
  });

  it('labels the offline double wherever jobs can start', () => {
    expect(text(panel({ initialRuntime: DOUBLE }))).toContain(DOUBLE_RUNTIME_NOTE);
    expect(text(panel())).not.toContain(DOUBLE_RUNTIME_NOTE);
    // G27: the double's sentence replaces the container's, for an editor and for a mentor.
    expect(text(panel({ initialRuntime: DOUBLE }))).not.toContain('network-off document container');
    expect(text(panel({ initialRuntime: DOUBLE, canEdit: false }))).toContain(DOUBLE_RUNTIME_NOTE);
  });

  it('on an archived task, disables jobs, upload and delete with the page reason (F4); stored text still reads', () => {
    const html = panel({ archived: true });
    expect(html).toMatch(/<p id="documents-archived"[^>]*>Restore the archived task first\.<\/p>/);
    expect(html).not.toContain(`id="${TOOLS_REASON_ID}"`);
    expect(button(html, 'Convert to Markdown site-survey.pdf')).toMatch(/disabled=""[^>]*aria-describedby="documents-archived"/);
    expect(button(html, 'Read spec.docx')).toMatch(/disabled=""[^>]*aria-describedby="documents-archived"/);
    expect(button(html, 'Read site-survey.pdf')).not.toContain('disabled=""');
  });

  it('gives a mentor the server text on job buttons, while stored text still reads', () => {
    const html = panel({ canEdit: false, initialRuntime: undefined });
    expect(text(html)).toContain(NOT_TASK_EDITOR);
    expect(button(html, 'Convert to Markdown site-survey.pdf')).toMatch(new RegExp(`disabled=""[^>]*aria-describedby="${TOOLS_REASON_ID}"`));
    expect(button(html, 'Read spec.docx')).toMatch(new RegExp(`disabled=""[^>]*aria-describedby="${TOOLS_REASON_ID}"`));
    expect(button(html, 'Read site-survey.pdf')).not.toContain('disabled=""');
    expect(html).not.toContain('>Delete</button>');
  });
});

describe('a document row with its job (static render)', () => {
  const row = (initialJob: Parameters<typeof DocumentRow>[0]['initialJob'], item = view(), origin: 'container' | 'offline_test_double' = 'container') =>
    renderToStaticMarkup(
      <ul>
        <DocumentRow
          item={item}
          parent={null}
          canEdit
          archived={false}
          block={null}
          origin={origin}
          reading={false}
          downloading={null}
          onDownload={vi.fn()}
          onDelete={vi.fn()}
          onRead={vi.fn()}
          onCloseReader={vi.fn()}
          onChanged={vi.fn()}
          initialJob={initialJob}
        />
      </ul>,
    );
  const line = (html: string) => text(html.match(/<div id="document-job-art-0001" role="status" aria-live="polite"[\s\S]*?<\/div>/)?.[0] ?? '').trim();

  it('shows the exact status in a polite live region, with the double labelled and never green', () => {
    const done = row({ action: 'convert', job: job({ evidence: { origin: 'offline_test_double', warnings: [] } }) }, view(), 'offline_test_double');
    expect(line(done)).toBe(`Convert to Markdown: Done (offline test double) ${DOUBLE_LABEL}`);
    expect(done).not.toMatch(/emerald|green/);
    expect(line(row({ action: 'read', job: job({ operation: 'extract', status: 'running', evidence: null, outputs: [] }) }, view(), 'offline_test_double'))).toBe(
      'Read: Running in the offline test double',
    );
    expect(line(row({ action: 'read', job: job({ operation: 'extract', status: 'queued', evidence: null, outputs: [] }) }))).toBe('Read: Queued');
    const failed = row({ action: 'convert', job: job({ status: 'failed', error_code: 'document_runtime_unavailable', error_text: UNAVAILABLE, outputs: [] }) });
    expect(line(failed)).toBe(`Convert to Markdown: Failed: ${UNAVAILABLE}`);
    expect(failed).toMatch(/<p class="text-rose-300">/);
    expect(line(row({ action: 'convert', job: job({ evidence: { origin: 'actual_container_execution', cached: true, warnings: [] } }) }))).toBe(
      `Convert to Markdown: Done ${CACHED_NOTE}`,
    );
    // Before any job the live region is empty and visually hidden, but never display:none, so the
    // first status ("Queued") is announced too.
    expect(row(undefined)).toContain('<div id="document-job-art-0001" role="status" aria-live="polite" class="sr-only"></div>');
    expect(row(undefined)).not.toMatch(/id="document-job-art-0001"[^>]*(?:hidden|empty:)/);
    expect(renderToStaticMarkup(<ExportFormats taskId="task-1" initialRuntime={DOUBLE} />)).toContain(
      '<div id="brief-pdf-status" role="status" aria-live="polite" class="sr-only"></div>',
    );
  });

  it('offers Cancel only while the job it started is queued or running', () => {
    const queued = row({ action: 'read', job: job({ operation: 'extract', status: 'queued', evidence: null, outputs: [] }) });
    expect(queued).toMatch(/<button[^>]*id="document-cancel-art-0001"[^>]*aria-label="Cancel Read of site-survey.pdf"[^>]*>(?:<span[^>]*>.*?<\/span>)?Cancel<\/button>/);
    expect(row({ action: 'ocr', job: job({ operation: 'ocr', status: 'running', evidence: null, outputs: [] }) })).toContain('aria-label="Cancel OCR of site-survey.pdf"');
    for (const status of ['succeeded', 'failed', 'cancelled', 'timed_out'])
      expect(row({ action: 'convert', job: job({ status }) })).not.toContain('id="document-cancel-art-0001"');
    // While its job runs, the row's tools wait for it.
    expect(button(queued, 'Convert to Markdown site-survey.pdf')).toContain('disabled=""');
  });

  it('says when OCR stored nothing, with its warnings', () => {
    const html = row({
      action: 'ocr',
      job: job({
        operation: 'ocr',
        outputs: [],
        output_artifact_ids: [],
        evidence: { origin: 'actual_container_execution', warnings: [{ code: 'ocr_not_needed', text: 'Every page already has a text layer; nothing was OCRed.' }] },
      }),
    });
    expect(line(html)).toBe(`OCR: Done ${OCR_NOTHING_STORED} Every page already has a text layer; nothing was OCRed.`);
    expect(html).not.toContain(OCR_LABEL);
  });
});

describe('the reader (manifest and parts)', () => {
  it('summarises a manifest as plain facts and lists the parts to jump to', () => {
    const manifest = {
      type: 'docx', title: '<b>Spec</b>', pages: null, sections: 3, words: 812, images: 2,
      tables: [['t1', 3, 2]] as [string, number, number][],
      outline: [['s1', 1, 'Scope'], ['s1.1', 2, 'Inputs'], [null, 1, 'Unanchored']] as [string | null, number, string][],
      warnings: ['tracked_changes'],
    };
    expect(manifestFacts(manifest)).toEqual([
      ['Type', 'DOCX'], ['Title', '<b>Spec</b>'], ['Sections', '3'], ['Words', '812'], ['Images', '2'], ['Tables', '1'], ['Warnings', 'tracked_changes'],
    ]);
    expect(manifestParts(manifest)).toEqual([
      { anchor: 's1', label: 'Scope', level: 1 },
      { anchor: 's1.1', label: 'Inputs', level: 2 },
      { anchor: 't1', label: 'Table t1 (3 rows, 2 columns)', level: 1 },
    ]);
    const double = { type: 'offline_test_double', pages: 2, text_pages: '1-2', no_text_pages: '', words: 32, images: 0, tables: [], outline: [], warnings: [] };
    expect(manifestFacts(double)).toEqual([
      ['Type', 'offline_test_double'], ['Pages', '2'], ['Words', '32'], ['Images', '0'], ['Tables', '0'], ['Pages with text', '1-2'], ['Pages without text', 'none'], ['Warnings', 'none'],
    ]);
  });

  it('renders a labelled, closable region that loads as text', () => {
    const html = renderToStaticMarkup(<DocumentReader item={view({ extracted: true })} onClose={vi.fn()} />);
    expect(html).toMatch(/<section id="document-reader-art-0001" aria-labelledby="document-reader-title-art-0001"/);
    expect(html).toMatch(/<h4 id="document-reader-title-art-0001" tabindex="-1"[^>]*>Reading site-survey.pdf<\/h4>/);
    expect(html).toMatch(/>(?:<span[^>]*>.*?<\/span>)?Close reader<\/button>/);
    expect(text(html)).toContain('Loading the manifest…');
    expect(text(html)).toContain('Loading the text…');
    // The text block's escaping is tested on ReaderText itself (src/documentReviewFixes.test.tsx, G31).
    const image = renderToStaticMarkup(<DocumentReader item={view({ media_type: 'image/png', original_name: 'scan.png', manifest_ready: true })} onClose={vi.fn()} />);
    expect(text(image)).toContain(IMAGE_NOTE);
    expect(text(image)).not.toContain('Loading the text…');
  });
});

describe('Editor document actions (static render)', () => {
  const md: ProjectFile = {
    id: 'f1', project_id: 'p1', name: 'notes.md', path: '/notes.md', content: '# Notes\n', language: 'markdown', is_folder: false, size_bytes: 8,
    created_at: '2026-12-13T00:00:00Z', updated_at: '2026-12-13T00:00:00Z',
  };
  const actions = (props: Partial<Parameters<typeof EditorDocActions>[0]> = {}) =>
    renderToStaticMarkup(
      <EditorDocActions project={{ id: 'p1' }} file={md} text="# Notes\n" dirty={false} files={[md]} onCreate={vi.fn()} onOpen={vi.fn()} initialRuntime={DOUBLE} {...props} />,
    );
  const tag = (html: string, label: string) => html.match(new RegExp(`<button[^>]*>(?:<span[^>]*>.*?<\\/span>)?${label}<\\/button>`))?.[0] ?? '';

  it('offers the three exports and Import document, says whether unsaved edits are exported, and can take focus', () => {
    const html = actions({ dirty: true, text: '# Notes\n\nUnsaved line' });
    expect(html).toMatch(/<div id="editor-doc-actions" role="group" aria-label="Document actions" tabindex="-1"/);
    for (const label of ['Export as PDF', 'Export as DOCX', 'Export as HTML']) {
      expect(tag(html, label)).toMatch(/^<button/);
      expect(tag(html, label)).not.toContain('disabled=""');
    }
    expect(text(html)).toContain(EXPORT_SCOPE_NOTE);
    expect(EXPORT_SCOPE_NOTE).toBe('Exports use the text in the editor, unsaved edits included.');
    // Import opens the new file, so unsaved edits come first.
    expect(tag(html, 'Import document')).toMatch(/disabled=""[^>]*aria-describedby="editor-import-reason"/);
    expect(html).toContain(`<p id="editor-import-reason" class="max-w-md text-right text-sm text-surface-400">${IMPORT_DIRTY_REASON}</p>`);
    expect(tag(actions(), 'Import document')).not.toContain('disabled=""');
    expect(html).toMatch(/<input type="file" accept="\.pdf,\.docx" hidden="" tabindex="-1"/);
  });

  it('disables the exports with a plain reason: no project, no Markdown file, over 200 KB, or the container', () => {
    const reason = (html: string) => html.match(/<p id="editor-export-reason"[^>]*>([^<]*)<\/p>/)?.[1];
    expect(reason(actions({ project: null, file: null }))).toBe(NO_PROJECT_REASON);
    expect(reason(actions({ file: null }))).toBe(NO_MARKDOWN_REASON);
    expect(reason(actions({ file: { ...md, name: 'app.py', path: '/app.py', language: 'python' } }))).toBe('Open a Markdown (.md) file to export it.');
    // 204,800 UTF-8 bytes is the limit; one more is over it (multi-byte characters count as bytes).
    expect(reason(actions({ text: 'a'.repeat(204800) }))).toBeUndefined();
    expect(reason(actions({ text: 'a'.repeat(204801) }))).toBe('The Markdown source is over the 200 KB limit.');
    expect(reason(actions({ text: 'é'.repeat(102401) }))).toBe('The Markdown source is over the 200 KB limit.');
    expect(reason(actions({ initialRuntime: DOWN }))).toBe(UNAVAILABLE);
    expect(reason(actions({ initialRuntime: UNCONFIGURED }))).toBe(NOT_CONFIGURED);
    const down = actions({ initialRuntime: DOWN });
    for (const label of ['Export as PDF', 'Export as DOCX', 'Export as HTML', 'Import document'])
      expect(tag(down, label)).toMatch(/disabled=""[^>]*aria-describedby="editor-export-reason"/);
    // The same reason is shown once.
    expect(down.split(UNAVAILABLE)).toHaveLength(2);
  });

  it('names exports after the open file and finds a free path for an import', () => {
    expect(exportFileName('notes.md', 'pdf')).toBe('notes.pdf');
    expect(exportFileName('README', 'docx')).toBe('README.docx');
    expect(importPath([{ path: '/notes.md' }], 'spec.md')).toBe('/spec.md');
    expect(importPath([{ path: '/spec.md' }, { path: '/SPEC-2.md' }], 'spec.md')).toBe('/spec-3.md');
  });

  it('confirms an import in a dialog with the path and a plain-text preview, labelling the double', () => {
    const html = renderToStaticMarkup(
      <ImportDocumentDialog
        pending={{ source: 'spec.docx', path: '/spec.md', text: '# Offline test double\n\n<script>alert(1)</script>', double: true, warnings: [] }}
        busy={false}
        error=""
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(html).toMatch(/role="dialog" aria-modal="true" aria-labelledby="import-document-dialog-title"/);
    expect(html).toContain('>Add /spec.md?</h2>');
    expect(html).toContain('<dd class="break-all font-mono text-[13px] text-surface-100" data-testid="import-path">/spec.md</dd>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
    expect(text(html)).toContain(DOUBLE_LABEL);
    expect(html).toMatch(/>Cancel<\/button>/);
    expect(html).toMatch(/>(?:<span[^>]*>.*?<\/span>)?Add file<\/button>/);
  });
});

describe("the Editor's unsaved state (Import document waits for saved edits)", () => {
  it('reports typing as an edit, but not loading another file into the same editor', () => {
    const state = EditorState.create({ doc: '# README\n' });
    const typed = state.update({ changes: { from: 9, insert: 'More.' } });
    const loaded = state.update({ changes: { from: 0, to: state.doc.length, insert: '# Notes\n' }, annotations: externalSync.of(true) });
    const selection = state.update({ selection: { anchor: 2 } });
    expect(isUserEdit([typed])).toBe(true);
    expect(isUserEdit([loaded])).toBe(false);
    expect(isUserEdit([selection])).toBe(false);
  });

  it('enables Import document when the editor text equals the saved file, even if the page flag says unsaved', () => {
    const md: ProjectFile = {
      id: 'f1', project_id: 'p1', name: 'notes.md', path: '/notes.md', content: '# Notes\n', language: 'markdown', is_folder: false, size_bytes: 8,
      created_at: '2026-12-13T00:00:00Z', updated_at: '2026-12-13T00:00:00Z',
    };
    const html = renderToStaticMarkup(
      <EditorDocActions project={{ id: 'p1' }} file={md} text={md.content} dirty files={[md]} onCreate={vi.fn()} onOpen={vi.fn()} initialRuntime={DOUBLE} />,
    );
    expect(html).not.toContain(IMPORT_DIRTY_REASON);
    expect(html.match(/<button[^>]*>(?:<span[^>]*>.*?<\/span>)?Import document<\/button>/)?.[0]).not.toContain('disabled=""');
  });
});
