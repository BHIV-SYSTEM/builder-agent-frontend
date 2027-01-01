// Stage 2 part 3, the advisory review commands /review, /security and /audit (ARCHITECTURE.md A-20 with
// A-26 CR-2, CR-3, CR-5, CR-16 and CR-17; packet P10 Amendment B-2 to B-9; D-R110, D-R111), in a real
// browser against the backend's browser fixture: real HTTP, a migrated SQLite database and the coding
// fixture's enrolled Git repository (tests/browser_server.py, tests/coding_browser_fixture.py). A report
// is advisory: one call, no tools, no command or test, and it changes no run, task or spec.
//
// LABELLED DOUBLES ONLY (each is named in the results this writes):
// - Every report is answered by the backend's labelled offline review double (ReviewDouble, named
//   offline-review-double, installed by tests/browser_server.py). Its answers are fixed test answers
//   built from the request's DATA block, and every report it answers says that no model was called.
// - The three fixture runs are planned by the labelled coding model double
//   (offline-browser-model-double); runs A and B are executed by the labelled runner double
//   (completion origin offline_test_double). No container runs.
// - The plans are approved by the owner fixture account's automated API calls, run A is accepted and
//   run B sent back by the reviewer fixture account's automated API calls, and the finding decisions
//   and the prefill are the owner fixture account's automated browser actions: none of it is
//   independent review.
// - The accounts, the repository and the runs are synthetic fixtures. Every text sent here (the goals,
//   the review comments, the note and the focus) avoids the claims linter's execution-claim verbs
//   (backend app/coding/claims.py; A-26 CR-16) and the doubles' trigger words.
// - The API restarts twice (restartApi, as tests/terminal_workflow.mjs does): first with
//   REVIEW_MODEL_CALL_BUDGET=20, because browser_smoke.mjs pins the thirteen REVIEW_* switches at their
//   defaults (the budget is 0 there, so reviews are off), and at the end with the base environment.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

/** What this workflow exercised, for the results file (browser_smoke.mjs). */
export const REVIEW_DOUBLES =
  'Stage 2 part 3 reviews: every report is answered by the labelled offline review double (offline-review-double, installed by the backend\'s tests/browser_server.py; each report says no model was called), with the API restarted with REVIEW_MODEL_CALL_BUDGET=20 and then back to the base environment\'s 0 (reviews off); the three fixture runs are planned by the labelled coding model double (offline-browser-model-double), two of them executed by the labelled runner double (completion origin offline_test_double); their plans are approved by the owner fixture account\'s automated API calls, run A is accepted and run B sent back by the reviewer fixture account\'s automated API calls, and the finding decisions and the prefill are the owner fixture account\'s automated browser actions (none of it is independent review); no model or provider was called and no container ran';

const PASSWORD = 'coding-fixture-password';
const MODEL_DOUBLE = 'offline-browser-model-double';
const RUNNER_ORIGIN = 'offline_test_double';
const REVIEW_DOUBLE = 'offline-review-double';
// The coding model double proposes changes to exactly these files, and the enrolled fixture
// repository permits exactly these.
const PLANNED = ['calculator.py', 'calculator.js', 'calculator.ts'];
const ACCEPTANCE = 'The unchanged tests verify arithmetic addition.';
const NON_GOALS = 'Do not edit, skip or delete the tests.';
// Clear of the coding double's trigger words ("slow", "provider outage", "intentional failure", the
// honesty fixture phrases) and of the review double's ("provider outage", "no findings fixture").
const RUNS = {
  A: { ref: 'browser:review-a', goal: 'Review browser check, run A: correct add() in the three approved calculator files.' },
  B: { ref: 'browser:review-b', goal: 'Review browser check, run B: correct add() in the three approved calculator files.' },
  C: { ref: 'browser:review-c', goal: 'Review browser check, run C: correct add() in the three approved calculator files.' },
};
// The fixture texts EV-08 and the report lint read (A-26 CR-16, B-9): no execution-claim verb in any of
// them (ran, run, executed, tested, verified, validated, deployed, approved, accepted, reviewed, fixed,
// completed, done, passed, succeeded, merged, confirmed), checked with the backend's claims linter.
const ACCEPT_COMMENT = 'Automated acceptance by the reviewer fixture account for the review check. Not independent human review.';
const REVISION_COMMENT = 'Automated request by the reviewer fixture account for the review check: please add a case for negative numbers.';
const DISMISS_NOTE = 'Not needed for this fixture.';
const FOCUS = 'parsing edge cases';
const KINDS = ['review', 'security', 'audit'];

// Exact texts, copied here (no import from src/): the backend's app/agent/reviews/texts.py, mirrored in
// src/components/reports/reportText.ts (A-4, A-17), and the view's own labels (ReportView.tsx, ChecksPanel.tsx).
const BANNER = 'Advisory AI check. It does not replace the human reviewer or PARIKSHAK validation.';
// The first six limits of a report the offline review double answered, in the server's order (D-R62, B-3).
const ONE_DOUBLE_CALL =
  'This report made one call to the offline review double; no model was called. It ran no tools, commands or tests, and it changed nothing.';
const DOUBLE_LIMITS = [
  ONE_DOUBLE_CALL,
  'No findings does not mean the change is correct or secure.',
  "Builder's code computed the evidence checks EV-01 to EV-09; no model explained them.",
  "The offline review double's answers are fixed test answers, not model judgements. A cited file, line or check exists, but that does not prove the finding is right.",
  // {count} is R2's inputs.files_sent: the arithmetic fixture's six pinned read paths, all of which fit.
  'Only the files Builder pinned for this run were reviewed (6 files); the rest of the repository was not seen.',
  'Tests and attacks in a disposable copy come with the agent runtime; this report did not test or attack anything.',
];
// The seventh: the twelve REV items the double marks checked (A-26 CR-11).
const REVIEW_COVERAGE =
  'Rubric coverage (agent-judged): 12 checked, 0 not applicable and 0 not checked of 12 model-answered items; Builder computed the nine evidence checks.';
