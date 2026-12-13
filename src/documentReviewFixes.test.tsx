// WS7 step 1b review fixes, frontend (G23 to G36 of the integrator's decisions, 13 Dec 2026): the
// job-control rules as pure functions (start, follow, cancel, final, retry), Import document's
// unsaved-edits guard, warnings and clean-up, honest retry texts, Brief as PDF's request identity,
// the runtime's "Check again" and re-check timing, the double's note, the list refresh that keeps
// loaded pages, the poll backoff, the storage notes and the editor's undo history. Node only:
// pure functions, stubbed fetch and static renders (the browser checks are tests/documents_workflow.mjs).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { history, undo } from '@codemirror/commands';
import { ApiError, clearAuthToken, setApiBaseUrl } from './services/api';
import { UPLOAD_TOO_LARGE } from './services/artifacts';
import { generateDocument } from './services/documents';
import {
  afterFinal,
  CANCEL_UNCONFIRMED,
  cancelFailure,
  cancelNoteText,
  followJob,
  IDLE_WATCH,
  NOT_CANCELLED,
  rowActionState,
  rowStart,
  startFailureText,
} from './components/docs/jobControl';
import {
  CHECK_AGAIN,
  JOB_POLL_MS,
  pollDelay,
  POLL_BACKOFF_MAX_MS,
  RUNTIME_RECHECK_MS,
  runtimeReason,
  runtimeRecheckDue,
  UNCERTAIN_BRIEF_START,
  UNCERTAIN_EXPORT_START,
  UNCERTAIN_IMPORT_START,
  UNCERTAIN_JOB_START,
  watchJob,
  DOUBLE_RUNTIME_NOTE,
} from './components/docs/jobs';
import { focusWhenReady } from './components/docs/documentCommands';
import { ExportFormats, BRIEF_PDF_STORAGE_NOTE } from './components/docs/ExportFormats';
import { CONTAINER_NOTE, DocumentsPanel, documentsNote, refreshedItems } from './components/docs/DocumentsPanel';
import { DocumentRow } from './components/docs/DocumentRow';
import { manifestFacts, ReaderText } from './components/docs/DocumentReader';
import {
  addFileBlock,
  copyProblem,
  discardCopies,
  EditorDocActions,
  EditorJobStatus,
  EXPORT_STORAGE_NOTE,
  IMPORT_DIRTY_REASON,
  IMPORT_TYPES_REASON,
  importCheck,
  importCleanupNote,
  ImportDocumentDialog,
  type StoredCopy,
} from './components/docs/EditorDocActions';
import { externalSyncSpec, isUserEdit } from './components/editor/CodeMirrorEditor';
import type { ArtifactView } from './types/artifacts';
import type { DocumentJobView, DocumentRuntime } from './types/documents';
import type { ProjectFile } from './types';

const BASE = 'http://review-fixes.test/api/v1';
const UNAVAILABLE = 'The document container is not available (Docker is not running or not reachable).';

const runtime = (overrides: Partial<DocumentRuntime['container']> = {}): DocumentRuntime => ({
  enabled: true,
  container: { configured: true, image: 'sha256:' + 'a'.repeat(64), reachable: true, origin: 'container', reason: null, ...overrides },
});
const DOUBLE = runtime({ image: null, origin: 'offline_test_double' });
const DOWN = runtime({ reachable: false, reason: { code: 'document_runtime_unavailable', text: UNAVAILABLE } });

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
const md: ProjectFile = {
  id: 'f1', project_id: 'p1', name: 'notes.md', path: '/notes.md', content: '# Notes\n', language: 'markdown', is_folder: false, size_bytes: 8,
  created_at: '2026-12-13T00:00:00Z', updated_at: '2026-12-13T00:00:00Z',
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const keyOf = (call: unknown[]) => new Headers((call[1] as RequestInit).headers).get('Idempotency-Key');
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));
const decode = (html: string) =>
  html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
/** The opening tag of the first button whose visible text is exactly `label` ('' when none). */
const buttonNamed = (html: string, label: string) => {
  for (const match of html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g))
    if (decode(match[1].replace(/<[^>]+>/g, '')).trim() === label) return match[0].match(/^<button\b[^>]*>/)?.[0] ?? '';
  return '';
};
const ariaButton = (html: string, label: string) => html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? '';
const pending = (overrides: Partial<Parameters<typeof ImportDocumentDialog>[0]['pending']> = {}) => ({
  source: 'spec.pdf',
  path: '/spec.md',
  text: '# Spec\n',
  double: false,
  warnings: [] as string[],
  ...overrides,
});

