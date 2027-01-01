// WS15 step B, frontend S-10.1 (architecture A-20; packet P10 with Amendments A and B): the run page
// shows a stacked run's base (the Source suffix, the "Stacked base" and "Stack digest" facts and the
// Files tab's "stacked from" marks), the focus monitor's notice, the intent-gap report for the run's
// owner and reviewer, and tones an accepted run by its evidence origin (A-26 D-B40). Static renders
// with server-shaped seeds, pure helpers, source pins for the page's wiring (its run loads in
// effects, which a static render does not run; B-7) and a stubbed fetch. No jsdom, no server, no
// model and no browser here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { FilesView, stackedFrom } from './components/coding/FilesView';
import { AgentIdentity } from './components/coding/RunActivity';
import { RunFocusNotice, nextFocusView } from './components/coding/RunFocusNotice';
import { statusTone } from './components/coding/runTurns';
import { toneBox } from './components/coding/ui';
import { CodingEvidence, STACKED_CONTEXT_NOTE } from './components/editor/CodingEvidence';
import { sendReason } from './components/specs/StoryActionDialog';
import {
  FOCUS_NOTE,
  LOWER_BOUND_NOTE,
  OPEN_SPEC_TAB,
  REPORT_GAP,
  focusDecisionText,
  stackRunText,
  stackedSourceSuffix,
} from './components/specs/stepB';
import { storiesText } from './components/tasks/doneGround';
import { intentGapOffered, intentGapShown } from './pages/CodingPage';
import { setApiBaseUrl } from './services/api';
import { codingApi, normalizeRunFocus } from './services/coding';
import { CODING_RUN_STATUSES, type CodingRun, type StackRecord } from './types/coding';
import type { RunFocus } from './types/specs';
import type { DoneGroundOption } from './types/tasks';

const API = 'http://coding-b-api.test/api/v1';
const decode = (html: string) =>
  html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ''));
/** A source file under src/, read as text, with LF line ends (the pattern of src/terminalPanel.test.tsx:43). */
const source = (file: string) => readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), file), 'utf8').replace(/\r\n/g, '\n');
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
/** The success colour's markers: never on a stacked base, a "stacked from" mark, a stack digest or the notice (A-26 CR-6 b). */
const GREEN = /emerald|green-|success/;
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
type Init = RequestInit & { headers: Headers };
const fetchStub = (...answers: (() => Response | Promise<Response>)[]) => {
  const queue = [...answers];
  return vi.fn((_url: string, _init?: RequestInit) => {
    const next = queue.length > 1 ? queue.shift()! : queue[0];
    return Promise.resolve().then(next);
  });
};
const sent = (fetcher: ReturnType<typeof fetchStub>, index = 0) => {
  const [url, init] = fetcher.mock.calls[index] as [string, Init];
  return {
    url,
    method: init.method ?? 'GET',
    key: init.headers.get('Idempotency-Key'),
    contentType: init.headers.get('Content-Type'),
    body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
  };
};

beforeEach(() => setApiBaseUrl(API));
afterEach(() => {
  vi.unstubAllGlobals();
  setApiBaseUrl('');
});

// ---------------------------------------------------------------- seeds (the server's shapes)

const COMMIT = '0c88d7e1f2a3b4c5d6e7f8091a2b3c4d5e6f7081';
/** A run without a stack, with a plan, its digest and a diff, and no date field (B-18; the capture's seed). */
const RUN = {
  id: 'run-b2c3d4e5f6a7',
  revision: 7,
  owner_id: 'owner-1',
  reviewer_id: 'reviewer-1',
  status: 'completed_pending_review',
  details: {
    assignment: {
      task_ref: 'task:task-1',
      repository_id: 'stacking',
      task_id: 'task-1',
      goal: 'Add subtraction.',
      write_paths: ['calc/sub.py', 'tests/test_sub.py'],
      model_attempt_budget: 2,
    },
    attempt_number: 1,
    policy_sha256: '1'.repeat(64),
    agent: { id: 'builder-dev', version: '1.0.0', supervisor: 'operator', registry_status: 'local_development_stand_in' },
    model: { provider: 'gemini', model: 'fixture-model', version: 'declared' },
    resolved_model: null,
    model_attempts: 1,
    tokens_used: 1200,
    cost: null,
    snapshot: {
      commit: COMMIT,
      sha256: '2'.repeat(64),
      files: { 'calc/add.py': 'def add(a, b):\n    return a + b\n', 'README.md': '# Calculator\n' },
      detected_languages: { 'calc/add.py': 'python' },
    },
    commands: [],
    runtime_class: 'runc',
    plan: {
      summary: 'Add a subtraction function and its test.',
      steps: ['Create calc/sub.py.', 'Create tests/test_sub.py.'],
      risks: [],
      changes: [
        { path: 'calc/sub.py', content: 'def sub(a, b):\n    return a - b\n', action: 'create' },
        { path: 'tests/test_sub.py', content: 'from calc.sub import sub\n\nassert sub(3, 1) == 2\n', action: 'create' },
      ],
    },
    plan_sha256: '3'.repeat(64),
    diff:
      '--- a/calc/sub.py\n+++ b/calc/sub.py\n@@ -0,0 +1,2 @@\n+def sub(a, b):\n+    return a - b\n'
      + '--- a/tests/test_sub.py\n+++ b/tests/test_sub.py\n@@ -0,0 +1,3 @@\n+from calc.sub import sub\n+\n+assert sub(3, 1) == 2\n',
    events: [],
    independent_validation: { authority: 'PARIKSHAK', status: 'pending' },
    canonical_evidence: { authority: 'BUCKET', status: 'not_submitted' },
    pmc_closure: 'not_performed',
  },
} as unknown as CodingRun;

type StackFiles = StackRecord['runs'][number]['files'];
/** One stack entry (spec-stack/1): an accepted dependency run with its four digests and its files. */
const entry = (story_key: string, run_id: string, files: StackFiles) => ({
  story_key,
  epic_key: 'E-1',
  run_id,
  owner_id: 'owner-1',
  story_sha256: '5'.repeat(64),
  plan_sha256: '6'.repeat(64),
  candidate_sha256: '7'.repeat(64),
  reviewed_evidence_sha256: '8'.repeat(64),
  evidence_origin: 'offline_test_double',
  files,
});
/** S-1.1 changed calc/add.py (its README.md change was already in the commit); S-1.2 created calc/mul.py. */
const STACK: StackRecord = {
  schema: 'spec-stack/1',
  commit: COMMIT,
  base_sha256: '2'.repeat(64),
  runs: [
    entry('S-1.1', 'run-a1b2c3d4e5f6', [
      { path: 'calc/add.py', action: 'modify', result: 'applied', sha256: '9'.repeat(64) },
      { path: 'README.md', action: 'modify', result: 'already_present', sha256: 'a'.repeat(64) },
    ]),
    entry('S-1.2', 'run-c3d4e5f6a7b8', [{ path: 'calc/mul.py', action: 'create', result: 'applied', sha256: 'b'.repeat(64) }]),
  ],
  bytes: 160,
};
const STACK_SHA = 'd'.repeat(64);
/** A stacked run with the default plan (its stack digest recorded), another plan, or none (`null`: before planning). */
const stackedRun = (stack: StackRecord, plan: Record<string, unknown> | null = { ...RUN.details.plan, stack_sha256: STACK_SHA }) =>
  ({
    ...RUN,
    details: {
      ...RUN.details,
      snapshot: {
        ...RUN.details.snapshot,
        sha256: 'c'.repeat(64),
        files: {
          'calc/add.py': 'def add(a, b):\n    return float(a) + float(b)\n',
          'calc/mul.py': 'def mul(a, b):\n    return a * b\n',
          'README.md': '# Calculator\n',
        },
        stack,
      },
      plan: plan ?? undefined,
    },
  }) as unknown as CodingRun;
