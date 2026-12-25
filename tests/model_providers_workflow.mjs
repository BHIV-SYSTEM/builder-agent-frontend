// WS16 model providers (architecture A-21; packet P7 Amendment B-10), in a real browser against the
// backend's browser fixture: real HTTP, a migrated SQLite database and the coding fixture's enrolled
// Git repository (tests/browser_server.py, tests/coding_browser_fixture.py).
//
// LABELLED DOUBLES ONLY (each is named in the results this writes):
// - Both runs are planned by the backend's labelled coding model double ("offline-browser-model-double").
//   For a Claude or OpenAI profile it answers with a model-call/1 record whose origin is
//   offline_test_double; no model provider is called. Refusing mocked transports sit on both adapters
//   (anthropic_messages.TRANSPORT, openai_responses.TRANSPORT), so no request could reach one anyway.
// - CLAUDE_PLAN_CREDITS_API_KEY and OPENAI_STANDARD_API_KEY hold the fixture's placeholder
//   ("browser-fixture-placeholder-not-a-key", never a key), so those two profiles show as configured;
//   CLAUDE_STANDARD_API_KEY is empty, so claude-standard shows as not configured. No live-check record
//   exists, so every live check reads "not verified".
// - The owner fixture account approves both plans in the browser (an automated owner action, not
//   independent review); neither run is executed, so the coding runner double does not run.
// - The accounts, the repository and the runs are synthetic fixtures. Nothing restarts the API.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

/** What this workflow exercised, for the results file (browser_smoke.mjs). */
export const MODEL_DOUBLES =
  'WS16 model providers: the backend browser fixture\'s labelled coding model double (offline-browser-model-double; its model-call/1 records have origin offline_test_double) planned one claude-plan-credits run (created in the intake) and one openai-standard run (created through the API); the owner fixture account approved both in the browser (an automated owner action, not independent review) and neither was executed; CLAUDE_PLAN_CREDITS_API_KEY and OPENAI_STANDARD_API_KEY hold the fixture\'s placeholder (never a key) and CLAUDE_STANDARD_API_KEY is empty; refusing mocked transports sit on both adapters; no live-check record exists and no model provider was called';

const PASSWORD = 'coding-fixture-password';
const CLAUDE_REF = 'browser:models-claude';
const OPENAI_REF = 'browser:models-openai';
// Clear of the fixture's trigger words (the model double reacts to "slow", "provider outage",
// "intentional failure" and the honesty fixture phrases).
const CLAUDE_GOAL = 'Model providers browser check: correct add() in the three approved calculator files.';
const OPENAI_GOAL = 'Model providers browser check, second run: correct add() in the three approved calculator files.';
const CRITERIA = 'The unchanged tests verify arithmetic addition.';
// The coding model double proposes changes to exactly these files, and the fixture repository permits them.
const PLANNED = ['calculator.py', 'calculator.js', 'calculator.ts'];