beforeEach(() => {
  setApiBaseUrl(BASE);
  clearAuthToken();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setApiBaseUrl('');
});

// ---------------------------------------------------------------- G31: job control as pure functions

describe('G31: following a job (the watch state)', () => {
  it('starts, takes views, ends only on a final status, and ignores a job it no longer follows', () => {
    let state = followJob(IDLE_WATCH, { type: 'watch', jobId: 'job-1' });
    expect(state).toEqual({ jobId: 'job-1', job: null, pollError: null, ended: false });
    state = followJob(state, { type: 'view', jobId: 'job-1', job: job({ status: 'running', evidence: null }) });
    expect(state.ended).toBe(false);
    expect(state.job?.status).toBe('running');
    // A view of an earlier job (its poller stopped late) changes nothing.
    expect(followJob(state, { type: 'view', jobId: 'job-0', job: job({ id: 'job-0' }) })).toBe(state);
    state = followJob(state, { type: 'view', jobId: 'job-1', job: job({ status: 'cancelled', outputs: [] }) });
    expect(state).toMatchObject({ jobId: 'job-1', ended: true, pollError: null });
  });

  it('reports a transient poll error and goes on, ends on a definite one, and an answer clears it', () => {
    let state = followJob(IDLE_WATCH, { type: 'watch', jobId: 'job-1' });
    state = followJob(state, { type: 'poll_error', jobId: 'job-1', error: new ApiError(0, 'Network failure.'), final: false });
    expect(state).toMatchObject({ ended: false, pollError: 'The job could not be checked just now (Network failure.). Trying again.' });
    state = followJob(state, { type: 'view', jobId: 'job-1', job: job({ status: 'running', evidence: null }) });
    expect(state.pollError).toBeNull();
    state = followJob(state, { type: 'poll_error', jobId: 'job-1', error: new ApiError(404, 'Document job not found.'), final: true });
    expect(state).toMatchObject({ ended: true, pollError: 'The job could not be checked: Document job not found.' });
    expect(followJob(state, { type: 'poll_error', jobId: 'other', error: new Error('x'), final: true })).toBe(state);
  });

  it('shows a cancel answer directly (polling ends) and resets to idle', () => {
    const shown = followJob(followJob(IDLE_WATCH, { type: 'watch', jobId: 'job-1' }), { type: 'show', job: job({ status: 'cancelled', outputs: [] }) });
    expect(shown).toMatchObject({ jobId: 'job-1', ended: true, pollError: null });
    expect(shown.job?.status).toBe('cancelled');
    expect(followJob(shown, { type: 'reset' })).toEqual(IDLE_WATCH);
  });
});