const STACKED = stackedRun(STACK);
// Both stacked runs were accepted on the offline test double, so each entry names it (D-B108).
const STACK_RUN_TEXT =
  "The pinned commit plus Builder's copy of the accepted changes of S-1.1 (run run-a1b2, offline test double) and S-1.2 (run run-c3d4, offline test double). Nothing was written to the repository.";

/** The markup of one file row of the Files tab. */
const row = (html: string, path: string) => html.match(new RegExp(`<li data-path="${path.replace(/[.]/g, '\\.')}"[^>]*>.*?</li>`))?.[0] ?? '';
/** One fact of the Evidence tab's metadata, from its <div> to its </dd></div>. */
const fact = (html: string, label: string) => html.match(new RegExp(`<div class="[^"]*"><dt class="text-surface-400">${label}</dt>.*?</dd></div>`))?.[0] ?? '';

// The markup of today's components for a run without a stack (A-26 CR-29 c, P10 Amendment B-18):
// rendered once from the unedited components, before any planned component changed, into
// .scratch/plan-2026-12-24-ws15-step-b/verify/p10-before-markup.json, and pasted here as literals.
// Never regenerate them from the edited components.
const BEFORE_CODING_EVIDENCE =
  '<div class="space-y-5 text-sm"><section aria-label="Run metadata">'
  + '<dl class="grid gap-x-6 gap-y-3 sm:grid-cols-2"><div class="min-w-0"><dt class="text-surface-400">Agent</dt>'
  + '<dd class="mt-0.5 min-w-0 break-words text-surface-100"><span class="font-mono text-[13px]">builder-dev</span>'
  + ', version 1.0.0</dd></div><div class="min-w-0"><dt class="text-surface-400">Model (declared)</dt>'
  + '<dd class="mt-0.5 min-w-0 break-words text-surface-100"><span class="font-mono text-[13px]">'
  + 'gemini/fixture-model</span>, version declared</dd></div><div class="min-w-0"><dt class="text-surface-400">'
  + 'Provider-reported model</dt><dd class="mt-0.5 min-w-0 break-words text-surface-100">Not reported</dd></div>'
  + '<div class="min-w-0"><dt class="text-surface-400">Model attempts</dt>'
  + '<dd class="mt-0.5 min-w-0 break-words text-surface-100"><span class="tabular-nums">1 of 2</span></dd></div>'
  + '<div class="min-w-0"><dt class="text-surface-400">Tokens</dt>'
  + '<dd class="mt-0.5 min-w-0 break-words text-surface-100"><span class="tabular-nums">1200</span></dd></div>'
  + '<div class="min-w-0"><dt class="text-surface-400">Cost</dt>'
  + '<dd class="mt-0.5 min-w-0 break-words text-surface-100"><span class="tabular-nums">Not reported</span></dd>'
  + '</div><div class="min-w-0"><dt class="text-surface-400">Repository commit</dt>'
  + '<dd class="mt-0.5 min-w-0 break-words text-surface-100"><span class="font-mono text-[13px] break-all">'
  + '0c88d7e1f2a3b4c5d6e7f8091a2b3c4d5e6f7081</span></dd></div><div class="min-w-0"><dt class="text-surface-400">'
  + 'Detected source languages</dt><dd class="mt-0.5 min-w-0 break-words text-surface-100">python</dd></div>'
  + '<div class="min-w-0"><dt class="text-surface-400">State</dt>'
  + '<dd class="mt-0.5 min-w-0 break-words text-surface-100">Tests passed \u00b7 review required</dd></div>'
  + '<div class="min-w-0"><dt class="text-surface-400">Isolation runtime</dt>'
  + '<dd class="mt-0.5 min-w-0 break-words text-surface-100">runc</dd></div><div class="min-w-0 sm:col-span-2">'
  + '<dt class="text-surface-400">Operator policy digest</dt>'
  + '<dd class="mt-0.5 min-w-0 break-words text-surface-100">'
  + '<span class="inline-flex max-w-full flex-wrap items-baseline gap-x-3 gap-y-1">'
  + '<span data-digest="1111111111111111111111111111111111111111111111111111111111111111" class="min-w-0 font-mono '
  + 'text-[13px] text-surface-100"><span class="mr-[0.4em]">1111</span><wbr/><span class="mr-[0.4em]">1111</span>'
  + '<wbr/><span class="mr-[0.4em]">1111</span><wbr/><span class="mr-[0.4em]">1111</span><wbr/>'
  + '<span class="mr-[0.4em]">1111</span><wbr/><span class="mr-[0.4em]">1111</span><wbr/><span class="mr-[0.4em]">'
  + '1111</span><wbr/><span class="mr-[0.4em]">1111</span><wbr/><span class="mr-[0.4em]">1111</span><wbr/>'
  + '<span class="mr-[0.4em]">1111</span><wbr/><span class="mr-[0.4em]">1111</span><wbr/><span class="mr-[0.4em]">'
  + '1111</span><wbr/><span class="mr-[0.4em]">1111</span><wbr/><span class="mr-[0.4em]">1111</span><wbr/>'
  + '<span class="mr-[0.4em]">1111</span><wbr/><span>1111</span></span>'
  + '<button type="button" aria-label="Copy operator policy digest" class="inline-flex shrink-0 items-center gap-1 '
  + 'rounded-sm text-sm font-medium text-brand-300 underline-offset-2 hover:underline">'
  + '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" '
  + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide '
  + 'lucide-copy h-3.5 w-3.5" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect>'
  + '<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path></svg>Copy</button>'
  + '<span role="status" class="sr-only"></span></span></dd></div><div class="min-w-0 sm:col-span-2">'
  + '<dt class="text-surface-400">Source snapshot digest</dt>'
  + '<dd class="mt-0.5 min-w-0 break-words text-surface-100">'
  + '<span class="inline-flex max-w-full flex-wrap items-baseline gap-x-3 gap-y-1">'
  + '<span data-digest="2222222222222222222222222222222222222222222222222222222222222222" class="min-w-0 font-mono '
  + 'text-[13px] text-surface-100"><span class="mr-[0.4em]">2222</span><wbr/><span class="mr-[0.4em]">2222</span>'
  + '<wbr/><span class="mr-[0.4em]">2222</span><wbr/><span class="mr-[0.4em]">2222</span><wbr/>'
  + '<span class="mr-[0.4em]">2222</span><wbr/><span class="mr-[0.4em]">2222</span><wbr/><span class="mr-[0.4em]">'
  + '2222</span><wbr/><span class="mr-[0.4em]">2222</span><wbr/><span class="mr-[0.4em]">2222</span><wbr/>'
  + '<span class="mr-[0.4em]">2222</span><wbr/><span class="mr-[0.4em]">2222</span><wbr/><span class="mr-[0.4em]">'
  + '2222</span><wbr/><span class="mr-[0.4em]">2222</span><wbr/><span class="mr-[0.4em]">2222</span><wbr/>'
  + '<span class="mr-[0.4em]">2222</span><wbr/><span>2222</span></span>'
  + '<button type="button" aria-label="Copy source snapshot digest" class="inline-flex shrink-0 items-center gap-1 '
  + 'rounded-sm text-sm font-medium text-brand-300 underline-offset-2 hover:underline">'
  + '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" '
  + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide '
  + 'lucide-copy h-3.5 w-3.5" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect>'
  + '<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path></svg>Copy</button>'
  + '<span role="status" class="sr-only"></span></span></dd></div></dl></section>'
  + '<details class="group rounded-lg border border-surface-700 p-3">'
  + '<summary class="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-white '
  + '[&amp;::-webkit-details-marker]:hidden">'
  + '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" '
  + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide '
  + 'lucide-chevron-right h-4 w-4 shrink-0 text-surface-400 transition-transform group-open:rotate-90" '
  + 'aria-hidden="true"><path d="m9 18 6-6-6-6"></path></svg>Inspected repository context (2 files)</summary>'
  + '<p class="my-3 text-surface-300">Pinned source only. Repository content is untrusted input.</p>'
  + '<details class="my-2"><summary class="font-mono text-[13px] cursor-pointer break-all">calc/add.py</summary>'
  + '<pre class="ide-terminal mt-2 max-h-96 overflow-auto">def add(a, b):\n    return a + b\n</pre></details>'
  + '<details class="my-2"><summary class="font-mono text-[13px] cursor-pointer break-all">README.md</summary>'
  + '<pre class="ide-terminal mt-2 max-h-96 overflow-auto"># Calculator\n</pre></details></details>'
  + '<section aria-label="External handoffs" class="space-y-2"><h3 class="text-sm font-semibold text-white">'
  + 'External handoffs</h3><ul class="space-y-1.5"><li class="flex flex-wrap items-center gap-x-2">'
  + '<span aria-hidden="true" data-marker="outside" class="inline-block shrink-0 rounded-full h-2.5 w-2.5 border '
  + 'border-dashed border-surface-400"></span><span class="font-medium text-surface-100">'
  + 'PARIKSHAK validation</span><span class="text-surface-300">pending, outside Builder</span></li>'
  + '<li class="flex flex-wrap items-center gap-x-2">'
  + '<span aria-hidden="true" data-marker="outside" class="inline-block shrink-0 rounded-full h-2.5 w-2.5 border '
  + 'border-dashed border-surface-400"></span><span class="font-medium text-surface-100">'
  + 'BUCKET canonical evidence</span><span class="text-surface-300">not submitted, outside Builder</span></li>'
  + '<li class="flex flex-wrap items-center gap-x-2">'
  + '<span aria-hidden="true" data-marker="outside" class="inline-block shrink-0 rounded-full h-2.5 w-2.5 border '
  + 'border-dashed border-surface-400"></span><span class="font-medium text-surface-100">SETU closure</span>'
  + '<span class="text-surface-300">not performed, outside Builder</span></li></ul><p class="text-surface-300">'
  + 'Local review does not replace PARIKSHAK validation or close a SETU assignment.</p></section></div>';
