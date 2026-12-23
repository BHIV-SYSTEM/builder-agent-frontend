// WS7 document tools in a real browser against the backend's browser fixture: real HTTP, a migrated
// SQLite database and the backend's blob store in a disposable folder (ARTIFACT_STORE_ROOT, set by
// browser_smoke.mjs).
//
// Step 1a (AT-WS7-17): Brief as DOCX and Packet as HTML are built by the API process from the
// task's own records; uploads, download and delete in the Documents tab.
// Step 1b (AT-WS7-10, AT-WS7-17 updated, D1): document jobs run in the backend's LABELLED OFFLINE
// TEST DOUBLE (BHIV_BROWSER_DOCUMENTS=double, the default): it never opens the input and returns
// fixed fixture outputs that say so, with evidence.origin offline_test_double. No document
// container runs here and nothing is sent to a model. Then the API is restarted with
// BHIV_BROWSER_DOCUMENTS=double_slow (the same double, but each job waits about 4 s) to press
// Cancel on a running job and to type during an import (review fixes G31, G23 and G28). At the
// end it is restarted with BHIV_BROWSER_DOCUMENTS=unavailable (a runner whose docker executable
// does not exist, so the preflight fails for real; the user's Docker is never touched) to check
// the runtime reason.
// The task, the projects, the PDF and the DOCX are synthetic fixtures made here.
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';

/** The Content-Security-Policy every HTML export carries (Stage 2 part 1 contract 5.3). */
export const PACKET_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
const FIXTURE_NAME = 'documents-fixture.pdf';
const DOCX_NAME = 'documents-fixture.docx';
// Exact texts (contract 7 and 13, integrator decisions C1 and C2, the backend's runtime reasons).
const DONE_DOUBLE = 'Done (offline test double)';
const DOUBLE_LABEL = 'Made by the offline test double: fixed test text, not a reading, conversion or OCR of your document.';
const DOUBLE_NOTE = 'Offline test double: this is a fixed test fixture, not a reading, conversion or OCR of your document.';
const PROMPT_NOTE = 'Document prompts need the agent runtime (WS0). Use the buttons for now.';
const UNAVAILABLE = 'The document container is not available (Docker is not running or not reachable).';
// Review fixes G27 and G23 (src/components/docs/jobs.ts and EditorDocActions.tsx).
const DOUBLE_RUNTIME_NOTE =
  'This server runs document jobs in the offline test double, not the document container: every result is fixed test text.';