const SAME_MODEL_PROFILE = "The same model profile wrote this run's plan.";
const OFFLINE_REVIEW_DOUBLE = 'Offline test double: no model was called.';
const DOUBLE_EVIDENCE = "The run's results come from the offline test double, not real execution.";
// Texts a double's report never shows (A-26 CR-2, D-R62, INV-8).
const NEVER_ON_DOUBLE = [
  'This report made one model call. It ran no tools, commands or tests, and it changed nothing.',
  "Builder's code computed the evidence checks EV-01 to EV-09; the model only explained them.",
  "The model's judgements are agent-judged and advisory. A cited file, line or check exists, but that does not prove the finding is right.",
];
const VERDICT_CHANGES = 'Changes recommended: there are critical, high or medium findings to look at.';
const STALE_TEXT = 'The run changed after this report (its plan, approval or evidence records). Run the check again for a current report.';
const DECISION_NOT_ALLOWED = "Only the run's owner can approve or dismiss findings.";
const REVIEW_MODEL_OFF = "Model reviews are off on this server: the operator's review budget (REVIEW_MODEL_CALL_BUDGET) is 0.";
// EV-04's fixed title (backend app/agent/rubrics/evidence.json): a reviewed rubric text, never a colour (D-R110).
const EV04_TITLE = 'A passing test backs the success state';
const CHECKS_TAB = 'coding-tab-checks';
const PANEL_HEADING = 'Advisory AI checks';
const EMPTY_TEXT = 'No checks on this run yet.';
const FOCUS_LABEL = 'Focus (optional)';
const NOTE_LABEL = 'Note (optional)';
const APPROVE = 'Approve for fixing';
const DISMISS = 'Dismiss';
const PREFILL = 'Use approved findings in a revision';
const PREFILL_NOTICE = 'The approved findings were added to the Revised assignment box. Nothing is sent until you create the revised attempt.';
const APPROVED_LABEL = 'Approved for fixing';
const DISMISSED_LABEL = 'Dismissed';
const STALE_LABEL = 'Stale';
const AUTHOR_MODEL = 'agent-judged (advisory)';
const BASIS_CODE_READING = 'From reading the code';
const EXCERPT_LABEL = 'Excerpt cut by Builder from the run’s records';
const MERMAID_LABEL = 'Mermaid source (shown as text; not rendered)';
const LIMITS_HEADING = 'Not checked and limits';
const EV_TABLE = 'Evidence checks (computed by Builder)';
const EV_PASSED = 'Passed (computed by Builder)';
const THREAT_SECTION = 'Threat model (agent-judged)';
const THREAT_QUESTIONS = ['What are we working on?', 'What can go wrong?', 'What are we going to do about it?', 'Did we do a good enough job?'];
const THREAT_TABLES = ['Elements', 'Data flows', 'Trust boundaries', 'Threats (STRIDE)'];
const LEDGER_SECTION = 'Claims ledger (computed by Builder)';
const LEDGER_EMPTY = 'Builder listed no execution claims for this run.';
// Builder's nine evidence checks, in order (backend app/agent/reviews/catalog.py EV_IDS).
const EV_IDS = ['EV-01', 'EV-02', 'EV-03', 'EV-04', 'EV-05', 'EV-06', 'EV-07', 'EV-08', 'EV-09'];
// The review double's fixed answers (backend tests/review_doubles.py): two findings on the first
// rubric item; the Medium one cites the first changed file by sorted path, calculator.js, one line long.
const FIRST_TITLE = 'Offline review double: a sample finding on the first changed file';
const FIRST_ADVICE = 'Offline review double: read the cited lines; this sample finding is a canned test answer.';
const SECOND_TITLE = 'Offline review double: a sample suspected finding';
const SCRIPT_TAIL = '<script>window.reviewTextExecuted=true</script>';
const CITED = 'calculator.js:1-1';
const WHERE = 'calculator.js lines 1-1';
// calculator.js as the coding model double's plan changes it (backend tests/coding_fixtures.py).
const EXCERPT = 'module.exports.add = (a, b) => a + b;';
const AMBER_BOX = 'border-amber-800 bg-amber-950/30 text-amber-200';
// R5's policy (GET /agent/review-policy) on the base environment: the runner's thirteen pins (A-3's
// defaults, upstream-backend/.env.example; A-26 CR-5, CR-17).
const POLICY = {
  REVIEW_COMMANDS_ENABLED: true,
  REVIEW_MODEL_CALL_BUDGET: 0,
  REVIEW_REPORTS_PER_DAY: 10,
  REVIEW_REPORTS_PER_RUN_KIND: 3,
  REVIEW_MODEL_PROFILE_ID: '',
  REVIEW_BEFORE_APPROVAL: true,
  REVIEW_SEND_TASK_PLAN: 'readers_on_task',
  REVIEW_REVIEWER_ACCESS: 'run_and_read',
  REVIEW_MAX_FINDINGS: 20,
  REVIEW_INPUT_MAX_BYTES: 160000,
  REVIEW_DECISION_CHANGES: 'final',
  REVIEW_FINDINGS_TO_REVISION: 'prefill_goal',
  REVIEW_TASK_CONTEXT_RUN: 'current_plan',
};

// The never-green rule (INV-8, D-R15) on the panel's colour tokens: every class and style attribute of the panel and of
// each element in it. Not its text: EV-04's fixed title "A passing test backs the success state" is in every report's
// evidence table, and WA-08's "Roles, success criteria and handoffs written down" is in an /audit coverage table.
const GREEN = /success|emerald|green|#14532d|#bbf7d0/i;
const PANEL = '[data-testid="checks-panel"]';
const VIEW = `${PANEL} [data-testid="report-view"]`;
// The command palette (src/components/commands/CommandPalette.tsx: PALETTE_ID, the detail's Run button)
// and the TopNav button that opens it (COMMANDS_BUTTON_ID), as tests/commands_workflow.mjs drives them.
const PALETTE = '#command-palette';
const PALETTE_RUN = 'Run /review';
const COMMANDS_BUTTON = 'topnav-commands';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** A finding's facts line (ReportView.tsx): the author label, a space, U+00B7, a space and the severity label. */
const factsLine = (severity) => `${AUTHOR_MODEL} · ${severity}`;