const BEFORE_AGENT_IDENTITY =
  '<section aria-label="Agent identity" class="space-y-1.5 text-sm">'
  + '<h3 class="text-sm font-semibold text-white flex items-center gap-2">'
  + '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" '
  + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide '
  + 'lucide-bot h-4 w-4 text-surface-400" aria-hidden="true"><path d="M12 8V4H8"></path>'
  + '<rect width="16" height="12" x="4" y="8" rx="2"></rect><path d="M2 14h2"></path><path d="M20 14h2"></path>'
  + '<path d="M15 13v2"></path><path d="M9 13v2"></path></svg>Agent identity</h3><p class="break-words">'
  + '<span class="font-mono text-[13px]">builder-dev@1.0.0</span> <span class="text-surface-300">'
  + '(local development stand in)</span></p><p class="text-surface-300">Supervisor: operator</p>'
  + '<p class="break-words text-surface-300">Model: <span class="font-mono text-[13px]">gemini/fixture-model</span>'
  + ', declared version declared</p><p class="break-words text-surface-300">'
  + 'Provider-reported model: Not reported</p><p class="break-all text-surface-300">'
  + 'Source: <span class="font-mono text-[13px]">stacking@0c88d7e1f2a3</span></p></section>';
const BEFORE_FILES_VIEW =
  '<section aria-label="Run file scope" class="space-y-3 text-sm"><p class="text-surface-200">'
  + '2 files pinned for reading \u00b7 2 permitted to change \u00b7 2 in the proposed change</p>'
  + '<p class="text-sm text-surface-400">'
  + 'Read scope: files pinned when the repository was inspected. Write scope: files this run may change, chosen at '
  + 'intake. Changed files are highlighted with their +/\u2212 line counts from the proposed diff.</p>'
  + '<ul aria-label="Repository files" class="space-y-0.5"><li class="min-w-0">'
  + '<p class="flex min-w-0 items-center gap-2 px-2 py-1 text-surface-300">'
  + '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" '
  + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide '
  + 'lucide-folder h-4 w-4 shrink-0 text-surface-400" aria-hidden="true">'
  + '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 '
  + '2v13a2 2 0 0 0 2 2Z"></path></svg><span class="font-mono text-[13px] break-all">calc/</span></p>'
  + '<ul aria-label="calc/" class="ml-3 space-y-0.5 border-l border-surface-800 pl-2">'
  + '<li data-path="calc/add.py" class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-md border-l-2 '
  + 'px-2 py-1 border-transparent">'
  + '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" '
  + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide '
  + 'lucide-file-code2 h-4 w-4 shrink-0 text-surface-400" aria-hidden="true">'
  + '<path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4"></path><path d="M14 2v4a2 2 0 0 0 2 2h4"></path>'
  + '<path d="m5 12-3 3 3 3"></path><path d="m9 18 3-3-3-3"></path></svg>'
  + '<span class="font-mono text-[13px] min-w-0 break-all text-surface-200">add.py</span>'
  + '<span class="text-surface-400">read-only</span></li>'
  + '<li data-path="calc/sub.py" data-changed="true" class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 '
  + 'rounded-md border-l-2 px-2 py-1 border-brand-500 bg-brand-500/10">'
  + '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" '
  + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide '
  + 'lucide-file-code2 h-4 w-4 shrink-0 text-surface-400" aria-hidden="true">'
  + '<path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4"></path><path d="M14 2v4a2 2 0 0 0 2 2h4"></path>'
  + '<path d="m5 12-3 3 3 3"></path><path d="m9 18 3-3-3-3"></path></svg>'
  + '<span class="font-mono text-[13px] min-w-0 break-all font-semibold text-white">sub.py</span>'
  + '<span class="text-surface-400">write \u00b7 not in the snapshot</span><span class="font-semibold text-white">'
  + 'changed (create)</span><span class="font-mono text-[13px] whitespace-nowrap"><span class="text-emerald-300">'
  + '+2</span> <span class="text-rose-300">\u22120</span></span>'
  + '<button type="button" class="text-brand-300 underline-offset-2 hover:underline">Show in diff</button></li>'
  + '</ul></li><li class="min-w-0"><p class="flex min-w-0 items-center gap-2 px-2 py-1 text-surface-300">'
  + '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" '
  + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide '
  + 'lucide-folder h-4 w-4 shrink-0 text-surface-400" aria-hidden="true">'
  + '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 '
  + '2v13a2 2 0 0 0 2 2Z"></path></svg><span class="font-mono text-[13px] break-all">tests/</span></p>'
  + '<ul aria-label="tests/" class="ml-3 space-y-0.5 border-l border-surface-800 pl-2">'
  + '<li data-path="tests/test_sub.py" data-changed="true" class="flex min-w-0 flex-wrap items-center gap-x-2 '
  + 'gap-y-1 rounded-md border-l-2 px-2 py-1 border-brand-500 bg-brand-500/10">'
  + '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" '
  + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide '
  + 'lucide-file-code2 h-4 w-4 shrink-0 text-surface-400" aria-hidden="true">'
  + '<path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4"></path><path d="M14 2v4a2 2 0 0 0 2 2h4"></path>'
  + '<path d="m5 12-3 3 3 3"></path><path d="m9 18 3-3-3-3"></path></svg>'
  + '<span class="font-mono text-[13px] min-w-0 break-all font-semibold text-white">test_sub.py</span>'
  + '<span class="text-surface-400">write \u00b7 not in the snapshot</span><span class="font-semibold text-white">'
  + 'changed (create)</span><span class="font-mono text-[13px] whitespace-nowrap"><span class="text-emerald-300">'
  + '+3</span> <span class="text-rose-300">\u22120</span></span>'
  + '<button type="button" class="text-brand-300 underline-offset-2 hover:underline">Show in diff</button></li>'
  + '</ul></li><li data-path="README.md" class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-md '
  + 'border-l-2 px-2 py-1 border-transparent">'
  + '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" '
  + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide '
  + 'lucide-file-code2 h-4 w-4 shrink-0 text-surface-400" aria-hidden="true">'
  + '<path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4"></path><path d="M14 2v4a2 2 0 0 0 2 2h4"></path>'
  + '<path d="m5 12-3 3 3 3"></path><path d="m9 18 3-3-3-3"></path></svg>'
  + '<span class="font-mono text-[13px] min-w-0 break-all text-surface-200">README.md</span>'
  + '<span class="text-surface-400">read-only</span></li></ul></section>';

