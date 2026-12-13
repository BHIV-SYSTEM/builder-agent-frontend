// WS7 step 1a, frontend (Stage 2 part 1 contract 7 and 10): uploadCheck's exact reasons, the
// artifacts service (multipart upload over real HTTP, its request key, list, download, delete), the
// task document exports, and static renders of ExportFormats and DocumentsPanel (updated for step
// 1b: Brief as PDF follows the runtime, rows have Pages). The step 1b jobs, reader, Editor actions
// and commands are in src/documentJobs.test.tsx. No container, no model and no browser here; the
// browser checks are tests/documents_workflow.mjs (AT-WS7-10, AT-WS7-17).
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError, apiBlobRequest, apiRequest, clearAuthToken, setApiBaseUrl, setAuthToken } from './services/api';
import {
  deleteArtifact,
  downloadArtifact,
  listArtifacts,
  refusalRule,
  uploadAnswerDefinite,
  uploadArtifact,
  uploadCheck,
  uploadOutcomeUncertain,
  UPLOAD_ACCEPT,
  UPLOAD_MAX_BYTES,
} from './services/artifacts';
import { safeDownloadName } from './services/saveFile';
import { taskExportFileName, tasksApi } from './services/tasks';
import { ExportFormats } from './components/docs/ExportFormats';
import {
  ARCHIVED_NOTE,
  CANDIDATE_NOTE,
  CONTAINER_NOTE,
  DeleteDocumentDialog,
  DocumentsPanel,
  EMPTY_TEXT,
  READ_ONLY_NOTE,
} from './components/docs/DocumentsPanel';
import { documentStatus, documentTypeLabel, sizeText } from './components/docs/format';
import type { ArtifactView } from './types/artifacts';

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
  ...overrides,
});
/** A small PDF-looking body; each test uses its own text so request keys never carry over. */
const pdf = (text: string) => new File([`%PDF-1.4\n% ${text}\n%%EOF\n`], `${text}.pdf`, { type: 'application/pdf' });
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
/** A fetch stub whose calls keep their (url, init) arguments for the assertions. */
const fetchStub = (answer: () => Response) =>
  vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(answer()));
const keyless = (call: unknown[]) => (call[1] as { headers: Headers }).headers;
const keyOf = (call: unknown[]) => keyless(call).get('Idempotency-Key');
const decode = (html: string) =>
  html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');

// A real HTTP server: the multipart body is checked as the server receives it.
type Seen = { method: string; url: string; headers: IncomingHttpHeaders; body: Buffer };
let server: Server;
let origin: string;
let seen: Seen[] = [];
beforeAll(async () => {
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      seen.push({ method: request.method ?? '', url: request.url ?? '', headers: request.headers, body: Buffer.concat(chunks) });
      response.writeHead(201, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(view({ id: 'stored-1', original_name: 'multipart.pdf' })));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test server port');
  origin = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
});
beforeEach(() => {
  seen = [];
  setApiBaseUrl(origin);
  clearAuthToken();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  clearAuthToken();
  setApiBaseUrl('');
});

describe('uploadCheck (contract 7)', () => {
  const ok = (name: string, size = 1) => uploadCheck({ name, size });

  it('accepts the eight extensions in any case, up to exactly 25 MB', () => {
    for (const name of ['a.pdf', 'a.docx', 'a.png', 'a.jpg', 'a.jpeg', 'a.tif', 'a.tiff', 'a.webp', 'SCAN.PDF', 'Photo.JpEg'])
      expect(ok(name)).toEqual([]);
    expect(UPLOAD_MAX_BYTES).toBe(26214400);
    expect(ok('big.pdf', 26214400)).toEqual([]);
    expect(UPLOAD_ACCEPT).toBe('.pdf,.docx,.png,.jpg,.jpeg,.tif,.tiff,.webp');
  });

  it('gives the exact reasons for size and type, size first', () => {
    expect(ok('big.pdf', 26214401)).toEqual(['Over the 25 MB upload limit.']);
    for (const name of ['notes.txt', 'archive.zip', 'page.html', 'old.doc', 'README', 'pdf', 'scan.pdf.exe'])
      expect(ok(name)).toEqual(['Only PDF, DOCX, PNG, JPEG, TIFF and WebP files can be uploaded.']);
    expect(ok('archive.zip', 30 * 1024 * 1024)).toEqual([
      'Over the 25 MB upload limit.',
      'Only PDF, DOCX, PNG, JPEG, TIFF and WebP files can be uploaded.',
    ]);
  });
});

