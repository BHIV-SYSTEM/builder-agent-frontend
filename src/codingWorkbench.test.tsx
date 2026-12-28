import { afterEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { formatWhen, parseServerTime, timelineItems } from './components/coding/activity';
import { DiffView, diffAnchor } from './components/coding/DiffView';
import { FilesView } from './components/coding/FilesView';
import { LinkedTaskNotice } from './components/coding/IntakeForm';
import { defaultReviewer, taskPrefill } from './components/coding/intake';
import {
  feedbackFor, finishAction, finishExport, initialActions, PAGE_KEY, relabelAction, scopeKey, setMessage, startAction, startExport,
} from './components/coding/runActions';
import { RunStepper } from './components/coding/RunStepper';
import { ExecutionSummary } from './components/coding/RunActivity';
import { Digest } from './components/coding/Digest';
import { groupRunsByTurn, runBandTurn, runHolders, statusTone } from './components/coding/runTurns';
import { runScope } from './components/coding/scope';
import { pinnedVersionInactive, stepperFor } from './components/coding/runStages';
import { CodingTestsPanel } from './components/editor/CodingEvidence';
import { ApiError, setApiBaseUrl } from './services/api';
import { AGENT_STOP_CODES, codingApi, errorCode, errorText } from './services/coding';
import { CODING_RUN_STATUSES, type CodingCapabilities, type CodingRun } from './types/coding';
import { emptyPlan, type BuilderTask } from './types/tasks';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); setApiBaseUrl(''); });
const text = (html: string) => html.replace(/<[^>]+>/g, '');

// E2E-FLOWS F1 / FE-LOGIC FE-3: one run's busy state and errors never appear on another run.
it('keeps busy state, errors and notices on the run they belong to', () => {
  let state = startAction(initialActions(), 'run-A', {scope: 'step', label: 'Generating plan', polls: true});
  expect(feedbackFor(state, 'run-A', 'step').busy).toBe('Generating plan');
  // Selecting run B while A plans: B shows nothing and is not busy.
  expect(feedbackFor(state, 'run-B', 'step')).toEqual({busy: undefined, error: undefined, notice: undefined});
  expect(state.busy['run-B']).toBeUndefined();
  state = setMessage(state, 'run-A', 'step', "The run's agent version was suspended or retired. (agent_suspended)");
  state = finishAction(state, 'run-A');
  expect(feedbackFor(state, 'run-A', 'step')).toEqual({busy: undefined, error: "The run's agent version was suspended or retired. (agent_suspended)", notice: undefined});
  for (const scope of ['step', 'review', 'revise', 'cancel', 'export'] as const) expect(feedbackFor(state, 'run-B', scope).error).toBeUndefined();
  // An action on B clears only B's earlier messages; A keeps its own error.
  state = setMessage(state, 'run-B', 'review', 'old B error');
  state = startAction(state, 'run-B', {scope: 'review', label: 'Recording review'});
  expect(feedbackFor(state, 'run-B', 'review')).toEqual({busy: 'Recording review', error: undefined, notice: undefined});
  expect(feedbackFor(state, 'run-A', 'step').error).toContain('agent_suspended');
  // A new action on A replaces A's earlier error.
  state = startAction(state, 'run-A', {scope: 'step', label: 'Generating plan'});
  expect(feedbackFor(state, 'run-A', 'step').error).toBeUndefined();
  state = relabelAction(state, 'run-A', {scope: 'step', label: 'Retrying the previous request'});
  expect(feedbackFor(state, 'run-A', 'step').busy).toBe('Retrying the previous request');
});