// ---------------------------------------------------------------- AC-1: the stacked base

describe('S-10.1 AC-1: a stacked run shows its base, its stories and runs, and the stacked files', () => {
  it('names the stacked stories after the Source commit, in the Activity identity and on the page', () => {
    expect(stackedSourceSuffix(STACK)).toBe(' + S-1.1, S-1.2 (stacked)');
    const html = renderToStaticMarkup(<AgentIdentity run={STACKED} />);
    expect(html).toContain('<p class="break-all text-surface-300">Source: <span class="font-mono text-[13px]">stacking@0c88d7e1f2a3 + S-1.1, S-1.2 (stacked)</span></p>');
    expect(html).not.toMatch(GREEN);
    // The page's Source item (its run loads in effects, so the item is pinned as source text, B-7 b).
    expect(source('pages/CodingPage.tsx')).toContain(
      '<ContextItem label="Source"><span className={`${codeClass} break-all text-surface-100`}>{run.details.assignment.repository_id}@{run.details.snapshot.commit.slice(0, 12)}{stackedSourceSuffix(run.details.snapshot.stack)}</span></ContextItem>',
    );
  });

  it('shows the Stacked base and Stack digest facts after the commit facts, never green', () => {
    expect(stackRunText(STACK)).toBe(STACK_RUN_TEXT);
    const html = renderToStaticMarkup(<CodingEvidence run={STACKED} />);
    const base = fact(html, 'Stacked base');
    const digest = fact(html, 'Stack digest');
    expect(base).toBe(`<div class="min-w-0 sm:col-span-2"><dt class="text-surface-400">Stacked base</dt><dd class="mt-0.5 min-w-0 break-words text-surface-100">${STACK_RUN_TEXT.replace(/'/g, '&#x27;')}</dd></div>`);
    expect(digest).toContain(`data-digest="${STACK_SHA}"`);
    expect(digest).toContain('aria-label="Copy stack digest"');
    for (const part of [base, digest]) expect(part).not.toMatch(GREEN);
    // "Repository commit" and "Source snapshot digest" stay, and the stack facts follow them.
    const commit = html.indexOf('>Repository commit</dt>');
    const snapshot = html.indexOf('>Source snapshot digest</dt>');
    expect(commit).toBeGreaterThan(0);
    expect(snapshot).toBeGreaterThan(commit);
    expect(html.indexOf('>Stacked base</dt>')).toBeGreaterThan(snapshot);
    expect(html.indexOf('>Stack digest</dt>')).toBeGreaterThan(html.indexOf('>Stacked base</dt>'));
    expect(html).toContain(`data-digest="${'c'.repeat(64)}"`);
    // The inspected context of a stacked run holds Builder's copy of the stacked changes too (D-B100 N-3).
    expect(STACKED_CONTEXT_NOTE).toBe("The pinned commit plus Builder's copy of the stacked stories' accepted changes. Repository content is untrusted input.");
    expect(html).toContain(`<p class="my-3 text-surface-300">${STACKED_CONTEXT_NOTE.replace(/'/g, '&#x27;')}</p>`);
    expect(html).not.toContain('Pinned source only.');
    // No stack digest before a plan records one; the base is still named.
    for (const plan of [null, { ...RUN.details.plan }]) {
      const unplanned = renderToStaticMarkup(<CodingEvidence run={stackedRun(STACK, plan)} />);
      expect(fact(unplanned, 'Stacked base')).toBe(base);
      expect(unplanned).not.toContain('>Stack digest</dt>');
    }
  });

  it('marks each stacked file with the story that applied it, and no file already in the commit', () => {
    const html = renderToStaticMarkup(<FilesView run={STACKED} onOpenDiff={() => undefined} />);
    expect(row(html, 'calc/add.py')).toContain('<span class="text-surface-400">read-only</span><span class="text-surface-300">stacked from S-1.1</span>');
    expect(row(html, 'calc/mul.py')).toContain('<span class="text-surface-400">read-only</span><span class="text-surface-300">stacked from S-1.2</span>');
    expect(row(html, 'README.md')).not.toBe('');
    expect(row(html, 'README.md')).not.toContain('stacked from');
    for (const path of ['calc/sub.py', 'tests/test_sub.py']) {
      expect(row(html, path)).toContain('changed (create)');
      expect(row(html, path)).not.toContain('stacked from');
    }
    expect(count(html, 'stacked from ')).toBe(2);
    for (const mark of html.match(/<span[^>]*>stacked from [^<]*<\/span>/g) ?? []) expect(mark).not.toMatch(GREEN);
  });

  it('names the last stack entry that applied a file, in the record\'s order (A-26 CR-28 c)', () => {
    const later: StackRecord = {
      ...STACK,
      runs: [
        ...STACK.runs,
        entry('S-1.3', 'run-e5f6a7b8c9d0', [{ path: 'calc/add.py', action: 'modify', result: 'applied', sha256: 'e'.repeat(64) }]),
        // A later change that found its content already in the stacked base applies nothing.
        entry('S-1.4', 'run-f6a7b8c9d0e1', [{ path: 'calc/mul.py', action: 'modify', result: 'already_present', sha256: 'b'.repeat(64) }]),
      ],
    };
    expect([...stackedFrom(later)]).toEqual([['calc/add.py', 'S-1.3'], ['calc/mul.py', 'S-1.2']]);
    const html = renderToStaticMarkup(<FilesView run={stackedRun(later)} />);
    expect(row(html, 'calc/add.py')).toContain('stacked from S-1.3');
    expect(row(html, 'calc/add.py')).not.toContain('stacked from S-1.1');
    expect(row(html, 'calc/mul.py')).toContain('stacked from S-1.2');
    expect(count(html, 'stacked from ')).toBe(2);
    // A Map, read defensively: a path named like an Object property never matches, and a missing record gives none.
    expect(stackedFrom(STACK).get('constructor')).toBeUndefined();
    expect(stackedFrom(STACK).has('toString')).toBe(false);
    for (const record of [null, undefined, { ...STACK, runs: 'S-1.1' }, { ...STACK, runs: [{ story_key: 'S-1.1' }] }])
      expect(stackedFrom(record as unknown as StackRecord).size).toBe(0);
  });
});