describe('API client: multipart uploads and file downloads', () => {
  it('keeps JSON as the default Accept and lets a download ask for any type', async () => {
    const fetcher = fetchStub(() => json({}));
    vi.stubGlobal('fetch', fetcher);
    await apiRequest('/plain');
    await apiBlobRequest('/blob');
    await apiRequest('/file', { headers: { Accept: '*/*' } });
    const accepts = fetcher.mock.calls.map((call) => keyless(call).get('Accept'));
    expect(accepts).toEqual(['application/json', 'application/json', '*/*']);
  });

  it('never sets a Content-Type on FormData (fetch adds the boundary) and still marks JSON bodies', async () => {
    const fetcher = fetchStub(() => json({}));
    vi.stubGlobal('fetch', fetcher);
    const form = new FormData();
    form.append('field', 'value');
    await apiRequest('/form', { method: 'POST', body: form, headers: { 'Content-Type': 'application/json' } });
    await apiRequest('/json', { method: 'POST', body: JSON.stringify({ a: 1 }) });
    expect(keyless(fetcher.mock.calls[0]).has('Content-Type')).toBe(false);
    expect(keyless(fetcher.mock.calls[1]).get('Content-Type')).toBe('application/json');
  });
});

describe('artifacts service (contract 5.2 and 7)', () => {
  it('uploads multipart with the file, the task and an Idempotency-Key, as the server receives it', async () => {
    setAuthToken('fixture-token');
    const stored = await uploadArtifact(pdf('multipart'), { taskId: 'task-1' });
    expect(stored).toMatchObject({ id: 'stored-1', original_name: 'multipart.pdf' });
    expect(seen).toHaveLength(1);
    const [request] = seen;
    expect(request.method).toBe('POST');
    expect(request.url).toBe('/artifacts');
    expect(request.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/);
    expect(request.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(request.headers.accept).toBe('application/json');
    expect(request.headers.authorization).toBe('Bearer fixture-token');
    const body = request.body.toString('latin1');
    expect(body).toContain('name="file"; filename="multipart.pdf"');
    expect(body).toContain('%PDF-1.4\n% multipart\n%%EOF\n');
    expect(body).toMatch(/name="task_id"\r\n\r\ntask-1\r\n/);
    expect(body).not.toContain('name="project_id"');
  });

  it('reuses the request key after a lost answer and starts a new one after a definite answer', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockImplementationOnce(async () => json(view(), 200))
      .mockImplementationOnce(async () => json(view({ id: 'art-0002' }), 201));
    vi.stubGlobal('fetch', fetcher);
    const file = pdf('lost-answer');
    await expect(uploadArtifact(file, { taskId: 'task-1' })).rejects.toMatchObject({ status: 0 });
    expect((await uploadArtifact(file, { taskId: 'task-1' })).id).toBe('art-0001');
    await uploadArtifact(file, { taskId: 'task-1' });
    const keys = fetcher.mock.calls.map(keyOf);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  it.each([
    { status: 422, body: { detail: 'The file is a PDF and a ZIP at once.', code: 'upload_refused', rule: 'polyglot' }, definite: true },
    { status: 403, body: { detail: 'Only the builder owner or assigned builder can edit this task' }, definite: true },
    { status: 409, body: { detail: 'This request key was used for another file.', code: 'request_key_conflict' }, definite: true },
    { status: 413, body: { detail: 'Over the 25 MB upload limit.', code: 'upload_too_large' }, definite: true },
    { status: 503, body: { detail: 'Document tools are switched off on this server.', code: 'feature_disabled' }, definite: true },
    // Review finding F3: a storage failure can follow a commit, so the key is kept (same file, same key).
    {
      status: 503,
      body: { detail: 'Storage is temporarily unavailable. Please try again after recovery. Retry with the same request key.', code: 'storage_unavailable' },
      definite: false,
    },
    { status: 500, body: { detail: 'Internal Server Error' }, definite: false },
    { status: 502, body: '<html>Bad gateway</html>', definite: false },
  ])('a $status answer is definite: $definite (a definite one ends the request key)', async ({ status, body, definite }) => {
    const fetcher = vi
      .fn()
      .mockImplementationOnce(async () =>
        typeof body === 'string' ? new Response(body, { status }) : json(body, status),
      )
      .mockImplementationOnce(async () => json(view(), 201));
    vi.stubGlobal('fetch', fetcher);
    const file = pdf(`answer-${status}-${definite}`);
    const failure = await uploadArtifact(file, { taskId: 'task-1' }).catch((error) => error);
    expect(failure).toBeInstanceOf(ApiError);
    expect(uploadAnswerDefinite(failure)).toBe(definite);
    expect(uploadOutcomeUncertain(failure)).toBe(!definite);
    await uploadArtifact(file, { taskId: 'task-1' });
    const [first, second] = fetcher.mock.calls.map(keyOf);
    expect(second === first).toBe(!definite);
  });

  it('names the refusal rule and the server message of a pre-check refusal', () => {
    const refused = new ApiError(422, 'The file is a PDF and a ZIP at once.', {
      detail: 'The file is a PDF and a ZIP at once.',
      code: 'upload_refused',
      rule: 'polyglot',
    });
    expect(refusalRule(refused)).toBe('polyglot');
    expect(refusalRule(new ApiError(403, 'No', { detail: 'No' }))).toBeNull();
    expect(uploadAnswerDefinite(new TypeError('offline'))).toBe(false);
  });

  it('keys a different file, or the same file for another task, separately', async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError('offline'));
    vi.stubGlobal('fetch', fetcher);
    await uploadArtifact(pdf('scope-a'), { taskId: 'task-1' }).catch(() => null);
    await uploadArtifact(pdf('scope-b'), { taskId: 'task-1' }).catch(() => null);
    await uploadArtifact(pdf('scope-a'), { taskId: 'task-2' }).catch(() => null);
    await uploadArtifact(pdf('scope-a'), { taskId: 'task-1' }).catch(() => null);
    const keys = fetcher.mock.calls.map(keyOf);
    expect(new Set(keys.slice(0, 3)).size).toBe(3);
    expect(keys[3]).toBe(keys[0]);
  });

  it('still keys uploads on an insecure origin (no digest, no randomUUID): the name, size and date stand in', async () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: (array: Uint8Array) => real.getRandomValues(array) });
    const fetcher = vi.fn().mockRejectedValue(new TypeError('offline'));
    vi.stubGlobal('fetch', fetcher);
    const file = pdf('insecure-origin');
    await uploadArtifact(file, { taskId: 'task-1' }).catch(() => null);
    await uploadArtifact(file, { taskId: 'task-1' }).catch(() => null);
    const keys = fetcher.mock.calls.map(keyOf);
    expect(keys[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(keys[1]).toBe(keys[0]);
  });

  it('gives an upload 120 s instead of the 15 s default', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let signal: AbortSignal | undefined;
    const fetcher = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          signal = init.signal ?? undefined;
          signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    vi.stubGlobal('fetch', fetcher);
    const outcome = uploadArtifact(pdf('slow-upload'), { taskId: 'task-1' }).catch((error) => error);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());
    vi.advanceTimersByTime(15001);
    expect(signal?.aborted).toBe(false);
    vi.advanceTimersByTime(120000 - 15001);
    expect(signal?.aborted).toBe(true);
    expect(await outcome).toMatchObject({ status: 0, message: expect.stringContaining('timed out') });
  });

  it('lists by task with a cursor and keeps only entries with an id', async () => {
    const fetcher = fetchStub(() => json({ items: [view(), { name: 'no id' }], next_cursor: '' }));
    vi.stubGlobal('fetch', fetcher);
    const page = await listArtifacts({ taskId: 'task 1', kind: 'upload', cursor: 'c2', limit: 10 });
    expect(fetcher.mock.calls[0][0]).toBe(`${origin}/artifacts?task_id=task+1&kind=upload&cursor=c2&limit=10`);
    expect(page).toEqual({ items: [view()], next_cursor: null });
    await listArtifacts();
    expect(fetcher.mock.calls[1][0]).toBe(`${origin}/artifacts`);
  });

  it('downloads the content through the blob request, asks for any type and saves under the stored name', async () => {
    const fetcher = fetchStub(() => new Response('%PDF-1.4', { status: 200, headers: { 'Content-Type': 'application/pdf' } }));
    vi.stubGlobal('fetch', fetcher);
    const save = vi.fn();
    const blob = await downloadArtifact(view({ id: 'art/1', original_name: '..\\nested/report.pdf' }), save);
    expect(fetcher.mock.calls[0][0]).toBe(`${origin}/artifacts/art%2F1/content`);
    expect(keyless(fetcher.mock.calls[0]).get('Accept')).toBe('*/*');
    expect(await blob.text()).toBe('%PDF-1.4');
    expect(save).toHaveBeenCalledWith(blob, 'report.pdf');
  });

  it('deletes with DELETE and a 204', async () => {
    const fetcher = fetchStub(() => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetcher);
    await expect(deleteArtifact('art-0001')).resolves.toBeUndefined();
    expect(fetcher.mock.calls[0][0]).toBe(`${origin}/artifacts/art-0001`);
    expect((fetcher.mock.calls[0][1] as RequestInit).method).toBe('DELETE');
  });

  it('makes safe names to save under', () => {
    expect(safeDownloadName('report.pdf')).toBe('report.pdf');
    expect(safeDownloadName('C:\\Users\\x\\scan 1.png')).toBe('scan 1.png');
    expect(safeDownloadName('../../.hidden')).toBe('hidden');
    expect(safeDownloadName('a<b>:c?.pdf')).toBe('a_b__c_.pdf');
    expect(safeDownloadName('')).toBe('document');
    expect(safeDownloadName('x'.repeat(300))).toHaveLength(255);
  });
});

