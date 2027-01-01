// Stage 2 part 3, frontend S-9.2 (ARCHITECTURE.md A-19 with A-26 CR-3, Amendment B-3, B-4, B-7 and
// B-10; D-R31, D-R39, D-R45, D-R104): the Coding page's Checks tab between Files and Evidence (Terminal
// still last), the deep link a review command's route opens, and the rule that puts the approved findings
// into the Revised assignment box without sending anything. The page loads its run in effects, which a
// static render does not run, so its wiring is pinned as source text and its rules are pure helpers.
// No server, no model and no browser here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { defaultTabFor } from './components/coding/runStages';
import { CHECKS_TAB_LABEL, PREFILL_NOTICE } from './components/reports/reportText';
import { REVISION_GOAL_MAX, checksLinkFor, prefilledGoal } from './pages/CodingPage';
import { CODING_RUN_STATUSES, type CodingRun } from './types/coding';

/** A source file under src/, read as text, with LF line ends (the pattern of src/codingStepB.test.tsx:43). */
const source = (file: string) => readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), file), 'utf8').replace(/\r\n/g, '\n');
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
const page = source('pages/CodingPage.tsx');
/** The source from `start` to the first `end` after it, both included. */
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  expect(from).toBeGreaterThanOrEqual(0);
  const to = text.indexOf(end, from);
  expect(to).toBeGreaterThan(from);
  return text.slice(from, to + end.length);
};
const FINDINGS = 'In addition to the assignment above, fix these approved review findings (advisory review report rep-1; 1 of 1 findings):\n- F-001 (REV-07, low): The unit test checks only one input. Fix: Add a case for an empty text.';
const GOAL_TEXT = `Make the parser keep the last token.\n\n${FINDINGS}`;

// ---------------------------------------------------------------- AC-1: the tab order and RunTab