// ---------------------------------------------------------------- AC-3: a run without a stack is unchanged

describe('S-10.1 AC-3: a run without a stack or a recommendation renders exactly as before the edit', () => {
  it('matches the markup captured from the unedited components (A-26 CR-29 c)', () => {
    expect(renderToStaticMarkup(<CodingEvidence run={RUN} />)).toBe(BEFORE_CODING_EVIDENCE);
    expect(renderToStaticMarkup(<AgentIdentity run={RUN} />)).toBe(BEFORE_AGENT_IDENTITY);
    expect(renderToStaticMarkup(<FilesView run={RUN} onOpenDiff={() => undefined} />)).toBe(BEFORE_FILES_VIEW);
  });

  it('treats an empty stack record as no stack, whatever the plan records', () => {
    const plain = {
      ...RUN,
      details: { ...RUN.details, snapshot: { ...RUN.details.snapshot, stack: { ...STACK, runs: [] } }, plan: { ...RUN.details.plan, stack_sha256: STACK_SHA } },
    } as CodingRun;
    expect(stackedSourceSuffix(plain.details.snapshot.stack)).toBe('');
    expect(stackRunText(plain.details.snapshot.stack)).toBeNull();
    expect(renderToStaticMarkup(<CodingEvidence run={plain} />)).toBe(BEFORE_CODING_EVIDENCE);
    expect(renderToStaticMarkup(<AgentIdentity run={plain} />)).toBe(BEFORE_AGENT_IDENTITY);
    expect(renderToStaticMarkup(<FilesView run={plain} onOpenDiff={() => undefined} />)).toBe(BEFORE_FILES_VIEW);
  });

  it('renders no focus notice without a view (no wrapper)', () => {
    expect(renderToStaticMarkup(<StaticRouter location="/coding"><RunFocusNotice run={RUN} actorName={(id) => id} /></StaticRouter>)).toBe('');
  });
});

// ---------------------------------------------------------------- AC-2: the focus monitor's notice

const NOTE = 'It is a recommendation only: nothing changes until a person decides.';
const DIRECT_VIEW = {
  schema: 'spec-focus/1',
  enabled: true,
  rules_version: '2026-12-24.1',
  run_id: 'run-b2c3d4e5f6a7',
  kind: 'direct',
  applies: true,
  reason: null,
  recommendation: {
    action: 'switch_track',
    track: 'light',
    text: "This run looks larger than one agent should handle. Builder's focus monitor recommends the Light spec track.",
  },
  suggested_reason:
    'The focus monitor recommended the Light spec track after run run-b2c3: The plan changes 9 files (more than 8); The plan changes 1 public-interface files.',
  actions: ['switch_track'],
  signals: [
    { code: 'many_files', value: 9, threshold: 8, text: 'The plan changes 9 files (more than 8).' },
    { code: 'public_interface', value: 1, threshold: null, text: 'The plan changes a public interface: api/routes.py.' },
  ],
  facts: { changed_files: 9, modules: 2 },
  note: NOTE,
  decision: null,
  spec: null,
};
const CONTEXT_SHARE = {
  code: 'context_share',
  value: 0.42,
  threshold: 0.35,
  text: 'The model context used at least 42% of its 160,000-byte limit (the task block is not counted).',
};
const STORY_VIEW = {
  ...DIRECT_VIEW,
  kind: 'story',
  recommendation: { action: 'split_story', track: null, text: "Builder's focus monitor recommends splitting story S-1.2." },
  suggested_reason: null,
  actions: ['split_story'],
  signals: [{ code: 'failed_runs', value: 3, threshold: 2, text: 'The last 3 runs of this story did not succeed.' }],
};
const OFF_VIEW = { enabled: false, kind: null, rules_version: null, reason: { code: 'focus_monitor_off', text: 'The focus monitor is switched off on this server.' } };
const actorName = (id: string) => (id === 'owner-1' ? 'you' : `account ${id.slice(0, 8)}`);
const notice = (raw: unknown) =>
  renderToStaticMarkup(<StaticRouter location="/coding"><RunFocusNotice run={RUN} actorName={actorName} seed={normalizeRunFocus(raw)} /></StaticRouter>);
const OPEN_TAG = (tone: string) => `<div class="shrink-0 border-b border-surface-800 p-3"><div role="status" data-testid="run-focus-notice" class="rounded-md border p-3 text-sm ${tone}">`;