describe('task document exports (contract 5.3)', () => {
  it('downloads Brief as DOCX and Packet as HTML from the export route and names the files', async () => {
    const fetcher = fetchStub(() => new Response('PK', { status: 200 }));
    vi.stubGlobal('fetch', fetcher);
    const save = vi.fn();
    await tasksApi.exportDocument('a1b2c3d4-e5f6-4a00-8000-000000000001', 'docx', save);
    await tasksApi.exportDocument('a1b2c3d4-e5f6-4a00-8000-000000000001', 'html', save);
    expect(fetcher.mock.calls.map((call) => call[0])).toEqual([
      `${origin}/tasks/a1b2c3d4-e5f6-4a00-8000-000000000001/export?format=docx`,
      `${origin}/tasks/a1b2c3d4-e5f6-4a00-8000-000000000001/export?format=html`,
    ]);
    expect(keyless(fetcher.mock.calls[0]).get('Accept')).toBe('*/*');
    expect(save.mock.calls.map((call) => call[1])).toEqual(['task-a1b2c3d4-brief.docx', 'task-a1b2c3d4-packet.html']);
    expect(taskExportFileName('x/y', 'html')).toBe('task-x_y-packet.html');
  });

  it('reports the server refusal while document tools are switched off', async () => {
    vi.stubGlobal(
      'fetch',
      fetchStub(() => json({ detail: 'Document tools are switched off on this server.', code: 'feature_disabled' }, 503)),
    );
    await expect(tasksApi.exportDocument('task-1', 'docx', vi.fn())).rejects.toMatchObject({
      status: 503,
      message: 'Document tools are switched off on this server.',
    });
  });
});

