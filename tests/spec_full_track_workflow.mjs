// WS15 step B (the spec-driven hybrid's full track), architecture A-21 with Amendment A (A-26 CR-6 and
// CR-20) and packet P11 Amendment B, in a real browser against the backend's browser fixture: real
// HTTP, a migrated SQLite database and the coding fixture's enrolled Git repositories
// (tests/browser_server.py, tests/coding_browser_fixture.py). The workflow restarts the API with
// BHIV_BROWSER_STACKING=1 first and without it at its end (D-B26), so the workflows after it see the
// single arithmetic repository.
//
// LABELLED DOUBLES ONLY (each is named in the results this writes, SPEC_FULL_DOUBLES):
// - BHIV_BROWSER_STACKING=1 (with ENVIRONMENT=test) adds the synthetic repository `stacking` and the
//   test-only SPEC_STACK_EVIDENCE=labelled_doubles_test_only, so runs accepted on the labelled double
//   count for stacking and the patch series, never for done or the success colour (D-B25).
// - Every run is planned by the backend's labelled coding model double ("offline-browser-model-double",
//   one fixed change per write path on `stacking`). The three story runs are executed by the labelled
//   runner double (completion origin offline_test_double; no container runs); the focus-monitor run
//   is planned only.
// - The spec documents are written through the API by the owner fixture account and approved by the
//   owner and mentor fixture accounts' automated calls. The switch creates a requirements template
//   draft; the fixture keeps SPEC_MODEL_CALL_BUDGET at 0, so model drafting is off and the labelled
//   spec draft double is installed but never called.
// - The task plans are approved by the mentor fixture account's API calls and the story runs are
//   accepted by the reviewer fixture account's API calls; the run plans, the switch and the
//   intent-gap report are the owner fixture account's clicks or API calls. None of it is independent
//   human review, live inference or a real container run.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/** What this workflow exercised, for the results file (browser_smoke.mjs). */
export const SPEC_FULL_DOUBLES =
  'WS15 step B full track: the API restarted with BHIV_BROWSER_STACKING=1 (ENVIRONMENT=test), which adds the synthetic stacking repository and the test-only SPEC_STACK_EVIDENCE=labelled_doubles_test_only, so runs accepted on the labelled double count for stacking and the patch series but never for done or the success colour; the spec documents were written through the API by the owner fixture account and approved by the owner and mentor fixture accounts\' automated calls, and the switch created a requirements template draft (SPEC_MODEL_CALL_BUDGET=0, so model drafting is off; the labelled spec draft double is installed but never called); every run was planned by the labelled coding model double (offline-browser-model-double, one fixed change per write path); the three story runs were executed by the labelled runner double (completion origin offline_test_double; no container ran) and accepted through the API by the reviewer fixture account; the focus-monitor run was planned only; the task plans were approved by the mentor fixture account\'s API calls, the run plans by the owner fixture account (in the browser for S-1.1 and S-2.1, through the API for S-1.2), and the switch and the intent-gap report on S-2.1\'s run page (with its refused repeat) were the owner fixture account\'s clicks; none of it is independent human review; the API was restarted without the flag at the end';

const PASSWORD = 'coding-fixture-password';
const MENTOR_EMAIL = 'coding-reviewer-fixture@example.com';
// ---- Task 1, its spec and its stories (packet P11 Amendment B-7; checked by the critic with the
// backend's pure functions: valid, no EARS finding, readiness PASS for both sets). Every title stays
// ASCII, so each patch subject stays plain text (backend app/specs/patches.py `subject`).
const TITLE = 'Mark the stacking fixture parts (full-track spec fixture)';
const DESCRIPTION =
  'Synthetic fixture task for the full-track spec check: mark three parts of the stacking fixture repository. No production access.';
const PROJECT_NAME = 'Full-track spec fixture delivery project';
const OVERRIDE_REASON = 'Synthetic browser check: this task is planned as a full spec with two epics and a stacked story.';
const PLAN_APPROVAL = 'Automated approval by the mentor fixture account for the full-track spec check. Not independent human acceptance.';
const ACCEPT_COMMENT = 'Automated acceptance by the reviewer fixture account for the full-track check. Not independent human review.';
const FULL_PLAN = {
  schema_version: 'builder-guidance/1.0',
  task_understanding: 'Mark the alpha, beta and gamma parts of the stacking fixture repository, gamma after the other two.',
  module_context: 'Synthetic stacking repository served by the offline browser fixture.',
  execution_plan: 'Mark the alpha part.\nMark the beta part.\nMark the gamma part on top of both.',
  risks_failure_points: 'Editing the fixture test would hide a failure.',
  what_not_to_do: 'Do not edit, skip or delete the fixture test.',
  integration_notes: 'No external integration is involved.',
  ai_augmented_workflow: 'Plan each story, approve the exact diff, run the fixed test, then ask a distinct reviewer.',
};
const requirement = (id, part) => ({
  id,
  pattern: 'ubiquitous',
  text: `The ${part} part shall start with the synthetic fixture marker line.`,
  priority: 'must',
});
const REQUIREMENTS = {
  schema_version: 'spec-requirements/1.0',
  summary: 'Synthetic full-track fixture: mark three parts of the stacking fixture repository.',
  requirements: [requirement('REQ-1', 'alpha'), requirement('REQ-2', 'beta'), requirement('REQ-3', 'gamma')],
  invariants: [],
  checks: [],
  out_of_scope: ['Changing the fixture test file.'],
  questions: [],
  epics: [
    { key: 'E-1', title: 'Alpha and beta parts', goal: 'Mark the alpha and beta parts.', traces: ['REQ-1', 'REQ-2'] },
    { key: 'E-2', title: 'Gamma part', goal: 'Mark the gamma part on top of the alpha and beta parts.', traces: ['REQ-3'] },
  ],
};
const ARCHITECTURE = {
  schema_version: 'spec-architecture/1.0',
  overview: 'Three synthetic parts in the stacking fixture repository.',
  external_systems: [],
  components: [{ id: 'C-1', name: 'Parts', responsibility: 'The synthetic parts the stories mark.', paths: ['parts/*.py'] }],
  data_changes: [],
  interfaces: [],
  decisions: [],
  risks: [],
};
// One acceptance criterion per story, AC-1: the coding model double's stacking plan cites "[AC-1]"
// (backend tests/coding_browser_fixture.py `stacking_plan`), so no story run has an uncited criterion.
const story = (key, part, req, deps = []) => ({
  key,
  title: `Mark the ${part} part`,
  statement: `As the fixture maintainer, I want the ${part} part marked.`,
  traces: [req],
  enabling_reason: '',
  arch_refs: ['C-1'],
  acceptance: [
    { id: 'AC-1', pattern: 'ubiquitous', text: `The ${part} part shall start with the synthetic fixture marker line.`, verification: 'test', test_hint: '' },
  ],
  planned_files: [{ path: `parts/${part}.py`, change: 'modify', why: `The ${part} part.` }],
  depends_on: deps,
  size: 'S',
  risk: 'low',
  notes: '',
});
const STORIES_E1 = {
  schema_version: 'spec-stories/1.0',
  epic_key: 'E-1',
  stories: [story('S-1.1', 'alpha', 'REQ-1'), story('S-1.2', 'beta', 'REQ-2')],
  dropped: [],
};
const STORIES_E2 = {
  schema_version: 'spec-stories/1.0',
  epic_key: 'E-2',
  stories: [story('S-2.1', 'gamma', 'REQ-3', ['S-1.1', 'S-1.2'])],
  dropped: [],
};
const KEYS = ['S-1.1', 'S-1.2', 'S-2.1'];
// ---- Task 2, the focus monitor (A-26 CR-20, Amendment B-13): texts pinned so only the two file
// signals fire. The plan names no file (no match of `_FILE_TOKEN`, backend app/coding/honesty.py),
// the goal has no "approved execution plan:" label and the criteria have no bullet line.
const MONITOR_TITLE = 'Mark six synthetic code files (focus monitor fixture)';
const MONITOR_DESCRIPTION = 'Synthetic fixture task for the focus monitor check. No production access.';
const MONITOR_PLAN = {
  schema_version: 'builder-guidance/1.0',
  task_understanding: 'Mark the six synthetic code files of the stacking fixture repository.',
  module_context: 'Synthetic stacking repository served by the offline browser fixture.',
  execution_plan: 'Add the fixture marker line to each synthetic code file.',
  risks_failure_points: 'Editing the fixture test would hide a failure.',
  what_not_to_do: 'Do not edit, skip or delete the fixture test.',
  integration_notes: 'No external integration is involved.',
  ai_augmented_workflow: 'Plan the change, let the focus monitor recommend a track, and let a person decide.',
};
const MONITOR_GOAL = 'Focus monitor browser check: add the fixture marker line to the six synthetic code files.';
const MONITOR_CRITERIA = 'Each synthetic code file starts with the fixture marker line, and the fixture test passes unchanged.';
const MONITOR_NON_GOALS = 'Do not edit, skip or delete the fixture test.';
const SIX_FILES = ['lib/delta.py', 'lib/epsilon.py', 'lib/zeta.py', 'parts/alpha.py', 'parts/beta.py', 'parts/gamma.py'];
// The intent-gap report on S-2.1's run page (STATE.md "For P11", from P10's verifier SF-2), then a
// repeat that the server refuses: a gap already holds for the story's current content.
const GAP_REASON =
  'Synthetic browser check: the fixture owner reports that story S-2.1 should name the exact marker line it expects.';