describe('S-10.1 AC-2: the run page shows the monitor’s recommendation while it applies, and nothing otherwise', () => {
  it('shows a Direct run’s recommendation, its signals with paths, the note and the Spec tab link, in the warning tone', () => {
    const html = notice(DIRECT_VIEW);
    expect(html.startsWith(OPEN_TAG(toneBox.warning))).toBe(true);
    expect(html).toContain('<p class="break-words">This run looks larger than one agent should handle. Builder&#x27;s focus monitor recommends the Light spec track.</p>');
    expect(html).toContain('<ul class="mt-2 list-disc space-y-1 pl-5"><li class="break-words">The plan changes 9 files (more than 8).</li><li class="break-words">The plan changes a public interface: api/routes.py.</li></ul>');
    expect(html).toContain(`<p class="mt-2">${FOCUS_NOTE}</p>`);
    expect(FOCUS_NOTE).toBe(NOTE);
    expect(html).not.toContain(LOWER_BOUND_NOTE);
    expect(html).toContain(`<a class="mt-2 inline-block font-medium underline underline-offset-2" href="/tasks/task-1?tab=spec">${OPEN_SPEC_TAB.replace(/'/g, '&#x27;')}</a>`);
    expect(text(html)).toContain("Open this task's Spec tab");
    expect(html).not.toMatch(GREEN);
    // The order: the recommendation, the signals, the note, then the link.
    const plain = text(html);
    expect(plain.indexOf('recommends the Light spec track')).toBeLessThan(plain.indexOf('The plan changes 9 files'));
    expect(plain.indexOf('api/routes.py')).toBeLessThan(plain.indexOf(NOTE));
    expect(plain.indexOf(NOTE)).toBeLessThan(plain.indexOf("Open this task's Spec tab"));
    // Nothing of the suggested reason or the facts is shown on the run page.
    expect(plain).not.toContain('The focus monitor recommended');
  });

  it('adds the lower-bound note only when the context share fired', () => {
    const html = notice({ ...DIRECT_VIEW, signals: [...DIRECT_VIEW.signals, CONTEXT_SHARE] });
    expect(html).toContain(`<li class="break-words">${CONTEXT_SHARE.text}</li>`);
    expect(html).toContain(`<p class="mt-2">${FOCUS_NOTE}</p><p class="mt-2">${LOWER_BOUND_NOTE}</p>`);
    expect(LOWER_BOUND_NOTE).toBe('The context share is a lower bound: the task block a run sends is not stored.');
    expect(notice(STORY_VIEW)).not.toContain(LOWER_BOUND_NOTE);
  });

  it('shows a story run’s recommendation without a link (its Story link is in the run header)', () => {
    const html = notice(STORY_VIEW);
    expect(html.startsWith(OPEN_TAG(toneBox.warning))).toBe(true);
    expect(text(html)).toContain("Builder's focus monitor recommends splitting story S-1.2.");
    expect(html).toContain('<li class="break-words">The last 3 runs of this story did not succeed.</li>');
    expect(html).toContain(`<p class="mt-2">${FOCUS_NOTE}</p></div></div>`);
    expect(html).not.toContain('<a ');
    expect(html).not.toMatch(GREEN);
  });

  it('shows nothing while the monitor is off, the view does not apply, or there is no recommendation', () => {
    expect(notice(OFF_VIEW)).toBe('');
    expect(notice({ ...DIRECT_VIEW, applies: false, reason: { code: 'spec_active', text: 'This task already has an active spec.' } })).toBe('');
    expect(notice({ ...DIRECT_VIEW, recommendation: null, suggested_reason: null, signals: [] })).toBe('');
    expect(notice({ ...DIRECT_VIEW, enabled: false })).toBe('');
    expect(notice({ ...DIRECT_VIEW, kind: 'none', applies: false, recommendation: null, reason: { code: 'not_task_linked', text: 'Only a task-linked run can switch its task to a spec.' } })).toBe('');
    expect(notice(null)).toBe('');
  });

  it('shows only a recorded decision, the person’s reason inert, in the neutral tone (D-B100 N-1)', () => {
    const decision = { triage_id: 'tri-1', final_track: 'direct', reason: 'One module only; the <b>files</b> are fixtures.', created_by: 'owner-1', created_at: '2026-12-28T09:30:00Z' };
    const html = notice({ ...DIRECT_VIEW, decision });
    const line = focusDecisionText('run-b2c3d4e5f6a7', decision, 'you');
    expect(line).toBe('Decided for run run-b2c3: Direct — one agent, no spec by you: One module only; the <b>files</b> are fixtures.');
    expect(html).toBe(
      `${OPEN_TAG(toneBox.neutral)}<p class="whitespace-pre-wrap break-words">Decided for run run-b2c3: Direct — one agent, no spec by you: One module only; the &lt;b&gt;files&lt;/b&gt; are fixtures.</p></div></div>`,
    );
    expect(html).not.toContain('<b>');
    expect(html).not.toContain(FOCUS_NOTE);
    expect(notice({ ...DIRECT_VIEW, decision: { ...decision, created_by: 'mentor-99999999' } })).toContain(' by account mentor-9: ');
  });

  it('is placed above the tab bar and outside it, and loads by the run’s id and revision (B-8, B-9)', () => {
    const page = source('pages/CodingPage.tsx');
    expect(page).toContain("import { RunFocusNotice } from '../components/coding/RunFocusNotice';");
    expect(count(page, '<RunFocusNotice ')).toBe(1);
    const at = page.indexOf('<RunFocusNotice key={run.id} run={run} actorName={');
    expect(at).toBeGreaterThan(page.indexOf('</TurnBand>'));
    expect(at).toBeLessThan(page.indexOf('<div ref={tabsTop}'));
    expect(page.indexOf('<div ref={tabsTop}')).toBeLessThan(page.indexOf('data-testid="coding-tab-bar"'));
    expect(page).toContain("actorName={id => (id && id === user?.id ? 'you' : (id && nameOf(id)) || (id ? `account ${id.slice(0, 8)}` : 'an unknown account'))}");
    const component = source('components/coding/RunFocusNotice.tsx');
    expect(component).toContain('codingApi.focus(run.id, controller.signal)');
    expect(component).toContain('}, [run.id, run.revision]);');
    expect(component).toContain('.catch(() => { if (current) setView(previous => nextFocusView(previous, { ok: false })); });');
    expect(component).toContain('return () => { current = false; controller.abort(); };');
  });
});

// ---------------------------------------------------------------- D-B101: a failed re-read keeps the notice

