// Stage 2 part 3, plan P10's follow-up (integrator decision D-R113): source pins for the review browser check.
// The runner (tests/browser_smoke.mjs), package.json, the review workflow (tests/review_workflow.mjs) and the three
// docs are read as text with CRLF turned into LF, as src/specPanelStepB.test.tsx's D-B110 block reads the runner. No
// file is imported: tests/browser_smoke.mjs starts the API, a static server and a browser at its top level. No server,
// browser or model runs here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = (file: string) =>
  readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), file), 'utf8').replace(/\r\n/g, '\n');

/** The one line of `text` that starts with `start`. */
const lineOf = (text: string, start: string) => {
  const found = text.split('\n').filter((line) => line.startsWith(start));
  expect(found, `one line starts with ${JSON.stringify(start)}`).toHaveLength(1);
  return found[0];
};
/** From the one line that starts with `start` up to the next line that starts with `until`, or to the end. */
const sectionOf = (text: string, start: string, until: string) => {
  const lines = text.split('\n');
  const from = lines.findIndex((line) => line.startsWith(start));
  expect(from, `a line starts with ${JSON.stringify(start)}`).toBeGreaterThanOrEqual(0);
  expect(lines.filter((line) => line.startsWith(start)), `one line starts with ${JSON.stringify(start)}`).toHaveLength(1);
  const rest = lines.slice(from + 1);
  const to = rest.findIndex((line) => line.startsWith(until));
  return [lines[from], ...(to < 0 ? rest : rest.slice(0, to))].join('\n');
};

// ---------------------------------------------------------------- D-R113 SF-1: the docs say what ran

describe("the docs' What was run lines for the review browser check (D-R113 SF-1)", () => {
  const checksSection = sectionOf(source('../docs/CODING_WORKFLOW.md'), '## Checks tab: advisory reviews (Stage 2 part 3)', '## ');
  const texts: [string, string][] = [
    ['README.md, the Advisory checks paragraph', lineOf(source('../README.md'), '**Advisory checks (Stage 2 part 3).**')],
    ['docs/COMMANDS_AND_TODAY.md, What has been run (Stage 2 part 3)', sectionOf(source('../docs/COMMANDS_AND_TODAY.md'), '## What has been run (Stage 2 part 3', '## ')],
    ['docs/CODING_WORKFLOW.md, the Checks tab\'s What was run bullet', lineOf(checksSection, '- **What was run:**')],
  ];

  it('no longer says that the build, the review check or the browser suites have not run', () => {
    for (const [where, text] of texts)
      expect({ where, stale: /not run yet|has not run|have not run|updates these lines/i.test(text) }).toEqual({ where, stale: false });
  });

  it('names each check that ran, and keeps what was not exercised and what was not run', () => {
    const named = ['`vite build`', '--reviews', 'the full browser suite', 'the full vitest suite', '`tsc -b`'];
    const notExercised = ['Not exercised', 'poll loop', 'late answers', 'Show older checks'];
    const notRun = ['Not run:', 'a live model', 'a real container', 'PostgreSQL', 'hosted CI'];
    for (const [where, text] of texts) {
      const missing = [...named, ...notExercised, ...notRun].filter((phrase) => !text.includes(phrase));
      expect({ where, missing }).toEqual({ where, missing: [] });
    }
  });
});

// ---------------------------------------------------------------- D-R116 items 14, 15 and 17: the frontend docs

