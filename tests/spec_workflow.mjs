// WS15 step A (the spec-driven hybrid), architecture A-16 and check CHK-4, in a real browser against
// the backend's browser fixture: real HTTP, a migrated SQLite database and the coding fixture's
// enrolled Git repository (tests/browser_server.py, tests/coding_browser_fixture.py).
//
// LABELLED DOUBLES ONLY (each is named in the results this writes):
// - Spec drafts are template drafts. The fixture keeps SPEC_MODEL_CALL_BUDGET at 0, so model drafting
//   is off and the page says so; the labelled spec draft double (tests/spec_fixtures.py
//   SpecDraftFixtureProvider, provider "offline-test-double") is installed but never called here.
// - The story run's plan comes from the backend's labelled coding model double
//   ("offline-browser-model-double"). The run is planned only: it is never approved or executed, so
//   the runner double does not run and nothing is verified or accepted.
// - The task, its plan, the project and the accounts are synthetic fixtures. The plan approval is the
//   mentor fixture account's automated API call; the spec approvals are the owner fixture account's
//   automated clicks, labelled "Approved by its author (not independent review)". None of it is
//   independent human review, live inference or a real container run.
import assert from 'node:assert/strict';
import path from 'node:path';

/** What this workflow exercised, for the results file (browser_smoke.mjs). */
export const SPEC_DOUBLES =
  'WS15 step A: template drafts only (SPEC_MODEL_CALL_BUDGET=0, so model drafting is off and the labelled spec draft double, provider offline-test-double, is installed but never called); the story run is planned by the labelled coding model double (offline-browser-model-double) and never approved or executed; spec approvals are the owner fixture account\'s self-approvals, labelled as such';

const PASSWORD = 'coding-fixture-password';
const TITLE = 'Correct the arithmetic addition (spec fixture)';
const DESCRIPTION =
  'The add functions in calculator.py, calculator.js and calculator.ts return the sum of both inputs. Synthetic fixture task for the spec check; no production access.';
// One execution-plan line, so the requirements template has one requirement (REQ-1) and the stories
// template one acceptance criterion (AC-1). Every text stays clear of the EARS lint (25 words at most,
// one "shall", no vague words), so readiness can PASS.
const PLAN = {
  schema_version: 'builder-guidance/1.0',
  task_understanding: 'add() must return the sum of both inputs in Python, JavaScript and TypeScript.',
  module_context: 'Synthetic arithmetic repository served by the offline browser fixture.',
  execution_plan: 'Correct add() in calculator.py, calculator.js and calculator.ts.',
  risks_failure_points: 'Editing the tests would hide a failure.',
  what_not_to_do: 'Do not edit, skip or delete the tests.',
  integration_notes: 'No external integration is involved.',
  ai_augmented_workflow: 'Plan the story, approve the exact diff, run the fixed tests, then ask a distinct reviewer.',
};
const PROJECT_NAME = 'Spec fixture delivery project';
const OVERRIDE_REASON = 'Synthetic browser check: this task is planned as a light spec to start a story run.';
const REQUIREMENT_TEXT = 'Builder shall return the sum of both inputs from add() in calculator.py, calculator.js and calculator.ts.';
// The coding model double proposes changes to exactly these files, and the enrolled fixture
// repository permits exactly these, so the story plans exactly these (else permission_denied).
const PLANNED = ['calculator.py', 'calculator.js', 'calculator.ts'];
const STORY = 'S-1.1';
// Exact texts (architecture A-16, backend app/specs/drafting.py, src/components/specs/*).
const DIRECT = 'Direct — one agent, no spec';
const LIGHT = 'Light spec — one short spec and a few focused runs';
const NO_DECISION = 'No track is recorded for this task yet. Direct is the default.';
const DRAFTING_OFF = 'Model drafting is off on this server. Use a template draft.';
const SELF_APPROVED = 'Approved by its author (not independent review)';
const DIGEST_LABEL = 'Story context packet digest (server copy sent to the model)';
// The status-chip tones of src/components/coding/ui.ts `chipTone` (src/specRuns.test.tsx checks
// that these strings stay equal to it). A readiness PASS is neutral; a plan waiting for approval is
// the warning tone (amber): a named person must act.
const CHIP_NEUTRAL = 'border-surface-700 bg-surface-800 text-surface-200';
const CHIP_WARNING = 'border-amber-500/30 bg-amber-500/15 text-amber-300';
// The command API's run endpoint: a prompt would be sent there (src/services/commands.ts).
const PROMPT_ENDPOINT = '/agent/commands/invoke';