const CONTAINER_SENTENCE = 'network-off document container';
const IMPORT_DIRTY_REASON = 'Save your edits first: Import document opens the new file.';
const CANCEL_NAME = 'cancel-fixture.pdf';
const SLOW_IMPORT_NAME = 'slow-import-fixture.docx';
/** A valid 1 x 1 PNG (the host checks only its magic bytes; the double never opens it). */
const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** A small valid one-page PDF. ASCII only, so string offsets are the byte offsets of the xref table. */
export function fixturePdf(line) {
  const stream = `BT /F1 18 Tf 72 720 Td (${line}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const at = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

/** The list's size wording (src/components/docs/format.ts sizeText) for files under 10 KB. */
const sizeText = (bytes) => (bytes < 1024 ? `${bytes} bytes` : `${(bytes / 1024).toFixed(1)} KB`);

function crc32(bytes) {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

/**
 * A minimal DOCX: a stored (uncompressed) ZIP whose central directory lists [Content_Types].xml,
 * _rels/.rels and word/document.xml, which is what the host pre-check asks for. The offline double
 * never opens it.
 */
export function fixtureDocx(line) {
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const parts = [
    [
      '[Content_Types].xml',
      `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    ],
    [
      '_rels/.rels',
      `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    ],
    [
      'word/document.xml',
      `${xml}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${line}</w:t></w:r></w:p></w:body></w:document>`,
    ],
  ].map(([name, text]) => ({ name: Buffer.from(name, 'utf8'), data: Buffer.from(text, 'utf8') }));
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const part of parts) {
    const crc = crc32(part.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(part.data.length, 18);
    local.writeUInt32LE(part.data.length, 22);
    local.writeUInt16LE(part.name.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(part.data.length, 20);
    central.writeUInt32LE(part.data.length, 24);
    central.writeUInt16LE(part.name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, part.name, part.data);
    centrals.push(central, part.name);
    offset += local.length + part.name.length + part.data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

export async function runDocumentsWorkflow({ page, api, until, uiBase, token, temporary, evidenceDir, results, restartApi }) {
  const downloads = path.join(temporary, 'documents-downloads');
  await fs.mkdir(downloads, { recursive: true });
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  // Each check waits for ONE new or rewritten finished file (Chrome writes `<name>.crdownload` until a
  // download completes, and the DevTools download behaviour overwrites a file of the same name).
  const savedNames = async () => {
    const names = await fs.readdir(downloads);
    const stamps = await Promise.all(names.map(async (name) => [name, (await fs.stat(path.join(downloads, name))).mtimeMs]));
    return new Map(stamps);
  };
  const waitSaved = async (before, extension, label) => {
    let name = null;
    await until(
      async () => {
        const now = await savedNames();
        const fresh = [...now].filter(([item, stamp]) => item.endsWith(extension) && (!before.has(item) || stamp > before.get(item)));
        if (fresh.length !== 1) return false;
        name = fresh[0][0];
        return true;
      },
      label,
      30000,
    );
    return { name, bytes: await fs.readFile(path.join(downloads, name)) };
  };
  const activeId = () => page.evaluate(() => document.activeElement?.id ?? '');
  const activeText = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
  const textOf = (selector) => page.evaluate((target) => document.querySelector(target)?.textContent.replace(/\s+/g, ' ').trim() ?? '', selector);
  const waitTextIn = (selector, value, label, timeout = 30000) =>
    until(async () => (await textOf(selector)).includes(value), label ?? `${selector} shows ${value}`, timeout);
  // Trusted clicks (real mouse events through the DevTools protocol), as a person presses a button.
  const buttonState = (label) =>
    page.evaluate((text) => {
      const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
      if (!button) return null;
      const reasonId = button.getAttribute('aria-describedby');
      return { disabled: button.disabled, reason: reasonId ? (document.getElementById(reasonId)?.textContent.trim() ?? '') : '' };
    }, label);
  const press = async (label) => {
    await until(async () => (await buttonState(label))?.disabled === false, `button ready: ${label}`);
    const handle = await page.evaluateHandle(
      (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === text && !b.disabled),
      label,
    );
    await handle.asElement().click();
    await handle.dispose();
  };
  const pressSelector = async (selector) => {
    const handle = await page.waitForSelector(selector, { visible: true });
    await handle.click();
    await handle.dispose();
  };
  /** Presses Tab (or Shift+Tab) until the element with this id has focus, at most `limit` times. */
  const tabTo = async (id, { back = false, limit = 12 } = {}) => {
    for (let step = 0; step < limit && (await activeId()) !== id; step += 1) {
      if (back) await page.keyboard.down('Shift');
      await page.keyboard.press('Tab');
      if (back) await page.keyboard.up('Shift');
    }
    assert.equal(await activeId(), id, `${id} is reached with ${back ? 'Shift+Tab' : 'Tab'}`);
  };
  const listed = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('#documents-list li[data-artifact-id]')].map((item) => ({
        id: item.getAttribute('data-artifact-id'),
        name: item.querySelector('p')?.textContent.trim() ?? '',
        facts: [...item.querySelectorAll('dl dd')].map((dd) => dd.textContent.trim()),
        text: item.textContent.replace(/\s+/g, ' ').trim(),
      })),
    );
  // Console warnings and errors, to explain a file chooser that does not open (for example Chrome's
  // "File chooser dialog can only be shown with a user activation.").
  const consoleLines = [];
  page.on('console', (message) => {
    consoleLines.push(`${message.type()}: ${message.text()}`);
  });
  /**
   * Enter on the focused control opens the file chooser; the file is chosen there. The wait starts
   * first, and one round trip on the page's session lets the browser switch file chooser
   * interception on before the key is pressed (otherwise headless Chrome may drop the chooser).
   */
  const chooseWithEnter = async (filePath, label) => {
    const chooser = page.waitForFileChooser({ timeout: 10000 });
    chooser.catch(() => undefined);
    try {
      await page.evaluate(() => true);
      await page.keyboard.press('Enter');
      await (await chooser).accept([filePath]);
    } catch (error) {
      const activation = await page.evaluate(() => JSON.stringify({ active: navigator.userActivation?.isActive, has: navigator.userActivation?.hasBeenActive }));
      throw new Error(`${label}: ${error.message}; focus on #${await activeId()}; user activation ${activation}; console: ${consoleLines.slice(-8).join(' | ') || 'nothing'}`);
    }
  };
  // Every POST the page sends from here on (D1: the document commands must send nothing).
  const posts = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') posts.push({ url: request.url(), body: request.postData() ?? '' });
  });
  const postsTo = (fragment) => posts.filter((item) => item.url.includes(fragment));
  // Every read of GET /documents/runtime (G30: Check again reads it again).
  const runtimeReads = [];
  page.on('request', (request) => {
    if (request.method() === 'GET' && request.url().endsWith('/documents/runtime')) runtimeReads.push(request.url());
  });

  await page.evaluate((value) => sessionStorage.setItem('bhiv_auth_token', value), token);
  const task = await api('/tasks', {
    method: 'POST',
    body: JSON.stringify({
      title: 'Documents fixture <script>window.documentsFixtureRan = true</script>',
      description: 'Synthetic task for the document tools check.',
      owner: 'Fixture builder',
      module_ids: ['builder-workflow'],
    }),
  });
  const taskPage = `${uiBase}/?documents=1#/tasks/${task.id}`;
  await page.goto(taskPage);
  await page.waitForSelector('#station-handover');

  // ------------------------------------------------------------------ Hand-over exports (double mode)
  const exportAnswer = (format) =>
    page.waitForResponse(
      (response) =>
        response.url().endsWith(`/tasks/${task.id}/export?format=${format}`) && response.request().method() === 'GET',
      { timeout: 30000 },
    );
  let before = await savedNames();
  const [docxAnswer] = await Promise.all([exportAnswer('docx'), press('Brief as DOCX')]);
  assert.equal(docxAnswer.status(), 200, 'the DOCX export answered 200');
  const docx = await waitSaved(before, '.docx', 'Brief as DOCX saved');
  assert.equal(docx.bytes.subarray(0, 2).toString('latin1'), 'PK', `${docx.name} starts with PK (a ZIP container)`);
  assert.match(docx.name, /^task-[A-Za-z0-9_-]{1,8}-brief\.docx$/);
  results.push('documents: Brief as DOCX downloads a DOCX file whose bytes start with PK');

  before = await savedNames();
  const [htmlAnswer] = await Promise.all([exportAnswer('html'), press('Packet as HTML')]);
  assert.equal(htmlAnswer.status(), 200, 'the HTML export answered 200');
  const packet = await waitSaved(before, '.html', 'Packet as HTML saved');
  assert.match(packet.name, /^task-[A-Za-z0-9_-]{1,8}-packet\.html$/);
  // Parsed (never run) by the browser's own HTML parser, so attribute quoting does not matter.
  const parsed = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'text/html');
    return {
      csp: doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? null,
      scripts: doc.querySelectorAll('script').length,
      handlers: [...doc.querySelectorAll('*')].some((element) =>
        [...element.attributes].some((attribute) => attribute.name.toLowerCase().startsWith('on')),
      ),
    };
  }, packet.bytes.toString('utf8'));
  assert.deepEqual(parsed, { csp: PACKET_CSP, scripts: 0, handlers: false }, 'the packet carries the CSP meta and no script');
  assert.ok(!/<script/i.test(packet.bytes.toString('utf8')), 'the <script> in the task title is escaped in the packet');
  assert.equal(await page.evaluate(() => window.documentsFixtureRan), undefined, 'the title never ran in the page');
  results.push('documents: Packet as HTML downloads one HTML file with the CSP meta tag and no script (a <script> title is escaped)');

  // Brief as PDF (step 1b, D4 and C3): generated by the labelled double from the task brief, polled, downloaded.
  before = await savedNames();
  await press('Brief as PDF');
  await waitTextIn('#brief-pdf-status', `Brief as PDF: ${DONE_DOUBLE}`, 'Brief as PDF done by the double');
  assert.ok((await textOf('#brief-pdf-status')).includes(DOUBLE_LABEL), 'the double is labelled beside Brief as PDF');
  const briefPdf = await waitSaved(before, '.pdf', 'Brief as PDF saved');
  assert.equal(briefPdf.bytes.subarray(0, 5).toString('latin1'), '%PDF-', `${briefPdf.name} starts with %PDF-`);
  assert.match(briefPdf.name, /^task-[A-Za-z0-9_-]{1,8}-brief\.pdf$/);
  const generated = postsTo('/documents/generate');
  assert.equal(generated.length, 1, 'one generate request');
  assert.deepEqual(JSON.parse(generated[0].body), { format: 'pdf', source: { task_brief: task.id } }, 'Brief as PDF has no task or project scope (C3)');
  // The PDF is the caller's own temporary document: the task's Documents list stays empty.
  assert.equal((await api(`/artifacts?task_id=${encodeURIComponent(task.id)}`)).items.length, 0, 'Brief as PDF adds nothing to the task list');
  results.push(`documents: Brief as PDF (offline test double) shows "${DONE_DOUBLE}" with the double's label and downloads bytes starting with %PDF-; no task scope`);

  // ------------------------------------------------------------------ Documents panel, keyboard only (1a)
  // From the selected records tab, ArrowRight moves along the tabs: History & provenance, then
  // Documents. (End now chooses the Spec tab of WS15, the last tab, and would mount its panel.) Tab
  // reaches Upload document; Enter opens the file chooser.
  await page.focus('#tab-records');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await until(
    () =>
      page.evaluate(
        () =>
          document.getElementById('tab-documents')?.getAttribute('aria-selected') === 'true' &&
          document.activeElement?.id === 'tab-documents',
      ),
    'Documents tab chosen with the keyboard',
  );
  await page.waitForSelector('#documents-upload:not([disabled])');
  await until(() => page.evaluate(() => document.getElementById('documents-refresh')?.disabled === false), 'documents listed');
  assert.deepEqual(await listed(), [], 'a new task has no documents');
  // G27: on the double's server the panel names the double INSTEAD of the container, never both.
  await until(async () => (await textOf('#documents-title + p')) === DOUBLE_RUNTIME_NOTE, 'the panel names the offline double runtime');
  assert.equal(
    await page.evaluate((sentence) => document.body.innerText.includes(sentence), CONTAINER_SENTENCE),
    false,
    'the container sentence is not shown while the double runs',
  );
  await tabTo('documents-upload', { limit: 6 });
  const pdfBytes = fixturePdf('Documents fixture');
  const pdfPath = path.join(temporary, FIXTURE_NAME);
  await fs.writeFile(pdfPath, pdfBytes);
  await chooseWithEnter(pdfPath, 'Upload document (PDF)');
  await until(async () => (await listed()).some((item) => item.name === FIXTURE_NAME), 'uploaded PDF listed', 30000);
  const [row] = await listed();
  assert.deepEqual(row.facts, ['PDF', sizeText(pdfBytes.length), '—', 'Stored'], 'the list shows type, size, pages and status');
  const stored = await api(`/artifacts?task_id=${encodeURIComponent(task.id)}`);
  assert.equal(stored.items.length, 1);
  assert.equal(stored.items[0].id, row.id);
  assert.equal(stored.items[0].media_type, 'application/pdf');
  assert.equal(stored.items[0].bytes, pdfBytes.length);
  assert.equal(stored.items[0].status, 'ready');
  results.push('documents: Upload document is reached and used with the keyboard only; the PDF is listed with its type, size, pages and status');
  await page.screenshot({ path: path.join(evidenceDir, 'documents-panel.png') });

  before = await savedNames();
  await pressSelector(`#document-download-${row.id}`);
  const downloaded = await waitSaved(before, '.pdf', 'uploaded PDF downloaded');
  assert.equal(downloaded.name, FIXTURE_NAME);
  assert.ok(downloaded.bytes.equals(pdfBytes), 'the downloaded PDF has exactly the uploaded bytes');
  results.push('documents: the uploaded PDF downloads with its stored name and exactly its bytes');

  // ------------------------------------------------------------------ Delete, confirmed in a dialog
  await pressSelector(`#document-delete-${row.id}`);
  await page.waitForSelector('#delete-document-dialog');
  await press('Delete document');
  await until(() => page.evaluate(() => !document.querySelector('#delete-document-dialog')), 'delete dialog closed');
  await until(async () => (await listed()).length === 0, 'deleted PDF left the list');
  await until(async () => (await activeId()) === 'documents-upload', 'focus back on Upload document after the delete');
  assert.equal((await api(`/artifacts?task_id=${encodeURIComponent(task.id)}`)).items.length, 0, 'the server lists no documents after Delete');
  results.push('documents: Delete, confirmed in a dialog, removes the document from the list and the server; focus returns to Upload document');

  // ------------------------------------------------------------------ AT-WS7-10: DOCX, Read, Convert to Markdown, keyboard only
  const docxBytes = fixtureDocx('Documents fixture DOCX');
  const docxPath = path.join(temporary, DOCX_NAME);
  await fs.writeFile(docxPath, docxBytes);
  assert.equal(await activeId(), 'documents-upload');
  await chooseWithEnter(docxPath, 'Upload document (DOCX)');
  await until(async () => (await listed()).some((item) => item.name === DOCX_NAME), 'uploaded DOCX listed', 30000);
  const docxRow = (await listed()).find((item) => item.name === DOCX_NAME);
  assert.deepEqual(docxRow.facts, ['DOCX', sizeText(docxBytes.length), '—', 'Stored'], 'the DOCX is listed with its type, size, pages and status');
  // Tab order after Upload document: Refresh, the drop zone, the filter, then the DOCX row's Read.
  await tabTo(`document-read-${docxRow.id}`);
  await page.keyboard.press('Enter');
  await waitTextIn(`#document-job-${docxRow.id}`, `Read: ${DONE_DOUBLE}`, 'Read done by the double');
  assert.ok((await textOf(`#document-job-${docxRow.id}`)).includes(DOUBLE_LABEL), 'the Read job is labelled as the double');
  await until(async () => (await activeId()) === `document-reader-title-${docxRow.id}`, 'the reader heading takes focus');
  await waitTextIn(`#document-reader-${docxRow.id} [data-testid="document-manifest"]`, 'Pages2', 'the manifest is shown');
  const manifestText = await textOf(`#document-reader-${docxRow.id} [data-testid="document-manifest"]`);
  assert.ok(manifestText.startsWith('Typeoffline_test_double'), `the manifest names the double (${manifestText})`);
  await waitTextIn(`#document-reader-text-${docxRow.id}`, 'Offline test double, page 1.', 'the paged text is shown');
  assert.ok((await textOf(`#document-reader-${docxRow.id}`)).includes(DOUBLE_LABEL), 'the reader labels the double');
  assert.match(await textOf(`#document-reader-${docxRow.id} [data-testid="document-token-estimate"]`), /^Token estimate: \d+ \(characters ÷ 4\)/);
  const readState = await api(`/artifacts/${docxRow.id}`);
  assert.equal(readState.extracted, true, 'the server stored the text');
  assert.equal(readState.pages, 2, 'the double manifest has two pages');
  await page.screenshot({ path: path.join(evidenceDir, 'documents-reader.png') });
  // Close reader is the next stop after the heading; focus returns to Read.
  await page.keyboard.press('Tab');
  assert.equal(await activeText(), 'Close reader');
  await page.keyboard.press('Enter');
  await until(async () => (await activeId()) === `document-read-${docxRow.id}`, 'focus back on Read after Close reader');
  assert.equal(await page.$(`#document-reader-${docxRow.id}`), null, 'the reader closed');
  await until(async () => (await listed()).find((item) => item.id === docxRow.id)?.facts[2] === '2', 'the list shows the pages after Read');
  results.push(`documents: Read (keyboard) runs extract in the offline test double ("Read: ${DONE_DOUBLE}"), then the reader shows the manifest and the paged text, labelled as the double`);

  await page.keyboard.press('Tab');
  assert.equal(await activeId(), `document-convert-${docxRow.id}`, 'Tab reaches Convert to Markdown');
  await page.keyboard.press('Enter');
  await waitTextIn(`#document-job-${docxRow.id}`, `Convert to Markdown: ${DONE_DOUBLE}`, 'Convert to Markdown done by the double');
  await until(async () => (await listed()).some((item) => item.name === 'documents-fixture.md'), 'the converted Markdown is listed', 30000);
  const output = (await listed()).find((item) => item.name === 'documents-fixture.md');
  assert.deepEqual(output.facts, ['Markdown', sizeText(`# Offline test double\n\n${DOUBLE_NOTE}\n`.length), '—', 'Stored', 'Converted'], output.text);
  assert.ok(output.text.includes(`From ${DOCX_NAME}`), output.text);
  assert.ok(output.text.includes(DOUBLE_LABEL), 'the converted output is labelled as the double (C2)');
  await until(async () => (await activeId()) === `document-convert-${docxRow.id}`, 'focus back on Convert to Markdown after the job');
  await tabTo(`document-download-${output.id}`, { back: true });
  before = await savedNames();
  await page.keyboard.press('Enter');
  const markdown = await waitSaved(before, '.md', 'converted Markdown saved');
  assert.equal(markdown.name, 'documents-fixture.md');
  assert.equal(markdown.bytes.toString('utf8'), `# Offline test double\n\n${DOUBLE_NOTE}\n`, "the output is the double's fixed text");
  await page.screenshot({ path: path.join(evidenceDir, 'documents-convert.png') });
  results.push(`documents: AT-WS7-10 keyboard only: a DOCX uploaded, Read, Convert to Markdown ("${DONE_DOUBLE}"), the output listed "From ${DOCX_NAME}" with the double's label, and downloaded with the double's fixed text`);

  // ------------------------------------------------------------------ the ui commands on the task page (D1)
  const box = '[data-testid="task-command-bar"] input[role="combobox"]';
  // Clears the box with the keyboard (Ctrl+A, Backspace), types the command and presses Enter.
  const typeCommand = async (value) => {
    await page.focus(box);
    await page.keyboard.down('Control');
    await page.keyboard.press('KeyA');
    await page.keyboard.up('Control');
    await page.keyboard.press('Backspace');
    assert.equal(await page.$eval(box, (input) => input.value), '', 'the command box is empty before typing');
    await page.type(box, value);
    await page.keyboard.press('Enter');
  };
  await page.click('#tab-records');
  const sentBefore = posts.length;
  await typeCommand('/ocr');
  await until(
    () =>
      page.evaluate(
        () =>
          document.getElementById('tab-documents')?.getAttribute('aria-selected') === 'true' &&
          document.getElementById('documents-filter')?.value === 'images_pdfs' &&
          document.activeElement?.id === 'documents-title',
      ),
    '/ocr opens Documents filtered to images and PDFs, with focus on its heading',
  );
  // The filter hides the DOCX and its Markdown (neither is an image or a PDF, nor made from one).
  await until(() => page.evaluate(() => document.body.innerText.includes('No listed document matches this filter.')), 'the filter hides the DOCX');
  assert.equal((await listed()).length, 0, 'no image or PDF is listed');
  await typeCommand('/pdf export the plan');
  await waitTextIn('[data-testid="task-command-bar"]', PROMPT_NOTE, 'the prompt note is shown');
  assert.equal(await page.$eval('#documents-filter', (select) => select.value), 'pdf', '/pdf filters to PDF');
  assert.equal(await page.$eval(box, (input) => input.value), '/pdf export the plan', 'the unused prompt stays in the box');
  await typeCommand('/docx');
  await until(async () => (await listed()).map((item) => item.name).join() === `documents-fixture.md,${DOCX_NAME}`, '/docx lists the DOCX and what was made from it');
  const sentByCommands = posts.slice(sentBefore);
  assert.deepEqual(sentByCommands, [], `the document commands sent nothing (${JSON.stringify(sentByCommands)})`);
  results.push('documents: /ocr, /pdf and /docx in the task bar open the Documents tab filtered, focus its heading and send nothing; a prompt shows the WS0 note');

  // ------------------------------------------------------------------ an image: Read (manifest), OCR, and its OCR text
  const pngPath = path.join(temporary, 'scan-fixture.png');
  await fs.writeFile(pngPath, Buffer.from(PNG_1X1, 'base64'));
  await page.focus('#documents-upload');
  await chooseWithEnter(pngPath, 'Upload document (PNG)');
  await until(async () => (await listed()).some((item) => item.name === 'scan-fixture.png'), 'uploaded PNG listed', 30000);
  assert.equal(await page.$eval('#documents-filter', (select) => select.value), 'all', 'an upload hidden by the DOCX filter clears it');
  const png = (await listed()).find((item) => item.name === 'scan-fixture.png');
  await pressSelector(`#document-read-${png.id}`);
  await waitTextIn(`#document-job-${png.id}`, `Read: ${DONE_DOUBLE}`, 'image Read (manifest) done by the double');
  await waitTextIn(`#document-reader-${png.id}`, 'An image has no text layer here. Use OCR', 'the image reader points to OCR');
  await press('Close reader');
  await pressSelector(`#document-ocr-${png.id}`);
  await waitTextIn(`#document-job-${png.id}`, `OCR: ${DONE_DOUBLE}`, 'OCR done by the double');
  await until(async () => (await listed()).some((item) => item.name === 'scan-fixture-ocr.txt'), 'the OCR text is listed', 30000);
  const ocrText = (await listed()).find((item) => item.name === 'scan-fixture-ocr.txt');
  assert.equal(ocrText.facts[4], 'OCR text', ocrText.text);
  assert.ok(ocrText.text.includes('From scan-fixture.png'), ocrText.text);
  assert.ok(ocrText.text.includes(DOUBLE_LABEL), 'the OCR text made by the double carries its label (C2)');
  assert.ok(!ocrText.text.includes('RapidOCR'), 'the double never shows the container OCR label (C2)');
  await pressSelector(`#document-read-${ocrText.id}`);
  await waitTextIn(`#document-reader-text-${ocrText.id}`, 'Offline test double: fixed OCR fixture text.', 'the OCR text reads in the reader');
  await press('Close reader');
  results.push(`documents: an image: Read stores its manifest and the reader points to OCR; OCR ("${DONE_DOUBLE}") lists "scan-fixture-ocr.txt" From the image with the double's label (never the RapidOCR label), and its text reads in the reader`);

  // ------------------------------------------------------------------ the Workspace box refuses them locally
  const project = await api('/projects', { method: 'POST', body: JSON.stringify({ name: 'Documents editor fixture' }) });
  await api(`/projects/${project.id}/files`, {
    method: 'POST',
    body: JSON.stringify({ name: 'notes.md', path: '/notes.md', content: '# Fixture notes\n\nExported from the Editor.\n', language: 'markdown' }),
  });
  await page.evaluate((id) => sessionStorage.setItem('bhiv_active_project_id', id), project.id);
  await page.goto(`${uiBase}/?documents=2#/workspace`);
  await page.waitForSelector('textarea[aria-label="Build instruction"]');
  await until(
    async () => (await page.$eval('select[aria-label="Active project"]', (s) => s.value).catch(() => '')) === project.id,
    'documents fixture project selected',
  );
  const workspaceBefore = posts.length;
  await page.evaluate(() => {
    const element = document.querySelector('textarea[aria-label="Build instruction"]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(element, '/pdf export the plan');
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await press('Submit');
  await waitTextIn('[data-testid="workspace-command-result"]', '/pdf works on a task page (its Documents tab) or in the Code Editor. Nothing was sent.', 'the Workspace refuses /pdf');
  assert.ok((await textOf('[data-testid="workspace-command-result"]')).includes(PROMPT_NOTE));
  assert.deepEqual(posts.slice(workspaceBefore), [], 'the Workspace sent nothing for /pdf');
  results.push('documents: /pdf in the Builder Workspace box is refused in the browser with a plain reason and the WS0 note; nothing was sent');

  // ------------------------------------------------------------------ the Editor: Export as PDF and Import document
  await page.goto(`${uiBase}/?documents=3#/editor`);
  await pressSelector('button[title="/notes.md"]');
  await waitTextIn('#editor-file', '/notes.md', 'notes.md open');
  assert.ok((await textOf('#editor-doc-actions')).includes('Exports use the text in the editor, unsaved edits included.'));
  before = await savedNames();
  await press('Export as PDF');
  await waitTextIn('#editor-doc-status', `Export as PDF: ${DONE_DOUBLE}`, 'Export as PDF done by the double');
  const exported = await waitSaved(before, '.pdf', 'Export as PDF saved');
  assert.equal(exported.name, 'notes.pdf');
  assert.equal(exported.bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  const exportBody = JSON.parse(postsTo('/documents/generate').at(-1).body);
  assert.deepEqual(exportBody, { format: 'pdf', source: { markdown: '# Fixture notes\n\nExported from the Editor.\n' } }, 'the open file is exported, with no scope (C3)');
  results.push(`documents: the Editor's Export as PDF (offline test double) shows "${DONE_DOUBLE}" and saves notes.pdf starting with %PDF-`);

  // Import document, keyboard only: the button, the file chooser, then the confirm dialog.
  // The actions are disabled while another one runs; Import document is enabled again after the export.
  await until(async () => (await buttonState('Import document'))?.disabled === false, 'Import document enabled');
  await page.focus('#editor-import-document');
  assert.equal(await activeId(), 'editor-import-document');
  await chooseWithEnter(docxPath, 'Import document');
  await page.waitForSelector('#import-document-dialog', { timeout: 30000 });
  assert.equal(await textOf('[data-testid="import-path"]'), '/documents-fixture.md');
  assert.ok((await textOf('[data-testid="import-preview"]')).includes(DOUBLE_NOTE), 'the preview shows the converted text as plain text');
  assert.ok((await textOf('#import-document-dialog')).includes(DOUBLE_LABEL), 'the dialog labels the double');
  // G28: the dialog says, before Add file, that Builder deletes the upload and its Markdown after this step.
  assert.equal(
    await textOf('[data-testid="import-cleanup"]'),
    `When you add the file or cancel, Builder deletes its stored copy of ${DOCX_NAME} and the converted Markdown. Only an added project file stays.`,
  );
  const projectDocuments = async () => (await api(`/artifacts?project_id=${encodeURIComponent(project.id)}`)).items;
  assert.equal((await projectDocuments()).length, 2, 'the upload and its Markdown are stored with the project while the dialog is open');
  await page.screenshot({ path: path.join(evidenceDir, 'editor-import.png') });
  for (let step = 0; step < 6 && (await activeText()) !== 'Add file'; step += 1) await page.keyboard.press('Tab');
  assert.equal(await activeText(), 'Add file', 'Add file is reached with Tab in the dialog');
  await page.keyboard.press('Enter');
  await until(() => page.evaluate(() => !document.querySelector('#import-document-dialog')), 'import dialog closed');
  await waitTextIn('#editor-file', '/documents-fixture.md', 'the imported file opens');
  const files = await api(`/projects/${project.id}/files`);
  const imported = files.find((file) => file.path === '/documents-fixture.md');
  assert.ok(imported, 'the server lists the imported file');
  assert.equal(imported.content, `# Offline test double\n\n${DOUBLE_NOTE}\n`);
  await until(async () => (await projectDocuments()).length === 0, 'Import deleted its upload and Markdown after Add file (G28)');
  results.push('documents: Import document (keyboard) uploads a DOCX to the project, converts it in the offline test double, confirms in a dialog with the path and a plain-text preview, then adds and opens /documents-fixture.md; Builder then deletes the upload and its Markdown (G28)');

  // /pdf from the palette in the Editor moves focus to the document actions.
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyK');
  await page.keyboard.up('Control');
  await page.waitForSelector('#command-palette input[role="combobox"]');
  await page.type('#command-palette input[role="combobox"]', '/pdf');
  await until(
    () => page.evaluate(() => document.querySelector('#command-palette [role="option"]')?.getAttribute('data-command') === 'pdf'),
    '/pdf listed in the palette',
  );
  await page.keyboard.press('Enter');
  await waitTextIn('#command-palette', PROMPT_NOTE, 'the palette shows the WS0 note for /pdf');
  await press('Run /pdf');
  await until(async () => (await activeId()) === 'editor-doc-actions', 'focus on the Editor document actions');
  results.push('documents: /pdf from the palette in the Editor shows the WS0 note and moves focus to the document actions');

  // ------------------------------------------------------------------ slow double: typing during an import (G23, G28)
  // The API restarts with BHIV_BROWSER_DOCUMENTS=double_slow (same database and blob store): the
  // same labelled double, but every job waits about 4 s first. Fresh files avoid the result cache,
  // whose answers are instant.
  await restartApi({ BHIV_BROWSER_DOCUMENTS: 'double_slow' });
  await page.goto(`${uiBase}/?documents=5#/editor`);
  await pressSelector('button[title="/notes.md"]');
  await waitTextIn('#editor-file', '/notes.md', 'notes.md open for the slow import');
  await until(async () => (await buttonState('Import document'))?.disabled === false, 'Import document enabled (slow double)');
  const slowDocx = path.join(temporary, SLOW_IMPORT_NAME);
  await fs.writeFile(slowDocx, fixtureDocx('Slow import fixture'));
  await page.focus('#editor-import-document');
  await chooseWithEnter(slowDocx, 'Import document (slow double)');
  await waitTextIn('#editor-doc-status', 'Import document: Running in the offline test double', 'the slow conversion runs');
  // The person keeps typing in notes.md while the conversion runs.
  const typed = 'Typed while the import ran. ';
  await page.focus('.cm-content');
  await page.keyboard.type(typed);
  await waitTextIn('#editor-save-state', 'Unsaved changes', 'the typing is an unsaved edit');
  await page.waitForSelector('#import-document-dialog', { timeout: 30000 });
  const addFile = await page.evaluate(() => {
    const button = [...document.querySelectorAll('#import-document-dialog button')].find((item) => item.textContent.trim() === 'Add file');
    const reason = button?.getAttribute('aria-describedby');
    return { disabled: button?.disabled ?? null, reason: reason ? (document.getElementById(reason)?.textContent.trim() ?? '') : '' };
  });
  assert.deepEqual(addFile, { disabled: true, reason: IMPORT_DIRTY_REASON }, 'Add file waits while notes.md has unsaved edits (G23)');
  assert.equal((await projectDocuments()).length, 2, 'the slow upload and its Markdown are stored while the dialog is open');
  await page.screenshot({ path: path.join(evidenceDir, 'editor-import-unsaved.png') });
  const cancelImport = await page.evaluateHandle(() =>
    [...document.querySelectorAll('#import-document-dialog button')].find((item) => item.textContent.trim() === 'Cancel'),
  );
  await cancelImport.asElement().click();
  await cancelImport.dispose();
  await until(() => page.evaluate(() => !document.querySelector('#import-document-dialog')), 'import dialog closed with Cancel');
  assert.equal(await textOf('#editor-file'), '/notes.md', 'notes.md stays open');
  assert.equal(await textOf('#editor-save-state'), 'Unsaved changes', 'the typed edits are kept');
  assert.ok((await page.$eval('.cm-content', (element) => element.textContent)).includes(typed.trim()), 'the editor still shows the typed text');
  await until(async () => (await projectDocuments()).length === 0, 'Cancel deleted the upload and its Markdown (G28)');
  assert.ok(!(await api(`/projects/${project.id}/files`)).some((file) => file.path === '/slow-import-fixture.md'), 'nothing was added');
  results.push('documents: typing in the Editor while Import runs (slow double) keeps the edits: Add file is disabled with the unsaved-edits reason, and Cancel deletes the upload and its Markdown (G23, G28)');

  // ------------------------------------------------------------------ slow double: Cancel on a running job (G31)
  await page.goto(`${uiBase}/?documents=6#/tasks/${task.id}`);
  await page.waitForSelector('#station-handover');
  await page.click('#tab-documents');
  await page.waitForSelector('#documents-upload:not([disabled])');
  const cancelPdf = path.join(temporary, CANCEL_NAME);
  await fs.writeFile(cancelPdf, fixturePdf('Cancel fixture'));
  await page.focus('#documents-upload');
  await chooseWithEnter(cancelPdf, 'Upload document (cancel fixture)');
  await until(async () => (await listed()).some((item) => item.name === CANCEL_NAME), 'the cancel fixture is listed', 30000);
  const cancelRow = (await listed()).find((item) => item.name === CANCEL_NAME);
  const [jobAnswer] = await Promise.all([
    page.waitForResponse((response) => response.url().endsWith('/documents/jobs') && response.request().method() === 'POST', { timeout: 30000 }),
    pressSelector(`#document-convert-${cancelRow.id}`),
  ]);
  const cancelJobId = (await jobAnswer.json()).job_id;
  await waitTextIn(`#document-job-${cancelRow.id}`, 'Convert to Markdown: Running in the offline test double', 'the slow job runs');
  await pressSelector(`#document-cancel-${cancelRow.id}`);
  await until(
    async () => (await textOf(`#document-job-${cancelRow.id}`)) === 'Convert to Markdown: Cancelled',
    'the row says exactly "Convert to Markdown: Cancelled"',
  );
  assert.equal(await page.$(`#document-cancel-${cancelRow.id}`), null, 'Cancel is gone once the job is cancelled');
  // The worker stops within about a second and records its stopped run: no output and no origin.
  let stoppedJob = null;
  await until(
    async () => {
      stoppedJob = await api(`/documents/jobs/${encodeURIComponent(cancelJobId)}`);
      return stoppedJob.evidence !== null;
    },
    'the cancelled job records its stopped run',
    15000,
  );
  assert.equal(stoppedJob.status, 'cancelled');
  assert.deepEqual(stoppedJob.outputs, [], 'the cancelled job stored no output');
  assert.equal(stoppedJob.evidence.origin, null, 'a cancelled run claims no origin');
  const taskDocuments = (await api(`/artifacts?task_id=${encodeURIComponent(task.id)}`)).items;
  assert.ok(!taskDocuments.some((item) => item.parent_artifact_id === cancelRow.id), 'no output of the cancelled job is stored');
  await pressSelector('#documents-refresh');
  await until(() => page.evaluate(() => document.getElementById('documents-refresh')?.disabled === false), 'the list is read again');
  assert.ok(!(await listed()).some((item) => item.name === 'cancel-fixture.md'), 'no output appears in the list');
  assert.equal(await textOf(`#document-job-${cancelRow.id}`), 'Convert to Markdown: Cancelled', 'the row still says "Cancelled"');
  await page.screenshot({ path: path.join(evidenceDir, 'documents-cancelled.png') });
  results.push('documents: Cancel on a running Convert to Markdown (slow double) shows exactly "Convert to Markdown: Cancelled"; the job stores no output and claims no origin, and no output appears in the list (G31)');

  // ------------------------------------------------------------------ AT-WS7-17: the container is not available
  // The API restarts with BHIV_BROWSER_DOCUMENTS=unavailable (same database and blob store).
  await restartApi({ BHIV_BROWSER_DOCUMENTS: 'unavailable' });
  await page.goto(`${uiBase}/?documents=4#/tasks/${task.id}`);
  await page.waitForSelector('#station-handover');
  before = await savedNames();
  await press('Brief as DOCX');
  const docxAgain = await waitSaved(before, '.docx', 'Brief as DOCX saved without the container');
  assert.equal(docxAgain.bytes.subarray(0, 2).toString('latin1'), 'PK');
  await until(async () => (await buttonState('Brief as PDF'))?.reason === UNAVAILABLE, 'Brief as PDF shows the runtime reason');
  assert.deepEqual(await buttonState('Brief as PDF'), { disabled: true, reason: UNAVAILABLE });
  // G30: "Check again" beside the reason reads GET /documents/runtime again; the reason stays true.
  const readsBefore = runtimeReads.length;
  await pressSelector('#brief-pdf-check');
  await until(async () => runtimeReads.length > readsBefore, 'Check again reads the runtime again');
  await until(async () => (await buttonState('Check again'))?.disabled === false, 'the check finished');
  assert.deepEqual(await buttonState('Brief as PDF'), { disabled: true, reason: UNAVAILABLE });
  await page.click('#tab-documents');
  await until(async () => (await listed()).some((item) => item.id === docxRow.id), 'documents listed again');
  await until(async () => (await page.$eval(`#document-convert-${docxRow.id}`, (b) => b.disabled)) === true, 'Convert to Markdown disabled');
  assert.equal(
    await page.$eval(`#document-convert-${docxRow.id}`, (b) => document.getElementById(b.getAttribute('aria-describedby'))?.textContent.trim()),
    UNAVAILABLE,
    'Convert to Markdown points to the runtime reason',
  );
  assert.equal(await page.$eval(`#document-read-${docxRow.id}`, (b) => b.disabled), false, 'Read of stored text needs no container');
  // G27 and G30: a real runner, so the panel names the container (not the double), with Check again.
  assert.ok((await textOf('#documents-title + p')).includes(CONTAINER_SENTENCE), 'the panel says the tools run in the container');
  assert.equal(await page.$eval('#documents-runtime-check', (b) => b.getAttribute('aria-describedby')), 'documents-tools-reason');
  await page.screenshot({ path: path.join(evidenceDir, 'documents-unavailable.png') });
  results.push(`documents: AT-WS7-17 with the container unavailable: Brief as DOCX still downloads a DOCX (PK); Brief as PDF and Convert to Markdown are disabled with exactly "${UNAVAILABLE}", with Check again beside it (G30); Read of stored text still works`);
}