describe("the frontend docs follow D-R116 (the frontend review's items 14, 15 and 17)", () => {
  it("SPEC_WORKFLOW.md gives the full suite's closing order with the review workflow between the full-track and the terminal workflows (item 14)", () => {
    const doc = source('../docs/SPEC_WORKFLOW.md');
    expect(doc).toContain(
      'At its end the full suite runs the documents workflow, the spec workflow, this full-track workflow, the review workflow, the terminal workflow and the model providers workflow (last), in that order.',
    );
    expect(doc).not.toContain('this full-track workflow, the terminal workflow');
  });

  it("COMMANDS_AND_TODAY.md names the Checks bullet's tests in its status line and in its test list (item 15)", () => {
    const doc = source('../docs/COMMANDS_AND_TODAY.md');
    const status = lineOf(doc, '**Status of this page.**');
    const unitTests = lineOf(doc, '- `npm test`:');
    const files = [
      'src/reviewCommands.test.ts',
      'src/reports.test.ts',
      'src/reportsGuard.test.ts',
      'src/checksPanel.test.tsx',
      'src/reportView.test.tsx',
      'src/codingChecksTab.test.tsx',
      'src/reviewBrowserRunner.test.ts',
    ];
    for (const file of files) {
      expect({ file, status: status.includes(`\`${file}\``) }).toEqual({ file, status: true });
      expect({ file, tests: unitTests.includes(`\`${file}\``) }).toEqual({ file, tests: true });
    }
    expect(status).toContain('`tests/review_workflow.mjs`');
    expect(lineOf(doc, '- `npm run test:browser:reviews`')).toContain('`tests/review_workflow.mjs`');
  });

  it('the Checks section and the Checks bullet describe the palette, late answers, the running line, the final hint and the double label (item 17)', () => {
    const checks = sectionOf(source('../docs/CODING_WORKFLOW.md'), '## Checks tab: advisory reviews (Stage 2 part 3)', '## ');
    const bullet = lineOf(source('../docs/COMMANDS_AND_TODAY.md'), '- **Checks (Stage 2 part 3).**');
    const phrases = [
      // item 1: the palette closes on the route; a refusal keeps it open
      'route opens',
      'a second press cannot start a second check',
      'keeps the palette open with its message',
      // item 2: a late answer after the page was left
      'opens nothing',
      'the run\'s Checks tab lists it',
      // item 3: the running line
      'is running. Its report appears on the run’s Checks tab.',
      // item 8: the final hint, only on the server's word
      'Decisions are final on this server: once you approve or dismiss a finding, you cannot change it.',
      // item 11: the double's label in the list
      '*(offline test double)*',
    ];
    for (const [where, text] of [['docs/CODING_WORKFLOW.md, Checks tab', checks], ['docs/COMMANDS_AND_TODAY.md, Checks bullet', bullet]] as const) {
      const missing = phrases.filter((phrase) => !text.includes(phrase));
      expect({ where, missing }).toEqual({ where, missing: [] });
    }
    // Item 3 (e): the poll line holds for reports listed as running, and the person's own check shows the running line.
    expect(checks).toContain('While a report is listed as running, the tab re-reads the list every 5 s');
    expect(checks).not.toContain('While a report runs, the tab re-reads the list every 5 s');
  });
});

// ---------------------------------------------------------------- D-R117 FR-F3: the fix round's docs item

describe("the frontend docs follow D-R117 FR-F3 (the Workspace box's late answers and the final hint's rule)", () => {
  it("COMMANDS_AND_TODAY.md says that the Builder Workspace box drops an answer that arrives after you left the Workspace", () => {
    const doc = source('../docs/COMMANDS_AND_TODAY.md');
    const box = lineOf(doc, '- **Builder Workspace box.**');
    expect(box).toContain("A command's answer that arrives after you left the Builder Workspace opens nothing and moves you nowhere");
    expect(box).toContain('a late `/stop` no longer opens Today.');
    // The Results bullet no longer says, without a condition, that /stop opens Today.
    const results = lineOf(doc, '- **Results**');
    expect(results).toContain('An answer that arrives after you left the task page or the Builder Workspace you ran the command from opens nothing');
  });

  it('both docs show the final hint unless the policy says owner_may_change: an answer without the setting counts as final, and no answer gives no hint', () => {
    const checks = sectionOf(source('../docs/CODING_WORKFLOW.md'), '## Checks tab: advisory reviews (Stage 2 part 3)', '## ');
    const actions = lineOf(checks, "- **The owner's actions:**");
    expect(actions).toContain(
      "Unless the server's policy (`GET /agent/review-policy`) sets `REVIEW_DECISION_CHANGES` to `owner_may_change`, the findings start with *Decisions are final on this server",
    );
    expect(actions).toContain("A policy answer without that setting counts as final, and without the policy's answer (not read yet, or the read failed) there is no hint.");
    expect(actions).not.toContain("When the server's policy says so");
    const bullet = lineOf(source('../docs/COMMANDS_AND_TODAY.md'), '- **Checks (Stage 2 part 3).**');
    expect(bullet).toContain("you cannot change it.* unless the server's policy sets `REVIEW_DECISION_CHANGES` to `owner_may_change`,");
    expect(bullet).toContain("For that hint, a policy answer without the setting counts as final, and without the policy's answer there is no hint.");
    expect(bullet).not.toContain("where the server's policy says so");
  });
});