describe('G31 and G35: starting a row action', () => {
  const stored = view({ extracted: true, manifest_ready: true });
  const fresh = view();

  it('reads stored text at once, also while the row follows a job; other actions wait for it', () => {
    expect(rowStart(stored, 'read', { running: true, reading: false })).toEqual({ kind: 'reader', focus: false });
    expect(rowStart(stored, 'read', { running: false, reading: true })).toEqual({ kind: 'reader', focus: true });
    expect(rowStart(stored, 'convert', { running: true, reading: false })).toEqual({ kind: 'wait' });
    expect(rowStart(fresh, 'read', { running: true, reading: false })).toEqual({ kind: 'wait' });
    expect(rowStart(fresh, 'read', { running: false, reading: false })).toEqual({
      kind: 'job',
      request: { artifact_id: 'art-0001', operation: 'extract', params: {} },
    });
    expect(rowStart(stored, 'ocr', { running: false, reading: false })).toEqual({
      kind: 'job',
      request: { artifact_id: 'art-0001', operation: 'ocr', params: {} },
    });
  });

  it('keeps Read of stored text enabled while a job runs, and names why other buttons wait (G35)', () => {
    const base = { stored: true, running: true, blockId: null, statusId: 'document-status-art-0001' };
    expect(rowActionState(stored, 'read', base)).toEqual({ disabled: false, describedBy: undefined });
    expect(rowActionState(stored, 'convert', base)).toEqual({ disabled: true, describedBy: undefined });
    expect(rowActionState(fresh, 'read', base)).toEqual({ disabled: true, describedBy: undefined });
    // A runtime block disables only what needs a job; a document that is not stored points to its status.
    const blocked = { ...base, running: false, blockId: 'documents-tools-reason' };
    expect(rowActionState(stored, 'read', blocked)).toEqual({ disabled: false, describedBy: undefined });
    expect(rowActionState(stored, 'ocr', blocked)).toEqual({ disabled: true, describedBy: 'documents-tools-reason' });
    expect(rowActionState(stored, 'read', { ...base, stored: false })).toEqual({ disabled: true, describedBy: 'document-status-art-0001' });
  });

  it('renders Read of stored text enabled while the row follows a queued job', () => {
    const html = renderToStaticMarkup(
      <ul>
        <DocumentRow
          item={stored}
          parent={null}
          canEdit
          archived={false}
          block={null}
          origin="container"
          reading={false}
          downloading={null}
          onDownload={vi.fn()}
          onDelete={vi.fn()}
          onRead={vi.fn()}
          onCloseReader={vi.fn()}
          onChanged={vi.fn()}
          initialJob={{ action: 'ocr', job: job({ operation: 'ocr', status: 'queued', evidence: null, outputs: [] }) }}
        />
      </ul>,
    );
    expect(ariaButton(html, 'Read site-survey.pdf')).not.toContain('disabled=""');
    expect(ariaButton(html, 'Convert to Markdown site-survey.pdf')).toContain('disabled=""');
    expect(html).toContain('aria-label="Cancel OCR of site-survey.pdf"');
  });

  it('opens the reader only after a successful Read, and reads the list again after any success', () => {
    expect(afterFinal('read', { status: 'succeeded' })).toEqual({ refresh: true, openReader: true });
    expect(afterFinal('read', { status: 'failed' })).toEqual({ refresh: false, openReader: false });
    expect(afterFinal('read', { status: 'cancelled' })).toEqual({ refresh: false, openReader: false });
    expect(afterFinal('convert', { status: 'succeeded' })).toEqual({ refresh: true, openReader: false });
    expect(afterFinal('ocr', { status: 'timed_out' })).toEqual({ refresh: false, openReader: false });
  });
});

describe('G32: a cancel whose answer was lost is not confirmed', () => {
  it('says "not confirmed" for a lost answer or a 5xx, "Not cancelled" for a refusal, and nothing once finished', () => {
    expect(cancelFailure(new ApiError(0, 'Request timed out.'))).toEqual({ text: `${CANCEL_UNCONFIRMED}Request timed out.`, unconfirmed: true });
    expect(cancelFailure(new ApiError(502, 'Bad gateway.'))).toEqual({ text: `${CANCEL_UNCONFIRMED}Bad gateway.`, unconfirmed: true });
    expect(cancelFailure(new ApiError(403, 'Only the person who started this job can cancel it.', { code: 'forbidden' }))).toEqual({
      text: `${NOT_CANCELLED}Only the person who started this job can cancel it.`,
      unconfirmed: false,
    });
    expect(cancelFailure(new ApiError(409, 'This document job has already finished.', { code: 'job_finished' }))).toBeNull();
    expect(CANCEL_UNCONFIRMED).toBe('The cancel was not confirmed: ');
  });

  it('clears the unconfirmed note once the polled job is final, and keeps a refusal', () => {
    const unconfirmed = cancelFailure(new ApiError(0, 'Request timed out.'));
    expect(cancelNoteText(unconfirmed, job({ status: 'running', evidence: null }))).toBe(`${CANCEL_UNCONFIRMED}Request timed out.`);
    expect(cancelNoteText(unconfirmed, null)).toBe(`${CANCEL_UNCONFIRMED}Request timed out.`);
    for (const status of ['cancelled', 'succeeded', 'failed', 'timed_out']) expect(cancelNoteText(unconfirmed, job({ status }))).toBe('');
    const refused = cancelFailure(new ApiError(403, 'No.', { code: 'forbidden' }));
    expect(cancelNoteText(refused, job({ status: 'succeeded' }))).toBe(`${NOT_CANCELLED}No.`);
    expect(cancelNoteText(null, job())).toBe('');
  });
});