const GAP_REPEAT_REASON = 'Synthetic browser check: a second report on the same story content, which the server refuses.';

// ---- Exact texts. Node runs this module without a TypeScript loader, so each UI text is a literal
// copied from the file its comment names; the server's texts are read from the API where a step says so.
// src/components/specs/labels.ts (STORY_STATUS_LABELS, TRACK_LABELS, decidedByText) and ReadinessCard.tsx.
const READY = 'Ready to start';
const ON_DOUBLE = 'Accepted on the test double — not real execution';
const LIGHT = 'Light spec — one short spec and a few focused runs';
const PASS_TEXT = 'Every readiness check passes.';
// src/components/specs/StoryBoard.tsx START_STORY_RUN.
const START_STORY_RUN = 'Start story run';
// src/components/specs/board.ts dependencyNotAcceptedText (D-A16's text; a planned dependency that is
// not started yet, as dependencyBlocker gives it).
const dependencyNotAccepted = (key) => `Story ${key} has no accepted run of its current content with real evidence on this repository yet.`;
// src/components/specs/stepB.ts: the button labels and the texts the step B surfaces render.
const REVIEW_RECOMMENDATION = 'Review the recommendation';
const SWITCH_CONFIRM = 'Switch to this track';
const KEEP_DIRECT = 'Keep Direct for this run';
const REPORT_GAP = 'Report an intent gap';
const GAP_CONFIRM = 'Record the intent gap';
const ACTION_CLOSE = 'Leave the story as it is';
const PATCH_PREVIEW = 'Preview the patch series';
const PATCH_DOWNLOAD = 'Download accepted stories';
const OPEN_SPEC_TAB = "Open this task's Spec tab";
const FOCUS_NOTE = 'It is a recommendation only: nothing changes until a person decides.';
const KEEP_DIRECT_OWN_REASON = 'To keep Direct, replace the suggested text with your own reason.';
const GAP_QUESTION = 'What does the story ask for that is wrong?';
// stepB.ts stackPlanText, stackRunText, stackedSourceSuffix, coverageText, patchListText and downloadSavedText.
const STACK_PLAN_LINE = 'Starts from: the pinned commit plus S-1.1 and S-1.2 (Builder-local; nothing is written to your repository).';
// Both stacked runs were accepted on the offline test double, so each entry names it (D-B108).
const stackRunText = (first, second) =>
  `The pinned commit plus Builder's copy of the accepted changes of S-1.1 (run ${first.slice(0, 8)}, offline test double) and S-1.2 (run ${second.slice(0, 8)}, offline test double). Nothing was written to the repository.`;
const STACKED_SUFFIX = ' + S-1.1, S-1.2 (stacked)';
const COVERAGE = 'Done (verified run): 0 of 3 stories accepted.';
const patchListText = (n, key, runId) => `${n}/3 ${key} · run ${runId.slice(0, 8)} · 1 file`;
const savedText = (name) => `Saved ${name}. Builder applied it to no repository.`;
// src/components/specs/PatchSeriesCard.tsx DOUBLE_PATCH_SUFFIX.
const DOUBLE_PATCH_SUFFIX = ' · offline test double (no container ran)';
// src/components/specs/SpecPanel.tsx switchFromFocus (the notice after a switch to the light track).
const SWITCHED = `${LIGHT} is recorded as your choice and the spec is started.`;
// src/pages/CodingPage.tsx gapRecordedText (P9's words, copied there).
const GAP_RECORDED = 'Story S-2.1: the intent gap is recorded.';
// src/services/coding.ts codingStatus and src/components/coding/HonestyChecks.tsx APPROVE_LABEL.
const INSPECTED = 'Repository inspected';
const PLAN_REQUIRED = 'Plan approval required';
const TESTS_PASSED = 'Tests passed · review required';
const ACCEPTED_STATUS = 'Accepted in local review · BHIV validation pending';
const INSPECT = 'Inspect approved repository';
const GENERATE = 'Generate implementation plan';
const APPROVE = 'Approve this plan and file scope';
const EXECUTE = 'Run approved changes and tests';
// src/components/tasks/doneGround.ts DONE_GROUND_LABELS.verified_run.
const VERIFIED_RUN_LABEL = 'Done (verified run)';
// The labelled coding model double's reported model (backend tests/coding_browser_fixture.py MODEL_DOUBLE).
const MODEL_DOUBLE = 'offline-browser-model-double';
// The tones of src/components/coding/ui.ts: `chipTone` (src/specRuns.test.tsx keeps tests/spec_workflow.mjs
// equal to it), `toneBox.warning` (the focus notices) and `toneText.neutral` (the done coverage line).
const CHIP_NEUTRAL = 'border-surface-700 bg-surface-800 text-surface-200';
const CHIP_WARNING = 'border-amber-500/30 bg-amber-500/15 text-amber-300';
const WARNING_BOX = 'border-amber-800 bg-amber-950/30 text-amber-200';
const NEUTRAL_TEXT = 'text-surface-300';
// The server's texts (upstream-backend), each compared with what the API or the page shows.
// app/specs/service.py ON_DOUBLE_TEXT and STACK_PLAN_TEXT (with join_words).
const ON_DOUBLE_REASON =
  'Accepted on the offline test double: no container ran. In this test server it counts for stacking and the patch series only, never for done.';
const SERVER_STACK_TEXT =
  "This run starts from the repository's pinned commit plus Builder's own copy of the accepted changes of S-1.1 and S-1.2. Nothing is written to your repository.";
// app/coding/done_gate.py StoryGate.text and STORIES_RULE (verified_run_unavailable).
const STORIES_TEXT = '0 of 3 stories accepted';
const DONE_UNAVAILABLE = `${STORIES_TEXT}. Every story of the task's approved spec needs an accepted run of its current content, verified from real container evidence and accepted by its distinct reviewer.`;
// app/specs/focus.py DIRECT_TEXT and TEXTS, app/specs/switch.py SUGGESTED_REASON.
const DIRECT_RECOMMENDATION = "This run looks larger than one agent should handle. Builder's focus monitor recommends the Light spec track.";
const SIGNAL_TEXTS = ['The plan changes 6 files (more than 5).', 'The plan changes files in 2 top-level folders (more than 1).'];
const suggestedReason = (runId) =>
  `The focus monitor recommended the Light spec track after run ${runId.slice(0, 8)}: The plan changes 6 files (more than 5); The plan changes files in 2 top-level folders (more than 1).`;
// app/specs/patches.py FROM_LINE and BODY_APPLIED; app/integrations/submission_notes.py EVIDENCE_ORIGINS.
const FROM_LINE = 'From 0000000000000000000000000000000000000000 Mon Sep 17 00:00:00 2001';
const MBOX_EVIDENCE = 'Evidence: offline test double (no container ran).';
const MBOX_APPLIED = 'Builder applied this to no repository; independent validation is pending.';
// app/specs/story_actions.py GAP_EXISTS_TEXT with its code, as src/services/coding.ts errorText shows it.
const GAP_EXISTS_ALERT = "An intent gap is already reported for this story's current content. (intent_gap_exists)";
// A success class on a step B surface (A-26 CR-6 b): never on them, on themselves or any descendant.
const GREEN_CLASS = /emerald|green-|success/;