// ---------------------------------------------------------------- D-R113 SF-3: the runner's review wiring and pins

/**
 * The thirteen REVIEW_* switches (A-3; A-26 CR-5, CR-17) at their upstream-backend/.env.example defaults, in that file's
 * order, as the runner's base environment pins them: a deleted pin would otherwise pass both the vitest and the browser
 * suites while the backend .env leaves that setting unset (R5 then still reports the default).
 */
const REVIEW_PINS = [
  "    REVIEW_COMMANDS_ENABLED: 'true',",
  "    REVIEW_MODEL_CALL_BUDGET: '0',",
  "    REVIEW_REPORTS_PER_DAY: '10',",
  "    REVIEW_REPORTS_PER_RUN_KIND: '3',",
  "    REVIEW_MODEL_PROFILE_ID: '',",
  "    REVIEW_BEFORE_APPROVAL: 'true',",
  "    REVIEW_SEND_TASK_PLAN: 'readers_on_task',",
  "    REVIEW_REVIEWER_ACCESS: 'run_and_read',",
  "    REVIEW_MAX_FINDINGS: '20',",
  "    REVIEW_INPUT_MAX_BYTES: '160000',",
  "    REVIEW_DECISION_CHANGES: 'final',",
  "    REVIEW_FINDINGS_TO_REVISION: 'prefill_goal',",
  "    REVIEW_TASK_CONTEXT_RUN: 'current_plan',",
];