describe('the notice keeps the view it showed when a later read fails; only a failed first load shows nothing (D-B101)', () => {
  const seeded = (view: RunFocus | null) =>
    renderToStaticMarkup(<StaticRouter location="/coding"><RunFocusNotice run={RUN} actorName={actorName} seed={view} /></StaticRouter>);

  it('leaves the view null after a failed first load, so nothing renders', () => {
    const first = nextFocusView(null, { ok: false });
    expect(first).toBeNull();
    expect(seeded(first)).toBe('');
  });

  it('keeps the view already shown when a later read fails (a lost answer after a revision change)', () => {
    const shown = normalizeRunFocus(DIRECT_VIEW);
    expect(nextFocusView(shown, { ok: false })).toBe(shown);
    // The kept view renders the notice it showed before the failed read.
    expect(notice(DIRECT_VIEW)).toContain('data-testid="run-focus-notice"');
    expect(seeded(nextFocusView(shown, { ok: false }))).toBe(notice(DIRECT_VIEW));
    // A recorded decision stays shown too.
    const decision = { triage_id: 'tri-1', final_track: 'direct', reason: 'One module only.', created_by: 'owner-1', created_at: '2026-12-28T09:30:00Z' };
    const decided = normalizeRunFocus({ ...DIRECT_VIEW, decision });
    expect(nextFocusView(decided, { ok: false })).toBe(decided);
    expect(seeded(nextFocusView(decided, { ok: false }))).toBe(notice({ ...DIRECT_VIEW, decision }));
  });

  it('replaces the view with a successful read’s answer, also with one that shows nothing', () => {
    const shown = normalizeRunFocus(DIRECT_VIEW);
    const story = normalizeRunFocus(STORY_VIEW);
    expect(nextFocusView(shown, { ok: true, view: story })).toBe(story);
    expect(seeded(nextFocusView(shown, { ok: true, view: story }))).toBe(notice(STORY_VIEW));
    const off = normalizeRunFocus(OFF_VIEW);
    expect(nextFocusView(shown, { ok: true, view: off })).toBe(off);
    expect(seeded(nextFocusView(shown, { ok: true, view: off }))).toBe('');
    expect(nextFocusView(null, { ok: true, view: story })).toBe(story);
  });

  it('settles both outcomes of the effect’s read through the helper, and a new run starts empty (source pins)', () => {
    const component = source('components/coding/RunFocusNotice.tsx');
    expect(component).toContain('export function nextFocusView(previous: RunFocus | null, outcome: FocusReadOutcome): RunFocus | null {');
    expect(component).toContain(
      '.then(next => { if (current) { setView(previous => nextFocusView(previous, { ok: true, view: next })); answered.current?.(run.id); } })',
    );
    expect(component).toContain('.catch(() => { if (current) setView(previous => nextFocusView(previous, { ok: false })); });');
    expect(count(component, 'setView(')).toBe(2);
    expect(component).not.toContain('setView(null)');
    // A new run id mounts a new notice (the page's key), which starts from no view.
    expect(component).toContain('const [view, setView] = useState<RunFocus | null>(seed ?? null);');
    expect(source('pages/CodingPage.tsx')).toContain('<RunFocusNotice key={run.id} run={run} actorName={');
  });
});

// ---------------------------------------------------------------- AC-4: the tone by evidence origin

describe('S-10.1 AC-4: an accepted run is green only on real container evidence (A-26 D-B40)', () => {
  it('tones the selected accepted run by its completion origin, and the run list neutral', () => {
    expect(statusTone('accepted_local_review', 'offline_test_double')).toEqual({ text: 'text-amber-300', waitsOn: null });
    expect(statusTone('accepted_local_review', 'offline_test_double').text).not.toMatch(/emerald/);
    expect(statusTone('accepted_local_review', 'actual_container_execution')).toEqual({ text: 'text-emerald-300', waitsOn: null });
    // The run list passes no origin: its summaries carry none.
    expect(statusTone('accepted_local_review')).toEqual({ text: 'text-surface-200', waitsOn: null });
    expect(statusTone('accepted_local_review', null)).toEqual({ text: 'text-surface-200', waitsOn: null });
    expect(statusTone('accepted_local_review', 'fixture')).toEqual({ text: 'text-surface-200', waitsOn: null });
  });

  it('keeps every other status’s tone whatever the origin says (B-11)', () => {
    const others = CODING_RUN_STATUSES.filter((status) => status !== 'accepted_local_review');
    expect(others.length).toBe(CODING_RUN_STATUSES.length - 1);
    for (const status of others) {
      const today = statusTone(status);
      for (const origin of ['actual_container_execution', 'offline_test_double', null]) expect(statusTone(status, origin)).toEqual(today);
    }
  });

  it('passes the selected run’s origin, and none in the run list (source pins, B-7 b)', () => {
    const page = source('pages/CodingPage.tsx');
    expect(page).toContain('  const tone = run ? statusTone(run.status, run.details.completion?.origin ?? null) : null;');
    expect(page).toContain('<span className={`col-start-2 ${statusTone(item.status).text}`}>{codingStatus(item.status)}</span>');
    expect(count(page, 'statusTone(')).toBe(2);
    // Both places that show the selected run's status use that tone.
    expect(page).toContain('<span className={`font-semibold ${tone.text}`}>{codingStatus(run.status)}</span>');
    expect(page).toContain('<span className={`ml-3 ${tone.text}`}>{codingStatus(run.status)}</span>');
    // The recorded review decision stays as it is (A-22 F-13).
    expect(page).toContain("  accept: { text: 'accepted', tone: 'text-emerald-300' },");
  });
});

// ---------------------------------------------------------------- AC-5: the intent-gap report

const storyRun = (overrides: { task_id?: string | null; story_key?: string | null } = {}) =>
  ({
    owner_id: 'owner-1',
    reviewer_id: 'reviewer-1',
    details: {
      assignment: { task_id: overrides.task_id === undefined ? 'task-1' : overrides.task_id },
      story_context: overrides.story_key === null ? null : { spec_id: 'spec-1', story_key: overrides.story_key ?? 'S-1.2' },
    },
  }) as unknown as CodingRun;
const GAP_NOT_ALLOWED = "Only a task editor or, on this server, the run's reviewer can report an intent gap.";
const GAPS_OFF = 'Intent-gap reports are switched off on this server (SPEC_INTENT_GAP_REPORTERS=off).';
/** The page's callback shape (B-2): the report is awaited and never caught. */
const pageSend = async (reason: string) => {
  await codingApi.reportIntentGap('run-b2', reason);
};

