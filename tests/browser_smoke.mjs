// Tests the built UI against a real FastAPI process and migrated SQLite DB.
// Only the AI provider is a deterministic offline test double.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as createSocket } from 'node:net';
import { spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { runFoundationWorkflow } from './foundation_workflow.mjs';
import { runCodingWorkflow } from './coding_workflow.mjs';
import { runHonestyWorkflow } from './honesty_workflow.mjs';
import { runPlatformWorkflow } from './platform_workflow.mjs';
import { runCommandsWorkflow } from './commands_workflow.mjs';
import { runDailyWorkflow } from './daily_workflow.mjs';
import { runDocumentsWorkflow } from './documents_workflow.mjs';
import { runSpecWorkflow, SPEC_DOUBLES } from './spec_workflow.mjs';
import { runTerminalWorkflow, TERMINAL_DOUBLES } from './terminal_workflow.mjs';
import { runModelProvidersWorkflow, MODEL_DOUBLES } from './model_providers_workflow.mjs';
import { runSpecFullTrackWorkflow, SPEC_FULL_DOUBLES } from './spec_full_track_workflow.mjs';
import { runReviewWorkflow, REVIEW_DOUBLES } from './review_workflow.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Prefer ../upstream-backend when it exists: a workspace can also hold an older sibling checkout
// named builder-agent-backend (for example a reference build), which must not be tested by
// accident. A checkout that has only builder-agent-backend still uses it. BHIV_BACKEND_DIR wins.
const defaultBackend = existsSync(path.join(root, '../upstream-backend'))
  ? path.join(root, '../upstream-backend')
  : path.join(root, '../builder-agent-backend');
const backend = path.resolve(process.env.BHIV_BACKEND_DIR || defaultBackend);
const venvPython = path.join(backend, '.venv/Scripts/python.exe');
const pythonExecutable = process.env.PYTHON || (existsSync(venvPython) ? venvPython : 'python');
const cacheRoot = path.join(root, '.cache');
await fs.mkdir(cacheRoot, { recursive: true });
const temporary = await fs.mkdtemp(path.join(cacheRoot, 'browser-'));
// Coding workspaces live outside the project tree: a running Vite dev server watches
// this folder, and on Windows its directory handles block the atomic workspace rename.
const codingTemporary = await fs.mkdtemp(path.join(os.tmpdir(), 'bhiv-coding-browser-'));
// The document blob store (WS7 uploads) is disposable too, and outside the project tree for the
// same reason: each blob is written by an atomic rename.
const artifactTemporary = await fs.mkdtemp(path.join(os.tmpdir(), 'bhiv-artifacts-browser-'));
const schemaRecovery = process.argv.includes('--schema-recovery');
// --daily runs only the Today workflow (tests/daily_workflow.mjs) against the backend's in-process
// FakeNiyantran test double (BHIV_BROWSER_FAKE_NIYANTRAN=1); nothing reaches a network.
const daily = process.argv.includes('--daily');
if (daily && schemaRecovery) throw new Error('Run --daily and --schema-recovery separately.');
// --documents runs only registration and the document tools workflow (tests/documents_workflow.mjs),
// for a shorter run on a machine with little free memory; the full suite still runs it, before the spec workflow.
const documentsOnly = process.argv.includes('--documents');
if (documentsOnly && (daily || schemaRecovery)) throw new Error('Run --documents on its own.');
// --specs runs only registration and the spec workflow (tests/spec_workflow.mjs, WS15 step A): Direct by
// default, a track override, template drafts, approvals, readiness and a story run planned by the
// labelled coding model double; the full suite runs it just before the full-track spec workflow.
const specsOnly = process.argv.includes('--specs');
if (specsOnly && (daily || schemaRecovery || documentsOnly)) throw new Error('Run --specs on its own.');
// --terminal runs only registration and the sandbox terminal workflow (tests/terminal_workflow.mjs, WS14 v1):
// the labelled offline terminal double, the reviewer's read access and a command stopped in place after
// restarting the API with two switches toggled; the full suite runs it just before the model providers workflow.
const terminalOnly = process.argv.includes('--terminal');
if (terminalOnly && (daily || schemaRecovery || documentsOnly || specsOnly)) throw new Error('Run --terminal on its own.');
// --models runs only registration and the model providers workflow (tests/model_providers_workflow.mjs, WS16):
// the Settings "Model providers" card, the intake's profiles and one Claude-planned and one OpenAI-planned run of
// the labelled coding model double, approved in the browser and never executed; the full suite runs it last.
const modelsOnly = process.argv.includes('--models');
if (modelsOnly && (daily || schemaRecovery || documentsOnly || specsOnly || terminalOnly)) throw new Error('Run --models on its own.');
// --spec-full runs only registration and the full-track spec workflow (tests/spec_full_track_workflow.mjs, WS15 step B):
// two epics, a wave of two stories, a stacked dependent story, the patch series and the focus monitor's switch, after
// restarting the API with BHIV_BROWSER_STACKING=1; the full suite runs it after the spec workflow and before the terminal workflow.
const specFullOnly = process.argv.includes('--spec-full');
if (specFullOnly && (daily || schemaRecovery || documentsOnly || specsOnly || terminalOnly || modelsOnly)) throw new Error('Run --spec-full on its own.');
// --reviews runs only registration and the review workflow (tests/review_workflow.mjs, Stage 2 part 3): /review, /security
// and /audit on three fixture runs with the labelled offline review double, after restarting the API with
// REVIEW_MODEL_CALL_BUDGET=20; the full suite runs it after the full-track spec workflow and before the terminal workflow.
const reviewsOnly = process.argv.includes('--reviews');
if (reviewsOnly && (daily || schemaRecovery || documentsOnly || specsOnly || terminalOnly || modelsOnly || specFullOnly)) throw new Error('Run --reviews on its own.');
const evidenceDir = process.env.BHIV_EVIDENCE_DIR
  ? path.resolve(process.env.BHIV_EVIDENCE_DIR)
  : path.join(root, 'review_packets/evidence');
await fs.mkdir(evidenceDir, { recursive: true });
const results = [];
let browser, server, apiProcess, page;
let serverOutput = '';
let token;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(test, label, timeout = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await test()) return;
    await delay(100);
  }
  throw new Error(`Timed out: ${label}`);
}
async function freePort() {
  const socket = createSocket();
  await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  return port;
}
async function browserPath() {
  const candidates = [
    process.env.BROWSER_EXECUTABLE,
    process.env.LOCALAPPDATA &&
      path.join(
        process.env.LOCALAPPDATA,
        'ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe',
      ),
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/chromium',
  ];
  for (const candidate of candidates.filter(Boolean)) {
    if (await fs.stat(candidate).catch(() => null)) return candidate;
  }
  throw new Error('Set BROWSER_EXECUTABLE to an installed Chromium executable.');
}