describe('S-9.2 AC-1: the Checks tab sits between Files and Evidence, Terminal stays last, and never opens by itself', () => {
  it('lists the tabs as Plan, Diff, Tests, Files, Checks, Evidence, Terminal, from the constants', () => {
    const tabs = between(page, 'const TABS: { id: RunTab; label: string; icon: typeof ListChecks }[] = [', '];');
    expect([...tabs.matchAll(/\{ id: '([a-z]+)'/g)].map((match) => match[1])).toEqual(['plan', 'diff', 'tests', 'files', 'checks', 'evidence', 'terminal']);
    expect(page).toContain(
      "  { id: 'files', label: 'Files', icon: FolderTree },\n  { id: 'checks', label: CHECKS_TAB_LABEL, icon: ShieldCheck },\n  { id: 'evidence', label: 'Evidence', icon: ScrollText },",
    );
    expect(page.split('\n')[3]).toBe(
      '  ChevronDown, ChevronRight, Download, FileDiff, FolderTree, Info, ListChecks, Loader2, Plus, RefreshCw, ScrollText, ShieldCheck, SquareTerminal, Terminal, X,',
    );
    expect(page).toContain("import { ChecksPanel } from '../components/reports/ChecksPanel';");
    expect(page).toContain("import { CHECKS_TAB_LABEL, PREFILL_NOTICE } from '../components/reports/reportText';");
    expect(CHECKS_TAB_LABEL).toBe('Checks');
    // Only the Terminal tab is ever left out of the bar; Checks always shows.
    expect(page).toContain("const tabs = terminalVisible ? TABS : TABS.filter(item => item.id !== 'terminal');");
  });

  it('holds checks in RunTab, and defaultTabFor never chooses it, with or without execution', () => {
    expect(source('components/coding/runStages.ts')).toContain("export type RunTab = 'plan' | 'diff' | 'tests' | 'files' | 'checks' | 'evidence' | 'terminal';");
    const run = (status: string, executed: boolean) => ({ status, details: { execution: executed ? { commands: [] } : undefined } }) as unknown as CodingRun;
    for (const status of CODING_RUN_STATUSES)
      for (const executed of [false, true]) expect(defaultTabFor(run(status, executed))).not.toBe('checks');
  });
});

// ---------------------------------------------------------------- AC-2: the deep link

describe('S-9.2 AC-2: /coding?run=<id>&tab=checks&report=<id> opens the Checks tab at that report for that run', () => {
  it('names the (run, report) pair only for the selected run on the checks tab', () => {
    expect(checksLinkFor('run-1', { run: 'run-1', tab: 'checks', report: 'rep-1' })).toBe('run-1:rep-1');
    expect(checksLinkFor('run-1', { run: 'run-1', tab: 'checks', report: null })).toBe('run-1:');
    expect(checksLinkFor('run-1', { run: 'run-2', tab: 'checks', report: 'rep-1' })).toBeNull();
    expect(checksLinkFor('run-1', { run: 'run-1', tab: 'evidence', report: 'rep-1' })).toBeNull();
    expect(checksLinkFor('run-1', { run: 'run-1', tab: null, report: 'rep-1' })).toBeNull();
    for (const runId of [null, undefined, '']) expect(checksLinkFor(runId, { run: 'run-1', tab: 'checks', report: 'rep-1' })).toBeNull();
  });

  it('reads tab and report from the query and chooses the Checks tab once per pair (source pins, B-3)', () => {
    expect(page).toContain("  const tabParam = params.get('tab');\n  const reportParam = params.get('report');");
    // The page's own `tab` stays the shown tab: the query values never take its name.
    expect(page).not.toContain("const tab = params.get('tab')");
    const effect = between(page, '  useEffect(() => {\n    const link = checksLinkFor(', '}, [run?.id, runParam, tabParam, reportParam]);');
    expect(effect).toContain('const link = checksLinkFor(run?.id, { run: runParam, tab: tabParam, report: reportParam });');
    expect(effect).toContain('if (!link || checksLinked.current === link) return;');
    expect(effect.indexOf('checksLinked.current = link;')).toBeLessThan(effect.indexOf("chooseTab('checks');"));
    expect(count(page, "chooseTab('checks')")).toBe(1);
    expect(page).toContain('const checksLinked = useRef<string | null>(null);');
    expect(page).toContain('currentId.current = null; deepLinked.current = null; checksLinked.current = null; latest.current = {};');
    // The run deep link still selects the run; the new effect follows it.
    expect(page.indexOf('if (currentId.current !== runParam) void selectRun(runParam);')).toBeLessThan(page.indexOf('const link = checksLinkFor('));
  });

  it('shows the panel on the Checks tab, keyed by the run, with the URL’s report only for the URL’s run (source pin, B-3.11)', () => {
    expect(page).toContain(
      "          {tab === 'checks' && <ChecksPanel key={run.id} run={run} owner={owner} reviewer={reviewer} openReportId={run.id === runParam ? reportParam : null} onPrefill={prefillRevision} />}",
    );
    expect(count(page, '<ChecksPanel ')).toBe(1);
    expect(page.indexOf("{tab === 'files' && <FilesView")).toBeLessThan(page.indexOf("{tab === 'checks' && <ChecksPanel"));
    expect(page.indexOf("{tab === 'checks' && <ChecksPanel")).toBeLessThan(page.indexOf("{tab === 'evidence' && <div"));
    // D-R104 (B-7): the page shows no routed notice; it reads no router state.
    expect(page).not.toContain('useLocation');
    expect(page).not.toContain('location.state');
  });
});

// ---------------------------------------------------------------- AC-3: the prefill (A-26 CR-3)

describe('S-9.2 AC-3: the approved findings go into the Revised assignment box, never over 6,000 characters, and nothing is sent', () => {
  it('gives an empty box the goal text and a filled box its own text, a blank line and the findings', () => {
    expect(REVISION_GOAL_MAX).toBe(6000);
    for (const empty of ['', '  \n ', '\t']) expect(prefilledGoal(empty, { text: FINDINGS, goal_text: GOAL_TEXT })).toBe(GOAL_TEXT);
    expect(prefilledGoal('Keep the parser.  \n', { text: FINDINGS, goal_text: GOAL_TEXT })).toBe(`Keep the parser.\n\n${FINDINGS}`);
    // Only the end is trimmed: the person's text is kept as written.
    expect(prefilledGoal('  Keep the parser.', { text: FINDINGS, goal_text: GOAL_TEXT })).toBe(`  Keep the parser.\n\n${FINDINGS}`);
  });

  it('keeps a result of exactly 6,000 characters and refuses one of 6,001 on both paths, so the box stays unchanged', () => {
    const filled = 'p'.repeat(3000);
    const fits = prefilledGoal(filled, { text: 't'.repeat(2998), goal_text: GOAL_TEXT });
    expect(fits).toHaveLength(6000);
    expect(prefilledGoal(filled, { text: 't'.repeat(2999), goal_text: GOAL_TEXT })).toBeNull();
    expect(prefilledGoal('', { text: FINDINGS, goal_text: 'g'.repeat(6000) })).toHaveLength(6000);
    expect(prefilledGoal('', { text: FINDINGS, goal_text: 'g'.repeat(6001) })).toBeNull();
  });

  it('fills the box, shows the notice for this run and moves focus to the box, or returns false and leaves the box as it was (source pins)', () => {
    const handler = between(page, '  const prefillRevision = (value: { text: string; goal_text: string }): boolean => {', '\n  };');
    expect(handler).toContain('const next = prefilledGoal(revisionGoal, value);');
    expect(handler.indexOf('if (next === null) return false;')).toBeGreaterThan(0);
    expect(handler.indexOf('if (next === null) return false;')).toBeLessThan(handler.indexOf('setRevisionGoal(next);'));
    expect(handler).toContain('setPrefillNotice(run.id);');
    expect(handler).toContain("document.getElementById('coding-revision-goal')?.focus();");
    expect(handler.trimEnd().endsWith('return true;\n  };')).toBe(true);
    // Nothing is submitted: the handler calls no coding API and runs no action.
    expect(handler).not.toContain('codingApi.');
    expect(handler).not.toContain('act(');
    expect(count(page, 'codingApi.revise(')).toBe(1);
    expect(count(page, 'prefillRevision')).toBe(2);
  });

  it('gives the box its id inside the Revised assignment label, and shows the notice after the hint for this run only (source pins)', () => {
    expect(page).toContain('<label className={labelClass}>Revised assignment<textarea id="coding-revision-goal" minLength={10} maxLength={6000} rows={3} className={fieldClass} value={revisionGoal}');
    const notice = '                {prefillNotice === run.id && <p role="status" className={hintClass}>{PREFILL_NOTICE}</p>}';
    expect(page).toContain(notice);
    expect(page.indexOf('<p id="coding-revision-hint"')).toBeLessThan(page.indexOf(notice));
    expect(page.indexOf(notice)).toBeLessThan(page.indexOf("{feedback('revise')}"));
    expect(PREFILL_NOTICE).toBe('The approved findings were added to the Revised assignment box. Nothing is sent until you create the revised attempt.');
  });

  it('reads the run again after filling the box when the page’s copy is not revisable, keeping the box and its notice (D-R116 item 10; source pins)', () => {
    const handler = between(page, '  const prefillRevision = (value: { text: string; goal_text: string }): boolean => {', '\n  };');
    const reload = '    if (!REVISABLE.includes(run.status)) void selectRun(run.id);\n    return true;\n  };';
    expect(handler.endsWith(reload)).toBe(true);
    // After the box is filled and its notice set, so the reload keeps both.
    expect(handler.indexOf('setPrefillNotice(run.id);')).toBeLessThan(handler.indexOf('void selectRun(run.id);'));
    expect(handler.indexOf('setRevisionGoal(next);')).toBeLessThan(handler.indexOf('void selectRun(run.id);'));
    expect(count(handler, 'selectRun(')).toBe(1);
    // The same id keeps the box's text and its notice; only another run empties them.
    expect(page).toContain("if (id !== currentId.current) { setRun(null); setReviewComment(''); setRevisionGoal(''); setPrefillNotice(null); }");
    // The box shows only for a revisable copy of the run: the list the reload checks against.
    expect(page).toContain("const REVISABLE = ['revision_requested', 'rejected', 'blocked', 'test_failed', 'timed_out', 'cancelled'];");
    expect(page).toContain('{owner && REVISABLE.includes(run.status) && <div className="space-y-3 rounded-lg border border-surface-700 bg-surface-900 p-3">');
  });

  it('clears the notice wherever the page empties the box, so it never names findings the box no longer holds (source pins)', () => {
    expect(page).toContain('const [prefillNotice, setPrefillNotice] = useState<string | null>(null);');
    expect(page).toContain("if (id !== currentId.current) { setRun(null); setReviewComment(''); setRevisionGoal(''); setPrefillNotice(null); }");
    expect(page).toContain("if (next.id !== origin) { setReviewComment(''); setRevisionGoal(''); setPrefillNotice(null); }");
    expect(count(page, "setRevisionGoal('')")).toBe(2);
    expect(count(page, 'setPrefillNotice(')).toBe(3);
  });
});