it('scopes run messages by run id and page messages to the page', () => {
  expect(scopeKey('step', 'run-A')).toBe('run-A');
  expect(scopeKey('export', 'run-A')).toBe('run-A');
  expect(scopeKey('step', undefined)).toBe(PAGE_KEY);
  for (const scope of ['load', 'select', 'intake', 'dataset'] as const) expect(scopeKey(scope, 'run-A')).toBe(PAGE_KEY);
  // Exports are tracked apart from run actions: neither clears the other.
  let state = startAction(initialActions(), 'run-A', {scope: 'step', label: 'Executing commands'});
  state = startExport(state, 'run-A', {scope: 'export', label: 'Preparing evidence'});
  expect(feedbackFor(state, 'run-A', 'export').busy).toBe('Preparing evidence');
  expect(feedbackFor(state, 'run-A', 'step').busy).toBe('Executing commands');
  state = finishExport(state, 'run-A', 'dataset');
  expect(state.exporting['run-A']).toBeDefined();
  state = finishExport(state, 'run-A', 'export');
  expect(state.exporting['run-A']).toBeUndefined();
  expect(state.busy['run-A']?.label).toBe('Executing commands');
});

// VISUAL F8: run times without an offset are UTC, as the API records them. The test runs in a
// fixed non-UTC zone (UTC+05:30, no daylight saving), so a local-time reading fails on any host.
it('reads server timestamps without an offset as UTC', () => {
  const zone = process.env.TZ;
  process.env.TZ = 'Asia/Kolkata';
  try { offsetlessTimesAreUtc(); } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

function offsetlessTimesAreUtc() {
  expect(new Date(Date.UTC(2026, 0, 1)).getTimezoneOffset()).toBe(-330);
  expect(parseServerTime('2026-12-09T04:56:13.621243')).toBe(Date.UTC(2026, 11, 9, 4, 56, 13, 621));
  expect(parseServerTime('2026-12-09 04:56:13')).toBe(Date.UTC(2026, 11, 9, 4, 56, 13));
  expect(parseServerTime('2026-12-09T04:56:13.372760+00:00')).toBe(Date.UTC(2026, 11, 9, 4, 56, 13, 372));
  expect(parseServerTime('2026-12-09T08:56:13+04:00')).toBe(Date.UTC(2026, 11, 9, 4, 56, 13));
  expect(Number.isNaN(parseServerTime('not a time'))).toBe(true);
  expect(Number.isNaN(parseServerTime(undefined))).toBe(true);
  // The run list (offset-less updated_at) and the timeline (+00:00) show the same local time.
  expect(formatWhen('2026-12-09T04:56:13.621243')).toBe(formatWhen('2026-12-09T04:56:13.621243+00:00'));
  expect(formatWhen('2026-12-09T04:56:13')).toBe(new Date(Date.UTC(2026, 11, 9, 4, 56, 13)).toLocaleString());
  expect(formatWhen('not a time')).toBe('not a time');
  const run = {details: {events: [
    {revision: 1, event: 'manual_test_intake', at: '2026-12-09T07:00:00+00:00', status: 'inspected'},
    {revision: 2, event: 'planning_started', at: '2026-12-09T07:00:30', status: 'planning'},
    {revision: 3, event: 'planning_blocked', at: '2026-12-09T07:01:00+00:00', status: 'blocked'},
  ]}} as unknown as CodingRun;
  expect(timelineItems(run).map(item => item.title)).toEqual(['Intake · pinned files inspected', 'Planning started', 'Planning blocked']);
}

const FILES = {
  'calculator.py': 'def add(a, b):\n    return a - b\n',
  'calculator.js': 'module.exports.add = (a, b) => a - b;\n',
  'calculator.ts': 'export const add = (a: number, b: number): number => a - b;\n',
  'tests/test_calculator.py': 'import unittest\n',
  'tests/calculator.test.js': "const test = require('node:test');\n",
  'tests/calculator.test.ts': "import test from 'node:test';\n",
};
const scopedRun = (extra: object = {}) => ({
  id: 'run-1', status: 'awaiting_approval', details: {
    assignment: {write_paths: ['calculator.py', 'calculator.js', 'calculator.ts']},
    snapshot: {commit: 'abc', sha256: 'def', files: FILES},
    plan: {summary: '', steps: [], risks: [], changes: [{path: 'calculator.py', content: 'def add(a, b):\n    return a + b\n', action: 'modify'}]},
    diff: '--- a/calculator.py\n+++ b/calculator.py\n@@ -1,2 +1,2 @@\n def add(a, b):\n-    return a - b\n+    return a + b\n',
    ...extra,
  },
}) as unknown as CodingRun;

// COMPLETENESS F14: the Files tab shows the run's scope tree with diff counts.
it('builds the run scope tree from the snapshot read paths, the write paths and the proposed diff', () => {
  const scope = runScope(scopedRun());
  expect(scope.counts).toEqual({read: 6, write: 3, changed: 1});
  expect(scope.root.directories.map(item => item.path)).toEqual(['tests']);
  expect(scope.root.files.map(item => item.name)).toEqual(['calculator.js', 'calculator.py', 'calculator.ts']);
  expect(scope.root.directories[0].files.map(item => item.path)).toEqual(['tests/calculator.test.js', 'tests/calculator.test.ts', 'tests/test_calculator.py']);
  const byPath = Object.fromEntries(scope.files.map(file => [file.path, file]));
  expect(byPath['calculator.py']).toMatchObject({read: true, write: true, changed: true, additions: 1, deletions: 1, action: 'modify'});
  expect(byPath['calculator.js']).toMatchObject({read: true, write: true, changed: false, additions: 0, deletions: 0});
  expect(byPath['tests/test_calculator.py']).toMatchObject({read: true, write: false, changed: false});
  // A path outside the snapshot is never reported as read, even one named like an Object property.
  const odd = runScope(scopedRun({diff: '--- a/constructor\n+++ b/constructor\n@@ -0,0 +1 @@\n+x\n'}));
  expect(odd.files.find(file => file.path === 'constructor')).toMatchObject({read: false, write: false, changed: true, additions: 1});
  expect(runScope({details: {assignment: {}, snapshot: {files: {}}}} as unknown as CodingRun).files).toEqual([]);
});

it('renders the Files tab with changed files highlighted, access in words and inert paths', () => {
  const html = renderToStaticMarkup(<FilesView run={scopedRun()} onOpenDiff={() => undefined} />);
  expect(html).toContain('aria-label="Run file scope"');
  expect(html).toMatch(/<li data-path="calculator.py" data-changed="true" class="[^"]*border-brand-500 bg-brand-500\/10/);
  expect(html).toMatch(/<li data-path="calculator.js" class="[^"]*border-transparent/);
  const shown = text(html);
  expect(shown).toContain('6 files pinned for reading · 3 permitted to change · 1 in the proposed change');
  expect(shown).toContain('calculator.pyread · writechanged (modify)+1 −1Show in diff');
  expect(shown).toContain('tests/');
  expect(shown).toContain('test_calculator.pyread-only');
  expect(html).toContain('aria-label="tests/"');
  const hostile = renderToStaticMarkup(<FilesView run={scopedRun({diff: '--- a/<img src=x onerror=alert(1)>.md\n+++ b/<img src=x onerror=alert(1)>.md\n@@ -0,0 +1 @@\n+x\n'})} />);
  expect(hostile).toContain('&lt;img src=x onerror=alert(1)&gt;.md');
  expect(hostile).not.toContain('<img');
  expect(text(hostile)).toContain('outside the recorded scope');
  expect(hostile).not.toContain('Show in diff');
  expect(renderToStaticMarkup(<FilesView run={{details: {assignment: {}, snapshot: {files: {}}}} as unknown as CodingRun} />)).toContain('No files were recorded for this run.');
});