describe('G31: the reader shows document text as text', () => {
  it('escapes a <script> payload in the text block', () => {
    const html = renderToStaticMarkup(<ReaderText id="document-reader-text-x" name="spec.pdf" text={'Before <script>alert(1)</script> after <img src=x onerror=alert(2)>'} />);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(2)&gt;');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toMatch(/^<div id="document-reader-text-x" role="region" aria-label="Text of spec.pdf" tabindex="0"/);
    expect(text(renderToStaticMarkup(<ReaderText id="t" name="n" text="" />)).trim()).toBe('This part has no text.');
  });
});

// ---------------------------------------------------------------- G35: the poll backs off on failures

describe('G35: polling backs off after consecutive failures and resets on an answer', () => {
  it('waits 1.5 s, 3 s, 6 s, 12 s, then 15 s at most', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((failures) => pollDelay(failures))).toEqual([1500, 1500, 3000, 6000, 12000, 15000, 15000]);
    expect(POLL_BACKOFF_MAX_MS).toBe(15000);
    expect(JOB_POLL_MS).toBe(1500);
  });

  it('polls at those delays and goes back to 1.5 s after an answer', async () => {
    vi.useFakeTimers();
    const started = Date.now();
    const times: number[] = [];
    const answers: (() => Promise<DocumentJobView>)[] = [
      async () => Promise.reject(new ApiError(0, 'Network failure.')),
      async () => Promise.reject(new ApiError(0, 'Network failure.')),
      async () => Promise.reject(new ApiError(503, 'Storage is temporarily unavailable.', { code: 'storage_unavailable' })),
      async () => Promise.reject(new ApiError(0, 'Network failure.')),
      async () => Promise.reject(new ApiError(0, 'Network failure.')),
      async () => job({ status: 'running', evidence: null }),
      async () => Promise.reject(new ApiError(0, 'Network failure.')),
      async () => job({ status: 'succeeded' }),
    ];
    const get = vi.fn(async () => {
      times.push(Date.now() - started);
      return answers.shift()!();
    });
    const seen: string[] = [];
    watchJob('job-1', { onJob: (value) => seen.push(value.status), onError: vi.fn() }, { get });
    await vi.advanceTimersByTimeAsync(60000);
    // 0; failures: +1.5, +3, +6, +12, then an answer at +15; after it +1.5; one failure: +1.5.
    expect(times).toEqual([0, 1500, 4500, 10500, 22500, 37500, 39000, 40500]);
    expect(seen).toEqual(['running', 'succeeded']);
    await vi.advanceTimersByTimeAsync(60000);
    expect(get).toHaveBeenCalledTimes(8);
  });
});

// ---------------------------------------------------------------- G25 and G24: retry wording and the brief's identity

describe('G25: a lost answer never promises what a retry does not do', () => {
  const lost = new ApiError(0, 'Request timed out.');
  const refused = new ApiError(422, 'This operation is not supported for this file type.', { code: 'operation_not_supported' });

  it('says plainly that importing again uploads the file again', () => {
    const textNow = startFailureText('Import document did not finish: ', lost, UNCERTAIN_IMPORT_START);
    expect(textNow).toBe('Import document did not finish: Request timed out. It may have started. Importing again uploads the file again.');
    expect(UNCERTAIN_IMPORT_START).not.toMatch(/request key|does not start twice/);
    expect(startFailureText('Import document did not finish: ', refused, UNCERTAIN_IMPORT_START)).toBe(
      'Import document did not finish: This operation is not supported for this file type.',
    );
  });

  it('limits the request-key promise to the same text for exports and an unchanged task for Brief as PDF', () => {
    expect(UNCERTAIN_EXPORT_START).toBe(
      ' It may have started: exporting the same text again reuses its request key, so it does not start twice. Edited text is a new export.',
    );
    expect(UNCERTAIN_BRIEF_START).toBe(
      ' It may have started: trying again before the task changes reuses its request key, so it does not start twice.',
    );
    // A document's own actions always repeat the same request.
    expect(startFailureText('OCR did not start: ', lost, UNCERTAIN_JOB_START)).toBe(
      'OCR did not start: Request timed out. It may have started: trying again reuses its request key, so it does not start twice.',
    );
  });
});

