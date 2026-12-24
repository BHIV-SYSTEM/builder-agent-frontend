// WS14 sandbox terminal v1 (architecture A-13, A-14, A-17; packet P3 Amendment B-12), in a real
// browser against the backend's browser fixture: real HTTP, a migrated SQLite database and the coding
// fixture's enrolled Git repository (tests/browser_server.py, tests/coding_browser_fixture.py).
//
// LABELLED DOUBLES ONLY (each is named in the results this writes):
// - Every terminal command runs in the backend's labelled offline terminal double (OfflineTerminalRunner,
//   runner origin offline_test_double), which the backend selects with ENVIRONMENT=test and
//   BHIV_BROWSER_TEST=1. Its first output line says that no container ran; `ls` lists the seeded file
//   names, `exit N` exits with N, `timeout-fixture` reports a timeout and `secret-fixture` prints a
//   fixture secret line that the server stores redacted. No sandbox container ever starts here.
// - The run's plan comes from the backend's labelled coding model double ("offline-browser-model-double").
//   The plan is approved by the owner fixture account's automated API call (not independent review) and
//   the run is never executed, so the coding runner double does not run either.
// - The accounts, the repository and the run are synthetic fixtures.
// - Phase 2 restarts the API with TERMINAL_REVIEWER_CAN_READ=true and TERMINAL_END_SESSION_ON_TIMEOUT=false
//   (restartApi, as tests/documents_workflow.mjs does); browser_smoke.mjs pins the defaults before that.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

/** What this workflow exercised, for the results file (browser_smoke.mjs). */
export const TERMINAL_DOUBLES =
  'WS14 sandbox terminal: the backend\'s labelled offline terminal double (OfflineTerminalRunner, runner origin offline_test_double; its first output line says no container ran), selected by ENVIRONMENT=test and BHIV_BROWSER_TEST=1; the run is planned by the labelled coding model double (offline-browser-model-double) and approved through the API, never executed; the API then restarted with TERMINAL_REVIEWER_CAN_READ=true and TERMINAL_END_SESSION_ON_TIMEOUT=false; no container ran';

const PASSWORD = 'coding-fixture-password';
const TASK_REF = 'browser:terminal-check';
// Clear of the fixture's trigger words (the model double reacts to "slow", "provider outage",
// "intentional failure" and the honesty fixture phrases).
const GOAL = 'Sandbox terminal browser check: correct add() in the three approved calculator files.';
// A second run of the same owner, whose open session makes the first run's start refused (REQ-32).
const OTHER_TASK_REF = 'browser:terminal-other';
const OTHER_GOAL = 'Sandbox terminal browser check, second run: correct add() in the three approved calculator files.';
// The coding model double proposes changes to exactly these files, and the enrolled fixture
// repository permits exactly these.
const PLANNED = ['calculator.py', 'calculator.js', 'calculator.ts'];
// Exact texts (src/components/terminal/terminal.ts; src/terminal.test.ts pins them there).
const HEADING = 'Sandbox terminal';
const FIXED_LABEL =
  'Runs in an isolated container with no network, on a copy of the files — not in your folders, not in the repository. Results here are not official evidence.';
const ORIGIN_DOUBLE = 'Ran in: offline test double (no container ran)';
const EXIT_BADGE_CLASS = 'shrink-0 rounded bg-[#2B3138] px-1.5 py-0.5 font-semibold text-[#D9DEE3]';
const READ_ONLY_TEXT = "Read-only: you are this run's reviewer. Only the run's owner can run commands.";
const CLOSED_BY_YOU = 'Closed by you.';
const START = 'Start sandbox session';
const RUN = 'Run command';
const CLOSE = 'Close session';
const CHECK_AGAIN = 'Check again';
// The server's session_active text (backend app/terminal/service.py TEXTS).
const SESSION_ACTIVE_TEXT = 'You already have an open sandbox session. Close it before starting another.';
// The double's first output line (backend app/terminal/runner.py DOUBLE_FIRST_LINE) and the fixture
// secret it prints for `secret-fixture` (DOUBLE_SECRET_LINE), which must never reach the page.
const DOUBLE_FIRST_LINE = 'sandbox terminal offline test double: no container ran; this is fixed test output.';
const FIXTURE_SECRET = 'fixture-secret-0123456789';
// The never-green rule (src/terminal.test.ts B-11), here on the panel's markup.
const GREEN = /success|emerald|green|#14532d|#bbf7d0/i;