describe('the browser runner wires the review workflow and pins the review switches (D-R113 SF-3)', () => {
  const runner = source('../tests/browser_smoke.mjs');
  const lines = runner.split('\n');
  /** `line` is a whole line of the runner exactly once. */
  const once = (line: string) => expect({ line, count: lines.filter((item) => item === line).length }).toEqual({ line, count: 1 });
  /** These consecutive whole lines occur exactly once in the runner. */
  const blockOnce = (...block: string[]) =>
    expect({ block, count: `\n${runner}\n`.split(`\n${block.join('\n')}\n`).length - 1 }).toEqual({ block, count: 1 });

  it("pins the thirteen switches, each one whole line once, in .env.example's order, right after the spec model-call budget", () => {
    const apiEnv = runner.slice(runner.indexOf('  const apiEnv = {'), runner.indexOf('  const startApi = '));
    expect(apiEnv.startsWith('  const apiEnv = {')).toBe(true);
    for (const pin of REVIEW_PINS) once(pin);
    // No other REVIEW_ setting in the base environment.
    expect(apiEnv.match(/^ {4}REVIEW_[A-Z_]+:/gm)).toHaveLength(13);
    const env = apiEnv.split('\n');
    const first = env.indexOf(REVIEW_PINS[0]);
    expect(env.slice(first, first + REVIEW_PINS.length)).toEqual(REVIEW_PINS);
    // Right after SPEC_MODEL_CALL_BUDGET's pin, with only comment lines between them.
    const budget = env.indexOf("    SPEC_MODEL_CALL_BUDGET: '0',");
    expect(budget).toBeGreaterThan(0);
    expect(first).toBeGreaterThan(budget);
    expect(env.slice(budget + 1, first).filter((line) => !/^ {4}\/\/ /.test(line))).toEqual([]);
    // A restart's extra environment is spread after the base one, so it still wins (the workflow raises the budget).
    expect(runner).toContain("env: { ...apiEnv, ...extraEnv, BHIV_BROWSER_LEGACY_SCHEMA: legacySchema ? '1' : '0' },");
  });

  it('runs --reviews on its own: the import, the flag with its refusal, and its branch right before the full suite', () => {
    once("import { runReviewWorkflow, REVIEW_DOUBLES } from './review_workflow.mjs';");
    const flag = "const reviewsOnly = process.argv.includes('--reviews');";
    const refusal =
      "if (reviewsOnly && (daily || schemaRecovery || documentsOnly || specsOnly || terminalOnly || modelsOnly || specFullOnly)) throw new Error('Run --reviews on its own.');";
    once(flag);
    once(refusal);
    expect(lines[lines.indexOf(flag) + 1]).toBe(refusal);
    blockOnce(
      '  } else if (reviewsOnly) {',
      '    await runReviewWorkflow({ page, click, waitText, textVisible, until, uiBase, apiBase, evidenceDir, results, restartApi });',
      '  } else {',
    );
  });

  it('runs the review workflow in the full suite after the full-track spec workflow and before the terminal and model providers workflows', () => {
    // The last call of each is the full suite's (the single-workflow branches come first).
    const order = ['runSpecFullTrackWorkflow', 'runReviewWorkflow', 'runTerminalWorkflow', 'runModelProvidersWorkflow'].map((name) =>
      runner.lastIndexOf(`await ${name}(`),
    );
    expect(order.filter((at) => at < 0)).toEqual([]);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(runner.split('await runReviewWorkflow(').length - 1).toBe(2);
    expect(runner.lastIndexOf('await runReviewWorkflow(')).toBeGreaterThan(runner.indexOf('  } else if (reviewsOnly) {'));
  });

  it('names the --reviews results file and scope, adds review_tools and marks the other doubles not exercised on a --reviews run', () => {
    blockOnce('                  : reviewsOnly', "                    ? 'browser-results-reviews.json'", "                    : 'browser-results.json',");
    blockOnce(
      '                    : reviewsOnly',
      "                      ? 'registration and the review workflow only (--reviews)'",
      "                      : 'full suite',",
    );
    const reviewTools =
      "        review_tools: daily || documentsOnly || specsOnly || terminalOnly || modelsOnly || specFullOnly ? 'not exercised' : REVIEW_DOUBLES,";
    once(reviewTools);
    const override = [
      '        ...(reviewsOnly',
      '          ? {',
      "              spec_tools: 'not exercised',",
      "              document_tools: 'not exercised',",
      "              terminal_tools: 'not exercised',",
      "              model_doubles: 'not exercised',",
      "              spec_full_tools: 'not exercised',",
      '            }',
      '          : {}),',
    ];
    blockOnce(...override);
    // The override follows every key it replaces (a spread wins over the keys before it) and review_tools, before transport.
    const at = runner.indexOf(override.join('\n'));
    for (const key of ['spec_tools', 'document_tools', 'terminal_tools', 'model_doubles', 'spec_full_tools'])
      expect({ key, before: runner.indexOf(`\n        ${key}: `) > 0 && runner.indexOf(`\n        ${key}: `) < at }).toEqual({ key, before: true });
    expect(runner.indexOf(reviewTools)).toBeLessThan(at);
    expect(at).toBeLessThan(runner.indexOf("        transport: 'real HTTP',"));
  });

  it('has the npm script test:browser:reviews', () => {
    const { scripts } = JSON.parse(source('../package.json')) as { scripts: Record<string, string> };
    expect(scripts['test:browser:reviews']).toBe('node tests/browser_smoke.mjs --reviews');
  });
});

// ---------------------------------------------------------------- D-R113 SF-2, SF-4 and SF-5: the review workflow