describe("G24: Brief as PDF's request identity includes the task's revision (browser only)", () => {
  it('reuses the kept key for the same revision, and a changed task is a new request with a new key', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockImplementation(async () => json({ job_id: 'job-9', status: 'queued', replayed: false }, 202));
    vi.stubGlobal('fetch', fetcher);
    const request = { format: 'pdf' as const, source: { task_brief: 'task-g24' } };
    await expect(generateDocument(request, { version: 3 })).rejects.toMatchObject({ status: 0 });
    // The same brief again: the kept key, so the server answers from its record.
    await expect(generateDocument(request, { version: 3 })).rejects.toMatchObject({ status: 0 });
    // The task changed (revision 4): a new request, never the replay of the old brief's job.
    await generateDocument(request, { version: 4 });
    // Back at revision 3 the old key is still kept (its answer was never received).
    await generateDocument(request, { version: 3 });
    const keys = fetcher.mock.calls.map(keyOf);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(keys[3]).toBe(keys[0]);
    // The revision is never sent.
    for (const call of fetcher.mock.calls) expect(bodyOf(call)).toEqual({ format: 'pdf', source: { task_brief: 'task-g24' } });
  });
});

// ---------------------------------------------------------------- G23, G26, G28, G33: Import document

describe('G23: Add file waits while the open file has unsaved edits', () => {
  it('blocks with the E1b text, and the dialog disables Add file with that reason', () => {
    expect(addFileBlock(true)).toBe(IMPORT_DIRTY_REASON);
    expect(addFileBlock(false)).toBeNull();
    expect(IMPORT_DIRTY_REASON).toBe('Save your edits first: Import document opens the new file.');
    const blocked = renderToStaticMarkup(
      <ImportDocumentDialog pending={pending()} busy={false} error="" blocked={IMPORT_DIRTY_REASON} onConfirm={vi.fn()} onClose={vi.fn()} />,
    );
    expect(buttonNamed(blocked, 'Add file')).toMatch(/disabled=""[^>]*aria-describedby="import-add-reason"/);
    expect(blocked).toMatch(/<p id="import-add-reason"[^>]*>Save your edits first: Import document opens the new file\.<\/p>/);
    // Cancel stays available, so the person can leave the dialog.
    expect(buttonNamed(blocked, 'Cancel')).not.toContain('disabled=""');
    const free = renderToStaticMarkup(<ImportDocumentDialog pending={pending()} busy={false} error="" onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(buttonNamed(free, 'Add file')).not.toContain('disabled=""');
    expect(free).not.toContain('import-add-reason');
  });
});

describe('G26: Import shows the conversion warnings', () => {
  const warned = job({
    evidence: {
      origin: 'actual_container_execution',
      warnings: [{ code: 'no_text_layer_pages', text: '3 page(s) have no text layer; run OCR to read them.' }],
    },
  });

  it('lists them in the dialog', () => {
    const html = renderToStaticMarkup(
      <ImportDocumentDialog
        pending={pending({ warnings: ['3 page(s) have no text layer; run OCR to read them.'] })}
        busy={false}
        error=""
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(text(html)).toContain('Conversion warnings 3 page(s) have no text layer; run OCR to read them.');
    expect(renderToStaticMarkup(<ImportDocumentDialog pending={pending()} busy={false} error="" onConfirm={vi.fn()} onClose={vi.fn()} />)).not.toContain(
      'Conversion warnings',
    );
  });

  it("lists a succeeded job's warnings in the Editor's status line, never a running job's", () => {
    const line = (props: Partial<Parameters<typeof EditorJobStatus>[0]>) =>
      text(renderToStaticMarkup(<EditorJobStatus phase={null} label="Import document" view={warned} origin="container" pollError={null} {...props} />)).trim();
    expect(line({})).toBe('Import document: Done 3 page(s) have no text layer; run OCR to read them.');
    expect(line({ view: { ...warned, status: 'running', evidence: null } })).toBe('Import document: Running in the document container');
    expect(renderToStaticMarkup(<EditorJobStatus phase={null} label={null} view={null} origin={null} pollError={null} />)).toBe(
      '<div id="editor-doc-status" role="status" aria-live="polite" class="sr-only"></div>',
    );
  });
});

describe('G28: Import keeps nothing in Builder besides the new project file', () => {
  const copies: StoredCopy[] = [
    { id: 'md-1', name: 'spec.md', role: 'converted' },
    { id: 'up-1', name: 'spec.pdf', role: 'upload' },
  ];

  it('says so in the dialog before Add file', () => {
    const html = renderToStaticMarkup(<ImportDocumentDialog pending={pending()} busy={false} error="" onConfirm={vi.fn()} onClose={vi.fn()} />);
    const note = importCleanupNote('spec.pdf');
    expect(note).toBe(
      'When you add the file or cancel, Builder deletes its stored copy of spec.pdf and the converted Markdown. Only an added project file stays.',
    );
    expect(text(html)).toContain(note);
    expect(html.indexOf('data-testid="import-cleanup"')).toBeLessThan(html.indexOf('Add file</button>'));
  });

  it('deletes the converted Markdown, then the upload, with DELETE /artifacts/{id}', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetcher);
    expect(await discardCopies(copies)).toEqual([]);
    expect(fetcher.mock.calls.map((call) => [call[0], (call[1] as RequestInit).method])).toEqual([
      [`${BASE}/artifacts/md-1`, 'DELETE'],
      [`${BASE}/artifacts/up-1`, 'DELETE'],
    ]);
  });

  it('says which copy stays and why when a delete fails, and still tries the next one', async () => {
    const remove = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, 'Request timed out.'))
      .mockRejectedValueOnce(new ApiError(403, 'Only the person who uploaded this document, a task editor or the project owner can delete it.'));
    expect(await discardCopies(copies, remove)).toEqual([
      'The converted spec.md may still be in Builder: its delete was not confirmed. Request timed out.',
      'The uploaded spec.pdf stays in Builder: it was not deleted. Only the person who uploaded this document, a task editor or the project owner can delete it.',
    ]);
    expect(remove.mock.calls).toEqual([['md-1'], ['up-1']]);
    // Already gone (404): nothing stays, so nothing is said.
    expect(copyProblem(copies[0], new ApiError(404, 'Document not found.'))).toBeNull();
  });
});