export async function runReviewWorkflow({ page, until, uiBase, apiBase, evidenceDir, results, restartApi }) {
  const accounts = {};
  // The task reference of each run, which the run page shows as its heading.
  const refs = {};
  const dialogs = [];
  const onDialog = (dialog) => {
    dialogs.push(`${dialog.type()}: ${dialog.message()}`);
    void dialog.accept();
  };
  page.on('dialog', onDialog);
  // B-6 item 6: every POST the page sends to run B's revise route (the only revise route, backend
  // app/api/routes/coding.py); set while the prefill is checked.
  let reviseUrl = null;
  const revisePosts = [];
  const onRequest = (request) => {
    if (reviseUrl && request.method() === 'POST' && request.url() === reviseUrl) revisePosts.push(request.url());
  };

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
  /** An API call that must succeed; `key` is sent as the Idempotency-Key (the coding create, plan and execute need one). */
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
  const runShown = (runId) =>
    until(
      () => page.evaluate((ref) => document.querySelector('[aria-label="Selected coding run"] h2')?.textContent === ref, refs[runId]),
      `the page shows the run ${refs[runId]}`,
      30000,
    );
  const open = async (role, runId, extra = '') => {
    const { token } = await account(role);
    await page.evaluate((value) => sessionStorage.setItem('bhiv_auth_token', value), token);
    await page.goto(`${uiBase}/?review-view=${++views}#/coding?run=${encodeURIComponent(runId)}${extra}`);
    await runShown(runId);
  };
  const textIn = (selector) => page.evaluate((s) => document.querySelector(s)?.textContent ?? '', selector);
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
  const fill = async (scope, name, value) => {
    await page.evaluate(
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
    await until(
      () =>
        page.evaluate(
          (selector, label, next) =>
            [...document.querySelectorAll(`${selector} label`)]
              .find((item) => item.firstChild?.textContent?.trim() === label)
              ?.querySelector('input,textarea,select')?.value === next,
          scope,
          name,
          value,
        ),
      `the field ${name} holds the typed text`,
      10000,
    );
  };
  const checksSelected = () => page.evaluate((id) => document.getElementById(id)?.getAttribute('aria-selected') === 'true', CHECKS_TAB);
  /** Whether the command palette's dialog is in the page. */
  const paletteOpen = () => page.evaluate((palette) => !!document.querySelector(`${palette}[role="dialog"]`), PALETTE);
  /** Opens the Checks tab by its tab button and waits for the panel (the mount read starts there). */
  const openChecks = async () => {
    await page.waitForSelector(`#${CHECKS_TAB}`, { timeout: 30000 });
    await page.evaluate((id) => document.getElementById(id).click(), CHECKS_TAB);
    await page.waitForSelector(PANEL, { timeout: 30000 });
    await until(checksSelected, 'the Checks tab is selected', 30000);
  };
  const commandSelector = (name) => `${PANEL} button[data-command="${name}"]`;
  const commandState = (name) =>
    page.evaluate((selector) => {
      const button = document.querySelector(selector);
      return button ? (button.disabled ? 'disabled' : 'enabled') : 'missing';
    }, commandSelector(name));
  /** Clicks a Checks button once it is enabled (while the command list loads, each is disabled with the loading reason). */
  const runCheck = async (name) => {
    await until(async () => (await commandState(name)) === 'enabled', `the ${name} button in the Checks panel is enabled`, 30000);
    await page.evaluate((selector) => document.querySelector(selector).click(), commandSelector(name));
  };
  /** The page's route (HashRouter): its path and its run, tab and report parameters. */
  const route = async () => {
    const hash = await page.evaluate(() => location.hash);
    const at = hash.indexOf('?');
    const params = new URLSearchParams(at < 0 ? '' : hash.slice(at + 1));
    return { path: at < 0 ? hash : hash.slice(0, at), run: params.get('run'), tab: params.get('tab'), report: params.get('report') };
  };
  /**
   * The report a check's route opened (/coding?run=<id>&tab=checks&report=<id>, backend
   * app/agent/reviews/service.py open_route), once its id differs from `previous`.
   */
  const routedReport = async (runId, previous = null) => {
    let last = null;
    try {
      await until(
        async () => {
          last = await route();
          return last.path === '#/coding' && last.run === runId && last.tab === 'checks' && !!last.report && last.report !== previous;
        },
        'the check opens /coding?run=<id>&tab=checks&report=<id>',
        60000,
      );
    } catch (error) {
      throw new Error(`${error.message}; last route ${JSON.stringify(last)}; panel text: ${(await textIn(PANEL)).slice(0, 600)}`);
    }
    return last.report;
  };
  /** The shown report's limits, as the view lists them under "Not checked and limits" (in the server's order). */
  const limits = () =>
    page.evaluate(
      (view, heading) => {
        const section = [...document.querySelectorAll(`${view} section`)].find((item) => item.querySelector(':scope > h4')?.textContent === heading);
        return section ? [...section.querySelectorAll(':scope > ul > li')].map((li) => li.textContent) : [];
      },
      VIEW,
      LIMITS_HEADING,
    );
  /** One fact of the view's header (its dt and the dd after it). */
  const fact = (label) =>
    page.evaluate(
      (view, name) => [...document.querySelectorAll(`${view} dt`)].find((item) => item.textContent === name)?.nextElementSibling?.textContent ?? null,
      VIEW,
      label,
    );
  /** Waits for a report's view: its agent identity, and first in its limits the double's one-call text (A-26 CR-2). */
  const reportShown = async (persona, reportId) => {
    const identity = `agent:${persona}@report:${reportId}`;
    let seen = null;
    try {
      await until(
        async () => {
          seen = { identity: await fact('Agent identity'), first: (await limits())[0] ?? null };
          return seen.identity === identity && seen.first === ONE_DOUBLE_CALL;
        },
        `the view of ${identity} with the double's one-call text first`,
        30000,
      );
    } catch (error) {
      throw new Error(`${error.message}; last seen ${JSON.stringify(seen)}`);
    }
  };
  const colourTokens = () =>
    page.evaluate((selector) => {
      const root = document.querySelector(selector);
      if (!root) return null;
      return [root, ...root.querySelectorAll('*')].map((el) => `${el.getAttribute('class') ?? ''} ${el.getAttribute('style') ?? ''}`).join('\n');
    }, PANEL);
  /** B-2 and D-R110: no colour token of the panel is a success colour, while its text holds EV-04's title on purpose. */
  const neverGreen = async (where) => {
    const tokens = await colourTokens();
    assert.ok(tokens !== null && !GREEN.test(tokens), `no class or style in the Checks panel is a success colour (${where})`);
    assert.ok((await textIn(PANEL)).includes(EV04_TITLE), `the panel's text holds EV-04's fixed title (${where})`);
  };
  /** Every finding of the view, read whole (React re-renders the view after each decision, so no handle is kept). */
  const findings = () =>
    page.evaluate(
      (view) =>
        [...document.querySelectorAll(`${view} li[data-testid="report-finding"]`)].map((li) => {
          const paragraphs = [...li.children].filter((el) => el.tagName === 'P');
          const head = paragraphs[0];
          return {
            paragraphs: paragraphs.map((p) => p.textContent),
            title: head && head.childNodes[0]?.nodeType === 3 ? head.childNodes[0].textContent : null,
            rubricRef: head?.querySelector('span')?.textContent ?? null,
            cited: [...li.querySelectorAll(':scope > div > ul > li')].map((item) => ({
              ref: item.querySelector(':scope > p')?.textContent ?? null,
              label: item.querySelector(':scope > div > p')?.textContent ?? null,
              excerpt: item.querySelector(':scope > div > pre')?.textContent ?? null,
            })),
            buttons: [...li.querySelectorAll('button')].map((b) => b.textContent.trim()),
          };
        }),
      VIEW,
    );
  /** The findings whose facts line names the model's author label and this severity (B-4): never by position or by F-001. */
  const findingsBy = async (severity) => (await findings()).filter((item) => item.paragraphs.includes(factsLine(severity)));
  const findingBy = async (severity) => {
    const found = await findingsBy(severity);
    assert.equal(found.length, 1, `exactly one finding reads "${factsLine(severity)}"`);
    return found[0];
  };
  /** The state of `label` in the one finding with this severity's facts line, found again at each read. */
  const findingButton = (severity, label) =>
    page.evaluate(
      (view, line, text) => {
        const items = [...document.querySelectorAll(`${view} li[data-testid="report-finding"]`)].filter((li) =>
          [...li.children].some((el) => el.tagName === 'P' && el.textContent === line),
        );
        if (items.length !== 1) return `${items.length} findings`;
        const button = [...items[0].querySelectorAll('button')].find((b) => b.textContent.trim() === text);
        return button ? (button.disabled ? 'disabled' : 'enabled') : 'missing';
      },
      VIEW,
      factsLine(severity),
      label,
    );
  const pressInFinding = async (severity, label) => {
    await until(async () => (await findingButton(severity, label)) === 'enabled', `${label} is ready in the finding "${factsLine(severity)}"`, 30000);
    await page.evaluate(
      (view, line, text) => {
        const item = [...document.querySelectorAll(`${view} li[data-testid="report-finding"]`)].find((li) =>
          [...li.children].some((el) => el.tagName === 'P' && el.textContent === line),
        );
        [...item.querySelectorAll('button')].find((b) => b.textContent.trim() === text).click();
      },
      VIEW,
      factsLine(severity),
      label,
    );
  };
  /** Types a note into the finding's "Note (optional)" field: the native value setter, then an input event. */
  const fillNote = async (severity, value) => {
    await page.evaluate(
      (view, line, label, next) => {
        const item = [...document.querySelectorAll(`${view} li[data-testid="report-finding"]`)].find((li) =>
          [...li.children].some((el) => el.tagName === 'P' && el.textContent === line),
        );
        const el = [...(item?.querySelectorAll('label') ?? [])].find((node) => node.firstChild?.textContent?.trim() === label)?.querySelector('textarea');
        if (!el) throw new Error(`Missing field: ${label} in ${line}`);
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, next);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      },
      VIEW,
      factsLine(severity),
      NOTE_LABEL,
      value,
    );
    await until(
      () =>
        page.evaluate(
          (view, line, label, next) => {
            const item = [...document.querySelectorAll(`${view} li[data-testid="report-finding"]`)].find((li) =>
              [...li.children].some((el) => el.tagName === 'P' && el.textContent === line),
            );
            return [...(item?.querySelectorAll('label') ?? [])].find((node) => node.firstChild?.textContent?.trim() === label)?.querySelector('textarea')?.value === next;
          },
          VIEW,
          factsLine(severity),
          NOTE_LABEL,
          value,
        ),
      `the note is in the finding "${factsLine(severity)}"`,
      10000,
    );
  };
  /** The finding's decision line (Approved for fixing or Dismissed, then the time and the note), or null. */
  const decisionLine = async (severity) => {
    const found = await findingsBy(severity);
    if (found.length !== 1) return null;
    return found[0].paragraphs.find((text) => text.startsWith(APPROVED_LABEL) || text.startsWith(DISMISSED_LABEL)) ?? null;
  };
  const waitDecision = async (severity, test, label) => {
    let last = null;
    try {
      await until(
        async () => {
          last = await decisionLine(severity);
          return last !== null && test(last);
        },
        label,
        30000,
      );
    } catch (error) {
      throw new Error(`${error.message}; last decision line ${JSON.stringify(last)}`);
    }
    return last;
  };
  /** The run's report list entries, newest first: each list button's spans (the kind first). */
  const listEntries = () =>
    page.evaluate(
      (panel) =>
        [...document.querySelectorAll(`${panel} > ul > li > button`)].map((button) => {
          const spans = [...button.querySelectorAll(':scope > span')].map((span) => span.textContent);
          return { kind: spans[0] ?? null, spans, current: button.getAttribute('aria-current') === 'true' };
        }),
      PANEL,
    );
  /** A table of the view by its aria-label: each body row's cell texts, or null without the table. */
  const tableRows = (label) =>
    page.evaluate(
      (view, name) => {
        const table = [...document.querySelectorAll(`${view} table`)].find((item) => item.getAttribute('aria-label') === name);
        return table ? [...table.querySelectorAll('tbody > tr')].map((row) => [...row.children].map((cell) => cell.textContent)) : null;
      },
      VIEW,
      label,
    );
  /** The paragraphs directly under one of the view's sections (by its h4), or null without the section. */
  const sectionParagraphs = (heading) =>
    page.evaluate(
      (view, name) => {
        const section = [...document.querySelectorAll(`${view} section`)].find((item) => item.querySelector(':scope > h4')?.textContent === name);
        return section ? [...section.querySelectorAll(':scope > p')].map((p) => p.textContent) : null;
      },
      VIEW,
      heading,
    );
  /**
   * Scrolls the view's section with this heading to just below the Coding page's sticky tab bar, so a screenshot shows
   * it (D-R113 SF-4): at this width the run panel is the page's scroll container and the tab bar sticks to its top, so
   * a section scrolled to the very top would sit under the bar. Measured again until it holds: the bar sticks to the
   * panel's top only once the panel has scrolled, so its bottom before a scroll can differ from its bottom after it.
   * The run line the stuck bar then gains pushes the content down with the bar (overflow-anchor is off there).
   */
  const revealSection = async (heading) => {
    let last = null;
    try {
      await until(
        async () => {
          last = await page.evaluate(
            (view, name) => {
              const section = [...document.querySelectorAll(`${view} section`)].find((item) => item.querySelector(':scope > h4')?.textContent === name);
              const panel = section?.closest('[aria-label="Selected coding run"]');
              const bar = panel?.querySelector('[data-testid="coding-tab-bar"]');
              if (!section || !panel || !bar) return null;
              panel.scrollTop += section.getBoundingClientRect().top - bar.getBoundingClientRect().bottom - 8;
              const top = section.getBoundingClientRect().top;
              return {
                belowBar: Math.round(top - bar.getBoundingClientRect().bottom),
                inView: Math.round(Math.min(panel.getBoundingClientRect().bottom, window.innerHeight) - top),
              };
            },
            VIEW,
            heading,
          );
          return last !== null && last.belowBar >= 0 && last.inView >= 120;
        },
        `the section "${heading}" shows right below the tab bar`,
        10000,
      );
    } catch (error) {
      throw new Error(`${error.message}; last seen ${JSON.stringify(last)}`);
    }
  };
  /** R2's one model finding of this severity (author "model", B-4); its id has the form F-00n. */
  const modelFinding = (report, severity) => {
    const found = (report.findings ?? []).filter((item) => item?.author === 'model' && item?.severity === severity);
    assert.equal(found.length, 1, `the report holds exactly one model finding of severity ${severity}`);
    assert.match(found[0].id ?? '', /^F-[0-9]{3}$/);
    return found[0];
  };
  /** R2 says the offline review double answered: the report's model origin, its double and its resolved model. */
  const answeredByDouble = (report, label) => {
    assert.equal(report.status, 'completed', `${label} is completed`);
    assert.equal(report.advisory, true, `${label} is advisory`);
    assert.equal(report.model?.origin, 'offline_test_double', `${label} was answered by the offline review double (model.origin)`);
    assert.equal(report.model?.double, REVIEW_DOUBLE, `${label} names the offline review double (model.double)`);
    assert.equal(report.resolved_model, REVIEW_DOUBLE, `${label} records the offline review double as its model`);
  };
  /**
   * D-R111's expected run behaviour, from R2 (D-R113 SF-5): exactly the double's two findings and no Builder finding
   * (a fixture text the claims linter flags would add one through a failed EV-08), and none of the nine evidence checks
   * failed, so such a finding can no longer pass silently.
   */
  const doubleFindingsOnly = (report, label) => {
    const found = report.findings ?? [];
    assert.equal(found.length, 2, `${label} holds exactly the double's two findings: ${JSON.stringify(found.map((item) => [item?.id, item?.author, item?.severity]))}`);
    assert.deepEqual(found.filter((item) => item?.author === 'builder').map((item) => item?.id), [], `${label} holds no Builder finding`);
    const checks = report.evidence_checks ?? [];
    assert.deepEqual(checks.map((check) => check?.id), EV_IDS, `${label} lists Builder's nine evidence checks`);
    assert.deepEqual(checks.filter((check) => check?.result === 'fail').map((check) => `${check.id} ${check.code}`), [], `${label} has no failed evidence check`);
  };

  /** A run planned by the coding model double through the API (Idempotency-Key on create and plan). */
  const planned = async (letter) => {
    const { ref, goal } = RUNS[letter];
    const reviewer = await account('reviewer');
    let run = await call('owner', '/coding/runs', {
      method: 'POST',
      key: randomUUID(),
      body: {
        mode: 'manual_test',
        task_ref: ref,
        repository_id: 'arithmetic',
        model_profile_id: 'gemini',
        reviewer_id: reviewer.id,
        goal,
        acceptance_criteria: ACCEPTANCE,
        non_goals: NON_GOALS,
        write_paths: PLANNED,
        deadline: new Date(Date.now() + 3600000).toISOString(),
      },
    });
    refs[run.id] = ref;
    run = await call('owner', `/coding/runs/${run.id}/plan`, { method: 'POST', key: randomUUID(), body: { expected_revision: run.revision } });
    assert.equal(run.status, 'awaiting_approval', `the coding model double proposed a plan (${ref})`);
    assert.equal(run.details.resolved_model, MODEL_DOUBLE, `${ref} was planned by the labelled coding model double`);
    assert.match(run.details.plan_sha256 ?? '', /^[a-f0-9]{64}$/);
    return run;
  };
  /** The owner fixture account's automated plan approval, with the plan's honesty flags. */
  const approved = async (run) => {
    const flags = [...new Set((run.details.honesty?.flag ?? []).map((item) => item?.code).filter(Boolean))].sort();
    const next = await call('owner', `/coding/runs/${run.id}/approve-plan`, {
      method: 'POST',
      body: { expected_revision: run.revision, plan_sha256: run.details.plan_sha256, acknowledged_flags: flags },
    });
    assert.equal(next.status, 'approved', `the plan of ${refs[run.id]} is approved`);
    return next;
  };
  /** Executed by the labelled runner double (no container): the run waits for its review at once. */
  const executed = async (run) => {
    const next = await call('owner', `/coding/runs/${run.id}/execute`, { method: 'POST', key: randomUUID(), body: { expected_revision: run.revision } });
    assert.equal(next.status, 'completed_pending_review', `${refs[run.id]} ran on the labelled runner double`);
    assert.equal(next.details.completion?.origin, RUNNER_ORIGIN, `${refs[run.id]}'s completion names the offline test double`);
    return next;
  };
  /** The reviewer fixture account's automated review decision through the API (not independent review). */
  const reviewed = async (run, decision, comment, status) => {
    const current = await call('reviewer', `/coding/runs/${run.id}`);
    const next = await call('reviewer', `/coding/runs/${run.id}/review`, {
      method: 'POST',
      body: { expected_revision: current.revision, decision, comment },
    });
    assert.equal(next.status, status, `${refs[run.id]} is ${status}`);
    return next;
  };

  try {
    // The workflow before this one may leave a phone width.
    await page.setViewport({ width: 1440, height: 1050 });

    // ---- 1: reviews on for this workflow: the operator's review budget raised to 20.
    await restartApi({ REVIEW_MODEL_CALL_BUDGET: '20' });
    const policyOn = await call('owner', '/agent/review-policy');
    assert.deepEqual(policyOn.policy, { ...POLICY, REVIEW_MODEL_CALL_BUDGET: 20 }, "R5 reports the runner's thirteen pins with the raised budget");
    assert.equal(policyOn.model_reviews?.available, true, 'model reviews are available with the raised budget');
    results.push(
      "reviews: the API restarted with REVIEW_MODEL_CALL_BUDGET=20; GET /agent/review-policy reports the thirteen REVIEW_* switches at the runner's pinned defaults (REVIEW_SEND_TASK_PLAN readers_on_task, REVIEW_TASK_CONTEXT_RUN current_plan) with the budget 20 and model reviews available; every report below is answered by the backend's labelled offline review double (offline-review-double)",
    );

    // ---- 2: the three fixture runs, through the API.
    let runA = await executed(await approved(await planned('A')));
    runA = await reviewed(runA, 'accept', ACCEPT_COMMENT, 'accepted_local_review');
    let runB = await executed(await approved(await planned('B')));
    runB = await reviewed(runB, 'request_revision', REVISION_COMMENT, 'revision_requested');
    const runC = await planned('C');
    results.push(
      `reviews: three fixture runs through the API as the owner fixture account (Idempotency-Key on create, plan and execute), each planned by the labelled coding model double (${MODEL_DOUBLE}): run A (${RUNS.A.ref}) and run B (${RUNS.B.ref}) approved by the owner's automated API call and executed by the labelled runner double (completion origin ${RUNNER_ORIGIN}), then A accepted (accepted_local_review) and B sent back (revision_requested) by the reviewer fixture account's automated API calls (not independent review); run C (${RUNS.C.ref}) planned only (awaiting_approval); every comment the fixtures sent avoids the claims linter's execution-claim verbs`,
    );

    // ---- 3: the owner's /review on run A, with a focus.
    const beforeA = await call('owner', `/coding/runs/${runA.id}`);
    await open('owner', runA.id);
    await openChecks();
    const tabIds = await page.evaluate(() => [...document.querySelectorAll('[role="tablist"][aria-label="Run views"] [role="tab"]')].map((tab) => tab.id));
    const checksAt = tabIds.indexOf(CHECKS_TAB);
    assert.ok(
      checksAt > 0 && tabIds[checksAt - 1] === 'coding-tab-files' && tabIds[checksAt + 1] === 'coding-tab-evidence',
      `the Checks tab sits between Files and Evidence (${tabIds.join(', ')})`,
    );
    if (tabIds.includes('coding-tab-terminal')) assert.equal(tabIds.at(-1), 'coding-tab-terminal', 'Terminal stays the last tab');
    assert.equal(await textIn(`${PANEL} h3`), PANEL_HEADING);
    // The mount read: R1 answered with no report yet.
    await waitTextIn(PANEL, EMPTY_TEXT);
    for (const name of KINDS) await until(async () => (await commandState(name)) === 'enabled', `the ${name} button in the Checks panel is enabled`, 30000);
    const labels = await page.evaluate((panel) => [...document.querySelectorAll(`${panel} button[data-command]`)].map((b) => [b.dataset.command, b.textContent.trim()]), PANEL);
    assert.deepEqual(labels, [['review', 'Review'], ['security', 'Security'], ['audit', 'Audit']], "the registry's three Checks buttons, in order");
    await fill(PANEL, FOCUS_LABEL, FOCUS);
    await runCheck('review');
    const reviewA = await routedReport(runA.id);
    await reportShown('reviewer', reviewA);
    // B-8: the deep-link effect keeps the Checks tab selected and shows the routed report.
    assert.equal(await checksSelected(), true, 'the Checks tab stays selected on the routed report');
    const shownLimits = await limits();
    assert.deepEqual(shownLimits.slice(0, 6), DOUBLE_LIMITS, "the double's six always-shown texts, in the server's order (D-R62)");
    assert.equal(shownLimits[6], REVIEW_COVERAGE, 'the coverage counts follow them');
    const conditional = [SAME_MODEL_PROFILE, OFFLINE_REVIEW_DOUBLE, DOUBLE_EVIDENCE].map((text) => shownLimits.indexOf(text));
    assert.ok(
      conditional.every((at, index) => at > 6 && (index === 0 || at > conditional[index - 1])),
      `the conditional texts follow, in order: ${JSON.stringify(shownLimits.slice(7))}`,
    );
    const panelText = await textIn(PANEL);
    for (const text of NEVER_ON_DOUBLE) assert.ok(!panelText.includes(text), `the double's report never shows "${text}"`);
    assert.equal(await textIn(`${VIEW} p[role="note"]`), BANNER, 'the banner is the view\'s note');
    assert.equal(await textIn(`${VIEW} #report-view-title`), 'Review report');
    assert.equal(await textIn(`${VIEW} #report-view-title + span`), VERDICT_CHANGES, 'the verdict chip');
    assert.match(
      (await page.evaluate((view) => document.querySelector(`${view} #report-view-title + span`)?.getAttribute('class') ?? '', VIEW)) ?? '',
      /amber/,
      'the verdict chip is amber',
    );
    assert.equal(await textIn(`${VIEW} header > p`), OFFLINE_REVIEW_DOUBLE, 'the double line under the title');
    const focusShown = await page.evaluate((view) => {
      const line = [...document.querySelectorAll(`${view} > p`)].find((p) => p.firstElementChild?.textContent === 'Focus');
      return line ? line.lastElementChild?.textContent ?? null : null;
    }, VIEW);
    assert.equal(focusShown, FOCUS, 'the view shows the focus');
    assert.equal(await fact('Agent identity'), `agent:reviewer@report:${reviewA}`);
    // The summary's inert tail is shown as text and never runs (as tests/browser_smoke.mjs checks the Workspace).
    assert.ok(panelText.includes(SCRIPT_TAIL), "the summary's <script> tail is shown as text");
    assert.equal(await page.evaluate(() => window.reviewTextExecuted), undefined, "the summary's <script> tail never ran");
    assert.equal(await page.evaluate((panel) => document.querySelectorAll(`${panel} script`).length, PANEL), 0, 'no script element in the panel');
    const tokens = await colourTokens();
    assert.ok(tokens !== null && !GREEN.test(tokens), 'no class or style in the Checks panel is a success colour');
    assert.ok(panelText.includes(EV04_TITLE), "the panel's text holds EV-04's fixed title, whose word \"success\" is a reviewed rubric text (D-R110)");
    // The model's findings by their author label and severity (B-4), and R2's copy.
    const viewA = await call('owner', `/agent/reports/${reviewA}`);
    answeredByDouble(viewA, 'the /review report on A');
    assert.equal(viewA.inputs?.files_sent, 6, 'the report sent the six pinned files');
    assert.equal(viewA.verdict, 'changes_recommended');
    doubleFindingsOnly(viewA, 'the /review report on A');
    const mediumA = modelFinding(viewA, 'medium');
    modelFinding(viewA, 'low');
    const shownMedium = await findingBy('Medium');
    assert.equal(shownMedium.title, FIRST_TITLE);
    assert.ok(shownMedium.paragraphs.includes(`Basis ${BASIS_CODE_READING}`), `the Medium finding's basis: ${JSON.stringify(shownMedium.paragraphs)}`);
    assert.ok(shownMedium.paragraphs.includes(`Where ${WHERE}`), `the Medium finding's place: ${JSON.stringify(shownMedium.paragraphs)}`);
    assert.deepEqual(shownMedium.cited, [{ ref: CITED, label: EXCERPT_LABEL, excerpt: EXCERPT }], "the Medium finding's cited support and Builder's excerpt");
    assert.equal(mediumA.evidence?.[0]?.excerpt, EXCERPT, "R2's excerpt is the cited line");
    assert.equal(shownMedium.cited[0].excerpt, mediumA.evidence[0].excerpt, "the page's excerpt equals R2's");
    const shownLow = await findingBy('Low');
    assert.equal(shownLow.title, SECOND_TITLE);
    for (const item of [shownMedium, shownLow]) {
      assert.ok(item.buttons.includes(APPROVE) && item.buttons.includes(DISMISS), `the owner can decide on "${item.title}"`);
    }
    await page.evaluate((panel) => document.querySelector(panel)?.scrollIntoView({ block: 'start' }), PANEL);
    await page.screenshot({ path: path.join(evidenceDir, 'reviews-checks-tab.png'), fullPage: true });
    results.push(
      `reviews: the owner's Checks tab on run A (between Files and Evidence) mounts with "${EMPTY_TEXT}" and the enabled Review, Security and Audit buttons; with the focus "${FOCUS}", Review opens /coding?run=<A>&tab=checks&report=<id> and the tab shows that report: the banner, the offline review double's six always-shown texts in the server's order starting "${ONE_DOUBLE_CALL}", the coverage counts, "${SAME_MODEL_PROFILE}", "${OFFLINE_REVIEW_DOUBLE}" and "${DOUBLE_EVIDENCE}", and none of one_model_call's, evidence_checks_by_code's or agent_judged's texts; the amber verdict "${VERDICT_CHANGES}", the focus and agent:reviewer@report:<id>; the double's agent-judged Medium finding (found by "${factsLine('Medium')}", not by its id) with "${BASIS_CODE_READING}", ${CITED} and Builder's excerpt equal to R2's; the summary's <script> tail shown as text and never run; no class or style in the panel holds success, emerald, green, #14532d or #bbf7d0, while its text holds EV-04's title (D-R110); R2 names the offline review double (model.origin offline_test_double, resolved model ${REVIEW_DOUBLE}) and holds exactly the double's two findings, no Builder finding and no failed evidence check of the nine (D-R111); screenshot reviews-checks-tab.png`,
    );

    // ---- 4: /security and /audit on run A.
    await runCheck('security');
    const securityA = await routedReport(runA.id, reviewA);
    await reportShown('security', securityA);
    assert.equal(await textIn(`${VIEW} #report-view-title`), 'Security report');
    const threat = await page.evaluate(
      (view, heading, mermaidLabel) => {
        const section = [...document.querySelectorAll(`${view} section`)].find((item) => item.querySelector(':scope > h4')?.textContent === heading);
        if (!section) return null;
        const label = [...section.querySelectorAll('p')].find((p) => p.textContent === mermaidLabel);
        return {
          questions: [...section.querySelectorAll('dt')].map((dt) => dt.textContent),
          tables: [...section.querySelectorAll('table')].map((table) => [table.getAttribute('aria-label'), table.querySelectorAll('tbody > tr').length]),
          mermaidTag: label?.nextElementSibling?.tagName ?? null,
          mermaid: label?.nextElementSibling?.textContent ?? null,
        };
      },
      VIEW,
      THREAT_SECTION,
      MERMAID_LABEL,
    );
    assert.ok(threat, `the /security view has the section "${THREAT_SECTION}"`);
    assert.deepEqual(threat.questions, THREAT_QUESTIONS, 'the four threat-modelling questions');
    assert.deepEqual(threat.tables.map(([label]) => label), THREAT_TABLES, 'the threat model tables');
    for (const [label, rows] of threat.tables) assert.ok(rows >= 1, `the ${label} table has rows`);
    assert.equal(threat.mermaidTag, 'PRE', `"${MERMAID_LABEL}" is followed by a <pre>`);
    assert.ok((threat.mermaid ?? '').startsWith('flowchart LR'), `the Mermaid source is text starting "flowchart LR": ${JSON.stringify((threat.mermaid ?? '').slice(0, 40))}`);
    assert.equal(await fact('Agent identity'), `agent:security@report:${securityA}`);
    await neverGreen('the /security view');
    // D-R113 SF-4: the image shows the threat model this step's results line names, not only the report's header.
    await revealSection(THREAT_SECTION);
    await page.screenshot({ path: path.join(evidenceDir, 'reviews-security.png'), fullPage: true });
    answeredByDouble(await call('owner', `/agent/reports/${securityA}`), 'the /security report on A');
    await runCheck('audit');
    const auditA = await routedReport(runA.id, securityA);
    await reportShown('auditor', auditA);
    assert.equal(await textIn(`${VIEW} #report-view-title`), 'Audit report');
    const evRows = await tableRows(EV_TABLE);
    assert.ok(evRows, `the /audit view has the table "${EV_TABLE}"`);
    assert.equal(evRows.find((cells) => cells[0] === 'EV-05')?.[2], EV_PASSED, 'EV-05 passes on run A, computed by Builder');
    assert.deepEqual(await sectionParagraphs(LEDGER_SECTION), [LEDGER_EMPTY], 'the claims ledger lists no execution claim');
    assert.equal(await fact('Agent identity'), `agent:auditor@report:${auditA}`);
    await neverGreen('the /audit view');
    answeredByDouble(await call('owner', `/agent/reports/${auditA}`), 'the /audit report on A');
    const afterA = await call('owner', `/coding/runs/${runA.id}`);
    assert.equal(afterA.revision, beforeA.revision, "three reports left run A's revision unchanged");
    assert.equal(afterA.status, beforeA.status, "three reports left run A's status unchanged");
    results.push(
      `reviews: Security on run A (agent:security@report:<id>) shows "${THREAT_SECTION}" with the four threat-modelling questions, the Elements, Data flows, Trust boundaries and Threats (STRIDE) tables and "${MERMAID_LABEL}" over a <pre> starting "flowchart LR" (screenshot reviews-security.png, with the run panel scrolled to that section); Audit on run A shows EV-05 "${EV_PASSED}" in "${EV_TABLE}" and "${LEDGER_EMPTY}" (agent:auditor@report:<id>); neither view has a success colour token; R2 names the offline review double for both; run A's revision and status are unchanged through the API after its three reports`,
    );

    // ---- 5: /review on run B, the owner's decisions, and the prefill that submits nothing.
    await open('owner', runB.id);
    await openChecks();
    await runCheck('review');
    const reviewB = await routedReport(runB.id);
    await reportShown('reviewer', reviewB);
    const viewB = await call('owner', `/agent/reports/${reviewB}`);
    answeredByDouble(viewB, 'the /review report on B');
    assert.equal(viewB.verdict, 'changes_recommended', 'the /review report on B recommends changes');
    doubleFindingsOnly(viewB, 'the /review report on B');
    const mediumB = modelFinding(viewB, 'medium');
    const lowB = modelFinding(viewB, 'low');
    await pressInFinding('Medium', APPROVE);
    // Without a reload: the panel reads the report again after the decision (R2).
    await waitDecision('Medium', (line) => line.startsWith(APPROVED_LABEL), `the Medium finding shows "${APPROVED_LABEL}" without a reload`);
    await fillNote('Low', DISMISS_NOTE);
    await pressInFinding('Low', DISMISS);
    await waitDecision(
      'Low',
      (line) => line.startsWith(DISMISSED_LABEL) && line.endsWith(`: ${DISMISS_NOTE}`),
      `the Low finding shows "${DISMISSED_LABEL}" with its note`,
    );
    const decided = await call('owner', `/agent/reports/${reviewB}`);
    const decidedMedium = decided.findings.find((item) => item.id === mediumB.id);
    const decidedLow = decided.findings.find((item) => item.id === lowB.id);
    assert.equal(decidedMedium?.decision?.decision, 'approved_for_fix', 'R2 records the Medium finding approved for a fix');
    assert.equal(decidedLow?.decision?.decision, 'dismissed', 'R2 records the Low finding dismissed');
    assert.equal(decidedLow?.decision?.note, DISMISS_NOTE, "R2 keeps the dismissal's note");
    // A reload: the route still holds tab=checks&report=<id>, so the Checks tab opens at that report by itself.
    await page.reload();
    await runShown(runB.id);
    const reloaded = await route();
    assert.equal(reloaded.tab, 'checks');
    assert.equal(reloaded.report, reviewB);
    await until(checksSelected, 'the Checks tab opens by itself after the reload', 30000);
    await reportShown('reviewer', reviewB);
    await waitDecision('Medium', (line) => line.startsWith(APPROVED_LABEL), `after the reload the Medium finding shows "${APPROVED_LABEL}"`);
    await waitDecision(
      'Low',
      (line) => line.startsWith(DISMISSED_LABEL) && line.endsWith(`: ${DISMISS_NOTE}`),
      `after the reload the Low finding shows "${DISMISSED_LABEL}" with its note`,
    );
    // The prefill: it fills the empty Revised assignment box and sends nothing.
    const beforeB = await call('owner', `/coding/runs/${runB.id}`);
    assert.equal(await page.evaluate(() => document.getElementById('coding-revision-goal')?.value ?? null), '', 'the Revised assignment box starts empty');
    reviseUrl = `${apiBase}/coding/runs/${runB.id}/revise`;
    page.on('request', onRequest);
    await pressIn(PANEL, PREFILL);
    await until(
      () => page.evaluate((text) => [...document.querySelectorAll('p[role="status"]')].some((p) => p.textContent === text), PREFILL_NOTICE),
      `the page says "${PREFILL_NOTICE}"`,
      30000,
    );
    const revision = await call('owner', `/agent/reports/${reviewB}/revision-text`);
    const box = await page.evaluate(() => document.getElementById('coding-revision-goal')?.value ?? null);
    assert.equal(box, revision.goal_text, "the Revised assignment box holds R4's goal_text");
    const header = `In addition to the assignment above, fix these approved review findings (advisory review report ${reviewB.slice(0, 8)}; 1 of ${decided.findings.length} findings):`;
    assert.ok(box.startsWith(`${RUNS.B.goal}\n\n${header}\n- ${mediumB.id} (`), `the box starts with run B's goal, a blank line, the header and the approved finding: ${JSON.stringify(box.slice(0, 400))}`);
    assert.ok(!box.includes(lowB.id), "the dismissed finding's id is not in the box");
    assert.deepEqual(revision.finding_ids, [mediumB.id], 'R4 lists only the approved finding');
    assert.equal(revision.truncated, false);
    assert.equal(
      revision.goal_text,
      `${RUNS.B.goal}\n\n${header}\n- ${mediumB.id} (REV-01, medium): ${FIRST_TITLE}. Where: ${WHERE}. Fix: ${FIRST_ADVICE}`,
      "R4's goal_text: run B's goal, a blank line, the header and the approved finding's line",
    );
    assert.equal(await page.evaluate(() => document.activeElement?.id ?? null), 'coding-revision-goal', 'focus moves to the Revised assignment box');
    await pause(300);
    assert.deepEqual(revisePosts, [], 'no revise request was sent');
    page.off('request', onRequest);
    reviseUrl = null;
    const afterB = await call('owner', `/coding/runs/${runB.id}`);
    assert.equal(afterB.status, 'revision_requested', "run B's status is unchanged");
    assert.equal(afterB.revision, beforeB.revision, "run B's revision is unchanged");
    results.push(
      `reviews: Review on run B (answered by the labelled offline review double, ${REVIEW_DOUBLE}; in R2 the verdict changes_recommended with exactly the double's two findings, no Builder finding and no failed evidence check, D-R111); the owner fixture account approves the double's agent-judged Medium finding and dismisses the double's agent-judged Low finding with the note "${DISMISS_NOTE}" (each found by its author label and severity; automated, not independent review): "${APPROVED_LABEL}" shows without a reload, "${DISMISSED_LABEL}" with the note, R2 records approved_for_fix and dismissed, and after a reload the route's tab=checks&report=<id> reopens the Checks tab at the report with both decisions; "${PREFILL}" fills the empty Revised assignment box with R4's goal_text (run B's goal, a blank line, the header "...; 1 of ${decided.findings.length} findings):" and the approved finding's line, without the dismissed finding's id), says "${PREFILL_NOTICE}" and moves focus to the box; no revise request was sent, and run B's status (revision_requested) and revision are unchanged through the API`,
    );

    // ---- 6: /review on run C before its approval; the approval makes the report stale.
    await open('owner', runC.id);
    await openChecks();
    await runCheck('review');
    const reviewC = await routedReport(runC.id);
    await reportShown('reviewer', reviewC);
    const freshC = await call('owner', `/agent/reports/${reviewC}`);
    answeredByDouble(freshC, 'the /review report on C');
    assert.equal(freshC.stale, false, 'the report on C is current before the approval');
    const currentC = await call('owner', `/coding/runs/${runC.id}`);
    assert.equal(currentC.status, 'awaiting_approval', 'run C was reviewed before its approval');
    await approved(currentC);
    await page.reload();
    await runShown(runC.id);
    await until(checksSelected, 'the Checks tab opens by itself after the reload', 30000);
    await reportShown('reviewer', reviewC);
    await waitTextIn(VIEW, STALE_TEXT, 'the stale text');
    const staleClass = await page.evaluate(
      (view, text) => [...document.querySelectorAll(`${view} > p`)].find((p) => p.textContent === text)?.getAttribute('class') ?? null,
      VIEW,
      STALE_TEXT,
    );
    assert.ok(staleClass, 'the stale text is the view\'s notice');
    for (const name of AMBER_BOX.split(' ')) assert.ok(staleClass.split(/\s+/).includes(name), `the stale notice is amber (${name})`);
    // D-R116 item 13 (review F3-2): the routed report's view can answer before R1, and the list renders only once R1 has.
    await until(async () => (await listEntries()).length === 1, "run C's list shows its report", 30000);
    const entriesC = await listEntries();
    assert.equal(entriesC.length, 1, 'run C has one report');
    assert.equal(entriesC[0].kind, 'Review');
    assert.ok(entriesC[0].spans.includes(STALE_LABEL), `the list labels the report "${STALE_LABEL}"`);
    await neverGreen('the stale view');
    const staleC = await call('owner', `/agent/reports/${reviewC}`);
    assert.equal(staleC.stale, true, 'R2 says the report on C is stale');
    assert.equal(staleC.stale_text, STALE_TEXT);
    results.push(
      `reviews: Review on run C before its approval (answered by the labelled offline review double, ${REVIEW_DOUBLE}; current in R2); after the owner's automated API approval of C's plan and a reload, the list labels the report "${STALE_LABEL}" and the view shows "${STALE_TEXT}" in the amber notice (${AMBER_BOX}); no success colour token in the panel`,
    );

    // ---- 7: the reviewer on run A: the reports listed, no decision controls, and the deep link.
    await open('reviewer', runA.id);
    await openChecks();
    await until(async () => (await listEntries()).length === 3, "the reviewer's list holds run A's three reports", 30000);
    assert.deepEqual((await listEntries()).map((entry) => entry.kind), ['Audit', 'Security', 'Review'], 'newest first');
    await reportShown('auditor', auditA);
    await waitTextIn(VIEW, DECISION_NOT_ALLOWED, 'the decision reason');
    const reviewerButtons = await page.evaluate((panel) => [...document.querySelectorAll(`${panel} button`)].map((b) => b.textContent.trim()), PANEL);
    for (const label of [APPROVE, DISMISS, PREFILL]) assert.ok(!reviewerButtons.includes(label), `the reviewer has no "${label}" button`);
    await open('reviewer', runA.id, `&tab=checks&report=${encodeURIComponent(reviewA)}`);
    await until(checksSelected, 'the deep link opens the Checks tab without a click', 30000);
    await reportShown('reviewer', reviewA);
    assert.equal(await textIn(`${VIEW} #report-view-title`), 'Review report', 'the deep link shows the linked report, not the newest');
    results.push(
      `reviews: as run A's reviewer (REVIEW_REVIEWER_ACCESS run_and_read) the Checks tab lists Audit, Security and Review, newest first (all three answered by the labelled offline review double, ${REVIEW_DOUBLE}), shows the /audit report with "${DECISION_NOT_ALLOWED}" and no "${APPROVE}", "${DISMISS}" or "${PREFILL}" button; the deep link /coding?run=<A>&tab=checks&report=<the /review report> opens the Checks tab at that report without a click`,
    );

    // ---- 7b (D-R116 item 1, review F1-1): a check run from the command palette closes the palette once
    // its route opens, so the Checks tab behind it is usable and a second press cannot start a second check.
    await open('reviewer', runA.id);
    const earlier = [reviewA, securityA, auditA];
    await page.waitForSelector(`#${COMMANDS_BUTTON}`, { timeout: 30000 });
    await page.evaluate((id) => document.getElementById(id).click(), COMMANDS_BUTTON);
    await until(paletteOpen, 'the palette opened by the Commands button', 30000);
    await until(
      () => page.evaluate((palette) => !!document.querySelector(`${palette} [role="option"][data-command="review"]`), PALETTE),
      "the palette lists /review for run A's context",
      30000,
    );
    await page.evaluate((palette) => document.querySelector(`${palette} [role="option"][data-command="review"]`).click(), PALETTE);
    await pressIn(PALETTE, PALETTE_RUN);
    const paletteReview = await routedReport(runA.id);
    assert.ok(!earlier.includes(paletteReview), `the route carries a new report (${paletteReview}), not one of run A's earlier three`);
    await until(async () => !(await paletteOpen()), "the palette's dialog is gone once the route opens", 10000);
    await until(checksSelected, 'the route opens the Checks tab', 30000);
    await reportShown('reviewer', paletteReview);
    await until(async () => (await listEntries()).length === 4, "run A's list holds its four reports", 30000);
    const paletteEntries = await listEntries();
    assert.deepEqual(
      paletteEntries.map((entry) => [entry.kind, entry.current]),
      [['Review', true], ['Audit', false], ['Security', false], ['Review', false]],
      "the Checks tab selects the new report, the newest of run A's four",
    );
    results.push(
      `reviews: the command palette closes when its check opens a route (D-R116 item 1): run A's reviewer opens the palette with the TopNav Commands button on /coding?run=<A> and runs /review (answered by the labelled offline review double, ${REVIEW_DOUBLE}); once /coding?run=<A>&tab=checks&report=<id> opens, the palette's dialog is gone, the route carries the new report and the Checks tab shows it selected, the newest of run A's four reports`,
    );

    // ---- 8: back to the base environment (the budget 0): the commands are off with the server's reason.
    await restartApi({});
    const policyOff = await call('owner', '/agent/review-policy');
    assert.deepEqual(policyOff.policy, POLICY, "R5 reports the runner's thirteen pins again");
    assert.equal(policyOff.model_reviews?.available, false, 'model reviews are off');
    assert.equal(policyOff.model_reviews?.reason?.code, 'review_model_off');
    await open('owner', runA.id);
    await openChecks();
    for (const name of KINDS) {
      // Wait for the text, not only for disabled: while the list loads each button is disabled with the loading reason.
      await until(async () => (await textIn(`#checks-${name}-reason`)) === REVIEW_MODEL_OFF, `the ${name} button's reason is the budget's`, 30000);
      assert.equal(await commandState(name), 'disabled', `the ${name} button is disabled`);
    }
    results.push(
      `reviews: after restarting the API with the base environment (REVIEW_MODEL_CALL_BUDGET 0) the owner's Review, Security and Audit buttons on run A are disabled, each with "${REVIEW_MODEL_OFF}"`,
    );

    // ---- 9: what ran here, by name.
    assert.deepEqual(dialogs, [], 'no browser dialog appeared');
    results.push(
      `reviews: doubles only: every report was answered by the labelled offline review double (${REVIEW_DOUBLE}), the runs were planned by the labelled coding model double (${MODEL_DOUBLE}) and A and B executed by the labelled runner double (origin ${RUNNER_ORIGIN}); no model or provider was called and no container ran; screenshots reviews-checks-tab.png and reviews-security.png; not exercised here: the Checks tab's poll loop (every 5 s while a listed report is running or finishing) and its dropping of late answers, because the double answers within the request so no report was ever listed running or finishing, and "Show older checks", because no run has more than one page of reports`,
    );
  } finally {
    page.off('dialog', onDialog);
    page.off('request', onRequest);
  }
}