// Exact texts (src/components/models/modelText.ts and src/components/coding/IntakeForm.tsx;
// src/modelDisplay.test.tsx checks that this file holds each of them as the exports build it).
const CONFIGURED_TEXT = 'Configured (the key setting has a value on the server; not verified)';
const NOT_CONFIGURED_TEXT = 'Not configured';
const NOT_VERIFIED_TEXT = 'Not verified: no live check has passed for this key and model.';
// MODEL_KEY_SOURCE=environment_first: tests/browser_server.py pins it when run as a script.
const KEY_SOURCE_TEXT = 'Operating-system variables win over the backend .env.';
const CREDENTIAL_ROWS = [
  ['Google Gemini — key', CONFIGURED_TEXT],
  ['Claude (Anthropic) — Plan credits', CONFIGURED_TEXT],
  ['Claude (Anthropic) — Standard', NOT_CONFIGURED_TEXT],
  ['OpenAI — Standard', CONFIGURED_TEXT],
];
const PROFILE_OPTIONS = [
  { value: '', text: 'Select provider/model', disabled: false },
  { value: 'gemini', text: 'gemini / fixture-model, version fixture-version', disabled: false },
  { value: 'claude-plan-credits', text: 'Claude (Anthropic) · Plan credits · claude-opus-5-5 — not verified', disabled: false },
  { value: 'claude-standard', text: 'Claude (Anthropic) · Standard · claude-opus-5-5 — key not configured', disabled: true },
  { value: 'openai-standard', text: 'OpenAI · Standard · gpt-6.3-astra — not verified', disabled: false },
];
const PLAN_CREDITS_HINT = 'Credits come from the Plan credits key. When they run out, Builder says so and does not switch profiles.';
const CLAUDE_LINES = [
  'Provider: Claude (Anthropic)',
  'Key: Plan credits (CLAUDE_PLAN_CREDITS_API_KEY)',
  'Model: claude-opus-5-5 requested; offline-browser-model-double reported by the offline test double',
  'Effort: high',
  'Tokens: 150 total',
  'Offline test double: no provider was called.',
];
const OPENAI_LINES = [
  'Provider: OpenAI',
  'Key: Standard (OPENAI_STANDARD_API_KEY)',
  'Model: gpt-6.3-astra requested; offline-browser-model-double reported by the offline test double',
  'Effort: high',
  'Tokens: 150 total',
  'Offline test double: no provider was called.',
];
const CLAUDE_CONTEXT = 'declared · Plan credits';
const OPENAI_CONTEXT = 'declared · Standard';
const APPROVE = 'Approve this plan and file scope';
const GENERATE = 'Generate implementation plan';
const INSPECT = 'Inspect approved repository';
// The never-green rule (A-19), applied only to the card, the intake label and hint, and the model-call
// fact: the page itself holds "successful" (CodingPage.tsx), DiffView's emerald counts and the
// container exit badge's #14532d (CodingEvidence.tsx), none of them about a model.
const GREEN = /success|emerald|green|#14532d|#bbf7d0/i;

const SELECTED = '[aria-label="Selected coding run"]';
const INTAKE = 'aside[aria-label="Coding runs"]';
const CARD = '[data-testid="model-providers"]';
const HINT = '[data-testid="coding-model-hint"]';
const MODEL_CALL = '[data-testid="coding-model-call"]';

/** The non-empty lines of an innerText. */
const linesOf = (text) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