describe('G33: Import refuses other file types with its own reason', () => {
  it('names only PDF and DOCX, and keeps the size reason', () => {
    expect(importCheck({ name: 'notes.txt', size: 10 })).toEqual([IMPORT_TYPES_REASON]);
    expect(importCheck({ name: 'scan.png', size: 10 })).toEqual(['Import document takes a PDF or DOCX file.']);
    expect(importCheck({ name: 'spec.PDF ', size: 10 })).toEqual([]);
    expect(importCheck({ name: 'spec.docx', size: 10 })).toEqual([]);
    expect(importCheck({ name: 'big.pdf', size: 26 * 1024 * 1024 })).toEqual([UPLOAD_TOO_LARGE]);
    expect(importCheck({ name: 'big.txt', size: 26 * 1024 * 1024 })).toEqual([UPLOAD_TOO_LARGE, IMPORT_TYPES_REASON]);
    for (const reasons of [importCheck({ name: 'notes.txt', size: 10 }), importCheck({ name: 'big.txt', size: 26 * 1024 * 1024 })])
      expect(reasons.join(' ')).not.toContain('PNG');
  });
});

// ---------------------------------------------------------------- G27: one runtime note in the Documents tab

describe('G27: the Documents tab says where its tools run, once', () => {
  const panel = (props: Partial<Parameters<typeof DocumentsPanel>[0]> = {}) =>
    text(renderToStaticMarkup(<DocumentsPanel taskId="task-1" canEdit initialItems={[view()]} initialRuntime={runtime()} {...props} />));

  it("shows the double's sentence instead of the container's, never both", () => {
    expect(documentsNote('offline_test_double')).toEqual({ text: DOUBLE_RUNTIME_NOTE, double: true });
    expect(documentsNote('container')).toEqual({ text: CONTAINER_NOTE, double: false });
    expect(documentsNote(null)).toEqual({ text: CONTAINER_NOTE, double: false });
    for (const canEdit of [true, false]) {
      const double = panel({ canEdit, initialRuntime: DOUBLE });
      expect(double).toContain(DOUBLE_RUNTIME_NOTE);
      expect(double).not.toContain(CONTAINER_NOTE);
      const container = panel({ canEdit });
      expect(container).toContain(CONTAINER_NOTE);
      expect(container).not.toContain(DOUBLE_RUNTIME_NOTE);
    }
  });
});