// E2E-FLOWS F2: a run pinned to a suspended or retired Builder Studio version is flagged before any click.
it('flags a run pinned to a Builder Studio version the server no longer advertises as active', () => {
  const pinned = {details: {agent: {id: 'fixer', version: '1', builder_studio: true, version_id: 'version-1'}}} as unknown as CodingRun;
  const active = {agents: [{version_id: 'version-1'}]} as unknown as CodingCapabilities;
  expect(pinnedVersionInactive(pinned, active)).toBe(false);
  expect(pinnedVersionInactive(pinned, {agents: [{version_id: 'version-2'}]} as unknown as CodingCapabilities)).toBe(true);
  expect(pinnedVersionInactive(pinned, {agents: []})).toBe(true);
  // Older servers do not report versions: nothing is assumed.
  expect(pinnedVersionInactive(pinned, {agents: undefined})).toBe(false);
  expect(pinnedVersionInactive(pinned, null)).toBe(false);
  const builtIn = {details: {agent: {id: 'dev:coding-agent', version: '0.1'}}} as unknown as CodingRun;
  expect(pinnedVersionInactive(builtIn, {agents: []})).toBe(false);
  const states = (status: string, agentInactive: boolean) => Object.fromEntries(stepperFor(status, {hasPlan: status !== 'inspected', approved: status === 'approved', agentInactive}).map(view => [view.stage, [view.state, view.note]]));
  expect(states('inspected', true).Plan).toEqual(['error', 'agent version inactive']);
  expect(states('inspected', false).Plan).toEqual(['waiting', 'ready to generate']);
  expect(states('awaiting_approval', true).Approved).toEqual(['error', 'agent version inactive']);
  expect(states('approved', true).Running).toEqual(['error', 'agent version inactive']);
  // Review is the reviewer's step; the kill switch does not stop it.
  const review = Object.fromEntries(stepperFor('completed_pending_review', {hasPlan: true, approved: true, executed: true, testsPassed: true, agentInactive: true}).map(view => [view.stage, view.state]));
  expect(review.Review).toBe('waiting');
  // The server's refusal codes that make the page reload the advertised versions.
  const suspended = new ApiError(409, "The run's agent version was suspended or retired; no further work runs.", {code: 'agent_suspended'});
  expect(errorCode(suspended)).toBe('agent_suspended');
  expect(AGENT_STOP_CODES).toContain(errorCode(suspended));
  expect(errorText(suspended)).toBe("The run's agent version was suspended or retired; no further work runs. (agent_suspended)");
  expect(errorCode(new Error('lost'))).toBeNull();
});