describe('ExportFormats (static render)', () => {
  // Before GET /documents/runtime answers (never, in a static render).
  const html = renderToStaticMarkup(<ExportFormats taskId="task-1" />);

  it('shows Brief as DOCX and Packet as HTML, then Brief as PDF, which waits for the runtime check', () => {
    const labels = [...html.matchAll(/<button[^>]*>(?:<span[^>]*>.*?<\/span>)?([^<]+)<\/button>/g)].map((match) => match[1]);
    expect(labels).toEqual(['Brief as DOCX', 'Packet as HTML', 'Brief as PDF']);
    expect(html).toMatch(/<button[^>]*id="export-brief-docx"[^>]*>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*id="export-brief-docx"/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*id="export-packet-html"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*id="export-brief-pdf"[^>]*aria-describedby="brief-pdf-reason"[^>]*>/);
    expect(html).toContain(
      '<span id="brief-pdf-reason" class="text-sm text-surface-400">Checking whether the document container is available…</span>',
    );
    // The step 1a reason is gone.
    expect(html).not.toContain('coming in the next step');
    expect(html).toContain('role="group" aria-label="Document formats"');
  });
});

describe('DocumentsPanel (static render)', () => {
  const items = [view(), view({ id: 'art-0002', original_name: 'held.docx', media_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: 3 * 1024 * 1024, status: 'quarantined' })];

  it('gives a task editor Upload document, a keyboard-reachable drop zone, the list, Download and Delete', () => {
    const html = renderToStaticMarkup(<DocumentsPanel taskId="task-1" canEdit initialItems={items} />);
    expect(html).toMatch(/<h3 id="documents-title" tabindex="-1"[^>]*>Documents<\/h3>/);
    expect(html).toMatch(/<button[^>]*id="documents-upload"[^>]*>(?:<span[^>]*>.*?<\/span>)?Upload document<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*id="documents-upload"/);
    // The drop zone is a native file input: focusable with Tab, opened with Enter or Space.
    expect(html).toMatch(
      /<input id="documents-drop-input" type="file" accept="\.pdf,\.docx,\.png,\.jpg,\.jpeg,\.tif,\.tiff,\.webp" aria-labelledby="documents-drop-text" aria-describedby="documents-drop-hint"/,
    );
    expect(html).not.toMatch(/<input[^>]*tabindex="-1"[^>]*type="file"/);
    expect(text(html)).toContain('Drop a file here, or select this area to choose one.');
    expect(text(html)).toContain('PDF, DOCX, PNG, JPEG, TIFF or WebP, up to 25 MB.');
    // Name, type, size, pages (a dash before a read) and status for each document.
    const rows = text(html);
    expect(rows).toContain('site-survey.pdf Type PDF Size 12 KB Pages — Status Stored');
    expect(rows).toContain('held.docx Type DOCX Size 3.0 MB Pages — Status Quarantined');
    expect(html).toMatch(/<button[^>]*aria-label="Download site-survey.pdf"[^>]*>(?:<span[^>]*>.*?<\/span>)?Download<\/button>/);
    expect(html).toMatch(/<button[^>]*aria-label="Delete site-survey.pdf"[^>]*>(?:<span[^>]*>.*?<\/span>)?Delete<\/button>/);
    // A file that is not stored cannot be downloaded or read; its status says why.
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Download held.docx" aria-describedby="document-status-art-0002"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Read held.docx" aria-describedby="document-status-art-0002"/);
    expect(html).toMatch(/<dd id="document-status-art-0002" class="text-rose-300">Quarantined<\/dd>/);
    // Step 1b: the container actions are listed by type; the intro says where they run. Never green.
    expect(text(html)).toContain(CONTAINER_NOTE);
    expect(CONTAINER_NOTE).not.toContain('coming in the next step');
    expect(html).not.toMatch(/emerald|green/);
    expect(html).not.toContain(READ_ONLY_NOTE.replace("'", '&#x27;'));
  });

  it('shows a reader (a mentor) the list and Download, no Delete, and says who can change it', () => {
    const html = renderToStaticMarkup(<DocumentsPanel taskId="task-1" canEdit={false} initialItems={items} />);
    expect(html).not.toContain('Upload document');
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain('>Delete</button>');
    expect(html).toContain('>Download</button>');
    expect(text(html)).toContain("Only this task's creator and assigned builder can upload or delete documents.");
  });

  it('disables Upload document and Delete on an archived task, with the page reason (review finding F4)', () => {
    const html = renderToStaticMarkup(<DocumentsPanel taskId="task-1" canEdit archived initialItems={items} />);
    expect(ARCHIVED_NOTE).toBe('Restore the archived task first.');
    expect(html).toMatch(/<p id="documents-archived"[^>]*>Restore the archived task first\.<\/p>/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*id="documents-upload"[^>]*aria-describedby="documents-archived"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Delete site-survey\.pdf"[^>]*aria-describedby="documents-archived"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Delete held\.docx"[^>]*aria-describedby="documents-archived"/);
    // No drop zone while archived; a stored document can still be downloaded.
    expect(html).not.toContain('type="file"');
    expect(html).toMatch(/<button(?![^>]*disabled="")[^>]*aria-label="Download site-survey\.pdf"/);
  });

  it('says when no document is stored, and shows a candidate only a note', () => {
    expect(text(renderToStaticMarkup(<DocumentsPanel taskId="task-1" canEdit initialItems={[]} />))).toContain(EMPTY_TEXT);
    // A candidate sees no filter, no rows and no reasons: only the note.
    const candidate = renderToStaticMarkup(<DocumentsPanel taskId="task-1" canEdit={false} candidate initialItems={items} />);
    expect(text(candidate).trim()).toBe(CANDIDATE_NOTE);
    // Before the first answer the list says it is loading.
    expect(text(renderToStaticMarkup(<DocumentsPanel taskId="task-1" canEdit />))).toContain('Loading documents…');
  });

  it('confirms a delete in a modal dialog with Cancel and Delete document', () => {
    const html = renderToStaticMarkup(
      <DeleteDocumentDialog item={view()} busy={false} error="Not deleted: Only the builder owner or assigned builder can edit this task" onConfirm={vi.fn()} onClose={vi.fn()} />,
    );
    expect(html).toMatch(/role="dialog" aria-modal="true" aria-labelledby="delete-document-dialog-title"/);
    expect(html).toContain('>Delete site-survey.pdf?</h2>');
    expect(html).toMatch(/<p role="alert"[^>]*>Not deleted: Only the builder owner or assigned builder can edit this task<\/p>/);
    expect(html).toMatch(/>Cancel<\/button>/);
    expect(html).toMatch(/>(?:<span[^>]*>.*?<\/span>)?Delete document<\/button>/);
  });
});

describe('document list wording', () => {
  it('names types, sizes and statuses plainly, and never in a success tone', () => {
    expect(documentTypeLabel('application/pdf')).toBe('PDF');
    expect(documentTypeLabel('image/webp')).toBe('WebP');
    expect(documentTypeLabel('text/html; charset=utf-8')).toBe('HTML');
    expect(documentTypeLabel('application/x-unknown')).toBe('application/x-unknown');
    expect(documentTypeLabel('')).toBe('Unknown type');
    expect([0, 1, 980, 1024, 12700, 26214400].map(sizeText)).toEqual(['0 bytes', '1 byte', '980 bytes', '1.0 KB', '12 KB', '25 MB']);
    expect(['ready', 'pending', 'failed', 'quarantined', 'new_state'].map((status) => documentStatus(status))).toEqual([
      { text: 'Stored', tone: 'neutral' },
      { text: 'Pending', tone: 'neutral' },
      { text: 'Failed', tone: 'error' },
      { text: 'Quarantined', tone: 'error' },
      { text: 'New state', tone: 'neutral' },
    ]);
  });
});