const workflow = source('../tests/review_workflow.mjs');
/** The string each results.push(...) call of the workflow is given, in source order (template placeholders as written). */
const resultTexts = [...workflow.matchAll(/results\.push\(\s*(`|'|")([\s\S]*?)\1,?\s*\);/g)].map((match) => match[2]);
/** The one results line that starts with `prefix`. */
const resultText = (prefix: string) => {
  const found = resultTexts.filter((text) => text.startsWith(prefix));
  expect(found, `one results line starts with ${JSON.stringify(prefix)}`).toHaveLength(1);
  return found[0];
};

describe('the review workflow names the offline review double in its results lines (D-R113 SF-2)', () => {
  it("has one results line for each of A-20's nine steps and one for D-R116 item 1's palette step", () => {
    expect(resultTexts).toHaveLength(10);
    expect(resultTexts.filter((text) => !text.startsWith('reviews: '))).toEqual([]);
  });

  it('names the labelled offline review double on the lines of steps 5, 6 and 7', () => {
    expect(workflow).toContain("const REVIEW_DOUBLE = 'offline-review-double';");
    for (const prefix of ['reviews: Review on run B', 'reviews: Review on run C', "reviews: as run A's reviewer"])
      expect({ prefix, named: resultText(prefix).includes('answered by the labelled offline review double, ${REVIEW_DOUBLE}') }).toEqual({
        prefix,
        named: true,
      });
  });

  it("calls the double's findings agent-judged, never the model's", () => {
    for (const text of resultTexts) expect(text).not.toMatch(/the model's (?:Medium|Low) finding|its (?:Medium|Low) finding/);
    expect(resultText("reviews: the owner's Checks tab on run A")).toContain("the double's agent-judged Medium finding");
    const stepFive = resultText('reviews: Review on run B');
    expect(stepFive).toContain("the double's agent-judged Medium finding");
    expect(stepFive).toContain("the double's agent-judged Low finding");
  });
});

describe('the review workflow runs a check from the command palette (D-R116 item 1, review F1-1)', () => {
  const START = '    // ---- 7b (D-R116 item 1, review F1-1)';
  const step = workflow.slice(workflow.indexOf(START), workflow.indexOf('    // ---- 8: back to the base environment'));

  it("comes after step 7's results line and before step 8's restart, as run A's reviewer on /coding?run=<A>, opening the palette with the Commands button", () => {
    expect(workflow.split(START).length - 1).toBe(1);
    expect(step.startsWith(START)).toBe(true);
    expect(workflow.indexOf("`reviews: as run A's reviewer")).toBeLessThan(workflow.indexOf(START));
    expect(workflow.indexOf(START)).toBeLessThan(workflow.indexOf('    await restartApi({});'));
    expect(step).not.toContain('restartApi(');
    expect(step).toContain("    await open('reviewer', runA.id);\n");
    expect(workflow).toContain("const COMMANDS_BUTTON = 'topnav-commands';");
    expect(workflow).toContain("const PALETTE = '#command-palette';");
    expect(workflow).toContain("const PALETTE_RUN = 'Run /review';");
    expect(step).toContain('await page.evaluate((id) => document.getElementById(id).click(), COMMANDS_BUTTON);');
    expect(step).toContain("await until(paletteOpen, 'the palette opened by the Commands button', 30000);");
    expect(step).toContain('[role="option"][data-command="review"]`).click(), PALETTE);');
    expect(step).toContain('await pressIn(PALETTE, PALETTE_RUN);');
  });

  it('asserts that the dialog is gone once the route opens, that the route carries a new report, and that the Checks tab shows it selected', () => {
    const at = (needle: string) => {
      expect(step, needle).toContain(needle);
      return step.indexOf(needle);
    };
    const routed = at('const paletteReview = await routedReport(runA.id);');
    const fresh = at('assert.ok(!earlier.includes(paletteReview),');
    const gone = at('await until(async () => !(await paletteOpen()), "the palette\'s dialog is gone once the route opens", 10000);');
    const tab = at("await until(checksSelected, 'the route opens the Checks tab', 30000);");
    const shown = at("await reportShown('reviewer', paletteReview);");
    const selected = at("[['Review', true], ['Audit', false], ['Security', false], ['Review', false]],");
    expect([routed, fresh, gone, tab, shown, selected]).toEqual([routed, fresh, gone, tab, shown, selected].sort((a, b) => a - b));
    expect(step).toContain('const earlier = [reviewA, securityA, auditA];');
    expect(workflow).toContain('const paletteOpen = () => page.evaluate((palette) => !!document.querySelector(`${palette}[role="dialog"]`), PALETTE);');
  });

  it('has its own results line, which names the labelled offline review double', () => {
    const line = resultText('reviews: the command palette closes when its check opens a route (D-R116 item 1)');
    expect(line).toContain('answered by the labelled offline review double, ${REVIEW_DOUBLE}');
    expect(line).toContain("the palette's dialog is gone, the route carries the new report and the Checks tab shows it selected");
    expect(step).toContain('    results.push(\n      `reviews: the command palette closes when its check opens a route (D-R116 item 1)');
  });
});