const PANEL = '#panel-spec';
const SELECTED = '[aria-label="Selected coding run"]';
const INTAKE = 'aside[aria-label="Coding runs"]';
const CONTEXT = `${SELECTED} [aria-label="Run context"]`;
const SERIES = 'section[aria-labelledby="spec-patch-series-title"]';
const TRACK_CARD = 'section[aria-labelledby="spec-triage-title"]';
const REQUIREMENTS_CARD = 'article[aria-labelledby="spec-card-requirements"]';
const NOTICE = '[data-testid="run-focus-notice"]';
const SWITCH_DIALOG = '#spec-switch-dialog';
const GAP_DIALOG = '#coding-intent-gap';
const DONE_DIALOG = '#mark-done-dialog';
const BRIEF = 'section[aria-labelledby="station-brief"]';
const readinessOf = (epic) => `section[aria-labelledby="spec-readiness-${epic}"]`;
const boardOf = (epic) => `section[aria-labelledby="spec-board-${epic}"]`;
// src/components/specs/board.ts domId('spec-story', key): "S-1.1" becomes "spec-story-S-1-1".
const storyId = (key) => `spec-story-${key.replace('.', '-')}`;
/** The class names of a space-separated list that a success tone would use. */
const greenClasses = (classes) => classes.split(/\s+/).filter((name) => GREEN_CLASS.test(name));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runSpecFullTrackWorkflow({ page, until, uiBase, apiBase, temporary, evidenceDir, results, restartApi }) {
  await page.setViewport({ width: 1440, height: 1000 });
  const accounts = {};
  // No confirm or beforeunload prompt is expected anywhere in this flow.
  const dialogs = [];
  const onDialog = (dialog) => {
    dialogs.push(`${dialog.type()}: ${dialog.message()}`);
    void dialog.accept();
  };
  page.on('dialog', onDialog);
  // The intent-gap requests the run page sends (POST /coding/runs/<id>/intent-gap), with their bodies.
  let gapRun = null;
  const gapBodies = [];
  const onRequest = (request) => {
    if (gapRun && request.method() === 'POST' && new URL(request.url()).pathname.endsWith(`/coding/runs/${gapRun}/intent-gap`))
      gapBodies.push(request.postData() ?? '');
  };
  let cdp = null;
  let taskId = null;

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
  /** An API call that must succeed; `key` is sent as the Idempotency-Key (the spec and coding creates need one). */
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
    await page.goto(`${uiBase}/?spec-full-view=${++views}#${route}`);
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
    await until(async () => (await buttonIn(scope, label)) === 'enabled', `button ready: ${label} in ${scope}`, 30000);
    await page.evaluate(
      (selector, text) => [...document.querySelectorAll(`${selector} button`)].find((b) => b.textContent.trim() === text).click(),
      scope,
      label,
    );
  };
  /** Clicks the first element `selector` matches once it exists (links included; a React Router Link handles the click). */
  const clickOn = async (selector) => {
    await page.waitForSelector(selector, { timeout: 30000 });
    await page.evaluate((s) => document.querySelector(s).click(), selector);
  };
  const textIn = (selector) => page.evaluate((s) => document.querySelector(s)?.innerText ?? '', selector);
  const waitTextIn = (selector, value, label = value) =>
    until(async () => (await textIn(selector)).includes(value), `${selector} shows: ${label}`, 30000);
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
  // React-controlled fields: the native value setter, then the event React listens to.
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
   * for added lines) are not a status and are left out (the rule of tests/spec_workflow.mjs).
   */
  const greens = (scope) =>
    page.evaluate(
      (selector) =>
        [...document.querySelectorAll(`${selector} [class*="emerald"], ${selector} [class*="green-"]`)]
          .filter((el) => !/^\+\d+$/.test(el.textContent.trim()))
          .map((el) => `${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 80)}"`),
      scope,
    );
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
  /** Opens a run by its id as the owner fixture account and waits until the page shows it. */
  const openRun = async (runId, reference) => {
    await open('owner', `/coding?run=${encodeURIComponent(runId)}`);
    await until(
      () => page.evaluate((selector, ref) => document.querySelector(`${selector} h2`)?.textContent === ref, SELECTED, reference),
      `the owner sees run ${reference}`,
      30000,
    );
  };
  /** Waits until the selected run's own panel shows `value` (other runs in the list may show the same status). */
  const waitRun = (value) => until(async () => (await textIn(SELECTED)).includes(value), `the selected run shows: ${value}`, 30000);
  /**
   * Approves the plan in the browser as the owner fixture account. Should the double's plan raise a
   * honesty flag, each is ticked first (an automated owner action, as the approval itself) and the
   * count is reported.
   */
  const approveInBrowser = async () => {
    // CodingPlanPanel, which holds the flag checkboxes, renders only in the Plan tab.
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
  /** Selects a run tab (Plan, Diff, Tests, Files, Evidence) and waits until it is the selected one. */
  const openTab = async (id) => {
    await page.waitForSelector(`#coding-tab-${id}`);
    await page.evaluate((tab) => document.getElementById(`coding-tab-${tab}`).click(), id);
    await until(
      () => page.evaluate((tab) => document.getElementById(`coding-tab-${tab}`)?.getAttribute('aria-selected') === 'true', id),
      `the ${id} tab is selected`,
    );
  };
  /** The story's one run of the task (GET /coding/runs?task_id=, by its story key: every story run of a task shares the task). */
  const storyRun = async (key) => {
    const found = (await call('owner', `/coding/runs?task_id=${encodeURIComponent(taskId)}`)).filter((item) => item.story_key === key);
    assert.equal(found.length, 1, `one run of ${key} is listed for the task (found ${found.length})`);
    return found[0];
  };
  /** The reviewer fixture account accepts a run through the API, after checking it ran on the labelled runner double. */
  const accept = async (runId) => {
    const current = await call('reviewer', `/coding/runs/${runId}`);
    assert.equal(current.status, 'completed_pending_review', `run ${runId.slice(0, 8)} waits for its review`);
    assert.equal(current.details.resolved_model, MODEL_DOUBLE, `run ${runId.slice(0, 8)} was planned by the labelled coding model double`);
    assert.equal(current.details.plan_approval?.actor_id, (await account('owner')).id, `run ${runId.slice(0, 8)} was approved by the owner fixture account`);
    assert.equal(current.details.completion?.origin, 'offline_test_double', `run ${runId.slice(0, 8)} was executed by the labelled runner double`);
    const accepted = await call('reviewer', `/coding/runs/${runId}/review`, {
      method: 'POST',
      body: { expected_revision: current.revision, decision: 'accept', comment: ACCEPT_COMMENT },
    });
    assert.equal(accepted.status, 'accepted_local_review', `run ${runId.slice(0, 8)} is accepted`);
    return accepted;
  };
  /** One story row of the board: its chip, Start story run controls, blockers and paragraphs. */
  const storyRow = (key) =>
    page.evaluate(
      (id, start) => {
        const keySpan = document.getElementById(id);
        const row = keySpan?.closest('li');
        if (!row) return null;
        // The chip is the span after the key (the key span, the title pre, the chip span: StoryBoard.tsx).
        const chip = row.querySelector(`#${id} ~ span`);
        const controls = (tag) => [...row.querySelectorAll(tag)].filter((el) => el.textContent.trim() === start);
        return {
          chip: chip ? { text: chip.textContent.trim(), className: chip.className } : null,
          startLinks: controls('a').map((el) => el.getAttribute('href')),
          startButtons: controls('button').map((el) => el.disabled),
          blockers: [...row.querySelectorAll(`#${id}-blockers li`)].map((el) => el.textContent.trim()),
          paragraphs: [...row.querySelectorAll('p')].map((el) => el.textContent.trim()),
        };
      },
      storyId(key),
      START_STORY_RUN,
    );
  /** A board's waves: each h5 title with the story keys under it, in order. */
  const wavesOf = (epic) =>
    page.evaluate(
      (selector) =>
        [...document.querySelectorAll(`${selector} h5`)].map((heading) => ({
          title: heading.textContent.trim(),
          keys: [...heading.parentElement.querySelectorAll('span[id^="spec-story-"]')].map((el) => el.textContent.trim()),
        })),
      boardOf(epic),
    );
  /** The intake's checked "Permitted file changes", by their labels' text. */
  const checkedFiles = () =>
    page.evaluate((selector) => {
      const fieldset = [...document.querySelectorAll(`${selector} fieldset`)].find(
        (item) => item.querySelector('legend')?.textContent.trim() === 'Permitted file changes',
      );
      return [...(fieldset?.querySelectorAll('label') || [])].filter((label) => label.querySelector('input')?.checked).map((label) => label.textContent.trim());
    }, INTAKE);
  /** Waits until the run context's Story link (to the task's Spec tab) reads this story key. */
  const waitStoryLink = (key) =>
    until(
      () =>
        page.evaluate(
          (selector, href, text) => document.querySelector(`${selector} a[href="${href}"]`)?.textContent === text,
          CONTEXT,
          `#/tasks/${taskId}?tab=spec`,
          `Story${key}`,
        ),
      `the run context's Story link reads ${key}`,
      30000,
    );
  /** The run context's Source item: the text of its value and every class on it and inside it. */
  const sourceItem = () =>
    page.evaluate((selector) => {
      const item = [...document.querySelectorAll(`${selector} li`)].find((li) => li.firstElementChild?.textContent === 'Source');
      if (!item) return null;
      return { text: item.lastElementChild?.textContent ?? null, classes: [item, ...item.querySelectorAll('*')].map((el) => el.getAttribute('class') || '').join(' ') };
    }, CONTEXT);
  /** An Evidence fact by its label: its value's text, the digest it shows and the classes of the dt, the dd and inside it. */
  const factOf = (label) =>
    page.evaluate(
      (selector, name) => {
        const dt = [...document.querySelectorAll(`${selector} dt`)].find((item) => item.textContent === name);
        const dd = dt?.nextElementSibling;
        if (!dt || !dd) return null;
        return {
          text: dd.textContent,
          digest: dd.querySelector('[data-digest]')?.getAttribute('data-digest') ?? null,
          classes: [dt, dd, ...dd.querySelectorAll('*')].map((el) => el.getAttribute('class') || '').join(' '),
        };
      },
      SELECTED,
      label,
    );
  /** The Files tab's rows that carry a "stacked from" mark, with the marks and every class on and inside the row. */
  const stackedRows = () =>
    page.evaluate(
      (selector) =>
        [...document.querySelectorAll(`${selector} li[data-path]`)]
          .map((li) => ({
            path: li.getAttribute('data-path'),
            marks: [...li.querySelectorAll(':scope > span')].map((el) => el.textContent).filter((text) => text.startsWith('stacked from')),
            classes: [li, ...li.querySelectorAll('*')].map((el) => el.getAttribute('class') || '').join(' '),
          }))
          .filter((row) => row.marks.length > 0),
      SELECTED,
    );
  /** The selected run's status text in its header (CodingPage.tsx: the span after the run's heading). */
  const runStatus = () =>
    page.evaluate((selector) => {
      const el = document.querySelector(`${selector} header h2 + p > span:first-child`);
      return el ? { text: el.textContent, className: el.className } : null;
    }, SELECTED);
  /** The run page's focus notice: its role, classes, texts and link. */
  const runNotice = () =>
    page.evaluate((selector) => {
      const box = document.querySelector(selector);
      if (!box) return null;
      const link = box.querySelector('a');
      return {
        role: box.getAttribute('role'),
        className: box.className,
        text: box.textContent,
        items: [...box.querySelectorAll('li')].map((li) => li.textContent),
        link: link ? { text: link.textContent, href: link.getAttribute('href') } : null,
        classes: [box, ...box.querySelectorAll('*')].map((el) => el.getAttribute('class') || '').join(' '),
      };
    }, NOTICE);
  /** The Spec tab's focus notice: the role="status" box of the panel that holds the recommendation. */
  const specNotice = () =>
    page.evaluate(
      (selector, text) => {
        const box = [...document.querySelectorAll(`${selector} [role="status"]`)].find((el) => el.textContent.includes(text));
        if (!box) return null;
        return {
          className: box.className,
          text: box.textContent,
          items: [...box.querySelectorAll('li')].map((li) => li.textContent),
          buttons: [...box.querySelectorAll('button')].map((button) => button.textContent.trim()),
        };
      },
      PANEL,
      DIRECT_RECOMMENDATION,
    );
  /** The texts of the role="status" elements inside `scope`. */
  const statusTexts = (scope) => page.evaluate((selector) => [...document.querySelectorAll(`${selector} [role="status"]`)].map((el) => el.textContent), scope);
  /** The patch series preview's listed patches, in order. */
  const previewItems = () => page.evaluate((selector) => [...document.querySelectorAll(`${selector} ol > li`)].map((li) => li.textContent), SERIES);
  /** At 390x844, after the responsive transition settles: no horizontal page overflow; then back to 1440x1000. */
  const fitsPhone = async (label) => {
    await page.setViewport({ width: 390, height: 844 });
    await pause(400); // Let the sidebar's responsive transition finish before measuring.
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    await page.setViewport({ width: 1440, height: 1000 });
    await pause(400);
    assert.ok(fits, `${label} overflows horizontally at 390 px`);
  };
  const entryOf = (state, key) => state.story_sets.flatMap((set) => set.stories).find((entry) => entry.key === key);
  const startLinkOf = (key) => `#/coding?task=${encodeURIComponent(taskId)}&story=${encodeURIComponent(key)}`;
  /**
   * From the Spec tab: a story's Start story run link opens the intake, prefilled by the server; the
   * owner chooses the stacking repository, the gemini profile and a deadline (the story's planned
   * files are the write paths and the mentor the distinct reviewer), then creates the run.
   */
  const startStoryRun = async (key, prefill, files, stackText = null) => {
    await clickOn(`${PANEL} a[href="${startLinkOf(key)}"]`);
    await until(() => page.evaluate((hash) => location.hash === hash, startLinkOf(key)), `Start story run opens the intake for ${key}`);
    await waitTextIn(INTAKE, 'Linked to an approved task');
    await waitTextIn(INTAKE, `Story ${key} · packet ${prefill.packet_sha256.slice(0, 12)} · about ${prefill.tokens} tokens`);
    if (stackText) await waitTextIn(INTAKE, stackText);
    const current = await call('owner', `/tasks/${taskId}`);
    const reference = `task:${taskId}@r${current.revision}`;
    assert.deepEqual(await labelled(INTAKE, 'Linked task reference'), { value: reference, readOnly: true, disabled: false });
    assert.equal((await labelled(INTAKE, 'Assignment'))?.value, prefill.goal, `the server's prefill fills the assignment of ${key}`);
    await fill(INTAKE, 'Approved repository', 'stacking');
    await fill(INTAKE, 'Server model profile', 'gemini');
    await fill(INTAKE, 'Deadline (your local time)', deadline());
    assert.deepEqual(await checkedFiles(), files, `the write paths of ${key} are its planned files`);
    assert.equal((await labelled(INTAKE, 'Distinct reviewer account'))?.value, (await account('reviewer')).id, 'the mentor is the distinct reviewer');
    await pressIn(INTAKE, INSPECT);
    await until(
      () =>
        page.evaluate(
          (selected, ref) => document.querySelector(`${selected} h2`)?.textContent === ref && !document.querySelector('p[role="status"]'),
          SELECTED,
          reference,
        ),
      `the ${key} run is created`,
      30000,
    );
    await waitRun(INSPECTED);
    await waitStoryLink(key);
    const summary = await storyRun(key);
    assert.equal(summary.task_ref, reference);
    assert.equal(summary.repository_id, 'stacking');
    return summary;
  };

  try {
    // ---- 1. The API restarted with the stacking fixture (D-B26); the fixture accounts sign in through the API.
    await restartApi({ BHIV_BROWSER_STACKING: '1' });
    const reviewer = await account('reviewer');
    const capabilities = await call('owner', '/coding/capabilities');
    assert.deepEqual(
      capabilities.repositories.map((item) => item.id).sort(),
      ['arithmetic', 'stacking'],
      'with BHIV_BROWSER_STACKING=1 the owner fixture account has the arithmetic and stacking repositories',
    );
    const config = await call('owner', '/specs/config');
    assert.equal(config.policy?.stack_evidence, 'labelled_doubles_test_only', 'the test-only evidence switch is on');
    assert.equal(config.drafting?.available, false, 'model drafting is off on this server');
    results.push(
      "spec full track: the API restarted with BHIV_BROWSER_STACKING=1; the owner fixture account's capabilities list exactly the synthetic repositories arithmetic and stacking, GET /specs/config reports stack_evidence labelled_doubles_test_only (the test-only evidence switch), and model drafting is not available",
    );

    // ---- 2. Set-up through the API: a synthetic task with an approved plan, triage overridden to Full
    // with a reason, a full spec, the requirements and architecture approved by the owner and the
    // mentor, then the stories of both epics approved by the owner.
    let task = await call('owner', '/tasks', {
      method: 'POST',
      body: { title: TITLE, description: DESCRIPTION, owner: 'Coding fixture owner', module_ids: ['builder-workflow'] },
    });
    task = await call('owner', `/tasks/${task.id}/assign`, { method: 'POST', body: { expected_revision: task.revision, mentor_email: MENTOR_EMAIL } });
    task = await call('owner', `/tasks/${task.id}/plan`, { method: 'PATCH', body: { expected_revision: task.revision, plan: FULL_PLAN } });
    task = await call('reviewer', `/tasks/${task.id}/review`, {
      method: 'POST',
      body: { expected_revision: task.revision, decision: 'approved', comment: PLAN_APPROVAL },
    });
    task = await call('owner', `/tasks/${task.id}/project`, { method: 'POST', body: { expected_revision: task.revision, create: { name: PROJECT_NAME } } });
    assert.equal(task.review_status, 'approved');
    assert.equal(task.mentor_id, reviewer.id);
    assert.ok(task.project_id, 'the task is linked to a delivery project');
    taskId = task.id;
    const triage = await call('owner', '/specs/triage', { method: 'POST', body: { task_id: taskId, override: { track: 'full', reason: OVERRIDE_REASON } } });
    assert.equal(triage.final_track, 'full');
    assert.equal(triage.decided_by, 'user');
    const started = await call('owner', '/specs', { method: 'POST', key: randomUUID(), body: { task_id: taskId, track: 'full', triage_id: triage.id } });
    const specId = started.spec.id;
    assert.equal(started.spec.track, 'full');
    /** A document drafted, proposed and approved: by the owner, and for requirements and architecture by the mentor too. */
    const approveDocument = async (kind, epicKey, content, roles) => {
      const draft = await call('owner', `/specs/${specId}/artifacts`, { method: 'POST', key: randomUUID(), body: { kind, epic_key: epicKey, content } });
      const proposed = await call('owner', `/specs/${specId}/artifacts/${draft.id}/propose`, { method: 'POST', body: { expected_revision: draft.revision } });
      assert.equal(proposed.status, 'proposed', `${kind} ${epicKey} is proposed`);
      let decided = null;
      for (const role of roles)
        decided = await call(role, `/specs/${specId}/artifacts/${draft.id}/decision`, {
          method: 'POST',
          body: { sha256: proposed.content_sha256, decision: 'approve' },
        });
      assert.equal(decided.status, 'approved', `${kind} ${epicKey} is approved`);
    };
    await approveDocument('requirements', '', REQUIREMENTS, ['owner', 'reviewer']);
    await approveDocument('architecture', '', ARCHITECTURE, ['owner', 'reviewer']);
    await approveDocument('stories', 'E-1', STORIES_E1, ['owner']);
    await approveDocument('stories', 'E-2', STORIES_E2, ['owner']);
    let state = await call('owner', `/specs/${specId}`);
    for (const [epic, order] of [
      ['E-1', [['S-1.1', 'S-1.2']]],
      ['E-2', [['S-2.1']]],
    ]) {
      const set = state.story_sets.find((item) => item.epic_key === epic);
      assert.ok(set, `the spec has the story set of ${epic}`);
      assert.equal(set.readiness.verdict, 'PASS', `${epic}: readiness PASS`);
      assert.deepEqual(set.readiness.findings, [], `${epic}: no readiness finding`);
      assert.deepEqual(set.waves.order, order, `${epic}: its waves`);
    }
    for (const key of KEYS) assert.equal(entryOf(state, key)?.status, 'ready', `${key} is ready before any run`);
    results.push(
      'spec full track: set up through the API: a synthetic task whose plan the mentor fixture account approved, triage overridden to Full with a reason (decided by the user), a full spec whose requirements (E-1: REQ-1, REQ-2; E-2: REQ-3) and architecture the owner and mentor fixture accounts approved and whose stories (E-1: S-1.1 on parts/alpha.py and S-1.2 on parts/beta.py; E-2: S-2.1 on parts/gamma.py after S-1.1 and S-1.2) the owner fixture account approved; readiness PASS with no finding for both sets, the waves E-1 [S-1.1, S-1.2] and E-2 [S-2.1], every story ready',
    );

    // ---- 3. The Spec tab: both boards, wave 1 of each, the neutral PASS chips, and S-2.1's dependency
    // blockers and planned stack (another epic's dependency counts as satisfied for the waves).
    await open('owner', `/tasks/${taskId}?tab=spec`);
    await page.waitForSelector(`${PANEL} #spec-title`, { timeout: 30000 });
    await page.waitForSelector(boardOf('E-2'), { timeout: 30000 });
    for (const epic of ['E-1', 'E-2']) {
      await waitTextIn(readinessOf(epic), PASS_TEXT);
      await assertChipTone(readinessOf(epic), 'PASS', CHIP_NEUTRAL, 'neutral');
    }
    assert.deepEqual(await wavesOf('E-1'), [{ title: 'Wave 1', keys: ['S-1.1', 'S-1.2'] }], 'the E-1 board has one wave with S-1.1 and S-1.2');
    assert.deepEqual(await wavesOf('E-2'), [{ title: 'Wave 1', keys: ['S-2.1'] }], 'the E-2 board has its own wave 1 with S-2.1');
    for (const key of ['S-1.1', 'S-1.2']) {
      const row = await storyRow(key);
      assert.deepEqual(row.startLinks, [startLinkOf(key)], `${key} offers its Start story run link`);
      assert.deepEqual(row.startButtons, [], `${key} has no disabled Start story run`);
    }
    const waiting = await storyRow('S-2.1');
    assert.equal(waiting.chip?.text, READY, 'S-2.1 reads "Ready to start" (a story without runs in a startable set)');
    for (const name of CHIP_NEUTRAL.split(' ')) assert.ok(waiting.chip.className.split(/\s+/).includes(name), `the S-2.1 chip has the neutral class ${name}`);
    assert.deepEqual(waiting.startLinks, [], 'S-2.1 offers no Start story run link yet');
    assert.deepEqual(waiting.startButtons, [true], "S-2.1's Start story run is a disabled button");
    assert.deepEqual(waiting.blockers, [dependencyNotAccepted('S-1.1'), dependencyNotAccepted('S-1.2')], "S-2.1's blockers name both dependencies");
    assert.ok(waiting.paragraphs.includes(STACK_PLAN_LINE), "S-2.1's row shows its planned stack");
    results.push(
      `spec full track: the Spec tab shows both readiness PASS chips with the neutral chip tone, the E-1 board's one wave "Wave 1" with S-1.1 and S-1.2 (each with its Start story run link) and the E-2 board's "Wave 1" with S-2.1, whose chip reads "${READY}" (neutral), whose Start story run is a disabled button with the blockers "${dependencyNotAccepted('S-1.1')}" and "${dependencyNotAccepted('S-1.2')}", and whose row reads "${STACK_PLAN_LINE}"`,
    );

    // ---- 4. S-1.1 through Start story run, approved and executed in the browser; S-1.2 the same through
    // the API; both accepted by the reviewer fixture account through the API, on the labelled double.
    const prefill11 = await call('owner', `/specs/${specId}/stories/S-1.1/prefill`);
    assert.deepEqual(prefill11.blockers, []);
    assert.deepEqual(prefill11.write_paths, ['parts/alpha.py']);
    const s11 = await startStoryRun('S-1.1', prefill11, ['parts/alpha.py']);
    await pressIn(SELECTED, GENERATE);
    await waitRun(PLAN_REQUIRED);
    const flags11 = await approveInBrowser();
    await pressIn(SELECTED, EXECUTE);
    await waitRun(TESTS_PASSED);
    await accept(s11.id);
    const prefill12 = await call('owner', `/specs/${specId}/stories/S-1.2/prefill`);
    assert.deepEqual(prefill12.blockers, []);
    assert.deepEqual(prefill12.write_paths, ['parts/beta.py']);
    // A run's creation advances the task revision (the run claims the task), so read it right before.
    const beforeS12 = await call('owner', `/tasks/${taskId}`);
    let s12 = await call('owner', '/coding/runs', {
      method: 'POST',
      key: randomUUID(),
      body: {
        mode: 'manual_test',
        task_ref: `task:${taskId}@r${beforeS12.revision}`,
        task_id: taskId,
        project_id: beforeS12.project_id,
        story_key: 'S-1.2',
        repository_id: 'stacking',
        model_profile_id: 'gemini',
        reviewer_id: reviewer.id,
        goal: prefill12.goal,
        acceptance_criteria: prefill12.acceptance_criteria,
        non_goals: prefill12.non_goals,
        write_paths: prefill12.write_paths,
        deadline: new Date(Date.now() + 3600000).toISOString(),
      },
    });
    s12 = await call('owner', `/coding/runs/${s12.id}/plan`, { method: 'POST', key: randomUUID(), body: { expected_revision: s12.revision } });
    assert.equal(s12.status, 'awaiting_approval', 'the coding model double proposed a plan for S-1.2');
    const flags12 = [...new Set((s12.details.honesty?.flag ?? []).map((item) => item?.code).filter(Boolean))].sort();
    s12 = await call('owner', `/coding/runs/${s12.id}/approve-plan`, {
      method: 'POST',
      body: { expected_revision: s12.revision, plan_sha256: s12.details.plan_sha256, acknowledged_flags: flags12 },
    });
    assert.equal(s12.status, 'approved', 'S-1.2 is approved');
    s12 = await call('owner', `/coding/runs/${s12.id}/execute`, { method: 'POST', key: randomUUID(), body: { expected_revision: s12.revision } });
    assert.equal(s12.status, 'completed_pending_review', 'S-1.2 ran on the labelled runner double');
    await accept(s12.id);
    results.push(
      `spec full track: S-1.1 from its Start story run link (the intake prefilled by the server, repository stacking, write path parts/alpha.py, the mentor as the distinct reviewer), planned by the labelled coding model double, approved in the browser by the owner fixture account (${flags11} honesty flags to tick) and executed by the labelled runner double (completion origin offline_test_double); S-1.2 the same through the API (Idempotency-Key on create, plan and execute; ${flags12.length} honesty flags acknowledged); the reviewer fixture account accepted both through the API (automated, not independent review)`,
    );
    await open('owner', `/tasks/${taskId}?tab=spec`);
    await page.waitForSelector(boardOf('E-2'), { timeout: 30000 });
    for (const key of ['S-1.1', 'S-1.2']) {
      await until(async () => (await storyRow(key))?.chip?.text === ON_DOUBLE, `${key} reads "${ON_DOUBLE}"`, 30000);
      const row = await storyRow(key);
      for (const name of CHIP_WARNING.split(' ')) assert.ok(row.chip.className.split(/\s+/).includes(name), `the ${key} chip has the warning class ${name}`);
      assert.ok(row.paragraphs.includes(ON_DOUBLE_REASON), `${key}'s row gives the server's reason`);
    }
    state = await call('owner', `/specs/${specId}`);
    for (const key of ['S-1.1', 'S-1.2']) {
      assert.equal(entryOf(state, key)?.status, 'accepted_on_double', `${key} is accepted on the double`);
      assert.equal(entryOf(state, key)?.satisfied, true, `${key} satisfies its dependents`);
    }
    await page.waitForSelector(`${PANEL} a[href="${startLinkOf('S-2.1')}"]`, { timeout: 30000 });
    results.push(
      `spec full track: after both acceptances on the double the Spec tab's S-1.1 and S-1.2 chips read "${ON_DOUBLE}" with every warning chip class and each row gives the server's reason "${ON_DOUBLE_REASON}"; the API reports both accepted_on_double and satisfied, and S-2.1 now offers its Start story run link`,
    );

    // ---- 5. S-2.1 through Start story run: the stack text, then the stacked base on the run page.
    const prefill21 = await call('owner', `/specs/${specId}/stories/S-2.1/prefill`);
    assert.deepEqual(prefill21.blockers, [], 'S-2.1 has no blocker once its dependencies are satisfied');
    assert.equal(prefill21.stack?.text, SERVER_STACK_TEXT, "the prefill's stack text");
    assert.deepEqual(
      prefill21.stack.runs.map((entry) => [entry.story_key, entry.run_id]),
      [
        ['S-1.1', s11.id],
        ['S-1.2', s12.id],
      ],
      "the prefill's planned stack names both accepted runs in order",
    );
    assert.deepEqual(prefill21.write_paths, ['parts/gamma.py']);
    const s21 = await startStoryRun('S-2.1', prefill21, ['parts/gamma.py'], SERVER_STACK_TEXT);
    let detail21 = await call('owner', `/coding/runs/${s21.id}`);
    const stack21 = detail21.details.snapshot.stack;
    assert.deepEqual(stack21?.runs?.map((entry) => entry.story_key), ['S-1.1', 'S-1.2'], 'the stack names S-1.1, then S-1.2');
    assert.deepEqual(stack21.runs.map((entry) => entry.run_id), [s11.id, s12.id], 'the stack names their accepted runs');
    assert.deepEqual(
      stack21.runs.map((entry) => entry.evidence_origin),
      ['offline_test_double', 'offline_test_double'],
      'both stacked runs were accepted on the offline test double (the Stacked base fact names it, D-B108)',
    );
    assert.deepEqual(
      stack21.runs.map((entry) => entry.files.map((file) => [file.path, file.result])),
      [[['parts/alpha.py', 'applied']], [['parts/beta.py', 'applied']]],
      "each stacked story's one file is applied",
    );
    const sourceText = `stacking@${detail21.details.snapshot.commit.slice(0, 12)}${STACKED_SUFFIX}`;
    assert.equal((await sourceItem())?.text, sourceText, 'the Source item names the stacked stories');
    const stackedBase = stackRunText(s11.id, s12.id);
    await openTab('evidence');
    await until(async () => (await factOf('Stacked base')) !== null, 'the Evidence tab shows the Stacked base fact');
    assert.equal((await factOf('Stacked base')).text, stackedBase);
    assert.equal(await factOf('Stack digest'), null, 'no Stack digest before a plan records one');
    await openTab('files');
    await page.waitForSelector(`${SELECTED} li[data-path="parts/alpha.py"]`);
    assert.deepEqual(
      (await stackedRows()).map(({ path: file, marks }) => ({ path: file, marks })),
      [
        { path: 'parts/alpha.py', marks: ['stacked from S-1.1'] },
        { path: 'parts/beta.py', marks: ['stacked from S-1.2'] },
      ],
      'the Files tab marks exactly the two stacked files',
    );
    results.push(
      `spec full track: S-2.1 from Start story run: the prefill has no blocker and the intake shows the server's "${SERVER_STACK_TEXT}"; on the run page the Source item reads "stacking@<commit> + S-1.1, S-1.2 (stacked)", the Evidence tab's Stacked base fact reads "${stackRunText('<run>', '<run>')}" with both runs, and the Files tab marks only parts/alpha.py "stacked from S-1.1" and parts/beta.py "stacked from S-1.2"; GET /coding/runs/<id> names S-1.1 then S-1.2 (their accepted runs) in details.snapshot.stack.runs, each with its one file applied`,
    );
    await pressIn(SELECTED, GENERATE);
    await waitRun(PLAN_REQUIRED);
    detail21 = await call('owner', `/coding/runs/${s21.id}`);
    const stackDigest = detail21.details.plan?.stack_sha256 ?? '';
    assert.match(stackDigest, /^[a-f0-9]{64}$/, 'the plan records the stack digest');
    await openTab('evidence');
    await until(async () => (await factOf('Stack digest'))?.digest === stackDigest, 'the Evidence tab shows the Stack digest');
    const flags21 = await approveInBrowser();
    await pressIn(SELECTED, EXECUTE);
    await waitRun(TESTS_PASSED);
    await accept(s21.id);
    results.push(
      `spec full track: S-2.1 planned by the labelled coding model double (the Evidence tab's Stack digest equals details.plan.stack_sha256), approved in the browser by the owner fixture account (${flags21} honesty flags to tick), executed by the labelled runner double and accepted through the API by the reviewer fixture account`,
    );

    // ---- 6. The tone checks on S-2.1's run page after its acceptance on the double (A-26 CR-6 b, D-B40).
    // Never a "no green" check over the whole page: the recorded review decision and the diff's
    // addition counts stay emerald (A-22 F-13, CR-6 c).
    const focusRead = page
      .waitForResponse(
        (response) => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith(`/coding/runs/${s21.id}/focus`),
        { timeout: 30000 },
      )
      .catch(() => null);
    await openRun(s21.id, s21.task_ref);
    const focusAnswer = await focusRead;
    assert.ok(focusAnswer, "the run page read the run's focus view");
    assert.equal(focusAnswer.status(), 200);
    const focus21 = await call('owner', `/coding/runs/${s21.id}/focus`);
    assert.equal(focus21.kind, 'story', "S-2.1's focus view is a story view");
    assert.equal(focus21.recommendation, null, 'S-2.1 has no focus recommendation');
    assert.deepEqual(focus21.actions, []);
    await pause(300);
    assert.equal(await page.$(NOTICE), null, 'no focus notice on the S-2.1 run page');
    const status21 = await runStatus();
    assert.equal(status21?.text, ACCEPTED_STATUS);
    assert.ok(status21.className.split(/\s+/).includes('text-amber-300'), `the accepted status has the warning tone (${status21.className})`);
    assert.ok(!/emerald/.test(status21.className), 'the accepted status is not green');
    const source21 = await sourceItem();
    assert.equal(source21?.text, sourceText);
    assert.deepEqual(greenClasses(source21.classes), [], 'the Source item carries no success class');
    await openTab('evidence');
    for (const label of ['Stacked base', 'Stack digest']) {
      const fact = await factOf(label);
      assert.ok(fact, `the ${label} fact is shown`);
      assert.deepEqual(greenClasses(fact.classes), [], `the ${label} fact carries no success class`);
    }
    assert.equal((await factOf('Stacked base')).text, stackedBase);
    assert.equal((await factOf('Stack digest')).digest, stackDigest);
    await openTab('files');
    await page.waitForSelector(`${SELECTED} li[data-path="parts/alpha.py"]`);
    const marked = await stackedRows();
    assert.deepEqual(
      marked.map((row) => row.path),
      ['parts/alpha.py', 'parts/beta.py'],
    );
    for (const row of marked) assert.deepEqual(greenClasses(row.classes), [], `the "stacked from" row of ${row.path} carries no success class`);
    results.push(
      `spec full track: on S-2.1's run page after its acceptance on the double, the status "${ACCEPTED_STATUS}" carries text-amber-300 and no emerald class (A-26 D-B40); the Source item, the Stacked base and Stack digest facts and the two "stacked from" rows carry no emerald, green- or success class; GET /coding/runs/<id>/focus is a story view with no recommendation and no action, and the page shows no focus notice (no whole-page green check: the recorded review decision and the diff additions stay emerald, A-22 F-13)`,
    );
    await openTab('evidence');
    await fitsPhone("S-2.1's run page with its Evidence tab open");
    results.push("spec full track: no horizontal overflow at 390 px on S-2.1's run page with its Evidence tab open");

    // ---- 7. The Spec tab after the three acceptances on the double (A-26 CR-6 a): nothing green, every
    // story chip in the warning chip tone.
    await open('owner', `/tasks/${taskId}?tab=spec`);
    await page.waitForSelector(boardOf('E-2'), { timeout: 30000 });
    for (const key of KEYS) await until(async () => (await storyRow(key))?.chip?.text === ON_DOUBLE, `${key} reads "${ON_DOUBLE}"`, 30000);
    assert.deepEqual(await greens(PANEL), [], 'nothing in the Spec tab is green after the acceptances on the double');
    for (const key of KEYS) {
      const names = (await storyRow(key)).chip.className.split(/\s+/);
      for (const name of CHIP_WARNING.split(' ')) assert.ok(names.includes(name), `the ${key} chip has the warning class ${name}`);
      assert.deepEqual(
        names.filter((name) => /emerald|green-|success|rose-|surface-/.test(name)),
        [],
        `the ${key} chip carries no other tone`,
      );
    }
    results.push(
      `spec full track: after the three acceptances on the double nothing in the Spec tab is green (no emerald or green- class apart from a diff "+N" count), and every story chip reads "${ON_DOUBLE}" with every class of the warning chip tone and no emerald, green-, success, rose- or surface- class`,
    );

    // ---- 8. The patch series: the preview (the API's and the card's), a screenshot, the 390 px check, the download.
    const preview = await call('owner', `/specs/${specId}/patch-series`);
    assert.deepEqual(
      preview.patches.map((item) => [item.n, item.story_key, item.run_id, item.evidence_origin, item.files.length]),
      [
        [1, 'S-1.1', s11.id, 'offline_test_double', 1],
        [2, 'S-1.2', s12.id, 'offline_test_double', 1],
        [3, 'S-2.1', s21.id, 'offline_test_double', 1],
      ],
      'the series holds the three stories in global order',
    );
    assert.deepEqual(preview.already_present, []);
    assert.deepEqual(preview.left_out, []);
    assert.equal(preview.default_format, 'mbox');
    await pressIn(SERIES, PATCH_PREVIEW);
    const listed = [
      patchListText(1, 'S-1.1', s11.id),
      patchListText(2, 'S-1.2', s12.id),
      patchListText(3, 'S-2.1', s21.id),
    ].map((text) => `${text}${DOUBLE_PATCH_SUFFIX}`);
    await until(async () => (await previewItems()).length === 3, 'the preview lists three patches', 30000);
    assert.deepEqual(await previewItems(), listed, 'the preview lists S-1.1, S-1.2 and S-2.1 in order');
    const card = await page.evaluate((selector) => {
      const section = document.querySelector(selector);
      return {
        alreadyPresent: [...section.querySelectorAll('p')].some((p) => p.textContent.startsWith('Already in the commit:')),
        leftOut: !!section.querySelector('ul'),
        mbox: section.querySelector('input[name="spec-patch-format"][value="mbox"]')?.checked ?? null,
      };
    }, SERIES);
    assert.deepEqual(card, { alreadyPresent: false, leftOut: false, mbox: true }, 'no already-present line, no left-out list, mbox checked');
    assert.deepEqual(await greens(PANEL), [], 'nothing in the Spec tab is green with the preview listed');
    await page.screenshot({ path: path.join(evidenceDir, 'spec-full-track.png'), fullPage: true });
    await fitsPhone('the Spec tab with the patch preview listed');
    results.push(
      `spec full track: Preview the patch series lists "${listed[0]}", then S-1.2 and S-2.1 the same, with no already-present line and no left-out list and the mbox format checked (the API preview agrees); still nothing green in the tab; screenshot spec-full-track.png; no horizontal overflow at 390 px on the Spec tab with the preview listed`,
    );
    const downloads = path.join(temporary, 'spec-full-downloads');
    await fs.mkdir(downloads, { recursive: true });
    cdp = await page.createCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    const fileName = `spec-${specId.slice(0, 8)}-stories.mbox`;
    await pressIn(SERIES, PATCH_DOWNLOAD);
    await until(async () => (await statusTexts(SERIES)).includes(savedText(fileName)), `the card says ${savedText(fileName)}`, 30000);
    // One finished file: Chrome writes a temporary download first and gives it its name when it completes.
    await until(
      async () => {
        const names = await fs.readdir(downloads);
        return names.length === 1 && names[0] === fileName;
      },
      `the browser saves ${fileName}`,
      30000,
    );
    const mbox = await fs.readFile(path.join(downloads, fileName), 'utf8');
    assert.ok(mbox.startsWith(`${FROM_LINE}\n`), 'the mbox starts with the all-zero From line');
    const subjects = ['Subject: [PATCH 1/3] Story S-1.1: Mark the alpha part', 'Subject: [PATCH 2/3] Story S-1.2: Mark the beta part', 'Subject: [PATCH 3/3] Story S-2.1: Mark the gamma part'];
    const at = subjects.map((line) => mbox.indexOf(line));
    assert.ok(at.every((index) => index >= 0), `the mbox holds every subject (${at.join(', ')})`);
    assert.ok(at[0] < at[1] && at[1] < at[2], 'the patches are in order');
    assert.ok(mbox.includes(MBOX_EVIDENCE), 'the mbox names the offline test double');
    assert.ok(mbox.includes(MBOX_APPLIED), 'the mbox says Builder applied it to no repository');
    results.push(
      `spec full track: Download accepted stories saved spec-<8>-stories.mbox (the card's status "${savedText('<file>')}"), whose text starts with "${FROM_LINE}" and holds [PATCH 1/3] Story S-1.1, [PATCH 2/3] Story S-1.2 and [PATCH 3/3] Story S-2.1 in that order, "${MBOX_EVIDENCE}" and "${MBOX_APPLIED}"; the file stays in the runner's temporary folder`,
    );

    // ---- 9. The done dialog: Done (verified run) stays unavailable, because doubles never count for done.
    const options = await call('owner', `/tasks/${taskId}/done-options`);
    const verified = options.grounds.find((item) => item.ground === 'verified_run');
    assert.equal(verified?.available, false, 'Done (verified run) is not available');
    assert.equal(verified.stories?.text, STORIES_TEXT);
    assert.equal(verified.unavailable_reason, DONE_UNAVAILABLE);
    const allowed = options.grounds.filter((item) => item.available).map((item) => item.ground);
    assert.ok(!allowed.includes('verified_run'));
    const saved = await call('owner', `/tasks/${taskId}`);
    await waitTextIn(PANEL, COVERAGE);
    const coverageClass = await page.evaluate(
      (selector, text) => [...document.querySelectorAll(`${selector} p`)].find((p) => p.textContent === text)?.className ?? null,
      PANEL,
      COVERAGE,
    );
    assert.ok(coverageClass && coverageClass.split(/\s+/).includes(NEUTRAL_TEXT), `the coverage line has the neutral tone (${coverageClass})`);
    assert.deepEqual(greenClasses(coverageClass), [], 'the coverage line is not green');
    await page.evaluate((selector) => {
      const details = document.querySelector(`${selector} details`);
      if (details && !details.open) details.open = true;
    }, BRIEF);
    await page.waitForSelector('#task-status');
    await page.$eval('#task-status', (el) => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, 'done');
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await pressIn(BRIEF, 'Save task');
    await page.waitForSelector(DONE_DIALOG, { timeout: 30000 });
    await until(async () => !(await textIn(DONE_DIALOG)).includes('Loading the grounds the server allows…'), 'the done grounds loaded');
    assert.deepEqual(
      await page.$$eval(`${DONE_DIALOG} input[type=radio]`, (inputs) => inputs.map((input) => input.value)),
      allowed,
      'the dialog offers exactly the grounds the server allows',
    );
    const withheld = await page.$$eval(`${DONE_DIALOG} details li`, (items) => items.map((item) => item.textContent));
    assert.ok(withheld.includes(`${VERIFIED_RUN_LABEL}: ${DONE_UNAVAILABLE}`), `the dialog says why Done (verified run) is not offered (${withheld.join(' | ')})`);
    await pressIn(DONE_DIALOG, 'Cancel');
    await until(async () => !(await page.$(DONE_DIALOG)), 'the done dialog closed');
    assert.equal(await page.$eval('#task-status', (el) => el.value), saved.status, 'Cancel restores the saved status');
    assert.equal((await call('owner', `/tasks/${taskId}`)).status, saved.status, 'Cancel saves nothing');
    results.push(
      `spec full track: Done (verified run) stays unavailable: GET /tasks/<id>/done-options gives it "${STORIES_TEXT}" and the reason "${DONE_UNAVAILABLE}"; the done dialog offers exactly the server's available grounds (${allowed.join(', ') || 'none'}), lists "${VERIFIED_RUN_LABEL}: <that reason>" among the grounds not offered, and Cancel keeps the task's saved status (nothing was marked done); the Spec tab shows "${COVERAGE}" in the neutral tone`,
    );

    // ---- 10. The run page's Report an intent gap on S-2.1 (STATE.md "For P11", from P10's verifier SF-2):
    // the owner fixture account's click, the POST body, the status line; then a repeat the server refuses.
    // D-B105: the page offers the report only after the run's focus view answered (the server has step B),
    // so the click waits for that read and then for the button.
    gapRun = s21.id;
    page.on('request', onRequest);
    const gapFocusRead = page
      .waitForResponse(
        (response) => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith(`/coding/runs/${s21.id}/focus`),
        { timeout: 30000 },
      )
      .catch(() => null);
    await openRun(s21.id, s21.task_ref);
    await waitStoryLink('S-2.1');
    const gapFocus = await gapFocusRead;
    assert.ok(gapFocus, "the run page read the run's focus view before it offered the report");
    assert.equal(gapFocus.status(), 200, "the run's focus view answered");
    await pressIn(CONTEXT, REPORT_GAP);
    await page.waitForSelector(GAP_DIALOG);
    assert.equal(await buttonIn(GAP_DIALOG, GAP_CONFIRM), 'disabled', `${GAP_CONFIRM} waits for a reason of 5 to 600 characters`);
    const beforeGap = (await call('owner', `/specs/${specId}`)).spec.revision;
    await fill(GAP_DIALOG, GAP_QUESTION, GAP_REASON);
    await pressIn(GAP_DIALOG, GAP_CONFIRM);
    await until(async () => !(await page.$(GAP_DIALOG)), 'the intent-gap dialog closes once the report is recorded', 30000);
    await until(async () => (await statusTexts(CONTEXT)).includes(GAP_RECORDED), `the run context says "${GAP_RECORDED}"`, 30000);
    assert.equal(gapBodies.length, 1, 'one intent-gap request was sent');
    assert.deepEqual(JSON.parse(gapBodies[0]), { reason: GAP_REASON }, 'the request body holds the reason only');
    state = await call('owner', `/specs/${specId}`);
    const reported = entryOf(state, 'S-2.1');
    assert.equal(reported?.status, 'intent_gap', 'S-2.1 has the reported intent gap');
    assert.equal(reported.reason?.code, 'intent_gap_reported');
    assert.equal(reported.reason?.detail, GAP_REASON, "the person's reason is kept with the story");
    assert.ok(state.spec.revision > beforeGap, 'the report advanced the spec revision');
    await pressIn(CONTEXT, REPORT_GAP);
    await page.waitForSelector(GAP_DIALOG);
    await fill(GAP_DIALOG, GAP_QUESTION, GAP_REPEAT_REASON);
    await pressIn(GAP_DIALOG, GAP_CONFIRM);
    await until(async () => (await textIn(`${GAP_DIALOG} [role="alert"]`)) === GAP_EXISTS_ALERT, "the dialog shows the server's refusal", 30000);
    assert.equal(gapBodies.length, 2, 'the repeat sent one more request');
    assert.deepEqual(JSON.parse(gapBodies[1]), { reason: GAP_REPEAT_REASON });
    const refused = await call('owner', `/specs/${specId}`);
    assert.equal(refused.spec.revision, state.spec.revision, 'the refused repeat recorded nothing');
    assert.equal(entryOf(refused, 'S-2.1')?.reason?.detail, GAP_REASON, 'the first reason stays');
    await pressIn(GAP_DIALOG, ACTION_CLOSE);
    await until(async () => !(await page.$(GAP_DIALOG)), 'the intent-gap dialog closed');
    page.off('request', onRequest);
    gapRun = null;
    results.push(
      `spec full track: on S-2.1's run page, once GET /coding/runs/<id>/focus answered (200; D-B105), the owner fixture account's ${REPORT_GAP} opened its dialog (${GAP_CONFIRM} disabled without a reason), sent one POST /coding/runs/<id>/intent-gap whose body is only {reason}, closed and showed "${GAP_RECORDED}" (role status); the API then reports S-2.1 intent_gap with that reason; a second report was refused in the dialog's alert with the server's "${GAP_EXISTS_ALERT}" and recorded nothing (the spec revision unchanged)`,
    );

    // ---- 11. The focus monitor (A-26 CR-20): a second synthetic task left Direct, a run with six code
    // files in two top-level folders, the recommendation on the run page and the switch from the Spec tab.
    let task2 = await call('owner', '/tasks', {
      method: 'POST',
      body: { title: MONITOR_TITLE, description: MONITOR_DESCRIPTION, owner: 'Coding fixture owner', module_ids: ['builder-workflow'] },
    });
    task2 = await call('owner', `/tasks/${task2.id}/assign`, { method: 'POST', body: { expected_revision: task2.revision, mentor_email: MENTOR_EMAIL } });
    task2 = await call('owner', `/tasks/${task2.id}/plan`, { method: 'PATCH', body: { expected_revision: task2.revision, plan: MONITOR_PLAN } });
    task2 = await call('reviewer', `/tasks/${task2.id}/review`, {
      method: 'POST',
      body: { expected_revision: task2.revision, decision: 'approved', comment: PLAN_APPROVAL },
    });
    assert.equal(task2.review_status, 'approved');
    assert.equal(task2.project_id ?? null, null, 'the monitor task has no delivery project');
    let monitor = await call('owner', '/coding/runs', {
      method: 'POST',
      key: randomUUID(),
      body: {
        mode: 'manual_test',
        task_ref: `task:${task2.id}@r${task2.revision}`,
        task_id: task2.id,
        repository_id: 'stacking',
        model_profile_id: 'gemini',
        reviewer_id: reviewer.id,
        goal: MONITOR_GOAL,
        acceptance_criteria: MONITOR_CRITERIA,
        non_goals: MONITOR_NON_GOALS,
        write_paths: SIX_FILES,
        deadline: new Date(Date.now() + 3600000).toISOString(),
      },
    });
    monitor = await call('owner', `/coding/runs/${monitor.id}/plan`, { method: 'POST', key: randomUUID(), body: { expected_revision: monitor.revision } });
    assert.equal(monitor.status, 'awaiting_approval', 'the coding model double proposed a plan for the monitor run');
    assert.equal(monitor.details.resolved_model, MODEL_DOUBLE, 'the monitor run was planned by the labelled coding model double');
    assert.equal((await call('owner', `/specs?task_id=${encodeURIComponent(task2.id)}`)).spec, null, 'the monitor task has no spec before the switch');
    const suggested = suggestedReason(monitor.id);
    const runFocus = await call('owner', `/coding/runs/${monitor.id}/focus`);
    assert.equal(runFocus.kind, 'direct');
    assert.equal(runFocus.applies, true);
    assert.deepEqual(runFocus.signals.map((item) => item.code), ['many_files', 'many_modules'], 'exactly the two file signals fire');
    assert.deepEqual(runFocus.signals.map((item) => item.text), SIGNAL_TEXTS);
    assert.equal(runFocus.recommendation?.track, 'light');
    assert.equal(runFocus.recommendation?.text, DIRECT_RECOMMENDATION);
    assert.equal(runFocus.suggested_reason, suggested);
    const taskFocus = await call('owner', `/specs/focus?task_id=${encodeURIComponent(task2.id)}`);
    assert.equal(taskFocus.direct?.run_id, monitor.id, "the task's focus view names the run");
    assert.equal(taskFocus.direct?.suggested_reason, suggested);
    results.push(
      `spec full track (monitor): a second synthetic task left Direct (its plan approved by the mentor fixture account, no spec, no project); its run on stacking with the six code files as write paths, planned by the labelled coding model double: GET /coding/runs/<id>/focus is direct and applies, its signals are exactly many_files ("${SIGNAL_TEXTS[0]}") and many_modules ("${SIGNAL_TEXTS[1]}"), it recommends the Light spec track ("${DIRECT_RECOMMENDATION}") and suggests "${suggestedReason('<run>')}"; GET /specs/focus names the run with the same suggestion`,
    );
    await openRun(monitor.id, monitor.details.assignment.task_ref);
    await page.waitForSelector(NOTICE, { timeout: 30000 });
    const notice = await runNotice();
    assert.equal(notice.role, 'status');
    assert.ok(notice.text.includes(DIRECT_RECOMMENDATION), 'the notice shows the recommendation');
    assert.deepEqual(notice.items, SIGNAL_TEXTS, 'the notice lists both signals');
    assert.ok(notice.text.includes(FOCUS_NOTE), 'the notice says it is a recommendation only');
    assert.deepEqual(notice.link, { text: OPEN_SPEC_TAB, href: `#/tasks/${task2.id}?tab=spec` });
    for (const name of WARNING_BOX.split(' ')) assert.ok(notice.className.split(/\s+/).includes(name), `the notice has the warning box class ${name}`);
    assert.deepEqual(greenClasses(notice.classes), [], 'the notice carries no success class');
    results.push(
      `spec full track (monitor): the run page's focus notice (role status) shows the recommendation, both signals, "${FOCUS_NOTE}" and the link "${OPEN_SPEC_TAB}"; it carries every class of the warning box tone and no emerald, green- or success class, on itself or inside it`,
    );
    await clickOn(`${NOTICE} a`);
    await until(() => page.evaluate((hash) => location.hash === hash, `#/tasks/${task2.id}?tab=spec`), "the link opens the task's Spec tab");
    await page.waitForSelector(`${PANEL} #spec-title`, { timeout: 30000 });
    await until(async () => (await specNotice()) !== null, 'the Spec tab shows the focus notice', 30000);
    const specBox = await specNotice();
    assert.deepEqual(specBox.items, SIGNAL_TEXTS);
    assert.ok(specBox.text.includes(FOCUS_NOTE));
    assert.deepEqual(specBox.buttons, [REVIEW_RECOMMENDATION]);
    for (const name of WARNING_BOX.split(' ')) assert.ok(specBox.className.split(/\s+/).includes(name), `the Spec tab's notice has the warning box class ${name}`);
    await pressIn(PANEL, REVIEW_RECOMMENDATION);
    await page.waitForSelector(SWITCH_DIALOG);
    assert.equal(await page.$eval(`${SWITCH_DIALOG} input[name="spec-switch-track"][value="light"]`, (el) => el.checked), true, 'the recommended track is checked');
    assert.equal((await labelled(SWITCH_DIALOG, 'Reason'))?.value, suggested, "the reason starts as the server's suggestion");
    assert.equal(await buttonIn(SWITCH_DIALOG, KEEP_DIRECT), 'disabled', `${KEEP_DIRECT} needs the person's own reason`);
    assert.equal(await page.$eval(`${SWITCH_DIALOG}-keep-hint`, (el) => el.textContent), KEEP_DIRECT_OWN_REASON);
    // The prefilled reason is kept (D-B95 N-1), so the Track card names the run through it.
    await pressIn(SWITCH_DIALOG, SWITCH_CONFIRM);
    await waitTextIn(PANEL, SWITCHED);
    await until(async () => !(await page.$(SWITCH_DIALOG)), 'the switch dialog closed');
    await waitTextIn(TRACK_CARD, LIGHT);
    await waitTextIn(TRACK_CARD, `Chosen by a person. Reason: ${suggested}`);
    assert.ok((await textIn(TRACK_CARD)).includes(`after run ${monitor.id.slice(0, 8)}`), 'the Track card names the run');
    await waitTextIn(REQUIREMENTS_CARD, 'Template');
    const triage2 = await call('owner', `/specs/triage?task_id=${encodeURIComponent(task2.id)}`);
    assert.equal(triage2.latest?.final_track, 'light');
    assert.equal(triage2.latest?.decided_by, 'user');
    assert.equal(triage2.latest?.override_reason, suggested);
    assert.equal(triage2.latest?.focus?.run_id, monitor.id);
    assert.equal(triage2.latest?.focus?.reason_source, 'suggested');
    const spec2 = (await call('owner', `/specs?task_id=${encodeURIComponent(task2.id)}`)).spec;
    assert.equal(spec2?.spec?.track, 'light', 'the switch started a light spec');
    const requirements2 = spec2.artifacts.find((entry) => entry.kind === 'requirements');
    const draft2 = await call('owner', `/specs/${spec2.spec.id}/artifacts/${requirements2.latest.id}`);
    assert.equal(draft2.origin, 'template', 'the requirements draft is a template');
    assert.equal(draft2.status, 'draft');
    assert.equal((await call('owner', `/coding/runs/${monitor.id}`)).status, 'awaiting_approval', 'the monitor run is never approved or executed');
    await page.screenshot({ path: path.join(evidenceDir, 'spec-focus-switch.png'), fullPage: true });
    results.push(
      `spec full track (monitor): the Spec tab's notice shows the same signals and ${REVIEW_RECOMMENDATION}; its dialog checks the Light track, prefills the server's suggested reason and keeps ${KEEP_DIRECT} disabled with "${KEEP_DIRECT_OWN_REASON}"; ${SWITCH_CONFIRM} (the owner fixture account's click) records "${SWITCHED}", the Track card reads "${LIGHT}" with "Chosen by a person. Reason: <the suggestion>", which names the run, and the requirements card shows "Template"; through the API the latest triage decision is light, decided by the user, with the suggested reason, focus.run_id the run and reason_source suggested, the spec is light, its requirements version is a template draft, and the monitor run stays awaiting_approval; screenshot spec-focus-switch.png`,
    );

    assert.deepEqual(dialogs, [], 'no browser dialog appeared');
    results.push('spec full track: no browser dialog appeared');
    // ---- The API restarted without the flag, so the workflows after this one see the single arithmetic repository (D-B26).
    await restartApi({});
  } finally {
    page.off('dialog', onDialog);
    page.off('request', onRequest);
    if (cdp) await cdp.detach().catch(() => {});
  }
}