// VISUAL F3/F9 and COMPLETENESS F04: the stepper wraps and keeps its screen-reader text inside itself.
it('renders the stepper as a wrapping, positioned list with no horizontal scroller', () => {
  const html = renderToStaticMarkup(<RunStepper views={stepperFor('accepted_local_review', {hasPlan: true, approved: true, executed: true, testsPassed: true})} />);
  expect(html).toMatch(/<ol aria-label="Run progress" class="relative [^"]*flex-wrap/);
  expect(html).not.toMatch(/overflow-x-auto|flex-nowrap|whitespace-nowrap/);
  expect(text(html)).toContain('Done· local review · BHIV validation pending');
});

// VISUAL L2: diff rows use the same visible tints as Builder Studio's diff.
it('tints diff rows visibly in both themes and anchors each file below the sticky bars', () => {
  const html = renderToStaticMarkup(<DiffView diff={'--- a/a.py\n+++ b/a.py\n@@ -1 +1 @@\n-old\n+new\n'} />);
  expect(html).toContain('bg-emerald-500/10');
  expect(html).toContain('bg-rose-500/10');
  expect(html).toContain('bg-sky-500/10');
  expect(html).not.toMatch(/bg-(emerald|rose|sky)-950/);
  expect(html).toContain(`id="${diffAnchor('a.py')}"`);
  expect(html).toMatch(/scroll-mt-20 [^"]*lg:scroll-mt-28/);
});

const task = (overrides: Partial<BuilderTask & {project_id: string | null; external_ref: string | null}> = {}) => ({
  id: 'task-1', title: 'Fix addition', description: 'Addition returns the sum.', owner: 'Owner', module_ids: [], due_date: null,
  creator_id: 'owner-1', assignee_id: null, mentor_id: 'reviewer-2', status: 'in_progress', archived: false, revision: 7,
  plan: {...emptyPlan(), execution_plan: 'Edit calculator.py.'}, review_status: 'approved', active_generation_id: null,
  created_at: '', updated_at: '', project_id: 'project-9', ...overrides,
}) as BuilderTask & {project_id: string | null; external_ref?: string | null};

// COMPLETENESS F22 (part): the task's mentor is the default reviewer when enrolled for the repository.
it('carries the mentor and the SETU PMC/Niyantran ID in the prefill and prefers an enrolled mentor as reviewer', () => {
  const linked = taskPrefill(task({external_ref: '  PMC-2026-114  '}), 'owner-1');
  expect(linked).toMatchObject({ok: true, mentorId: 'reviewer-2', externalRef: 'PMC-2026-114', taskRef: 'task:task-1@r7'});
  expect(taskPrefill(task(), 'owner-1')).toMatchObject({ok: true, externalRef: null});
  expect(taskPrefill(task({external_ref: '   ', mentor_id: null}), 'owner-1')).toMatchObject({ok: true, externalRef: null, mentorId: null});
  const repository = {reviewer_ids: ['reviewer-1', 'reviewer-2']};
  expect(defaultReviewer(repository, 'reviewer-2', 'owner-1')).toBe('reviewer-2');
  expect(defaultReviewer(repository, 'mentor-elsewhere', 'owner-1')).toBe('reviewer-1');
  expect(defaultReviewer(repository, null, 'owner-1')).toBe('reviewer-1');
  // The run owner is never preselected as their own reviewer, even when listed or named as mentor.
  expect(defaultReviewer({reviewer_ids: ['owner-1', 'reviewer-1']}, 'owner-1', 'owner-1')).toBe('reviewer-1');
  expect(defaultReviewer({reviewer_ids: ['owner-1']}, null, 'owner-1')).toBe('');
  expect(defaultReviewer(undefined, 'reviewer-2', 'owner-1')).toBe('');
  expect(defaultReviewer({reviewer_ids: []}, 'reviewer-2', 'owner-1')).toBe('');
});

// COMPLETENESS F16 and F01 (intake wording): the prefill names the project and says what the link means.
it('names the linked project and shows the SETU ID in the prefill box', () => {
  const linked = taskPrefill(task({external_ref: 'PMC-2026-114'}), 'owner-1');
  if (!linked.ok) throw new Error('expected a linked prefill');
  const render = (projectName?: string) => text(renderToStaticMarkup(<StaticRouter location="/coding?task=task-1">
    <LinkedTaskNotice linked={linked} projectName={projectName} onManualRun={() => undefined} />
  </StaticRouter>));
  const named = render('Arithmetic delivery fixture');
  expect(named).toContain('Project Arithmetic delivery fixture');
  expect(named).not.toContain('project-9');
  expect(named).toContain('SETU PMC/Niyantran ID: PMC-2026-114');
  expect(named).toContain('The run reads and changes only the operator-enrolled repository you choose below; accepted changes are not written into this project.');
  // Until the name is known (or when it cannot be read) the project ID is shown.
  expect(render(undefined)).toContain('Project project-9');
  expect(render('')).toContain('Project project-9');
  const plain = taskPrefill(task(), 'owner-1');
  if (!plain.ok) throw new Error('expected a linked prefill');
  expect(text(renderToStaticMarkup(<StaticRouter location="/coding"><LinkedTaskNotice linked={plain} projectName="P" onManualRun={() => undefined} /></StaticRouter>))).not.toContain('SETU PMC');
});

it('lists runs for one task through the task-scoped listing when asked', async () => {
  const fetcher = vi.fn().mockImplementation(() => Promise.resolve(new Response('[]', {headers: {'Content-Type': 'application/json'}})));
  vi.stubGlobal('fetch', fetcher);
  await codingApi.list();
  await codingApi.list('task/1');
  expect(fetcher.mock.calls[0][0]).toMatch(/\/coding\/runs$/);
  expect(fetcher.mock.calls[1][0]).toMatch(/\/coding\/runs\?task_id=task%2F1$/);
});

// Hand to hand: the run list is grouped by whose turn it is, for the viewer, and names who a run waits on.
const NAMES: Record<string, string> = {'owner-1': 'Namita Shah', 'reviewer-2': 'Priya Rao <priya@example.com>'};
const nameOf = (id: string) => NAMES[id] ?? null;
const listed = (id: string, status: string, owner = 'owner-1', reviewer = 'reviewer-2') => ({id, status, owner_id: owner, reviewer_id: reviewer});

it('groups runs by turn for the viewer, keeping server order, and never invents a name', () => {
  const runs = [
    listed('a', 'awaiting_approval'), listed('b', 'completed_pending_review'), listed('c', 'planning'), listed('d', 'accepted_local_review'),
    listed('e', 'completed_pending_review', 'someone-3', 'owner-1'), listed('f', 'test_failed', 'someone-3', 'owner-1'), listed('g', 'cancelled'),
  ];
  const groups = groupRunsByTurn(runs, 'owner-1', nameOf);
  expect(groups.yours.map(item => item.run.id)).toEqual(['a']);
  expect(groups.reviewing.map(item => item.run.id)).toEqual(['e', 'f']);
  expect(groups.waiting.map(item => item.run.id)).toEqual(['b', 'c']);
  expect(groups.finished.map(item => item.run.id)).toEqual(['d', 'g']);
  expect(groups.yours[0].turn).toMatchObject({line: 'Your turn', marker: 'your-turn', holder: {initials: 'NS', you: true}});
  // The reviewer by recorded name (the email is dropped), with their initials in the marker.
  expect(groups.waiting[0].turn).toMatchObject({line: 'With Priya Rao', marker: 'their-turn', holder: {initials: 'PR', you: false}});
  expect(groups.waiting[1].turn).toMatchObject({line: 'Builder is working', marker: 'machine'});
  expect(groups.reviewing[1].turn.marker).toBe('correction');
  // Without a recorded name: role words and no initials.
  expect(groupRunsByTurn([listed('b', 'completed_pending_review')], 'owner-1').waiting[0].turn).toMatchObject({line: 'With the reviewer', holder: {initials: null}});
});

it('separates owner and reviewer waits in the status tone and keeps the register ink for "yours"', () => {
  expect(statusTone('awaiting_approval')).toEqual({text: 'text-amber-300', waitsOn: 'owner'});
  expect(statusTone('inspected')).toEqual({text: 'text-amber-300', waitsOn: 'owner'});
  expect(statusTone('completed_pending_review')).toEqual({text: 'text-amber-300', waitsOn: 'reviewer'});
  expect(statusTone('running')).toEqual({text: 'text-surface-200', waitsOn: 'builder'});
  expect(statusTone('accepted_local_review')).toEqual({text: 'text-surface-200', waitsOn: null});
  expect(statusTone('accepted_local_review', 'actual_container_execution')).toEqual({text: 'text-emerald-300', waitsOn: null});
  expect(statusTone('accepted_local_review', 'offline_test_double')).toEqual({text: 'text-amber-300', waitsOn: null});
  for (const status of ['test_failed', 'timed_out', 'blocked', 'cancelled', 'rejected', 'revision_requested']) expect(statusTone(status).text).toBe('text-rose-300');
  for (const status of CODING_RUN_STATUSES) expect(statusTone(status).text).not.toMatch(/brand/);
  // The turn band's title says whose hands the run is in.
  expect(runBandTurn(listed('a', 'awaiting_approval'), 'owner-1', nameOf, 'Check the plan.')).toMatchObject({kind: 'yours', title: 'Your turn', line: 'Check the plan.', holder: {initials: 'NS'}});
  expect(runBandTurn(listed('b', 'completed_pending_review'), 'owner-1', nameOf, 'x')).toMatchObject({kind: 'theirs', title: 'With Priya Rao (reviewer)'});
  expect(runBandTurn(listed('b', 'completed_pending_review'), 'owner-1', undefined, 'x')).toMatchObject({kind: 'theirs', title: 'With the reviewer'});
  expect(runBandTurn(listed('c', 'running'), 'owner-1', nameOf, 'x')).toMatchObject({kind: 'machine', title: 'Builder is working'});
  expect(runBandTurn(listed('f', 'test_failed', 'someone-3', 'owner-1'), 'owner-1', nameOf, 'x')).toMatchObject({kind: 'yours', correction: true});
  // Accepted locally: what remains happens outside Builder; never a verified state.
  expect(runBandTurn(listed('d', 'accepted_local_review'), 'owner-1', nameOf, 'x')).toMatchObject({kind: 'outside', title: 'Outside Builder'});
  expect(runBandTurn(listed('g', 'cancelled'), 'owner-1', nameOf, 'x')).toMatchObject({kind: 'none', title: 'Finished'});
});

it('marks a waiting stage with the holder and keeps each stage text starting with its name', () => {
  const holders = runHolders({owner_id: 'owner-1', reviewer_id: 'reviewer-2'}, 'owner-1', nameOf);
  const own = renderToStaticMarkup(<RunStepper views={stepperFor('awaiting_approval', {hasPlan: true})} holders={holders} />);
  // The owner's own step: the register-ink marker with the viewer's initials, after the name in the DOM.
  expect(own).toMatch(/<li aria-current="step"[^>]*><span[^>]*><span[^>]*>Approved<\/span>/);
  expect(own).toContain('data-marker="your-turn"');
  expect(own).toContain('>NS</span>');
  expect(text(own)).toContain('(your turn)');
  const review = renderToStaticMarkup(<RunStepper views={stepperFor('completed_pending_review', {hasPlan: true, approved: true, executed: true, testsPassed: true})} holders={holders} />);
  expect(review).toContain('data-marker="their-turn"');
  expect(review).toContain('>PR</span>');
  expect(text(review)).toContain('(waiting for Priya Rao (reviewer))');
  // Stage numbers come from a CSS counter (never part of the text) and nothing pulses.
  expect(review).toContain('[counter-reset:stage]');
  expect(review).toContain('before:content-[counter(stage)]');
  expect(review).not.toMatch(/animate-pulse|animate-ping/);
});

const result = (id: string, exit: number, status: string, origin: string) => ({
  id, kind: 'test', language: 'python', argv: ['python', '-m', 'unittest'], exit_code: exit, stdout: '', stderr: '', status,
  evidence_origin: origin, duration_seconds: 1.234, container_removed: true,
});
const executed = (origin: string) => ({status: 'test_failed', details: {
  execution: {commands: [result('python.test', 0, 'passed', origin), result('javascript.test', 1, 'failed', origin)]}, commands: [],
}}) as unknown as CodingRun;

it('never colours a test double result as a pass or a fail and aligns kind, time and origin', () => {
  const double = renderToStaticMarkup(<CodingTestsPanel run={executed('offline_test_double')} />);
  expect(double).toContain('python.test: passed · exit code 0');
  expect(double).not.toMatch(/text-(emerald|rose)-300|bg-\[#14532d\]|bg-\[#7f1d1d\]/);
  expect(text(double)).toContain('exit 0, offline test double');
  expect(text(double)).toContain('offline test double (stand-in)');
  expect(text(double)).toContain('Recorded by: offline test double.');
  expect(text(double)).toContain('1.2 s');
  expect(double).toContain('<span class="sr-only">Evidence origin: </span>');
  const container = renderToStaticMarkup(<CodingTestsPanel run={executed('actual_container_execution')} />);
  expect(container).toMatch(/text-emerald-300">python\.test: passed · exit code 0</);
  expect(container).toMatch(/text-rose-300">javascript\.test: failed · exit code 1</);
  expect(container).toContain('>exit 1</span>');
  expect(text(container)).not.toContain('stand-in');
  // The activity summary follows the same rule.
  expect(renderToStaticMarkup(<ExecutionSummary run={executed('offline_test_double')} />)).not.toMatch(/text-(emerald|rose)-300/);
  expect(text(renderToStaticMarkup(<ExecutionSummary run={executed('offline_test_double')} />))).toContain('not container evidence');
  expect(renderToStaticMarkup(<ExecutionSummary run={executed('actual_container_execution')} />)).toContain('text-rose-300');
});

it('shows a digest in 4-character groups with Copy, and says when none is recorded', () => {
  const html = renderToStaticMarkup(<Digest value="0123456789abcdef" label="approval digest" />);
  expect(html.match(/<span[^>]*>[0-9a-f]{4}<\/span>/g)).toHaveLength(4);
  expect(html.match(/<wbr\/>/g)).toHaveLength(3);
  expect(text(html)).toContain('0123456789abcdef');
  expect(html).toContain('aria-label="Copy approval digest"');
  expect(renderToStaticMarkup(<Digest value={null} label="approval digest" />)).toContain('Not recorded');
});