// ---------------------------------------------------------------- G29: progress survives tabs and refreshes

describe('G29: a refresh after a job keeps the pages already loaded', () => {
  it('puts the first page as the server sends it now first, then every document loaded below it', () => {
    const a = view({ id: 'a' });
    const b = view({ id: 'b' });
    const c = view({ id: 'c' });
    const d = view({ id: 'd' });
    const out = view({ id: 'out', kind: 'derived', parent_artifact_id: 'a' });
    const changedB = view({ id: 'b', pages: 4, extracted: true });
    // Loaded: a, b (page 1), c, d (Show more). After the job: page 1 is out, a, b (b now read).
    expect(refreshedItems([a, b, c, d], [out, a, changedB]).map((item) => [item.id, item.pages])).toEqual([
      ['out', null],
      ['a', null],
      ['b', 4],
      ['c', null],
      ['d', null],
    ]);
    expect(refreshedItems([], [a])).toEqual([a]);
  });

  it('moves focus to a panel heading once its kept-mounted tab shows it', async () => {
    vi.useFakeTimers();
    let visible = false;
    const fake: { activeElement: unknown; getElementById: (id: string) => unknown } = { activeElement: null, getElementById: () => heading };
    const heading = {
      closest: () => null,
      focus: () => {
        if (visible) fake.activeElement = heading;
      },
    };
    vi.stubGlobal('document', fake);
    vi.stubGlobal('window', { setTimeout: (run: () => void, ms: number) => setTimeout(run, ms) });
    focusWhenReady('documents-title');
    // The panel is still hidden (its tab has not rendered): focus did not land.
    expect(fake.activeElement).toBeNull();
    visible = true;
    await vi.advanceTimersByTimeAsync(16);
    expect(fake.activeElement).toBe(heading);
  });
});

// ---------------------------------------------------------------- G30: Check again and re-checks

describe('G30: the runtime is checked again', () => {
  it('on focus or visibility at most once per 30 s', () => {
    expect(RUNTIME_RECHECK_MS).toBe(30000);
    expect(runtimeRecheckDue(null, 1000)).toBe(true);
    expect(runtimeRecheckDue(1000, 1000 + 29999)).toBe(false);
    expect(runtimeRecheckDue(1000, 1000 + 30000)).toBe(true);
  });

  it('offers Check again beside the runtime reason only (not while checking, nor for the candidate note)', () => {
    expect(runtimeReason({ status: 'loading' })).toBeNull();
    expect(runtimeReason({ status: 'ready', runtime: runtime() })).toBeNull();
    expect(runtimeReason({ status: 'ready', runtime: DOWN })).toBe(UNAVAILABLE);
    expect(runtimeReason({ status: 'error', message: 'Network failure.', code: null })).toBe('The document container could not be checked: Network failure.');
    expect(CHECK_AGAIN).toBe('Check again');

    const brief = (props: Partial<Parameters<typeof ExportFormats>[0]>) => renderToStaticMarkup(<ExportFormats taskId="task-1" {...props} />);
    expect(buttonNamed(brief({ initialRuntime: DOWN }), 'Check again')).toMatch(/id="brief-pdf-check"[^>]*aria-describedby="brief-pdf-reason"/);
    expect(brief({ initialRuntime: runtime() })).not.toContain('Check again');
    expect(brief({})).not.toContain('Check again');
    expect(brief({ candidate: true, initialRuntime: DOWN })).not.toContain('Check again');

    const editor = (props: Partial<Parameters<typeof EditorDocActions>[0]>) =>
      renderToStaticMarkup(
        <EditorDocActions project={{ id: 'p1' }} file={md} text={md.content} dirty={false} files={[md]} onCreate={vi.fn()} onOpen={vi.fn()} {...props} />,
      );
    expect(buttonNamed(editor({ initialRuntime: DOWN }), 'Check again')).toMatch(/aria-describedby="editor-export-reason"/);
    // The exports' line names another reason; the container's reason is on Import's line.
    const python = { ...md, name: 'app.py', path: '/app.py', language: 'python' };
    expect(buttonNamed(editor({ initialRuntime: DOWN, file: python }), 'Check again')).toMatch(/aria-describedby="editor-import-reason"/);
    expect(editor({ initialRuntime: DOUBLE })).not.toContain('Check again');
    expect(editor({ initialRuntime: DOWN, project: null, file: null })).not.toContain('Check again');

    const docs = (props: Partial<Parameters<typeof DocumentsPanel>[0]>) =>
      renderToStaticMarkup(<DocumentsPanel taskId="task-1" canEdit initialItems={[view()]} {...props} />);
    expect(buttonNamed(docs({ initialRuntime: DOWN }), 'Check again')).toMatch(/aria-describedby="documents-tools-reason"/);
    expect(docs({ initialRuntime: runtime() })).not.toContain('Check again');
    expect(docs({ initialRuntime: DOWN, canEdit: false })).not.toContain('Check again');
    expect(docs({ initialRuntime: DOWN, archived: true })).not.toContain('Check again');
    expect(docs({})).not.toContain('Check again');
  });
});

