// WS7 step 1a document tools (AT-WS7-17) in a real browser against the backend's browser fixture:
// real HTTP, a migrated SQLite database and the backend's blob store in a disposable folder
// (ARTIFACT_STORE_ROOT, set by browser_smoke.mjs). Nothing here starts a container or calls a model:
// Brief as DOCX and Packet as HTML are built by the API process from the task's own records, and
// Brief as PDF stays disabled until the document container exists (step 1b). The task and the PDF
// are synthetic fixtures made here; the registered fixture user runs every step.
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';

/** The Content-Security-Policy every HTML export carries (Stage 2 part 1 contract 5.3). */
export const PACKET_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
const PDF_REASON = 'Needs the document container (coming in the next step).';
const FIXTURE_NAME = 'documents-fixture.pdf';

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

export async function runDocumentsWorkflow({ page, api, until, uiBase, token, temporary, evidenceDir, results }) {
  const downloads = path.join(temporary, 'documents-downloads');
  await fs.mkdir(downloads, { recursive: true });
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  // Finished files only: Chrome writes `<name>.crdownload` until a download completes.
  const saved = async (extension) => (await fs.readdir(downloads)).filter((name) => name.endsWith(extension));
  const waitSaved = async (extension, label) => {
    await until(async () => (await saved(extension)).length === 1, label, 30000);
    const [name] = await saved(extension);
    return { name, bytes: await fs.readFile(path.join(downloads, name)) };
  };
  const activeId = () => page.evaluate(() => document.activeElement?.id ?? '');
  // Trusted clicks (real mouse events through the DevTools protocol), as a person presses a button.
  const press = async (label) => {
    await until(
      () =>
        page.evaluate(
          (text) => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === text && !b.disabled),
          label,
        ),
      `button ready: ${label}`,
    );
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
  const listed = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('#documents-list li[data-artifact-id]')].map((item) => ({
        id: item.getAttribute('data-artifact-id'),
        name: item.querySelector('p')?.textContent.trim() ?? '',
        facts: [...item.querySelectorAll('dd')].map((dd) => dd.textContent.trim()),
      })),
    );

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
  await page.goto(`${uiBase}/?documents=1#/tasks/${task.id}`);
  await page.waitForSelector('#station-handover');

  // ------------------------------------------------------------------ Hand-over exports
  const pdfState = await page.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Brief as PDF');
    if (!button) return null;
    const reasonId = button.getAttribute('aria-describedby');
    return { disabled: button.disabled, reason: reasonId ? (document.getElementById(reasonId)?.textContent.trim() ?? '') : '' };
  });
  assert.deepEqual(pdfState, { disabled: true, reason: PDF_REASON }, 'Brief as PDF is disabled with its reason beside it');

  const exportAnswer = (format) =>
    page.waitForResponse(
      (response) =>
        response.url().endsWith(`/tasks/${task.id}/export?format=${format}`) && response.request().method() === 'GET',
      { timeout: 30000 },
    );
  const [docxAnswer] = await Promise.all([exportAnswer('docx'), press('Brief as DOCX')]);
  assert.equal(docxAnswer.status(), 200, 'the DOCX export answered 200');
  const docx = await waitSaved('.docx', 'Brief as DOCX saved');
  assert.equal(docx.bytes.subarray(0, 2).toString('latin1'), 'PK', `${docx.name} starts with PK (a ZIP container)`);
  assert.match(docx.name, /^task-[A-Za-z0-9_-]{1,8}-brief\.docx$/);
  results.push('documents: Brief as DOCX downloads a DOCX file whose bytes start with PK; Brief as PDF is disabled with its reason');

  const [htmlAnswer] = await Promise.all([exportAnswer('html'), press('Packet as HTML')]);
  assert.equal(htmlAnswer.status(), 200, 'the HTML export answered 200');
  const packet = await waitSaved('.html', 'Packet as HTML saved');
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

  // ------------------------------------------------------------------ Documents panel, keyboard only
  // From the selected records tab, End chooses the last tab (Documents); Tab reaches Upload document;
  // Enter opens the file chooser.
  await page.focus('#tab-records');
  await page.keyboard.press('End');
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
  for (let step = 0; step < 6 && (await activeId()) !== 'documents-upload'; step += 1) await page.keyboard.press('Tab');
  assert.equal(await activeId(), 'documents-upload', 'Upload document is reached with Tab from the tab list');
  const pdfBytes = fixturePdf('Documents fixture');
  const pdfPath = path.join(temporary, FIXTURE_NAME);
  await fs.writeFile(pdfPath, pdfBytes);
  const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 10000 }), page.keyboard.press('Enter')]);
  await chooser.accept([pdfPath]);
  await until(async () => (await listed()).some((item) => item.name === FIXTURE_NAME), 'uploaded PDF listed', 30000);
  const [row] = await listed();
  assert.deepEqual(row.facts, ['PDF', `${pdfBytes.length} bytes`, 'Stored'], 'the list shows type, size and status');
  const stored = await api(`/artifacts?task_id=${encodeURIComponent(task.id)}`);
  assert.equal(stored.items.length, 1);
  assert.equal(stored.items[0].id, row.id);
  assert.equal(stored.items[0].media_type, 'application/pdf');
  assert.equal(stored.items[0].bytes, pdfBytes.length);
  assert.equal(stored.items[0].status, 'ready');
  results.push('documents: Upload document is reached and used with the keyboard only; the PDF is listed with its type, size and status');
  await page.screenshot({ path: path.join(evidenceDir, 'documents-panel.png') });

  await pressSelector(`#document-download-${row.id}`);
  const downloaded = await waitSaved('.pdf', 'uploaded PDF downloaded');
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
}