describe('S-10.1 AC-5: the run’s owner and reviewer can report an intent gap; a refusal shows the server’s text', () => {
  it('offers the report to the owner and the reviewer of a story run only (B-7 a)', () => {
    expect(intentGapOffered(storyRun(), 'owner-1')).toBe(true);
    expect(intentGapOffered(storyRun(), 'reviewer-1')).toBe(true);
    expect(intentGapOffered(storyRun(), 'someone-3')).toBe(false);
    expect(intentGapOffered(storyRun({ story_key: null }), 'owner-1')).toBe(false);
    expect(intentGapOffered(storyRun({ story_key: '' }), 'reviewer-1')).toBe(false);
    expect(intentGapOffered(storyRun({ task_id: null }), 'owner-1')).toBe(false);
    for (const viewer of [null, undefined, '']) expect(intentGapOffered(storyRun(), viewer)).toBe(false);
  });

  it('shows the report only once the run’s focus view answered, which proves the server has step B (D-B105, review F1-3)', () => {
    const run = { ...storyRun(), id: 'run-b2' } as CodingRun;
    // No answer yet (a server without step B never answers): no button, for the owner or the reviewer.
    for (const viewer of ['owner-1', 'reviewer-1']) expect(intentGapShown(run, viewer, null)).toBe(false);
    // Another run's answer does not count (the page keys the notice by the run id).
    expect(intentGapShown(run, 'owner-1', 'run-other')).toBe(false);
    // Once this run's view answered (an off view too, and while reports are off, D-B44), B-7 a decides.
    expect(intentGapShown(run, 'owner-1', 'run-b2')).toBe(true);
    expect(intentGapShown(run, 'reviewer-1', 'run-b2')).toBe(true);
    expect(intentGapShown(run, 'someone-3', 'run-b2')).toBe(false);
    expect(intentGapShown({ ...storyRun({ story_key: null }), id: 'run-b2' } as CodingRun, 'owner-1', 'run-b2')).toBe(false);
    expect(intentGapShown({ ...storyRun({ task_id: null }), id: 'run-b2' } as CodingRun, 'owner-1', 'run-b2')).toBe(false);
    for (const viewer of [null, undefined, '']) expect(intentGapShown(run, viewer, 'run-b2')).toBe(false);
  });

  it('hears an answered focus read from the notice, never a failed one, and gates the button on it (source pins, D-B105)', () => {
    const page = source('pages/CodingPage.tsx');
    expect(page).toContain('const [focusAnswered, setFocusAnswered] = useState<string | null>(null);');
    expect(page).toContain("'an unknown account'))} onAnswered={setFocusAnswered} />");
    expect(count(page, 'intentGapShown(run, user?.id, focusAnswered)')).toBe(1);
    // The markup reads intentGapShown only; intentGapOffered is called inside it.
    expect(page).not.toContain('{intentGapOffered(');
    expect(page).toContain('return focusAnsweredFor === run.id && intentGapOffered(run, viewerId);');
    const component = source('components/coding/RunFocusNotice.tsx');
    expect(component).toContain('onAnswered?: (runId: string) => void;');
    expect(component).toContain('const answered = useRef(onAnswered);');
    expect(component).toContain('answered.current = onAnswered;');
    // Called once, in the read's answered branch after the view is set; the failed branch never calls it.
    expect(count(component, 'answered.current?.(')).toBe(1);
    expect(component).toContain(
      '.then(next => { if (current) { setView(previous => nextFocusView(previous, { ok: true, view: next })); answered.current?.(run.id); } })',
    );
    expect(component).toContain('.catch(() => { if (current) setView(previous => nextFocusView(previous, { ok: false })); });');
    // The callback changes no markup.
    const seeded = (onAnswered?: (runId: string) => void) =>
      renderToStaticMarkup(
        <StaticRouter location="/coding">
          <RunFocusNotice run={RUN} actorName={actorName} seed={normalizeRunFocus(DIRECT_VIEW)} onAnswered={onAnswered} />
        </StaticRouter>,
      );
    expect(seeded(() => undefined)).toBe(seeded());
    expect(seeded()).toContain('data-testid="run-focus-notice"');
  });

  it('wires the button and P9’s unchanged dialog in its report mode (source pins, B-7 b, B-8)', () => {
    const page = source('pages/CodingPage.tsx');
    expect(page).toContain("import { REPORT_GAP, stackedSourceSuffix } from '../components/specs/stepB';");
    expect(page).toContain("import { StoryActionDialog } from '../components/specs/StoryActionDialog';");
    expect(page).not.toContain("from '../components/specs/SpecPanel'");
    expect(page).toContain(
      '{intentGapShown(run, user?.id, focusAnswered) && <li className="min-w-0 max-w-full"><Button type="button" size="sm" variant="outline" onClick={() => setGapFor(run.id)}>{REPORT_GAP}</Button>{gapNotice?.runId === run.id && <span role="status" className="ml-2 text-surface-300">{gapNotice.text}</span>}</li>}',
    );
    // The button follows the Story link, which stays byte for byte (src/specRuns.test.tsx, src/terminalPanel.test.tsx).
    expect(page).toMatch(/run\.details\.story_context\?\.story_key && <li[^\n]*\?tab=spec`\}[^\n]*\n[^\n]*\n {12}\{intentGapShown\(run, user\?\.id, focusAnswered\) && /);
    expect(count(page, '<StoryActionDialog')).toBe(1);
    const dialog = page.slice(page.indexOf('<StoryActionDialog'), page.indexOf('/>}', page.indexOf('<StoryActionDialog')) + 3);
    expect(dialog).toContain('mode="report"');
    expect(dialog).toContain('storyKey={storyKey}');
    expect(dialog).toContain('onClose={() => setGapFor(null)}');
    expect(dialog).toContain('onSend={async (reason) => { await codingApi.reportIntentGap(run.id, reason); setGapNotice({ runId: run.id, text: gapRecordedText(storyKey) }); }}');
    expect(dialog).not.toContain('catch');
    expect(page).toContain('{gapFor === run.id && storyKey && <StoryActionDialog id="coding-intent-gap" mode="report"');
    expect(page).toContain('const gapRecordedText = (key: string) => `Story ${key}: the intent gap is recorded.`;');
    expect(page).toContain('  const storyKey = run?.details.story_context?.story_key || null;');
    expect(REPORT_GAP).toBe('Report an intent gap');
  });

  it('sends the trimmed reason to the run route and resolves (B-7 d)', async () => {
    const answer = { story_key: 'S-1.2', epic_key: 'E-1', status: 'intent_gap', reported_at: '2026-12-28T09:40:00Z' };
    const fetcher = fetchStub(() => json(answer));
    vi.stubGlobal('fetch', fetcher);
    expect(await sendReason(pageSend, '  The story asks for floats.  ')).toBeNull();
    const request = sent(fetcher);
    expect(`${request.method} ${request.url}`).toBe(`POST ${API}/coding/runs/run-b2/intent-gap`);
    expect(request.body).toStrictEqual({ reason: 'The story asks for floats.' });
    expect(request.key).toBeNull();
    expect(request.contentType).toBe('application/json');
  });

  it('gives the server’s refusal with its code: a 403, and the 503 while reports are off (A-26 D-B44)', async () => {
    vi.stubGlobal('fetch', fetchStub(() => json({ detail: GAP_NOT_ALLOWED, code: 'intent_gap_not_allowed' }, 403)));
    expect(await sendReason(pageSend, 'The story asks for floats.')).toBe(`${GAP_NOT_ALLOWED} (intent_gap_not_allowed)`);
    vi.stubGlobal('fetch', fetchStub(() => json({ detail: GAPS_OFF, code: 'feature_disabled', feature: 'intent_gaps' }, 503)));
    expect(await sendReason(pageSend, 'The story asks for floats.')).toBe(`${GAPS_OFF} (feature_disabled)`);
  });
});

// ---------------------------------------------------------------- the done texts pass through

describe('the done dialog shows the server’s story gate text as sent (no source change)', () => {
  it('adds the new D13 parts without rewording them', () => {
    const ground = (value: string): DoneGroundOption => ({
      ground: 'verified_run',
      label: 'Done (verified run)',
      available: true,
      reason_required: false,
      unavailable_reason: null,
      stories: { accepted: 1, total: 1, text: value },
    });
    expect(storiesText({ grounds: [ground('1 of 1 stories accepted; epic E-2 has no approved stories yet')] })).toBe(
      "The task's spec: 1 of 1 stories accepted; epic E-2 has no approved stories yet.",
    );
    expect(storiesText({ grounds: [ground('2 of 2 stories accepted; the stories are stale')] })).toBe("The task's spec: 2 of 2 stories accepted; the stories are stale.");
  });
});