export async function runTerminalWorkflow({ page, until, uiBase, apiBase, evidenceDir, results, restartApi }) {
  const accounts = {};
  const dialogs = [];
  const onDialog = (dialog) => {
    dialogs.push(`${dialog.type()}: ${dialog.message()}`);
    void dialog.accept();
  };
  page.on('dialog', onDialog);

  const account = async (role) => {
    if (!accounts[role]) {
      const response = await fetch(apiBase + '/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `coding-${role}-fixture@example.com`, password: PASSWORD }),
      });
      assert.equal(response.status, 200, `fixture login: ${role}`);
      const body = await response.json();
      accounts[role] = { token: body.access_token, id: body.user.id };
    }
    return accounts[role];
  };
  /** An API call that must succeed; `key` is sent as the Idempotency-Key (the coding create and plan need one). */
  const call = async (role, endpoint, { method = 'GET', body, key } = {}) => {
    const { token } = await account(role);
    const response = await fetch(apiBase + endpoint, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    assert.ok(response.ok, `API ${method} ${endpoint}: ${response.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
  /** An API call whose answer is returned as it is (for the expected 404 and 403); asserts nothing. */
  const raw = async (role, endpoint, { method = 'GET', body } = {}) => {
    const { token } = await account(role);
    const response = await fetch(apiBase + endpoint, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    return { status: response.status, body: parsed };
  };
  // Account switching replaces the session token, then boots the app afresh at the route (a unique
  // query string forces a full document load; the HashRouter ignores it).
  let views = 0;
  const open = async (role, runId) => {
    const { token } = await account(role);
    await page.evaluate((value) => sessionStorage.setItem('bhiv_auth_token', value), token);
    await page.goto(`${uiBase}/?terminal-view=${++views}#/coding?run=${encodeURIComponent(runId)}`);
    await until(
      () => page.evaluate((ref) => document.querySelector('[aria-label="Selected coding run"] h2')?.textContent === ref, TASK_REF),
      `${role} sees the run`,
      30000,
    );
  };
  const panel = '[data-testid="terminal-panel"]';
  const commandForm = `${panel} form[aria-label="Run a command"]`;
  const commandInput = `${commandForm} input[type="text"]`;
  const textIn = (selector) => page.evaluate((s) => document.querySelector(s)?.innerText ?? '', selector);
  const waitTextIn = (selector, value, label = value) =>
    until(async () => (await textIn(selector)).includes(value), `${selector} shows: ${label}`, 30000);
  const buttonIn = (scope, label) =>
    page.evaluate(
      (selector, text) => {
        const button = [...document.querySelectorAll(`${selector} button`)].find((b) => b.textContent.trim() === text);
        return button ? (button.disabled ? 'disabled' : 'enabled') : 'missing';
      },
      scope,
      label,
    );
  /** Clicks the button with this text inside `scope` once it is enabled. */
  const pressIn = async (scope, label) => {
    await until(async () => (await buttonIn(scope, label)) === 'enabled', `button ready: ${label} in ${scope}`, 30000);
    await page.evaluate(
      (selector, text) => [...document.querySelectorAll(`${selector} button`)].find((b) => b.textContent.trim() === text).click(),
      scope,
      label,
    );
  };
  // React-controlled fields: the native value setter, then the event React listens to (by the field's
  // label's first text node, inside a scope: the browser suites' convention).
  const fill = (scope, name, value) =>
    page.evaluate(
      (selector, label, next) => {
        const el = [...document.querySelectorAll(`${selector} label`)]
          .find((item) => item.firstChild?.textContent?.trim() === label)
          ?.querySelector('input,textarea,select');
        if (!el) throw new Error('Missing field: ' + label);
        if (el.disabled || el.readOnly) throw new Error('Field is not editable: ' + label);
        const prototype =
          el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, 'value').set.call(el, next);
        if (el.value !== next) throw new Error(`Value unavailable for ${label}: ${next}`);
        el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      },
      scope,
      name,
      value,
    );
  const openTerminal = async () => {
    await page.waitForSelector('#coding-tab-terminal');
    await page.evaluate(() => document.getElementById('coding-tab-terminal').click());
    await page.waitForSelector(`${panel} #terminal-heading`);
  };
  const runCommand = async (text) => {
    await page.waitForSelector(commandInput);
    await fill(commandForm, 'Command', text);
    await pressIn(commandForm, RUN);
  };
  const panelHtml = () => page.evaluate((s) => document.querySelector(s)?.outerHTML ?? '', panel);
  const fixedLabelCount = async () => (await textIn(panel)).split(FIXED_LABEL).length - 1;
  /** The text of the opened "Server policy" disclosure. */
  const policyText = async () => {
    await page.evaluate((s) => {
      const summary = [...document.querySelectorAll(`${s} details > summary`)].find((item) => item.textContent.trim() === 'Server policy');
      if (!summary) throw new Error('Missing the Server policy disclosure');
      if (!summary.parentElement.open) summary.click();
    }, panel);
    return page.evaluate((s) => {
      const summary = [...document.querySelectorAll(`${s} details > summary`)].find((item) => item.textContent.trim() === 'Server policy');
      return summary?.parentElement.innerText ?? '';
    }, panel);
  };

  /** A run planned by the coding model double and approved by the owner through the API; never executed. */
  const approvedRun = async (taskRef, goal) => {
    const reviewer = await account('reviewer');
    let run = await call('owner', '/coding/runs', {
      method: 'POST',
      key: randomUUID(),
      body: {
        mode: 'manual_test',
        task_ref: taskRef,
        repository_id: 'arithmetic',
        model_profile_id: 'gemini',
        reviewer_id: reviewer.id,
        goal,
        acceptance_criteria: 'The unchanged tests verify arithmetic addition.',
        non_goals: 'Do not edit, skip or delete the tests.',
        write_paths: PLANNED,
        deadline: new Date(Date.now() + 3600000).toISOString(),
      },
    });
    run = await call('owner', `/coding/runs/${run.id}/plan`, { method: 'POST', key: randomUUID(), body: { expected_revision: run.revision } });
    assert.equal(run.status, 'awaiting_approval', `the coding model double proposed a plan (${taskRef})`);
    assert.match(run.details.plan_sha256 ?? '', /^[a-f0-9]{64}$/);
    const flags = [...new Set((run.details.honesty?.flag ?? []).map((item) => item?.code).filter(Boolean))].sort();
    run = await call('owner', `/coding/runs/${run.id}/approve-plan`, {
      method: 'POST',
      body: { expected_revision: run.revision, plan_sha256: run.details.plan_sha256, acknowledged_flags: flags },
    });
    assert.equal(run.status, 'approved', `the run is approved (${taskRef})`);
    return run;
  };
  /** Waits until a session's status through the API is `status`; a timeout names the last status seen. */
  const sessionStatus = async (sessionId, status, label) => {
    let last = null;
    try {
      await until(async () => (last = (await call('owner', `/terminal/sessions/${sessionId}`)).status) === status, label, 30000);
    } catch (error) {
      throw new Error(`${error.message}; last status ${last}`);
    }
  };

  try {
    // ---- Setup through the API: a run planned by the coding model double and approved; never executed.
    await page.setViewport({ width: 1440, height: 1050 });
    const runId = (await approvedRun(TASK_REF, GOAL)).id;
    const before = await call('owner', `/coding/runs/${runId}`);
    const unchanged = async (when) => {
      const now = await call('owner', `/coding/runs/${runId}`);
      assert.equal(now.revision, before.revision, `the run's revision is unchanged ${when}`);
      assert.equal(now.status, before.status, `the run's status is unchanged ${when}`);
      assert.deepEqual(now.details.execution ?? null, before.details.execution ?? null, `the run has no execution ${when}`);
    };
    results.push(`terminal: setup run ${TASK_REF} planned by the labelled coding model double (offline-browser-model-double) and approved through the API (revision ${before.revision}, status ${before.status}); never executed`);

    // ---- Phase 1, default switches. 1: the owner opens the Terminal tab: heading and fixed label once.
    await open('owner', runId);
    await openTerminal();
    assert.equal(await page.evaluate((s) => document.querySelector(`${s} #terminal-heading`)?.tagName, panel), 'H3');
    assert.equal(await page.evaluate((s) => document.querySelector(`${s} #terminal-heading`)?.textContent, panel), HEADING);
    await page.waitForSelector(`${panel} input[name="terminal-source"][value="candidate"]`);
    assert.equal(await fixedLabelCount(), 1, 'the fixed label shows exactly once');
    results.push(`terminal: the owner's Terminal tab shows the h3 "${HEADING}" and the fixed label exactly once: "${FIXED_LABEL}"`);

    // 1b: a refused start (REQ-32, D-T38). With the owner's session open on a second run, Start is
    // refused with the server's sentence and stays disabled until Check again reads the view again.
    const other = await approvedRun(OTHER_TASK_REF, OTHER_GOAL);
    const otherView = await call('owner', `/terminal/sessions?run_id=${other.id}`);
    const otherSession = await call('owner', '/terminal/sessions', {
      method: 'POST',
      key: randomUUID(),
      body: { run_id: other.id, source: 'candidate', language: otherView.languages?.[0] ?? null },
    });
    await sessionStatus(otherSession.id, 'active', "the second run's session is open");
    await pressIn(panel, START);
    await waitTextIn(`${panel} [role="alert"]`, SESSION_ACTIVE_TEXT);
    assert.equal(await buttonIn(panel, START), 'disabled', 'Start is disabled after the refusal');
    assert.equal(await buttonIn(panel, CHECK_AGAIN), 'enabled', 'Check again is offered beside Start');
    // D-T55 (the R2 verifier's S2): focus moves to Check again after the refusal.
    await until(() => page.evaluate(() => document.activeElement?.id === 'terminal-check-again'), 'focus moves to Check again after the refusal');
    await call('owner', `/terminal/sessions/${otherSession.id}/close`, { method: 'POST', body: {} });
    await sessionStatus(otherSession.id, 'ended', "the second run's session ended");
    assert.equal(await buttonIn(panel, START), 'disabled', 'Start stays disabled until Check again');
    await pressIn(panel, CHECK_AGAIN);
    await until(async () => (await buttonIn(panel, START)) === 'enabled', 'Start can be pressed after Check again', 30000);
    assert.equal(await buttonIn(panel, CHECK_AGAIN), 'missing', 'Check again is gone after the check');
    assert.equal(await page.$(`${panel} [role="alert"]`), null, 'the refusal alert is gone after the check');
    await until(() => page.evaluate(() => document.activeElement?.id === 'terminal-start'), 'focus moves to Start after Check again');
    results.push(`terminal: with the owner's session open on a second run (${OTHER_TASK_REF}, started through the API), Start sandbox session is refused with "${SESSION_ACTIVE_TEXT}" and stays disabled, with Check again beside it and focus on it; after that session was closed, Check again re-reads the view, Start can be pressed and focus moves to it`);

    // 2: Approved changes (selected first), Start sandbox session: the labelled double.
    assert.equal(
      await page.evaluate((s) => document.querySelector(`${s} input[name="terminal-source"][value="candidate"]`)?.checked, panel),
      true,
      'Approved changes is selected at first',
    );
    await pressIn(panel, START);
    await waitTextIn(panel, ORIGIN_DOUBLE);
    await page.waitForSelector(commandInput);
    await until(() => page.evaluate((s) => document.activeElement === document.querySelector(s), commandInput), 'focus moves to the command input after a start');
    results.push(`terminal: Approved changes, Start sandbox session: "${ORIGIN_DOUBLE}" (the labelled offline terminal double); focus moves to the Command input`);

    // 3: ls, exit 3 (a neutral badge) and echo secret-fixture (redacted).
    await runCommand('ls');
    await waitTextIn(panel, DOUBLE_FIRST_LINE);
    await waitTextIn(panel, 'calculator.py');
    await waitTextIn(panel, 'Finished: exit code 0');
    // The input is emptied after the run's 2xx (FE-T6), so the fills below start from an empty field.
    await until(() => page.$eval(commandInput, (el) => el.value === ''), 'the command input is empty after a run');
    await runCommand('exit 3');
    await waitTextIn(panel, 'Finished: exit code 3');
    const badges = await page.evaluate(
      (s) => [...document.querySelectorAll(`${s} summary span`)].filter((el) => !el.children.length && el.textContent.trim() === 'exit 3').map((el) => el.className),
      panel,
    );
    assert.deepEqual(badges, [EXIT_BADGE_CLASS], 'the exit badge is the neutral EXIT_BADGE_CLASS');
    await runCommand('echo secret-fixture');
    await waitTextIn(panel, '[REDACTED]');
    await waitTextIn(panel, 'Finished: exit code 0');
    const markup = await panelHtml();
    assert.ok(!markup.includes(FIXTURE_SECRET), 'the fixture secret never reaches the page');
    assert.ok(!(await page.evaluate(() => document.body.textContent.includes('fixture-secret-0123456789'))), 'the fixture secret is nowhere in the document');
    // FE-T7 (D-T58): each output <pre> sits in a <figure> named by a visually hidden caption; no <pre> carries a name.
    const captions = await page.evaluate(
      (s) => [...document.querySelectorAll(`${s} figure`)].map((figure) => ({
        caption: figure.querySelector(':scope > figcaption.sr-only')?.textContent ?? null,
        pre: !!figure.querySelector(':scope > pre'),
      })),
      panel,
    );
    assert.deepEqual(
      captions,
      [1, 2, 3].map((number) => ({ caption: `Sandbox terminal output of command ${number}`, pre: true })),
      'each output is a figure with its caption',
    );
    assert.equal(await page.$(`${panel} pre[aria-label]`), null, 'no output <pre> carries an aria-label');
    results.push(`terminal: ls shows the double's first line ("${DOUBLE_FIRST_LINE}") and calculator.py with "Finished: exit code 0", and the command input is empty after the run; exit 3 shows the badge "exit 3" with exactly the neutral class; echo secret-fixture shows [REDACTED] and the fixture secret is nowhere in the page; each output <pre> is inside a <figure> captioned "Sandbox terminal output of command N" (visually hidden), with no aria-label on the <pre>`);

    // 4: ArrowUp recalls the last command; nothing is green; the run is unchanged.
    await page.focus(commandInput);
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.$eval(commandInput, (el) => el.value), 'echo secret-fixture', 'ArrowUp recalls the last command');
    assert.ok(!GREEN.test(await panelHtml()), 'nothing in the Terminal tab is green');
    await unchanged('after three terminal commands');
    results.push('terminal: ArrowUp in the empty Command input recalls "echo secret-fixture"; the panel markup has no success, emerald, green, #14532d or #bbf7d0; the run\'s revision, status and execution are unchanged through the API');

    // 5: the reviewer, with the default switches: no Terminal tab, and the API answers 404.
    const reviewerRead = page.waitForResponse(
      (response) => response.url() === `${apiBase}/terminal/sessions?run_id=${runId}` && response.request().method() === 'GET',
      { timeout: 30000 },
    );
    await open('reviewer', runId);
    assert.equal((await reviewerRead).status(), 404, "the reviewer's page asked the terminal API and got 404");
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(await page.$('#coding-tab-terminal'), null, 'the reviewer has no Terminal tab');
    assert.equal((await raw('reviewer', `/terminal/sessions?run_id=${runId}`)).status, 404);
    results.push('terminal: with the default TERMINAL_REVIEWER_CAN_READ=false the run\'s reviewer has no Terminal tab, and GET /terminal/sessions?run_id= answers the reviewer 404');

    // 6: the owner closes the session: "Closed by you.", no command input, and focus on the heading.
    await open('owner', runId);
    await openTerminal();
    await pressIn(panel, CLOSE);
    await waitTextIn(panel, CLOSED_BY_YOU);
    await until(async () => !(await page.$(commandForm)), 'the command input is gone after the close', 30000);
    assert.equal(await page.$(`${panel} input[type="text"]`), null, 'no command input after the close');
    await until(() => page.evaluate(() => document.activeElement?.id === 'terminal-heading'), 'focus moves to the heading after Close session');
    const firstSession = (await call('owner', `/terminal/sessions?run_id=${runId}`)).sessions[0];
    assert.equal(firstSession.status, 'ended');
    assert.equal(firstSession.end_reason, 'closed_by_owner');
    results.push(`terminal: Close session shows "${CLOSED_BY_YOU}", the command input is gone and focus is on the heading; the API reports the session ended (closed_by_owner)`);

    // 7 (FE-T1, D-T52): a session the server ended without the panel. The owner starts a session in
    // the panel, it is closed through the API (not the panel), and a window focus makes the panel read
    // it again: within 5 s it shows the end, with no Close session and no command input. The idle
    // re-read would only come after 30 s here, so the focus read is the one that notices.
    await pressIn(panel, START);
    await page.waitForSelector(commandInput);
    const outside = (await call('owner', `/terminal/sessions?run_id=${runId}`)).sessions[0];
    assert.notEqual(outside.id, firstSession.id, 'a new session was started in the panel');
    assert.equal(outside.status, 'active');
    await call('owner', `/terminal/sessions/${outside.id}/close`, { method: 'POST', body: {} });
    await sessionStatus(outside.id, 'ended', 'the session closed through the API ended');
    assert.ok(await page.$(commandInput), 'before the focus the panel still shows the session it last read');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await until(
      async () =>
        (await textIn(`${panel} [role="status"]`)).includes(CLOSED_BY_YOU) &&
        (await buttonIn(panel, CLOSE)) === 'missing' &&
        !(await page.$(commandInput)),
      'within 5 s of a window focus the panel shows the session the API closed as ended',
      5000,
    );
    assert.ok((await textIn(panel)).includes(CLOSED_BY_YOU));
    results.push(`terminal: a session started in the panel and then closed through the API shows as ended within 5 s of a window focus ("${CLOSED_BY_YOU}" in the status paragraph), with no Close session and no command input`);

    // ---- Phase 2: the API restarts with two switches toggled (its startup sweep ends only sessions
    // created before the restart; phase 1's session is already closed).
    await restartApi({ TERMINAL_REVIEWER_CAN_READ: 'true', TERMINAL_END_SESSION_ON_TIMEOUT: 'false' });

    // 2: the owner first: the closed session above the form, a new session, then timeout-fixture.
    await open('owner', runId);
    await openTerminal();
    await waitTextIn(panel, CLOSED_BY_YOU);
    await pressIn(panel, START);
    await page.waitForSelector(commandInput);
    const view = await call('owner', `/terminal/sessions?run_id=${runId}`);
    const session = await call('owner', `/terminal/sessions/${view.sessions[0].id}`);
    assert.equal(session.status, 'active');
    const limit = session.limits.command_timeout_seconds;
    assert.ok(Number.isInteger(limit), 'the session records its time limit');
    await runCommand('timeout-fixture');
    const stopped = `Stopped: the command passed its ${limit} s limit. The session is still open.`;
    await waitTextIn(panel, stopped);
    await page.waitForSelector(commandInput);
    assert.equal(await buttonIn(panel, CLOSE), 'enabled', 'Close session is still there');
    const after = await call('owner', `/terminal/sessions/${session.id}`);
    assert.equal(after.status, 'active', 'the session is still open');
    assert.equal(after.limits.end_session_on_timeout, false, 'the session recorded end_session_on_timeout false');
    const timedOut = after.commands.find((item) => item.command === 'timeout-fixture');
    assert.equal(timedOut?.status, 'timed_out');
    assert.equal(timedOut?.stopped_in_place, true, 'the command was stopped in place');
    const policy = await policyText();
    assert.ok(policy.includes('A command that passes a limit ends the session') && policy.includes('no (TERMINAL_END_SESSION_ON_TIMEOUT)'), policy);
    assert.ok(policy.includes("The run's reviewer can read this terminal") && policy.includes('yes (TERMINAL_REVIEWER_CAN_READ)'), policy);
    assert.ok(!GREEN.test(await panelHtml()), 'nothing in the Terminal tab is green');
    results.push(`terminal: after restarting the API with TERMINAL_REVIEWER_CAN_READ=true and TERMINAL_END_SESSION_ON_TIMEOUT=false, the owner's timeout-fixture shows "${stopped}" with the input and Close session still there; the API reports the session active, its limits.end_session_on_timeout false and the command timed_out with stopped_in_place true; the Server policy disclosure shows "no (TERMINAL_END_SESSION_ON_TIMEOUT)" and "yes (TERMINAL_REVIEWER_CAN_READ)"`);

    // 3: the reviewer reads the owner's history read-only, and may not close the session.
    await open('reviewer', runId);
    await page.waitForSelector('#coding-tab-terminal', { timeout: 30000 });
    await openTerminal();
    await waitTextIn(panel, READ_ONLY_TEXT);
    await waitTextIn(panel, '$ timeout-fixture');
    await waitTextIn(panel, stopped);
    assert.equal(await page.$(`${panel} input`), null, 'the reviewer has no input');
    assert.equal(await page.$(`${panel} form`), null, 'the reviewer has no form');
    for (const label of [START, CLOSE, RUN]) assert.equal(await buttonIn(panel, label), 'missing', `the reviewer has no ${label}`);
    assert.equal(await fixedLabelCount(), 1, 'the fixed label shows exactly once for the reviewer');
    const refused = await raw('reviewer', `/terminal/sessions/${session.id}/close`, { method: 'POST', body: {} });
    assert.equal(refused.status, 403);
    assert.equal(refused.body?.code, 'owner_only');
    assert.equal((await call('owner', `/terminal/sessions/${session.id}`)).status, 'active', "the reviewer's refused close changed nothing");
    results.push(`terminal: with TERMINAL_REVIEWER_CAN_READ=true the run's reviewer sees the Terminal tab read-only ("${READ_ONLY_TEXT}") with the owner's history ($ timeout-fixture) and no input, Start sandbox session or Close session; the reviewer's POST .../close answers 403 owner_only`);

    // 4: the screenshot once the app shell is at rest (the sidebar's transform and the main column's
    // padding animate for 150 ms), then no sideways overflow at 390 px.
    await page.evaluate(() => window.scrollTo(0, 0));
    const shell = () =>
      page.evaluate(() => {
        const aside = document.querySelector('aside.fixed');
        const column = aside?.nextElementSibling;
        const moving = document.getAnimations().filter((item) => item.constructor?.name === 'CSSTransition' && item.playState === 'running').length;
        return {
          left: aside ? Math.round(aside.getBoundingClientRect().left) : null,
          width: aside ? Math.round(aside.getBoundingClientRect().width) : null,
          padding: column ? getComputedStyle(column).paddingLeft : null,
          scrollX: window.scrollX,
          moving,
        };
      });
    let geometry = null;
    try {
      await until(
        async () => {
          geometry = await shell();
          return geometry.left === 0 && geometry.scrollX === 0 && geometry.moving === 0 && geometry.padding === `${geometry.width}px`;
        },
        'the app shell is at rest before the screenshot',
        10000,
      );
    } catch (error) {
      throw new Error(`${error.message}; last shell geometry ${JSON.stringify(geometry)}`);
    }
    await page.screenshot({ path: path.join(evidenceDir, 'terminal-desktop.png'), fullPage: true });
    results.push(`terminal: before the screenshot the sidebar is at rest at x 0, ${geometry.width} px wide, the main column's left padding is ${geometry.padding} and no transition runs`);
    await page.setViewport({ width: 390, height: 844 });
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Terminal tab mobile overflow');
    await page.setViewport({ width: 1440, height: 1050 });
    await unchanged('after both phases');
    await call('owner', `/terminal/sessions/${session.id}/close`, { method: 'POST', body: {} });
    results.push('terminal: screenshot terminal-desktop.png; no sideways overflow at 390 px; the run is still unchanged through the API, and the owner closes the session at the end');
    assert.deepEqual(dialogs, [], 'no browser dialog appeared');
  } finally {
    page.off('dialog', onDialog);
  }
}