export async function runSpecWorkflow({ page, waitText, until, uiBase, apiBase, evidenceDir, results }) {
  const accounts = {};
  // No confirm or beforeunload prompt is expected anywhere in this flow.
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
  // API calls set up the synthetic task and verify server state; the spec flow itself is clicked.
  const call = async (role, endpoint, { method = 'GET', body } = {}) => {
    const { token } = await account(role);
    const response = await fetch(apiBase + endpoint, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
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
    await page.goto(`${uiBase}/?spec-view=${++views}#${route}`);
  };
  const buttonIn = (scope, label) =>
    page.evaluate(
      (selector, text) => {
        const button = [...document.querySelectorAll(`${selector} button`)].find((b) => b.textContent.trim() === text);
        return button ? (button.disabled ? 'disabled' : 'enabled') : 'missing';
      },
      scope,
      label,
    );
  /** Clicks the button with this text inside `scope` once it is enabled (cards repeat labels). */
  const pressIn = async (scope, label) => {
    await until(async () => (await buttonIn(scope, label)) === 'enabled', `button ready: ${label} in ${scope}`);
    await page.evaluate(
      (selector, text) => [...document.querySelectorAll(`${selector} button`)].find((b) => b.textContent.trim() === text).click(),
      scope,
      label,
    );
  };
  const textIn = (selector) => page.evaluate((s) => document.querySelector(s)?.innerText ?? '', selector);
  const waitTextIn = (selector, value, label = value) =>
    until(async () => (await textIn(selector)).includes(value), `${selector} shows: ${label}`, 30000);
  // React-controlled fields: the native value setter, then the event React listens to.
  const setValue = (selector, value) =>
    page.$eval(
      selector,
      (el, next) => {
        const prototype =
          el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, 'value').set.call(el, next);
        el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      },
      value,
    );
  // Fields by their label's first text node, inside a scope (the browser suites' convention).
  const labelled = (scope, name) =>
    page.evaluate(
      (selector, label) => {
        const el = [...document.querySelectorAll(`${selector} label`)]
          .find((item) => item.firstChild?.textContent?.trim() === label)
          ?.querySelector('input,textarea,select');
        return el ? { value: el.value, readOnly: !!el.readOnly, disabled: !!el.disabled } : null;
      },
      scope,
      name,
    );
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
  /**
   * Success-tone (green) elements inside `scope`. Diff addition counts ("+3", the diff's own colour
   * for added lines) are not a status and are left out.
   */
  const greens = (scope) =>
    page.evaluate(
      (selector) =>
        [...document.querySelectorAll(`${selector} [class*="emerald"], ${selector} [class*="green-"]`)]
          .filter((el) => !/^\+\d+$/.test(el.textContent.trim()))
          .map((el) => `${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 80)}"`),
      scope,
    );
  // Every request the page sends while a spec command runs, reads included: none may write, and
  // none may carry a prompt (no request body, nothing to the command API's run endpoint).
  const requests = [];
  const onRequest = (request) => {
    requests.push({ method: request.method(), url: request.url(), body: request.postData() ?? '' });
  };
  /** The class lists of the chips (spans) with exactly this text inside `scope`. */
  const chipClasses = (scope, label) =>
    page.evaluate(
      (selector, text) => [...document.querySelectorAll(`${selector} span`)].filter((el) => el.textContent.trim() === text).map((el) => el.className),
      scope,
      label,
    );
  /** Asserts that exactly one chip with this text is in `scope` and that it carries every class of `tone`. */
  const assertChipTone = async (scope, label, tone, toneName) => {
    const found = await chipClasses(scope, label);
    assert.equal(found.length, 1, `one "${label}" chip in ${scope} (found ${found.length})`);
    const classes = found[0].split(/\s+/);
    for (const name of tone.split(' ')) assert.ok(classes.includes(name), `the "${label}" chip has the ${toneName} tone class ${name} (${found[0]})`);
  };
  const deadline = () => {
    const value = new Date(Date.now() + 3600000);
    value.setMinutes(value.getMinutes() - value.getTimezoneOffset());
    return value.toISOString().slice(0, 16);
  };
  const run = '[aria-label="Selected coding run"]';
  const panel = '#panel-spec';
  const card = (kind) => `article[aria-labelledby="spec-card-${kind}"]`;
  const editor = '#spec-editor';

  try {
    // ---- Setup through the API: a synthetic task, its plan approved by the mentor, a delivery project.
    await page.setViewport({ width: 1440, height: 1000 });
    const reviewer = await account('reviewer');
    let task = await call('owner', '/tasks', {
      method: 'POST',
      body: { title: TITLE, description: DESCRIPTION, owner: 'Coding fixture owner', module_ids: ['builder-workflow'] },
    });
    task = await call('owner', `/tasks/${task.id}/assign`, {
      method: 'POST',
      body: { expected_revision: task.revision, mentor_email: 'coding-reviewer-fixture@example.com' },
    });
    task = await call('owner', `/tasks/${task.id}/plan`, { method: 'PATCH', body: { expected_revision: task.revision, plan: PLAN } });
    task = await call('reviewer', `/tasks/${task.id}/review`, {
      method: 'POST',
      body: {
        expected_revision: task.revision,
        decision: 'approved',
        comment: 'Automated approval by the mentor fixture account for the spec check. Not independent human acceptance.',
      },
    });
    task = await call('owner', `/tasks/${task.id}/project`, {
      method: 'POST',
      body: { expected_revision: task.revision, create: { name: PROJECT_NAME } },
    });
    assert.equal(task.review_status, 'approved');
    assert.equal(task.mentor_id, reviewer.id);
    assert.ok(task.project_id, 'the task is linked to a delivery project');
    const taskId = task.id;

    // ---- 1. The task opens as Direct: no triage decision, no spec, nothing drafted or called.
    await open('owner', `/tasks/${taskId}`);
    await page.waitForSelector('#tab-spec');
    await page.click('#tab-spec');
    await page.waitForSelector(`${panel} #spec-title`);
    await waitTextIn('section[aria-labelledby="spec-triage-title"]', DIRECT);
    await waitTextIn('section[aria-labelledby="spec-triage-title"]', NO_DECISION);
    assert.equal((await call('owner', `/specs?task_id=${taskId}`)).spec, null, 'no spec before a track is chosen');
    assert.equal((await call('owner', `/specs/triage?task_id=${taskId}`)).latest, null, 'no triage decision is recorded by opening the tab');
    results.push('spec: a new task opens as Direct ("Direct — one agent, no spec", no decision recorded, no spec)');

    // ---- 2. An override to Light with a reason, recorded first, then the light spec starts from it.
    await pressIn(panel, 'Use a different track');
    await page.waitForSelector('#spec-track-dialog');
    await page.click('#spec-track-dialog input[name="spec-track"][value="light"]');
    await fill('#spec-track-dialog', 'Reason (required)', OVERRIDE_REASON);
    await pressIn('#spec-track-dialog', 'Record this track');
    await waitTextIn(panel, `${LIGHT} is recorded as your choice and the spec is started.`);
    const triage = await call('owner', `/specs/triage?task_id=${taskId}`);
    assert.equal(triage.latest.final_track, 'light');
    assert.equal(triage.latest.decided_by, 'user');
    assert.equal(triage.latest.override_reason, OVERRIDE_REASON);
    let spec = (await call('owner', `/specs?task_id=${taskId}`)).spec;
    assert.equal(spec.spec.track, 'light');
    assert.equal(spec.spec.triage_id, triage.latest.id, 'the spec starts from the decision on screen');
    const specId = spec.spec.id;
    // Model drafting is off on this server: said plainly, and Draft with AI is disabled.
    await waitTextIn(panel, `Draft with AI: ${DRAFTING_OFF}`);
    assert.equal(await buttonIn(card('requirements'), 'Draft with AI'), 'disabled');
    results.push('spec: "Use a different track" records Light with its reason (decided by the user), then the light spec starts from that decision; Draft with AI is disabled with "Model drafting is off on this server. Use a template draft."');

    // ---- 3. Requirements: template, edit, propose, approve (the owner's own approval is labelled).
    await pressIn(card('requirements'), 'Start from template');
    await waitTextIn(panel, 'Requirements: version 1 was drafted from the template.');
    await waitTextIn(card('requirements'), 'Template');
    await pressIn(card('requirements'), 'Edit draft');
    await page.waitForSelector(`${editor} #spec-field-requirements-0-text`);
    await setValue(`${editor} #spec-field-requirements-0-text`, REQUIREMENT_TEXT);
    await pressIn(editor, 'Save this draft');
    await waitTextIn(panel, 'Requirements: version 1 is saved as a draft.');
    await pressIn(card('requirements'), 'Send for approval');
    await waitTextIn(panel, 'Requirements: version 1 waits for approval.');
    await pressIn(card('requirements'), 'Approve version 1');
    await waitTextIn(panel, 'Requirements: version 1 is approved.');
    await waitTextIn(card('requirements'), SELF_APPROVED);
    spec = await call('owner', `/specs/${specId}`);
    const requirements = spec.artifacts.find((entry) => entry.kind === 'requirements');
    const approvedRequirements = await call('owner', `/specs/${specId}/artifacts/${requirements.approved.id}`);
    assert.equal(approvedRequirements.content.requirements[0].text, REQUIREMENT_TEXT, 'the edit is the approved content');
    assert.equal(approvedRequirements.origin, 'template');
    assert.equal(approvedRequirements.approvals[0].self_authored, true);
    results.push(`spec: requirements template, edit, propose and approve; the chip says "${SELF_APPROVED}"`);

    // ---- 4. Stories: template, three planned files added in the editor, propose, approve.
    await pressIn(card('stories'), 'Start from template');
    await waitTextIn(panel, 'Stories: version 1 was drafted from the template.');
    await pressIn(card('stories'), 'Edit draft');
    await page.waitForSelector(`${editor} #spec-field-stories-0-title`);
    for (const [index, file] of PLANNED.entries()) {
      await pressIn(editor, `Add a planned file to story ${STORY}`);
      await page.waitForSelector(`${editor} #spec-field-stories-0-planned-files-${index}-path`);
      await setValue(`${editor} #spec-field-stories-0-planned-files-${index}-path`, file);
      await setValue(`${editor} #spec-field-stories-0-planned-files-${index}-why`, `add() in ${file} returns the sum.`);
    }
    await pressIn(editor, 'Save this draft');
    await waitTextIn(panel, 'Stories: version 1 is saved as a draft.');
    await pressIn(card('stories'), 'Send for approval');
    await waitTextIn(panel, 'Stories: version 1 waits for approval.');
    await pressIn(card('stories'), 'Approve version 1');
    await waitTextIn(panel, 'Stories: version 1 is approved.');
    await waitTextIn(card('stories'), SELF_APPROVED);
    results.push(`spec: stories template, three planned files added with the editor's buttons (${PLANNED.join(', ')}), propose and approve`);

    // ---- 5. Readiness PASS, and nothing in the Spec tab is green.
    const readiness = 'section[aria-labelledby="spec-readiness-light"]';
    await waitTextIn(readiness, 'Every readiness check passes.');
    assert.match(await textIn(readiness), /\bPASS\b/);
    assert.equal((await call('owner', `/specs/${specId}/readiness`)).verdict, 'PASS');
    await assertChipTone(readiness, 'PASS', CHIP_NEUTRAL, 'neutral');
    await waitTextIn(panel, 'Ready to start');
    assert.deepEqual(await greens(panel), [], 'nothing in the Spec tab is green before acceptance');
    await page.screenshot({ path: path.join(evidenceDir, 'spec-workflow-ready.png'), fullPage: true });
    results.push('spec: the readiness PASS chip carries the neutral chip tone (not green); the story shows "Ready to start"; no green anywhere in the Spec tab');

    // ---- 6. /spec in the task command bar: the Spec tab and its heading; nothing is sent.
    const box = '[data-testid="task-command-bar"] input[role="combobox"]';
    await page.click('#tab-records');
    await until(() => page.evaluate(() => document.getElementById('tab-records')?.getAttribute('aria-selected') === 'true'), 'records tab');
    page.on('request', onRequest);
    await page.focus(box);
    await page.type(box, '/spec');
    await page.keyboard.press('Enter');
    await until(
      () =>
        page.evaluate(
          () => document.getElementById('tab-spec')?.getAttribute('aria-selected') === 'true' && document.activeElement?.id === 'spec-title',
        ),
      '/spec opens the Spec tab with focus on its heading',
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    page.off('request', onRequest);
    const writes = requests.filter((item) => item.method !== 'GET' && item.method !== 'OPTIONS').map((item) => `${item.method} ${item.url}`);
    assert.deepEqual(writes, [], `/spec sent no write request (${writes.join(', ')})`);
    const prompts = requests.filter((item) => item.body || new URL(item.url).pathname.endsWith(PROMPT_ENDPOINT)).map((item) => `${item.method} ${item.url}`);
    assert.deepEqual(prompts, [], `/spec sent no prompt (${prompts.join(', ')})`);
    results.push(
      `spec: /spec in the task command bar opens the Spec tab, moves focus to its heading and sends no write request and no prompt (${requests.length} requests recorded, reads included; none wrote, carried a body or reached ${PROMPT_ENDPOINT})`,
    );

    // ---- 7. Start story run opens the intake form prefilled with the story note.
    const prefill = await call('owner', `/specs/${specId}/stories/${STORY}/prefill`);
    assert.deepEqual(prefill.blockers, []);
    const note = `Story ${STORY} · packet ${prefill.packet_sha256.slice(0, 12)} · about ${prefill.tokens} tokens`;
    const start = `a[href="#/coding?task=${taskId}&story=${STORY}"]`;
    await page.waitForSelector(`${panel} ${start}`);
    await page.click(`${panel} ${start}`);
    await until(() => page.evaluate((id, key) => location.hash === `#/coding?task=${id}&story=${key}`, taskId, STORY), 'Start story run opens the intake');
    const intake = 'aside[aria-label="Coding runs"]';
    await waitText('Linked to an approved task');
    await waitTextIn(intake, note);
    await waitTextIn(intake, `Story ${STORY} of the task’s approved spec prefilled the assignment`);
    assert.equal((await labelled(intake, 'Assignment')).value, prefill.goal);
    assert.equal((await labelled(intake, 'Acceptance criteria')).value, prefill.acceptance_criteria);
    assert.equal((await labelled(intake, 'Out of scope')).value, prefill.non_goals);
    task = await call('owner', `/tasks/${taskId}`);
    const reference = `task:${taskId}@r${task.revision}`;
    assert.deepEqual(await labelled(intake, 'Linked task reference'), { value: reference, readOnly: true, disabled: false });
    await fill(intake, 'Approved repository', 'arithmetic');
    await fill(intake, 'Server model profile', 'gemini');
    await fill(intake, 'Deadline (your local time)', deadline());
    const scope = await page.evaluate((selector) => {
      const fieldset = [...document.querySelectorAll(`${selector} fieldset`)].find(
        (item) => item.querySelector('legend')?.textContent.trim() === 'Permitted file changes',
      );
      return [...(fieldset?.querySelectorAll('label') || [])].filter((label) => label.querySelector('input')?.checked).map((label) => label.textContent.trim());
    }, intake);
    assert.deepEqual([...scope].sort(), [...PLANNED].sort(), 'the write paths are the story planned files');
    assert.equal((await labelled(intake, 'Distinct reviewer account')).value, reviewer.id);
    results.push(`spec: Start story run opens /coding?task=<id>&story=${STORY} with the note "Story ${STORY} · packet <12> · about <n> tokens" and the server prefill in the assignment, criteria, out of scope and write paths`);

    // ---- 8. Create, then generate (the coding model double): the Plan tab shows the packet digest.
    await pressIn(intake, 'Inspect approved repository');
    await until(
      () =>
        page.evaluate(
          (ref) => document.querySelector('[aria-label="Selected coding run"] h2')?.textContent === ref && !document.querySelector('p[role="status"]'),
          reference,
        ),
      'story run created',
      30000,
    );
    await waitTextIn(run, 'Repository inspected');
    const summary = (await call('owner', '/coding/runs')).find((item) => item.task_ref === reference);
    assert.ok(summary, 'the story run is listed');
    assert.equal(summary.story_key, STORY);
    let detail = await call('owner', `/coding/runs/${summary.id}`);
    assert.equal(detail.details.assignment.story_key, STORY);
    assert.equal(detail.details.story_context.story_key, STORY);
    assert.equal(detail.details.story_context.packet_sha256, prefill.packet_sha256);
    assert.deepEqual([...detail.details.assignment.write_paths].sort(), [...PLANNED].sort());
    await page.waitForSelector(`[aria-label="Run context"] a[href="#/tasks/${taskId}?tab=spec"]`);
    assert.match(await textIn(`[aria-label="Run context"] a[href="#/tasks/${taskId}?tab=spec"]`), new RegExp(`Story\\s*${STORY.replace('.', '\\.')}`));
    await pressIn(run, 'Generate implementation plan');
    await waitTextIn(run, 'Plan approval required');
    await waitTextIn(run, DIGEST_LABEL);
    detail = await call('owner', `/coding/runs/${summary.id}`);
    assert.equal(detail.details.plan.story_packet_sha256, prefill.packet_sha256, 'the plan records the digest of the packet sent');
    assert.ok(await page.$(`${run} [data-digest="${prefill.packet_sha256}"]`), 'the Plan tab shows the packet digest');
    const uncited = detail.details.story_checks?.uncited ?? [];
    assert.ok(uncited.length > 0, 'the model double cites no acceptance criterion');
    await waitTextIn(run, `The plan does not cite ${uncited.join(', ')}.`);
    assert.deepEqual(await greens(run), [], 'nothing in the run is green before acceptance');
    await page.screenshot({ path: path.join(evidenceDir, 'spec-workflow-story-run.png'), fullPage: true });
    results.push(`spec: the story run is created with story_key ${STORY}; generate (labelled coding model double, offline-browser-model-double) proposes a plan; the Plan tab shows "${DIGEST_LABEL}" equal to the prefill packet digest and "The plan does not cite ${uncited.join(', ')}."; no green in the run before acceptance; the run is not executed`);

    // ---- 9. The Story link opens the task's Spec tab: the story waits for plan approval, still not green.
    await page.click(`[aria-label="Run context"] a[href="#/tasks/${taskId}?tab=spec"]`);
    await until(() => page.evaluate(() => document.getElementById('tab-spec')?.getAttribute('aria-selected') === 'true'), 'the Story link opens the Spec tab');
    await waitTextIn(panel, 'Plan waiting for approval');
    await assertChipTone('section[aria-labelledby="spec-board-light"]', 'Plan waiting for approval', CHIP_WARNING, 'warning');
    assert.deepEqual(await greens(panel), [], 'nothing in the Spec tab is green before acceptance');
    results.push('spec: the run\'s Story link opens the task on its Spec tab, where the story chip "Plan waiting for approval" carries the warning (amber) chip tone; nothing in the tab is green');
    assert.deepEqual(dialogs, [], 'no browser dialog appeared');
  } finally {
    page.off('dialog', onDialog);
    page.off('request', onRequest);
  }
}