export async function runModelProvidersWorkflow({ page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results }) {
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
  // Account switching replaces the session token, then boots the app afresh at the route (a unique
  // query string forces a full document load; the HashRouter ignores it).
  let views = 0;
  const open = async (role, route) => {
    const { token } = await account(role);
    await page.evaluate((value) => sessionStorage.setItem('bhiv_auth_token', value), token);
    await page.goto(`${uiBase}/?models-view=${++views}#${route}`);
  };
  /** Opens a run by its id and waits until the page shows it. */
  const openRun = async (runId, reference) => {
    await open('owner', `/coding?run=${encodeURIComponent(runId)}`);
    await until(
      () => page.evaluate((selector, ref) => document.querySelector(`${selector} h2`)?.textContent === ref, SELECTED, reference),
      `the owner sees run ${reference}`,
      30000,
    );
  };
  const textIn = (selector) => page.evaluate((s) => document.querySelector(s)?.innerText ?? '', selector);
  const htmlOf = (selector) => page.evaluate((s) => document.querySelector(s)?.outerHTML ?? '', selector);
  /** Waits until the selected run's own panel shows `value` (other runs in the list may show the same status). */
  const waitRun = (value) => until(async () => (await textIn(SELECTED)).includes(value), `the selected run shows: ${value}`, 30000);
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
  /** The intake's "Server model profile" label: its outerHTML and its options as { value, text, disabled }. */
  const profileField = () =>
    page.evaluate((selector) => {
      const label = [...document.querySelectorAll(`${selector} label`)].find((item) => item.firstChild?.textContent?.trim() === 'Server model profile');
      const select = label?.querySelector('select');
      return {
        html: label?.outerHTML ?? '',
        options: select ? [...select.options].map((option) => ({ value: option.value, text: option.textContent, disabled: option.disabled })) : null,
      };
    }, INTAKE);
  /** Opens the Evidence tab and returns the lines of its "Model call" fact. */
  const evidenceLines = async () => {
    await page.waitForSelector('#coding-tab-evidence');
    await page.evaluate(() => document.getElementById('coding-tab-evidence').click());
    await page.waitForSelector(MODEL_CALL);
    return linesOf(await textIn(MODEL_CALL));
  };
  /** The run context's Model item after its provider/model ("declared", "declared · Plan credits"). */
  const modelContext = () =>
    page.evaluate((selector) => {
      const item = [...document.querySelectorAll(`${selector} [aria-label="Run context"] li`)].find((li) => li.firstElementChild?.textContent === 'Model');
      return item?.lastElementChild?.textContent ?? null;
    }, SELECTED);
  /**
   * Approves the plan in the browser as the owner fixture account. The double's plan for these goals
   * raises no honesty flag; should one appear, each is ticked first (an automated owner action, as the
   * approval itself) and the count is reported.
   */
  const approveInBrowser = async () => {
    // SF-1 (P7 verifier): CodingPlanPanel, which holds the flag checkboxes, renders only in the Plan tab.
    await page.waitForSelector('#coding-tab-plan');
    await page.evaluate(() => document.getElementById('coding-tab-plan').click());
    const flags = await page.$$eval(`${SELECTED} input[type=checkbox][id^="coding-honesty-flag-"]`, (boxes) => boxes.map((box) => box.id));
    for (const id of flags) {
      if (!(await page.$eval(`#${id}`, (box) => box.checked))) await page.click(`#${id}`);
    }
    await pressIn(SELECTED, APPROVE);
    await waitRun('Plan approved');
    return flags.length;
  };
  /** A run through the API: approved by the owner fixture, never executed, with the double's record. */
  const checkApproved = async (runId, provider, keyLabel, reference) => {
    const owner = await account('owner');
    const run = await call('owner', `/coding/runs/${runId}`);
    assert.equal(run.status, 'approved', `${reference} is approved`);
    assert.equal(run.details.plan_approval?.actor_id, owner.id, `${reference} was approved by the owner fixture account`);
    assert.equal(run.details.model_call?.origin, 'offline_test_double', `${reference}: the record is the offline test double's`);
    assert.equal(run.details.model_call?.provider, provider, `${reference}: the record's provider`);
    assert.equal(run.details.model_call?.key_label, keyLabel, `${reference}: the record's key label`);
    const attempts = run.details.planning_attempts ?? [];
    assert.equal(attempts.at(-1)?.model_call?.origin, 'offline_test_double', `${reference}: the last planning attempt keeps the record`);
    assert.equal(run.details.execution ?? null, null, `${reference} was never executed`);
    return run;
  };

  try {
    await page.setViewport({ width: 1440, height: 1050 });

    // ---- 1. Settings: the "Model providers" card, configured is never verified, and never green.
    await open('owner', '/settings');
    await page.waitForSelector(CARD, { timeout: 30000 });
    const rows = await page.evaluate((selector) => {
      const card = document.querySelector(selector);
      return [...card.querySelectorAll('dt')].map((dt) => ({
        label: dt.textContent,
        first: dt.nextElementSibling?.querySelector('p')?.textContent ?? null,
        text: dt.nextElementSibling?.textContent ?? '',
      }));
    }, CARD);
    for (const [label, state] of CREDENTIAL_ROWS) {
      const row = rows.find((item) => item.label === label);
      assert.ok(row, `the card lists ${label}: ${JSON.stringify(rows.map((item) => item.label))}`);
      assert.equal(row.first, state, `${label} reads "${state}"`);
      assert.ok(row.text.includes(NOT_VERIFIED_TEXT), `${label} reads "${NOT_VERIFIED_TEXT}"`);
    }
    assert.equal(rows.find((item) => item.label === 'Key source')?.first, KEY_SOURCE_TEXT, 'the Key source row names the mode');
    const card = await htmlOf(CARD);
    assert.ok(!(await textIn(CARD)).includes('Live check passed'), 'no live check is shown as passed');
    assert.doesNotMatch(card, GREEN, 'the Model providers card uses no success colour');
    results.push(
      `models: Settings "Model providers" lists ${CREDENTIAL_ROWS.map(([label, state]) => `${label} as "${state}"`).join(', ')}; each reads "${NOT_VERIFIED_TEXT}" (no live-check record exists), the Key source row reads "${KEY_SOURCE_TEXT}", and the card has no success colour (the backend browser fixture's placeholder keys, never a key)`,
    );

    // ---- 2. The intake lists each profile by provider, key label and model; the unconfigured one is disabled.
    await open('owner', '/coding');
    await waitText('Available capabilities');
    // Once runs are listed the New run form starts folded; open it.
    await page.evaluate((selector) => {
      const form = document.querySelector(`${selector} details`);
      if (form && !form.open) form.querySelector('summary').click();
    }, INTAKE);
    await until(async () => (await profileField()).options !== null, 'the intake shows the Server model profile field', 30000);
    assert.deepEqual((await profileField()).options, PROFILE_OPTIONS, 'the intake lists the profiles with their exact texts');
    await fill(INTAKE, 'Server model profile', 'claude-plan-credits');
    await page.waitForSelector(HINT);
    assert.deepEqual(linesOf(await textIn(HINT)), [NOT_VERIFIED_TEXT, PLAN_CREDITS_HINT], 'the hint for the chosen Claude profile');
    assert.doesNotMatch((await profileField()).html, GREEN, 'the profile label uses no success colour');
    assert.doesNotMatch(await htmlOf(HINT), GREEN, 'the profile hint uses no success colour');
    results.push(
      `models: the intake's Server model profile options read ${PROFILE_OPTIONS.slice(1).map((item) => `"${item.text}"${item.disabled ? ' (disabled)' : ''}`).join(', ')}; choosing claude-plan-credits shows "${NOT_VERIFIED_TEXT}" and "${PLAN_CREDITS_HINT}", with no success colour`,
    );

    // ---- 3. The Claude run, created and planned in the intake by the labelled double, approved in the browser.
    await fill(INTAKE, 'Manual test reference', CLAUDE_REF);
    await fill(INTAKE, 'Approved repository', 'arithmetic');
    await fill(INTAKE, 'Server model profile', 'claude-plan-credits');
    await fill(INTAKE, 'Assignment', CLAUDE_GOAL);
    await fill(INTAKE, 'Acceptance criteria', CRITERIA);
    const deadline = new Date(Date.now() + 3600000);
    deadline.setMinutes(deadline.getMinutes() - deadline.getTimezoneOffset());
    await fill(INTAKE, 'Deadline (your local time)', deadline.toISOString().slice(0, 16));
    await click(INSPECT);
    await until(
      () => page.evaluate((selector, ref) => document.querySelector(`${selector} h2`)?.textContent === ref && !document.querySelector('p[role="status"]'), SELECTED, CLAUDE_REF),
      `inspected run ${CLAUDE_REF}`,
      30000,
    );
    await pressIn(SELECTED, GENERATE);
    await waitRun('Plan approval required');
    assert.equal(await page.evaluate(() => window.codingTextExecuted), undefined, 'the plan text stays inert');
    const claudeLines = await evidenceLines();
    assert.deepEqual(claudeLines, CLAUDE_LINES, 'the Evidence tab shows the Claude double record');
    assert.doesNotMatch(await htmlOf(MODEL_CALL), GREEN, 'the model-call fact uses no success colour');
    assert.equal(await modelContext(), CLAUDE_CONTEXT, 'the run context names the key label');
    const claudeFlags = await approveInBrowser();
    const summaries = await call('owner', '/coding/runs');
    const claudeSummary = summaries.filter((item) => item.task_ref === CLAUDE_REF).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).at(-1);
    assert.ok(claudeSummary, `the API lists ${CLAUDE_REF}`);
    const claudeId = claudeSummary.id;
    await checkApproved(claudeId, 'anthropic', 'plan_credits', CLAUDE_REF);
    results.push(
      `models: ${CLAUDE_REF} created in the intake with claude-plan-credits and planned by the labelled coding model double (offline-browser-model-double); its Evidence tab lists ${CLAUDE_LINES.map((line) => `"${line}"`).join(', ')} and the run context reads "${CLAUDE_CONTEXT}"; the owner fixture account approved it in the browser (${claudeFlags} honesty flags to tick; an automated owner action, not independent review); through the API it is approved with an offline_test_double record (provider anthropic, key label plan_credits) on the run and its last planning attempt, and no execution`,
    );

    // ---- 4. The OpenAI run, created and planned through the API (Idempotency-Key on both), approved in the browser.
    const reviewer = await account('reviewer');
    let openai = await call('owner', '/coding/runs', {
      method: 'POST',
      key: randomUUID(),
      body: {
        mode: 'manual_test',
        task_ref: OPENAI_REF,
        repository_id: 'arithmetic',
        model_profile_id: 'openai-standard',
        reviewer_id: reviewer.id,
        goal: OPENAI_GOAL,
        acceptance_criteria: CRITERIA,
        non_goals: 'Do not edit, skip or delete the tests.',
        write_paths: PLANNED,
        deadline: new Date(Date.now() + 3600000).toISOString(),
      },
    });
    openai = await call('owner', `/coding/runs/${openai.id}/plan`, { method: 'POST', key: randomUUID(), body: { expected_revision: openai.revision } });
    assert.equal(openai.status, 'awaiting_approval', 'the coding model double proposed a plan for the OpenAI run');
    await openRun(openai.id, OPENAI_REF);
    const openaiLines = await evidenceLines();
    assert.deepEqual(openaiLines, OPENAI_LINES, 'the Evidence tab shows the OpenAI double record');
    assert.doesNotMatch(await htmlOf(MODEL_CALL), GREEN, 'the model-call fact uses no success colour');
    assert.equal(await modelContext(), OPENAI_CONTEXT, 'the run context names the key label');
    const openaiFlags = await approveInBrowser();
    await checkApproved(openai.id, 'openai', 'standard', OPENAI_REF);
    results.push(
      `models: ${OPENAI_REF} created and planned through the API with openai-standard by the labelled coding model double (offline-browser-model-double); its Evidence tab lists ${OPENAI_LINES.map((line) => `"${line}"`).join(', ')} and the run context reads "${OPENAI_CONTEXT}"; the owner fixture account approved it in the browser (${openaiFlags} honesty flags to tick; not independent review); through the API it is approved with an offline_test_double record (provider openai, key label standard) and no execution`,
    );

    // ---- 5. Neither run was executed, and both approvals are the owner fixture's.
    for (const [runId, provider, keyLabel, reference] of [
      [claudeId, 'anthropic', 'plan_credits', CLAUDE_REF],
      [openai.id, 'openai', 'standard', OPENAI_REF],
    ]) {
      await checkApproved(runId, provider, keyLabel, reference);
    }
    results.push('models: neither run was executed, both approvals are the owner fixture account\'s, both records are the offline test double\'s (no model provider was called) and nothing restarted the API');

    // ---- 6. The screenshot on the Claude run's Evidence tab once the app shell is at rest (the sidebar's
    // transform and the main column's padding animate for 150 ms), then no sideways overflow at 390 px.
    await openRun(claudeId, CLAUDE_REF);
    assert.deepEqual(await evidenceLines(), CLAUDE_LINES, 'the approved Claude run keeps its record on the Evidence tab');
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
    await page.screenshot({ path: path.join(evidenceDir, 'model-providers-desktop.png'), fullPage: true });
    await page.setViewport({ width: 390, height: 844 });
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Coding Evidence tab mobile overflow');
    await open('owner', '/settings');
    await page.waitForSelector(CARD, { timeout: 30000 });
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Settings mobile overflow');
    await page.setViewport({ width: 1440, height: 1050 });
    results.push(
      `models: screenshot model-providers-desktop.png of ${CLAUDE_REF}'s Evidence tab (the sidebar at rest at x 0, ${geometry.width} px wide); no sideways overflow at 390 px on that page or on Settings`,
    );

    // ---- 7. No browser dialog appeared.
    assert.deepEqual(dialogs, [], 'no browser dialog appeared');
    results.push('models: no browser dialog appeared');
  } finally {
    page.off('dialog', onDialog);
  }
}