try {
  const apiPort = await freePort();
  const apiBase = `http://127.0.0.1:${apiPort}/api/v1`;
  const dist = path.join(root, 'dist');
  server = createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const target = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!target.startsWith(dist + path.sep)) {
      response.writeHead(403).end();
      return;
    }
    try {
      const data = await fs.readFile(target);
      const types = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.svg': 'image/svg+xml',
      };
      response.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream');
      response.end(data);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const uiBase = `http://127.0.0.1:${server.address().port}`;
  const apiEnv = {
    ...process.env,
    BHIV_BROWSER_TEST: '1',
    BHIV_BROWSER_PORT: String(apiPort),
    DATABASE_URL: `sqlite:///${path.join(temporary, 'test.db').replaceAll('\\', '/')}`,
    ENVIRONMENT: 'test',
    SECRET_KEY: 'offline-browser-fixture-signing-key-1234567890',
    BACKEND_CORS_ORIGINS: uiBase,
    AI_PROVIDER: 'gemini',
    GEMINI_API_KEY: 'offline-test-double',
    // Every task in this suite is a synthetic fixture and the model is an offline double, so the
    // operator statement "task and Niyantran text here are synthetic test material" is true (it is
    // honoured only with ENVIRONMENT test or development). Without it, decision 9a withholds task
    // text from coding runs; that default is covered by src/taskTextPrefill.test.tsx.
    MODEL_SYNTHETIC_DATA_CLASSES: 'task_text,niyantran_text',
    PROMPT_RATE_LIMIT_SECONDS: '0',
    REQUIRE_HUMAN_APPROVAL: 'true',
    BHIV_BROWSER_CODING_BASE: codingTemporary,
    ARTIFACT_STORE_ROOT: artifactTemporary,
    // The sandbox terminal's decision switches at their defaults (WS14 A-17): the fixture API also reads
    // the backend's own .env, which must not flip them; restartApi's extraEnv still wins.
    TERMINAL_REVIEWER_CAN_READ: 'false',
    TERMINAL_END_SESSION_ON_TIMEOUT: 'true',
    TERMINAL_SNAPSHOT_BEFORE_APPROVAL: 'true',
    // The coding model-call cap at its default (D-W81): it is one counter for the whole run, and every
    // call in these suites goes to the offline double, so a low cap in the backend's own .env must not
    // fail the last workflows.
    CODING_MODEL_CALL_BUDGET: '50',
    // WS15 step B (D-B26): the stacking fixture stays off unless the full-track workflow restarts the API with it, even
    // when the shell exported the flag; restartApi's extraEnv still wins.
    BHIV_BROWSER_STACKING: '',
    // WS15 step B (D-B110): the 25 step B decision switches (A-7) and the spec model-call budget at their
    // upstream-backend/.env.example defaults, so an operator's toggled backend .env cannot fail the browser suites;
    // restartApi's extraEnv still wins, and the stacking fixture's in-process SPEC_STACK_EVIDENCE
    // (tests/coding_browser_fixture.py) still applies when the full-track workflow turns it on.
    SPEC_STACKED_BASE: 'true',
    SPEC_STACK_RUN_CHOICE: 'status_run',
    SPEC_STACK_MAX_BYTES: '128000',
    SPEC_STACK_FOREIGN_RUNS: 'task_editors',
    SPEC_STACK_EVIDENCE: 'real_only',
    SPEC_PACKET_DEPENDENCY_NOTES: 'facts',
    SPEC_UNORDERED_OVERLAP: 'fail',
    SPEC_FOCUS_MONITOR: 'recommend',
    SPEC_SWITCH_TEMPLATE: 'true',
    SPEC_STOP_ON_PACKET_CHANGE: 'true',
    SPEC_REVERIFY_ON_INTENT_CHANGE: 'true',
    SPEC_REVERIFY_ON_BASE_CHANGE: 'true',
    SPEC_REVERIFY_POLICY: 'editor_may_keep',
    SPEC_INTENT_GAP_REPORTERS: 'editors_and_run_reviewer',
    SPEC_DONE_GATE: 'every_story',
    SPEC_DROP_NEEDS_REASON: 'true',
    SPEC_DONE_EPICS: 'every_epic',
    SPEC_DONE_PLAN_RULE: 'story_intent',
    SPEC_DONE_LISTS_STORIES: 'true',
    SPEC_PATCH_EXPORT: 'true',
    SPEC_PATCH_DEFAULT_FORMAT: 'mbox',
    SPEC_PATCH_INDEX_LINES: 'true',
    SPEC_PATCH_MAX_BYTES: '4194304',
    SPEC_PATCH_AUTHOR: 'Builder story export <story-export@builder.invalid>',
    SPEC_PATCH_EXPORTERS: 'run_viewers',
    SPEC_MODEL_CALL_BUDGET: '0',
    // Stage 2 part 3 (A-20, D-R79): the thirteen review switches (A-3) at their upstream-backend/.env.example defaults,
    // so an operator's toggled backend .env cannot change the suites (reviews stay off: the budget is 0); restartApi's
    // extraEnv still wins, and the review workflow raises the budget for itself.
    REVIEW_COMMANDS_ENABLED: 'true',
    REVIEW_MODEL_CALL_BUDGET: '0',
    REVIEW_REPORTS_PER_DAY: '10',
    REVIEW_REPORTS_PER_RUN_KIND: '3',
    REVIEW_MODEL_PROFILE_ID: '',
    REVIEW_BEFORE_APPROVAL: 'true',
    REVIEW_SEND_TASK_PLAN: 'readers_on_task',
    REVIEW_REVIEWER_ACCESS: 'run_and_read',
    REVIEW_MAX_FINDINGS: '20',
    REVIEW_INPUT_MAX_BYTES: '160000',
    REVIEW_DECISION_CHANGES: 'final',
    REVIEW_FINDINGS_TO_REVISION: 'prefill_goal',
    REVIEW_TASK_CONTEXT_RUN: 'current_plan',
    ...(daily ? { BHIV_BROWSER_FAKE_NIYANTRAN: '1' } : {}),
    GROQ_API_KEY: '',
    OPENROUTER_API_KEY: '',
    // WS16 (A-21): the Claude and OpenAI keys and attestations at their defaults. The fixture API reads the model keys
    // environment first (tests/browser_server.py), so the backend's own .env cannot set them; the coding fixture then
    // sets its placeholder keys in-process (never a real key).
    CLAUDE_PLAN_CREDITS_API_KEY: '',
    CLAUDE_STANDARD_API_KEY: '',
    OPENAI_STANDARD_API_KEY: '',
    CLAUDE_DATA_USE_ATTESTED: 'false',
    OPENAI_DATA_USE_ATTESTED: 'false',
  };
  const startApi = (legacySchema = false, extraEnv = {}) => {
    serverOutput = '';
    apiProcess = spawn(pythonExecutable, ['tests/browser_server.py'], {
      cwd: backend,
      windowsHide: true,
      env: { ...apiEnv, ...extraEnv, BHIV_BROWSER_LEGACY_SCHEMA: legacySchema ? '1' : '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    apiProcess.stdout.on('data', (data) => {
      serverOutput += data;
    });
    apiProcess.stderr.on('data', (data) => {
      serverOutput += data;
    });
  };
  /**
   * Restarts the fixture API with other settings (same database, signing key and blob store, so the
   * signed-in session stays valid), for example BHIV_BROWSER_DOCUMENTS=unavailable.
   */
  const restartApi = async (extraEnv = {}) => {
    const stopped = new Promise((resolve) => apiProcess.once('exit', resolve));
    apiProcess.kill();
    await stopped;
    startApi(false, extraEnv);
    await until(
      async () => {
        if (apiProcess.exitCode !== null) throw new Error('Browser fixture server exited: ' + serverOutput);
        return fetch(apiBase + '/ready')
          .then((r) => r.status === 200)
          .catch(() => false);
      },
      'API restart',
      45000,
    );
  };
  startApi(schemaRecovery);
  await until(
    async () => {
      if (apiProcess.exitCode !== null)
        throw new Error('Browser fixture server exited: ' + serverOutput);
      return fetch(apiBase + (schemaRecovery ? '/health' : '/ready'))
        .then((r) => r.status === 200)
        .catch(() => false);
    },
    'API fixture startup',
    45000,
  );
  if (!schemaRecovery) results.push('migrated SQLite readiness');
  browser = await puppeteer.launch({
    executablePath: await browserPath(),
    headless: true,
    pipe: true,
    userDataDir: path.join(temporary, 'chromium-profile'),
    args: process.env.BROWSER_NO_SANDBOX === '1' ? ['--no-sandbox'] : [],
  });
  page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1100 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluateOnNewDocument((base) => localStorage.setItem('BHIV_API_URL', base), apiBase);
  const click = (label) =>
    page.evaluate((text) => {
      const button = [...document.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === text,
      );
      if (!button || button.disabled) throw new Error(`Button unavailable: ${text}`);
      button.click();
    }, label);
  const textVisible = async (text) =>
    page.evaluate((value) => document.body.innerText.includes(value), text);
  const waitText = (text) => until(() => textVisible(text), text);
  const api = async (endpoint, options = {}) => {
    const response = await fetch(apiBase + endpoint, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
    const body = response.status === 204 ? null : await response.json();
    assert.ok(response.ok, `API ${endpoint}: ${response.status}`);
    return body;
  };
  await page.goto(uiBase + '/#/login');
  await waitText('Create Account');
  await click('Create Account');
  await page.type('input[type=email]', 'browser-fixture@example.com');
  await page.type('input[type=password]', 'browser-fixture-password');
  if (schemaRecovery) {
    assert.equal((await fetch(apiBase + '/ready')).status, 503);
    await click('Register Account');
    await waitText('The service database needs an upgrade.');
    assert.equal(await textVisible('request key'), false);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('bhiv_auth_token')), null);
    await page.screenshot({
      path: path.join(evidenceDir, 'registration-upgrade-required.png'),
      fullPage: true,
    });
    results.push('legacy schema registration shows upgrade guidance without an auth session');

    const stopped = new Promise((resolve) => apiProcess.once('exit', resolve));
    apiProcess.kill();
    await stopped;
    const preparation = spawn(
      pythonExecutable,
      ['scripts/start_local.py', '--prepare-only'],
      {
        cwd: backend,
        windowsHide: true,
        env: { ...apiEnv, ENVIRONMENT: 'development' },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let preparationOutput = '';
    preparation.stdout.on('data', (data) => {
      preparationOutput += data;
    });
    preparation.stderr.on('data', (data) => {
      preparationOutput += data;
    });
    const preparationCode = await new Promise((resolve, reject) => {
      preparation.once('error', reject);
      preparation.once('exit', resolve);
    });
    await fs.writeFile(path.join(evidenceDir, 'database-preparation.log'), preparationOutput);
    assert.equal(preparationCode, 0, preparationOutput);
    assert.equal(
      (await fs.readdir(temporary)).filter((name) => name.includes('.pre-upgrade-')).length,
      1,
    );
    startApi();
    await until(
      async () => {
        if (apiProcess.exitCode !== null) throw new Error(serverOutput);
        return fetch(apiBase + '/ready')
          .then((r) => r.status === 200)
          .catch(() => false);
      },
      'API ready after local migration',
      45000,
    );
    results.push('local launcher backed up and upgraded SQLite before registration retry');
  }
  await click('Register Account');
  await waitText('New Project');
  token = await page.evaluate(() => sessionStorage.getItem('bhiv_auth_token'));
  assert.ok(token);
  results.push('browser registration and authenticated session');
  if (daily) {
    await runDailyWorkflow({ page, api, click, waitText, textVisible, until, uiBase, token, evidenceDir, results });
  } else if (documentsOnly) {
    await runDocumentsWorkflow({ page, api, until, uiBase, token, temporary, evidenceDir, results, restartApi });
  } else if (specsOnly) {
    await runSpecWorkflow({ page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results });
  } else if (terminalOnly) {
    await runTerminalWorkflow({ page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results, restartApi });
  } else if (modelsOnly) {
    await runModelProvidersWorkflow({ page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results });
  } else if (specFullOnly) {
    await runSpecFullTrackWorkflow({ page, click, waitText, textVisible, until, uiBase, apiBase, temporary, evidenceDir, results, restartApi });
  } else if (reviewsOnly) {
    await runReviewWorkflow({ page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results, restartApi });
  } else {
    await page.goto(uiBase + '/#/settings');
    await waitText('Database ready');
    results.push('settings confirms readiness against the migrated database');
    await page.setRequestInterception(true);
    const unavailableDatabase = (request) => {
      if (request.url() === apiBase + '/ready') {
        request.respond({
          status: 503,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': uiBase },
          body: JSON.stringify({
            status: 'not_ready',
            database: false,
            code: 'database_upgrade_required',
          }),
        });
      } else request.continue();
    };
    page.on('request', unavailableDatabase);
    await click('Save & Test');
    await waitText('Database upgrade required. Contact the service administrator.');
    await waitText('The API is reachable, but the database is not ready.');
    results.push(
      'settings reports an upgrade-required readiness fixture despite healthy API liveness',
    );
    page.off('request', unavailableDatabase);
    await page.setRequestInterception(false);
    await click('Save & Test');
    await waitText('Database ready');
    await waitText('Connected successfully');
    results.push('settings rechecks the real database after the readiness fixture is removed');
    await page.goto(uiBase + '/#/projects');
    await waitText('New Project');
    if (schemaRecovery) {
      await page.screenshot({
        path: path.join(evidenceDir, 'registration-recovered.png'),
        fullPage: true,
      });
    }

    const project = await api('/projects', {
      method: 'POST',
      body: JSON.stringify({ name: 'Review evidence fixture' }),
    });
    const other = await api('/projects', {
      method: 'POST',
      body: JSON.stringify({ name: 'Separate project fixture' }),
    });
    const files = () => api(`/projects/${project.id}/files`);
    await page.evaluate((id) => sessionStorage.setItem('bhiv_active_project_id', id), project.id);
    await page.goto(uiBase + '/#/workspace');
    await page.waitForSelector('textarea[aria-label="Build instruction"]');
    await until(
      async () =>
        (await page.$eval('select[aria-label="Active project"]', (s) => s.value).catch(() => '')) ===
        project.id,
      'project selected',
    );
    const submit = async (instruction) => {
      const input = await page.$('textarea[aria-label="Build instruction"]');
      await input.click();
      await input.evaluate((element) => element.select());
      await input.press('Backspace');
      await input.type(instruction);
      await click('Submit');
    };
    await submit('scaffold a bounded service');
    await waitText('AI Proposed Code Changes');
    assert.equal(
      (await files()).some((f) => f.path === '/service.py'),
      false,
    );
    assert.equal(await textVisible('Code has not been executed'), true);
    results.push('generated proposal and source checks without file mutation');
    const downloadDir = path.join(temporary, 'downloads');
    await fs.mkdir(downloadDir);
    const cdp = await page.createCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir });
    await click('Download review packet');
    await until(
      async () => (await fs.readdir(downloadDir)).some((f) => f.endsWith('.json')),
      'evidence download',
    );
    const downloaded = (await fs.readdir(downloadDir)).find((f) => f.endsWith('.json'));
    const evidence = JSON.parse(await fs.readFile(path.join(downloadDir, downloaded), 'utf8'));
    assert.equal(evidence.code_executed, false);
    assert.equal(evidence.independent_acceptance, 'not_recorded');
    assert.equal(evidence.model, 'offline-browser-test-double');
    await fs.writeFile(
      path.join(evidenceDir, 'review_packet.sample.json'),
      JSON.stringify(evidence, null, 2) + '\n',
    );
    results.push('browser download of owned source and review evidence');
    await page.reload();
    await waitText('AI Proposed Code Changes');
    results.push('pending review restored after reload');
    await page.screenshot({ path: path.join(evidenceDir, 'workspace.png'), fullPage: true });
    await click('Approve & Apply Changes');
    await waitText('Approved and applied');
    assert.equal((await files()).filter((f) => f.path === '/service.py').length, 1);
    results.push('explicit approval persisted source');

    await submit('update the README');
    await waitText('AI Proposed Code Changes');
    const before = await files();
    await click('Reject Proposal');
    await waitText('Original project files were preserved');
    assert.deepEqual(await files(), before);
    results.push('explicit rejection preserved source');

    await submit('update the README again');
    await waitText('AI Proposed Code Changes');
    const readme = (await files()).find((f) => f.path === '/README.md');
    await api(`/projects/${project.id}/files/${readme.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ content: '# Human edit after generation\n' }),
    });
    await click('Approve & Apply Changes');
    await waitText('Project changed since this operation began');
    assert.equal(
      (await files()).find((f) => f.id === readme.id).content,
      '# Human edit after generation\n',
    );
    await click('Reject Proposal');
    await until(
      async () => !(await textVisible('AI Proposed Code Changes')),
      'stale proposal dismissed',
    );
    results.push('stale proposal conflict surfaced and human edit preserved');

    await submit('fail provider');
    await waitText('Generation Failed');
    assert.equal(
      await page.$eval('textarea[aria-label="Build instruction"]', (input) => input.value),
      'fail provider',
    );
    results.push('provider failure preserves instruction for manual retry');

    const slowResponse = page.waitForResponse(
      (response) => response.url().endsWith('/prompts') && response.request().method() === 'POST',
    );
    await submit('slow scaffold');
    await page.select('select[aria-label="Active project"]', other.id);
    await slowResponse;
    assert.equal(await textVisible('AI Proposed Code Changes'), false);
    assert.equal(await page.$eval('select[aria-label="Active project"]', (s) => s.value), other.id);
    await page.select('select[aria-label="Active project"]', project.id);
    await waitText('AI Proposed Code Changes');
    results.push('late response cannot populate a different project');

    await page.setRequestInterception(true);
    let blockRefresh = true;
    const intercept = (request) => {
      if (
        blockRefresh &&
        request.url().endsWith(`/projects/${project.id}/files`) &&
        request.method() === 'GET'
      ) {
        blockRefresh = false;
        void request.abort('failed');
      } else void request.continue();
    };
    page.on('request', intercept);
    await click('Approve & Apply Changes');
    await waitText('Changes were approved and saved, but files could not be refreshed');
    assert.equal(
      (await files()).some((f) => f.path === '/delayed.py'),
      true,
    );
    page.off('request', intercept);
    await page.setRequestInterception(false);
    results.push('approval success survives a failed file refresh');

    await submit('literal html');
    await waitText('AI Proposed Code Changes');
    assert.equal(await page.evaluate(() => window.generatedCodeExecuted), undefined);
    assert.equal(await textVisible('<script>window.generatedCodeExecuted'), true);
    results.push('proposed HTML rendered as inert text');

    // Short laptop screen with a pending proposal: the page itself does not scroll, the
    // conversation keeps most of its column, the review strip is one line, and the approval
    // card sits above its source preview with every control unclipped.
    await page.setViewport({ width: 1280, height: 720 });
    await delay(400);
    const laptop = await page.evaluate(() => {
      const q = (selector) => document.querySelector(selector);
      const card = q('[data-testid="pending-proposal"]');
      const unclipped = (el) => {
        if (!el) return 'missing';
        const r = el.getBoundingClientRect();
        if (r.height <= 0 || r.top < 0 || r.bottom > innerHeight + 0.5 || r.right > innerWidth + 0.5)
          return `outside the viewport (${Math.round(r.top)}..${Math.round(r.bottom)})`;
        for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
          const style = getComputedStyle(a);
          if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
          const b = a.getBoundingClientRect();
          if (r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5) return `clipped by ${a.getAttribute('data-testid') || a.tagName}`;
        }
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return hit === el || el.contains(hit) ? 'ok' : 'covered';
      };
      const button = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
      const list = q('[data-testid="workspace-messages"]');
      return {
        pageHeight: document.documentElement.scrollHeight,
        pageWidth: document.documentElement.scrollWidth,
        messages: list?.clientHeight ?? 0,
        // The list was following the newest message before the resize; it still shows it.
        fromEnd: list ? Math.round(list.scrollHeight - list.scrollTop - list.clientHeight) : -1,
        placement: card?.getAttribute('data-placement'),
        inPreview: !!card?.closest('[data-testid="workspace-preview-column"]'),
        reviewStrip: q('[aria-label="Review evidence"]')?.getBoundingClientRect().height ?? Infinity,
        output: q('[aria-controls="workspace-output-body"]')?.getAttribute('aria-expanded'),
        controls: {
          instruction: unclipped(q('textarea[aria-label="Build instruction"]')),
          submit: unclipped(button('Submit')),
          approve: unclipped(button('Approve & Apply Changes')),
          reject: unclipped(button('Reject Proposal')),
          download: unclipped(button('Download review packet')),
          firstFile: unclipped(card?.querySelector('button[aria-pressed]')),
        },
      };
    });
    assert.ok(laptop.pageHeight <= 721, `1280x720 workspace page scrolls (${laptop.pageHeight}px)`);
    assert.ok(laptop.pageWidth <= 1281, `1280x720 workspace page is ${laptop.pageWidth}px wide`);
    assert.ok(laptop.messages >= 200, `conversation list is only ${laptop.messages}px tall at 1280x720`);
    assert.ok(
      laptop.fromEnd >= 0 && laptop.fromEnd <= 2,
      `the newest message left view after the resize (${laptop.fromEnd}px from the end)`,
    );
    assert.equal(laptop.placement, 'review');
    assert.ok(laptop.inPreview, 'the pending card sits in the preview column');
    assert.ok(laptop.reviewStrip <= 60, `review strip is ${laptop.reviewStrip}px tall`);
    assert.equal(laptop.output, 'false', 'the output panel starts collapsed');
    for (const [name, state] of Object.entries(laptop.controls)) assert.equal(state, 'ok', `${name}: ${state}`);
    await page.screenshot({ path: path.join(evidenceDir, 'workspace-1280x720.png') });
    results.push(
      '1280x720 workspace with a pending proposal: no page scroll, conversation keeps its column, one-line review strip, approval card above its preview with files, Approve/Reject and Submit unclipped',
    );

    await page.setViewport({ width: 390, height: 844 });
    await delay(400); // Let the sidebar's responsive transition finish before measuring.
    await page.screenshot({ path: path.join(evidenceDir, 'workspace-mobile.png'), fullPage: true });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'Mobile layout overflows horizontally',
    );
    assert.equal(
      await page.$eval('[data-testid="pending-proposal"]', (card) =>
        card.closest('[data-testid="workspace-chat-column"]') ? card.getAttribute('data-placement') : 'elsewhere',
      ),
      'chat',
      'on a phone the pending card stays in the conversation column',
    );
    results.push('390px workspace fits the viewport');
    await page.goto(uiBase + '/#/sandbox');
    await waitText('Code execution is unavailable');
    assert.equal(await textVisible('Approve & Execute'), false);
    results.push('no simulated execution approvals');
    await runFoundationWorkflow({
      page,
      api,
      click,
      waitText,
      textVisible,
      until,
      uiBase,
      apiBase,
      token,
      temporary,
      evidenceDir,
      results,
    });
    await runCodingWorkflow({page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results});
    await runPlatformWorkflow({page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results});
    // Runs after the platform flow: it reuses its task-linked accepted run and its Studio agents.
    await runHonestyWorkflow({page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results});
    // Runs after the other workflows: it switches back to the registered fixture user and adds its own synthetic records.
    await runCommandsWorkflow({ page, api, click, waitText, textVisible, until, uiBase, token, evidenceDir, results });
    // WS7 (AT-WS7-10, AT-WS7-17, D1): host-side exports and uploads, then document jobs in the
    // labelled offline test double; it restarts the API in the unavailable mode last. No container, no model.
    await runDocumentsWorkflow({ page, api, until, uiBase, token, temporary, evidenceDir, results, restartApi });
    // WS15 step A: its own synthetic task and story run as the coding fixture owner. Template drafts and
    // the labelled coding model double only; the documents mode the API was left in is not used.
    await runSpecWorkflow({ page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results });
    // WS15 step B full track: restarts the API with BHIV_BROWSER_STACKING=1 (the stacking repository and the test-only
    // evidence switch) and without it at its end, so the workflows after it see the single arithmetic repository.
    await runSpecFullTrackWorkflow({ page, click, waitText, textVisible, until, uiBase, apiBase, temporary, evidenceDir, results, restartApi });
    // Stage 2 part 3: /review, /security and /audit with the labelled offline review double; it restarts the API with
    // REVIEW_MODEL_CALL_BUDGET=20 and back to the base environment (reviews off) at its end. Before the terminal workflow,
    // because the model providers workflow stays last.
    await runReviewWorkflow({ page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results, restartApi });
    // WS14 sandbox terminal: runs after the spec workflows, because it restarts the API with two switches toggled
    // (TERMINAL_REVIEWER_CAN_READ=true, TERMINAL_END_SESSION_ON_TIMEOUT=false). The labelled offline
    // terminal double only; no container.
    await runTerminalWorkflow({ page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results, restartApi });
    // WS16 model providers: runs last; its runs are planned by the labelled coding model double and approved in the browser,
    // never executed. It needs neither terminal switch the API was restarted with.
    await runModelProvidersWorkflow({ page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results });
  }
  assert.deepEqual(errors, []);
  results.push('no browser page errors');
  await fs.writeFile(
    path.join(
      evidenceDir,
      daily
        ? 'browser-results-daily.json'
        : documentsOnly
          ? 'browser-results-documents.json'
          : specsOnly
            ? 'browser-results-specs.json'
            : terminalOnly
              ? 'browser-results-terminal.json'
              : modelsOnly
                ? 'browser-results-models.json'
                : specFullOnly
                  ? 'browser-results-spec-full.json'
                  : reviewsOnly
                    ? 'browser-results-reviews.json'
                    : 'browser-results.json',
    ),
    JSON.stringify(
      {
        run_at: new Date().toISOString(),
        result: 'passed',
        scope: daily
          ? 'daily workflow only'
          : documentsOnly
            ? 'registration and the documents workflow only (--documents)'
            : specsOnly
              ? 'registration and the spec workflow only (--specs)'
              : terminalOnly
                ? 'registration and the terminal workflow only (--terminal)'
                : modelsOnly
                  ? 'registration and the model providers workflow only (--models)'
                  : specFullOnly
                    ? 'registration and the full-track spec workflow only (--spec-full)'
                    : reviewsOnly
                      ? 'registration and the review workflow only (--reviews)'
                      : 'full suite',
        checks: results,
        provider: 'deterministic offline test double',
        niyantran: daily ? 'in-process FakeNiyantran test double (synthetic accounts and tasks, no network)' : 'off',
        coding_runner: documentsOnly
          ? 'not exercised'
          : specsOnly
            ? 'not exercised: the story run is planned by the labelled coding model double (offline-browser-model-double) and never approved or executed'
            : terminalOnly
              ? 'not exercised: the run is planned by the labelled coding model double (offline-browser-model-double) and approved through the API, never executed'
              : modelsOnly
                ? 'not exercised: the runs are planned by the labelled coding model double (offline-browser-model-double) and approved in the browser, never executed'
                : 'explicit offline test double; no real container execution',
        spec_tools: daily || documentsOnly || terminalOnly || modelsOnly ? 'not exercised' : SPEC_DOUBLES,
        document_tools: daily || specsOnly || terminalOnly || modelsOnly
          ? 'not exercised'
          : 'WS7 steps 1a and 1b: Brief as DOCX and Packet as HTML built by the API process; uploads to a disposable blob store; document jobs by the backend\'s labelled offline test double (BHIV_BROWSER_DOCUMENTS=double), then the API restarted with BHIV_BROWSER_DOCUMENTS=double_slow (the same double, each job waiting about 4 s, for Cancel and typing during an import), then with BHIV_BROWSER_DOCUMENTS=unavailable (a runner whose docker executable does not exist); no document container ran',
        terminal_tools: daily || documentsOnly || specsOnly || modelsOnly ? 'not exercised' : TERMINAL_DOUBLES,
        model_doubles: daily || documentsOnly || specsOnly || terminalOnly ? 'not exercised' : MODEL_DOUBLES,
        // --spec-full ran none of the workflows above: their keys keep their places and say so (the lines above
        // stay as they are; src/modelDisplay.test.tsx pins the model_doubles line).
        ...(specFullOnly
          ? {
              coding_runner: 'explicit offline test double: the three story runs were executed by the labelled runner double (completion origin offline_test_double) and the focus-monitor run was planned only; no real container execution',
              spec_tools: 'not exercised',
              document_tools: 'not exercised',
              terminal_tools: 'not exercised',
              model_doubles: 'not exercised',
            }
          : {}),
        spec_full_tools: daily || documentsOnly || specsOnly || terminalOnly || modelsOnly ? 'not exercised' : SPEC_FULL_DOUBLES,
        review_tools: daily || documentsOnly || specsOnly || terminalOnly || modelsOnly || specFullOnly ? 'not exercised' : REVIEW_DOUBLES,
        // --reviews ran none of the workflows above: their keys keep their places and say so (the lines above stay as they
        // are; src/modelDisplay.test.tsx pins the model_doubles line).
        ...(reviewsOnly
          ? {
              spec_tools: 'not exercised',
              document_tools: 'not exercised',
              terminal_tools: 'not exercised',
              model_doubles: 'not exercised',
              spec_full_tools: 'not exercised',
            }
          : {}),
        transport: 'real HTTP',
        database: schemaRecovery
          ? 'temporary legacy SQLite upgraded with a verified backup'
          : 'fresh migrated SQLite',
        frontend: 'Vite production build',
        live_model_tested: false,
        generated_code_executed: false,
        production_deployment_tested: false,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(JSON.stringify({ result: 'passed', checks: results }, null, 2));
} catch (error) {
  // The fixture API's own log (e.g. a server-side traceback) explains UI timeouts.
  await fs.writeFile(path.join(cacheRoot, 'browser-server.log'), String(serverOutput || '')).catch(() => {});
  if (page) {
    await page
      .screenshot({ path: path.join(cacheRoot, 'browser-failure.png'), fullPage: true })
      .catch(() => {});
    await fs
      .writeFile(
        path.join(cacheRoot, 'browser-failure.txt'),
        await page.$eval('body', (el) => el.innerText).catch(() => ''),
      )
      .catch(() => {});
  }
  console.error(error.stack || error.message);
  console.error('Completed checks:', results.join(', '));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (apiProcess && apiProcess.exitCode === null) {
    apiProcess.kill();
    await new Promise((resolve) => {
      apiProcess.once('exit', resolve);
      setTimeout(resolve, 5000);
    });
  }
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  if (!path.resolve(temporary).startsWith(path.resolve(cacheRoot) + path.sep))
    throw new Error('Unsafe temporary path');
  // D-W83: on Windows the API process can hold test.db for a moment after it exits (EBUSY);
  // Node's rm retries such errors, as the coding and artifact folders below do.
  await fs.rm(temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  if (!path.basename(codingTemporary).startsWith('bhiv-coding-browser-') ||
      !path.resolve(codingTemporary).startsWith(path.resolve(os.tmpdir()) + path.sep))
    throw new Error('Unsafe coding temporary path');
  // Workspace files are read-only by design; make them writable before removal.
  await fs.rm(codingTemporary, { recursive: true, force: true, maxRetries: 3 }).catch(async () => {
    for (const name of await fs.readdir(codingTemporary, { recursive: true })) {
      await fs.chmod(path.join(codingTemporary, name), 0o666).catch(() => {});
    }
    await fs.rm(codingTemporary, { recursive: true, force: true });
  });
  if (!path.basename(artifactTemporary).startsWith('bhiv-artifacts-browser-') ||
      !path.resolve(artifactTemporary).startsWith(path.resolve(os.tmpdir()) + path.sep))
    throw new Error('Unsafe artifact temporary path');
  // Stored blobs are read-only by design as well.
  await fs.rm(artifactTemporary, { recursive: true, force: true, maxRetries: 3 }).catch(async () => {
    for (const name of await fs.readdir(artifactTemporary, { recursive: true })) {
      await fs.chmod(path.join(artifactTemporary, name), 0o666).catch(() => {});
    }
    await fs.rm(artifactTemporary, { recursive: true, force: true });
  });
}