describe("step 6 waits for run C's list before reading it (D-R116 item 13, review F3-2)", () => {
  it('waits until the list holds the one report, right before entriesC is read, after the stale view', () => {
    const wait = "    await until(async () => (await listEntries()).length === 1, \"run C's list shows its report\", 30000);";
    const read = '    const entriesC = await listEntries();';
    expect(workflow.split('\n').filter((line) => line === wait)).toHaveLength(1);
    expect(workflow).toContain(`${wait}\n${read}\n`);
    expect(workflow.indexOf("await waitTextIn(VIEW, STALE_TEXT, 'the stale text');")).toBeLessThan(workflow.indexOf(wait));
    expect(workflow.indexOf(read)).toBeLessThan(workflow.indexOf("assert.equal(entriesC.length, 1, 'run C has one report');"));
  });
});

describe('the /security screenshot shows the threat model its results line names (D-R113 SF-4)', () => {
  it('scrolls the threat model section to just below the sticky tab bar right before reviews-security.png', () => {
    const stepFour = workflow.slice(workflow.indexOf("await runCheck('security');"), workflow.indexOf("await runCheck('audit');"));
    const reveal = stepFour.indexOf('await revealSection(THREAT_SECTION);');
    const shot = stepFour.indexOf("path.join(evidenceDir, 'reviews-security.png')");
    expect(reveal).toBeGreaterThan(0);
    expect(shot).toBeGreaterThan(reveal);
    // Nothing else scrolls between the two.
    expect(stepFour.slice(reveal, shot)).not.toMatch(/scrollIntoView|scrollTop|scrollTo\(/);
    expect(workflow).toContain("const THREAT_SECTION = 'Threat model (agent-judged)';");
    const helper = workflow.slice(workflow.indexOf('const revealSection = async (heading) => {'), workflow.indexOf("/** R2's one model finding"));
    expect(helper.startsWith('const revealSection = async (heading) => {')).toBe(true);
    expect(helper).toContain('[data-testid="coding-tab-bar"]');
    expect(helper).toContain('panel.scrollTop +=');
    expect(resultText('reviews: Security on run A')).toContain('screenshot reviews-security.png, with the run panel scrolled to that section');
  });
});

describe("the review workflow asserts D-R111's expected run behaviour on A's and B's /review (D-R113 SF-5)", () => {
  it('checks in R2 exactly two findings, no Builder finding, the nine evidence checks with none failed, and B recommending changes', () => {
    const helper = workflow.slice(workflow.indexOf('const doubleFindingsOnly = (report, label) => {'), workflow.indexOf('/** A run planned by the coding model double'));
    expect(helper.startsWith('const doubleFindingsOnly = (report, label) => {')).toBe(true);
    expect(helper).toContain('assert.equal(found.length, 2,');
    expect(helper).toContain("found.filter((item) => item?.author === 'builder')");
    expect(helper).toContain('assert.deepEqual(checks.map((check) => check?.id), EV_IDS,');
    expect(helper).toContain("checks.filter((check) => check?.result === 'fail')");
    expect(workflow).toContain("const EV_IDS = ['EV-01', 'EV-02', 'EV-03', 'EV-04', 'EV-05', 'EV-06', 'EV-07', 'EV-08', 'EV-09'];");
    // On A's /review (step 3) and on B's (step 5), once R2 is read.
    const stepThree = workflow.slice(workflow.indexOf('const viewA = await call('), workflow.indexOf('const mediumA = modelFinding(viewA'));
    expect(stepThree).toContain("assert.equal(viewA.verdict, 'changes_recommended');");
    expect(stepThree).toContain("doubleFindingsOnly(viewA, 'the /review report on A');");
    const stepFive = workflow.slice(workflow.indexOf('const viewB = await call('), workflow.indexOf('const mediumB = modelFinding(viewB'));
    expect(stepFive).toContain("assert.equal(viewB.verdict, 'changes_recommended',");
    expect(stepFive).toContain("doubleFindingsOnly(viewB, 'the /review report on B');");
  });
});