// ---------------------------------------------------------------- G34: what Brief as PDF and the exports keep

describe('G34: Brief as PDF and the Editor exports say what the server keeps', () => {
  it('names temporary documents that expire after 7 days by default', () => {
    expect(BRIEF_PDF_STORAGE_NOTE).toBe(
      'Brief as PDF keeps the brief and its PDF on this server as your temporary documents; they expire after 7 days by default.',
    );
    expect(EXPORT_STORAGE_NOTE).toBe(
      'Exports keep the Markdown and the exported file on this server as your temporary documents; they expire after 7 days by default.',
    );
    expect(text(renderToStaticMarkup(<ExportFormats taskId="task-1" initialRuntime={runtime()} />))).toContain(BRIEF_PDF_STORAGE_NOTE);
    expect(text(renderToStaticMarkup(<ExportFormats taskId="task-1" initialRuntime={DOWN} />))).not.toContain(BRIEF_PDF_STORAGE_NOTE);
    const editor = text(
      renderToStaticMarkup(
        <EditorDocActions project={{ id: 'p1' }} file={md} text={md.content} dirty={false} files={[md]} onCreate={vi.fn()} onOpen={vi.fn()} initialRuntime={DOUBLE} />,
      ),
    );
    expect(editor).toContain(EXPORT_STORAGE_NOTE);
  });
});

// ---------------------------------------------------------------- G19 (backend): cut page ranges

describe('the manifest shows the page counts of cut page ranges (backend G19)', () => {
  it('adds the count beside a cut range string', () => {
    expect(
      manifestFacts({
        type: 'pdf',
        pages: 1000,
        text_pages: '1,3,5 and 497 more ranges',
        no_text_pages: '2,4,6 and 497 more ranges',
        text_pages_total: 500,
        no_text_pages_total: 1,
      }),
    ).toEqual(
      expect.arrayContaining([
        ['Pages with text', '1,3,5 and 497 more ranges (500 pages)'],
        ['Pages without text', '2,4,6 and 497 more ranges (1 page)'],
      ]),
    );
    expect(manifestFacts({ text_pages: '1-2', no_text_pages: '' })).toEqual(
      expect.arrayContaining([
        ['Pages with text', '1-2'],
        ['Pages without text', 'none'],
      ]),
    );
  });
});

// ---------------------------------------------------------------- G36: the editor's undo history

describe("G36: loading another file never enters the editor's undo history", () => {
  it('Ctrl+Z after a file switch does not bring back the previous file', () => {
    let state = EditorState.create({ doc: '# A\n', extensions: [history()] });
    const run = (spec: TransactionSpec) => {
      state = state.update(spec).state;
    };
    run({ changes: { from: 4, insert: 'typed in A' }, userEvent: 'input.type' });
    const sync = state.update(externalSyncSpec(state.doc.toString(), '# B\n'));
    // The sync is not the person's edit (E8) and is not undoable (G36).
    expect(isUserEdit([sync])).toBe(false);
    state = sync.state;
    const undone = undo({ state, dispatch: (transaction) => (state = transaction.state) });
    expect(undone).toBe(false);
    expect(state.doc.toString()).toBe('# B\n');
  });
});
