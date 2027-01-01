// WS15 step B, frontend S-10.2 (architecture A-20; packet P10 with Amendments A and B): the coding
// intake says what base a stacked story run starts from (the server's planned-stack text), and the
// Terminal tab names a stacked run's pinned files "Pinned commit plus stacked stories", words its
// hints and the server's two pinned-commit reasons for that base (A-26 CR-28 b), and stays free of
// green tokens (WS14). A run without a stack renders exactly as before the edit (A-26 CR-29 c).
// Static renders with server-shaped seeds and pure helpers; no jsdom, no server, no container and
// no browser here.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { StoryRunNotice } from './components/coding/IntakeForm';
import { TerminalPanel, type TerminalSeed } from './components/terminal/TerminalPanel';
import {
  FIXED_LABEL,
  SOURCE_HINTS,
  SOURCE_LABELS,
  STACKED_CANDIDATE_HINT,
  STACKED_REASONS,
  STACKED_SOURCE_HINT,
  STACKED_SOURCE_LABEL,
  UNKNOWN_SOURCE_TEXT,
  sourceLabel,
  sourceNote,
} from './components/terminal/terminal';
import { normalizePrefill } from './services/specs';
import { normalizeCommand, normalizeRunView, normalizeSession } from './services/terminal';
import type { CodingRun, StackRecord } from './types/coding';
import type { StoryPrefill } from './types/specs';

// The helpers of src/terminalPanel.test.tsx (B-19: text 41, count 44, viewOf 72, sessionOf 100, radio 124, button 126).
const decode = (html: string) =>
  html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ''));
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
/** The WS14 rule: no green marker in the Terminal tab (src/terminal.test.ts, src/terminalPanel.test.tsx). */
const GREEN = /success|emerald|green|#14532d|#bbf7d0/i;
/** React's escape of an apostrophe in text. */
const escaped = (value: string) => value.replace(/'/g, '&#x27;');
/** A source file under src/, read as text, with LF line ends. */
const source = (file: string) => readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), file), 'utf8').replace(/\r\n/g, '\n');

// ---------------------------------------------------------------- seeds (the capture's, B-18)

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

/** A story's prefill without a planned stack (the server's shape). */
const PREFILL: StoryPrefill = {
  task_id: 'task-1',
  story_key: 'S-1.3',
  goal: 'Story S-1.3: Add subtraction\nsub() returns the difference of both inputs.',
  acceptance_criteria: 'AC-1 Builder shall return the difference of both inputs from sub().',
  non_goals: 'Do not edit, skip or delete the tests.',
  write_paths: ['calc/sub.py', 'tests/test_sub.py'],
  packet_sha256: '4'.repeat(64),
  tokens: 412,
  blockers: [],
};
const BLOCKER = { code: 'dependency_not_accepted', text: 'Story S-1.2 is not accepted yet.' };

const SHA = 'abcdef0123456789'.repeat(4);
const LIMITS = {
  command_timeout_seconds: 300,
  output_max_bytes: 1048576,
  excerpt_bytes: 65536,
  tail_bytes: 8192,
  idle_seconds: 900,
  session_max_seconds: 3600,
  workspace_bytes: 67108864,
  workspace_files: 4096,
  tmp_bytes: 16777216,
  memory_mb: 256,
  cpus: 1.0,
  pids: 64,
  nofile: 128,
  commands_per_minute: 20,
  commands_per_session: 200,
  network: 'none',
  runtime_class: 'runc',
  end_session_on_timeout: true,
};
const OWNER = { role: 'owner', can_use: true };
/** The server's two pinned-commit reasons (backend app/terminal/files.py TEXTS, copied as the server sends them). */
const NOT_APPROVED = "The run's plan is not approved, so its changes cannot run in the sandbox. Use the pinned commit instead.";
const NEEDS_APPROVAL = 'This server opens the pinned commit only after the plan is approved.';
const viewOf = (overrides: Record<string, unknown> = {}) =>
  normalizeRunView({
    run_id: 'run-1',
    eligibility: { candidate: { available: true, reason: null }, snapshot: { available: true, reason: null } },
    languages: ['python', 'javascript', 'typescript'],
    limits: LIMITS,
    policy: { snapshot_before_approval: true, end_session_on_timeout: true, reviewer_can_read: false },
    sessions: [],
    viewer: OWNER,
    label: 'sandbox terminal',
    official_evidence: false,
    ...overrides,
  });
const commandOf = (overrides: Record<string, unknown> = {}) =>
  normalizeCommand({
    id: 'cmd-1',
    session_id: 'ses-1',
    seq: 1,
    command: 'ls',
    status: 'finished',
    exit_code: 0,
    duration_ms: 120,
    stdout_sha256: SHA,
    stderr_sha256: SHA,
    excerpt_truncated: false,
    stopped_in_place: false,
    ...overrides,
  });
const sessionOf = (overrides: Record<string, unknown> = {}, commands: Record<string, unknown>[] = []) =>
  normalizeSession({
    id: 'ses-1',
    run_id: 'run-1',
    owner_id: 'owner-1',
    status: 'active',
    end_reason: null,
    failure: null,
    source: 'candidate',
    language: 'python',
    image_ref: 'bhiv-coding-python@sha256:' + 'f'.repeat(64),
    runner_origin: 'offline_test_double',
    files_sha256: SHA,
    file_count: 6,
    limits: LIMITS,
    started_at: '2026-12-23T09:00:01.000000Z',
    viewer: OWNER,
    commands: commands.map((item) => ({ ...commandOf(item), ...item })),
    ...overrides,
  });
const UNAVAILABLE = { candidate: { available: false, reason: NOT_APPROVED }, snapshot: { available: false, reason: NEEDS_APPROVAL } };
/** The radio of a source (React writes `checked` and `value` after the other attributes). */
const radio = (html: string, value: string) => html.match(new RegExp(`<input type="radio" name="terminal-source"[^>]*value="${value}"/>`))?.[0] ?? '';
/** The opening tag's attributes of the button with this label, or null. */
const button = (html: string, label: string) => html.match(new RegExp(`<button([^>]*)>${label}</button>`))?.[1] ?? null;
const render = (run: CodingRun, seed: TerminalSeed) => renderToStaticMarkup(<TerminalPanel run={run} seed={seed} />);

/** A stacked run (spec-stack/1): S-1.1 and S-1.2's accepted changes copied onto the pinned commit. */
const STACK: StackRecord = {
  schema: 'spec-stack/1',
  commit: COMMIT,
  base_sha256: '2'.repeat(64),
  runs: ['S-1.1', 'S-1.2'].map((story_key, index) => ({
    story_key,
    epic_key: 'E-1',
    run_id: `run-${index}a1b2c3d4e5`,
    owner_id: 'owner-1',
    story_sha256: '5'.repeat(64),
    plan_sha256: '6'.repeat(64),
    candidate_sha256: '7'.repeat(64),
    reviewed_evidence_sha256: '8'.repeat(64),
    evidence_origin: 'offline_test_double',
    files: [{ path: `calc/step${index}.py`, action: 'create', result: 'applied', sha256: '9'.repeat(64) }],
  })),
  bytes: 64,
};
const withStack = (stack: unknown) =>
  ({ ...RUN, details: { ...RUN.details, snapshot: { ...RUN.details.snapshot, stack } } }) as unknown as CodingRun;
const STACKED = withStack(STACK);

// The markup of today's components for a run without a stack (A-26 CR-29 c, P10 Amendment B-18):
// rendered once from the unedited components, before any planned component changed, into
// .scratch/plan-2026-12-24-ws15-step-b/verify/p10-before-markup.json, and pasted here as literals.
// Never regenerate them from the edited components. D-1a (review FR-10, 29 Dec 2026): the withheld story
// note's advice now reads "or (only on a development or test server) marks task text as synthetic"; that
// phrase was edited here by hand, and the rest is as captured.
const BEFORE_STORY_RUN_NOTICE =
  '<div data-testid="story-prefill" class="space-y-2 rounded-lg border border-surface-700 bg-surface-800/50 p-3 '
  + 'text-sm text-surface-200"><p class="break-words font-semibold text-white">'
  + 'Story S-1.3 \u00b7 packet 444444444444 \u00b7 about 412 tokens</p><p class="text-surface-300">'
  + 'The approved story filled in the assignment, its acceptance criteria, what is out of scope and its planned '
  + 'files. The run sends the server\u2019s copy of the story packet to the model instead of the task plan, and the '
  + 'server checks the story again before it plans, approves or runs.</p>'
  + '<a class="inline-block text-brand-300 underline-offset-2 hover:underline" href="/tasks/task-1?tab=spec">'
  + 'Open the task\u2019s Spec tab</a></div>';
const BEFORE_STORY_RUN_NOTICE_BLOCKED =
  '<div data-testid="story-prefill" class="space-y-2 rounded-lg border border-surface-700 bg-surface-800/50 p-3 '
  + 'text-sm text-surface-200"><p class="break-words font-semibold text-white">'
  + 'Story S-1.3 \u00b7 packet 444444444444 \u00b7 about 412 tokens</p><p class="text-surface-300">'
  + 'The approved story filled in its planned files only. The run sends the server\u2019s copy of the story packet to '
  + 'the model instead of the task plan, and the server checks the story again before it plans, approves or '
  + 'runs.</p><p role="note" class="text-surface-300">'
  + 'The story\u2019s text was not copied either, because it is task text (decision 9a). A story run sends the server\u2019s '
  + 'copy of the story to the model as its objective, so its plan is refused until the operator confirms data use '
  + 'for the chosen provider or (only on a development or test server) marks task text as synthetic.</p>'
  + '<div role="alert" class="space-y-1 rounded-md border p-3 border-amber-800 bg-amber-950/30 text-amber-200">'
  + '<p class="font-medium">Story S-1.3 cannot start a run yet:</p>'
  + '<ul id="coding-story-blockers" class="list-disc space-y-0.5 pl-5"><li class="break-words">'
  + 'Story S-1.2 is not accepted yet.</li></ul></div>'
  + '<a class="inline-block text-brand-300 underline-offset-2 hover:underline" href="/tasks/task-1?tab=spec">'
  + 'Open the task\u2019s Spec tab</a></div>';
const BEFORE_TERMINAL_AVAILABLE =
  '<section data-testid="terminal-panel" aria-labelledby="terminal-heading" class="min-w-0 space-y-4 text-sm">'
  + '<h3 id="terminal-heading" tabindex="-1" class="text-base font-semibold text-white decoration-brand-400 '
  + 'decoration-2 underline-offset-4 focus:outline-none focus-visible:underline">Sandbox terminal</h3>'
  + '<p class="max-w-prose rounded-lg border px-3 py-2 border-surface-700 bg-surface-800/50 text-surface-200">'
  + 'Runs in an isolated container with no network, on a copy of the files \u2014 not in your folders, not in the '
  + 'repository. Results here are not official evidence.</p>'
  + '<details class="group rounded-lg border border-surface-700 px-3 py-2">'
  + '<summary class="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-white '
  + '[&amp;::-webkit-details-marker]:hidden">'
  + '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" '
  + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide '
  + 'lucide-chevron-right h-4 w-4 shrink-0 text-surface-400 transition-transform group-open:rotate-90" '
  + 'aria-hidden="true"><path d="m9 18 6-6-6-6"></path></svg>Server policy</summary>'
  + '<dl class="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"><dt class="text-surface-400">'
  + 'The pinned commit can be opened before the plan is approved</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">yes (TERMINAL_SNAPSHOT_BEFORE_APPROVAL)</dd>'
  + '<dt class="text-surface-400">A command that passes a limit ends the session</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">yes (TERMINAL_END_SESSION_ON_TIMEOUT)</dd>'
  + '<dt class="text-surface-400">The run&#x27;s reviewer can read this terminal</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">no (TERMINAL_REVIEWER_CAN_READ)</dd>'
  + '<dt class="text-surface-400">Time per command</dt><dd class="min-w-0 break-words text-surface-100">'
  + '300 s (TERMINAL_COMMAND_TIMEOUT_SECONDS)</dd><dt class="text-surface-400">Output per command</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">1 MB (TERMINAL_OUTPUT_MAX_BYTES)</dd>'
  + '<dt class="text-surface-400">Idle limit</dt><dd class="min-w-0 break-words text-surface-100">'
  + '15 minutes (TERMINAL_IDLE_SECONDS)</dd><dt class="text-surface-400">Session limit</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">60 minutes (TERMINAL_SESSION_MAX_SECONDS)</dd>'
  + '<dt class="text-surface-400">Commands per session</dt><dd class="min-w-0 break-words text-surface-100">'
  + '200 (TERMINAL_COMMANDS_PER_SESSION)</dd><dt class="text-surface-400">Workspace</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">'
  + '64 MB and 4096 files (TERMINAL_WORKSPACE_MAX_MB, TERMINAL_WORKSPACE_MAX_FILES)</dd>'
  + '<dt class="text-surface-400">Memory</dt><dd class="min-w-0 break-words text-surface-100">'
  + '256 MB (TERMINAL_MEMORY_MB)</dd><dt class="text-surface-400">CPUs</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">1 (TERMINAL_CPUS)</dd><dt class="text-surface-400">'
  + 'Processes</dt><dd class="min-w-0 break-words text-surface-100">64 (TERMINAL_PIDS_LIMIT)</dd></dl>'
  + '<p class="mt-2 text-sm text-surface-400">'
  + 'The operator changes these in the backend .env. A change applies to new sessions; reviewer access changes at '
  + 'once.</p></details><p role="status" class="break-words text-surface-200"></p><div class="space-y-4">'
  + '<form class="space-y-3"><fieldset class="space-y-2">'
  + '<legend class="block text-sm font-medium text-surface-200">Files</legend>'
  + '<label class="flex items-start gap-2">'
  + '<input type="radio" name="terminal-source" class="mt-1 shrink-0" checked="" value="candidate"/>'
  + '<span class="min-w-0"><span class="block font-medium text-white">Approved changes</span>'
  + '<span class="block break-words text-sm text-surface-400">'
  + 'The run&#x27;s approved plan applied to the pinned files.</span></span></label>'
  + '<label class="flex items-start gap-2">'
  + '<input type="radio" name="terminal-source" class="mt-1 shrink-0" value="snapshot"/><span class="min-w-0">'
  + '<span class="block font-medium text-white">Pinned commit</span>'
  + '<span class="block break-words text-sm text-surface-400">'
  + 'The operator-approved files at the run&#x27;s pinned commit, without the model&#x27;s changes.</span></span>'
  + '</label></fieldset><label class="block text-sm font-medium text-surface-200">'
  + 'Toolchain<select class="mt-1.5 block w-full rounded-md border border-surface-600 bg-surface-950 px-3 text-sm '
  + 'text-white placeholder:text-surface-400 disabled:cursor-not-allowed disabled:border-surface-700 '
  + 'disabled:bg-surface-900 disabled:text-surface-300 py-2"><option value="python" selected="">python</option>'
  + '<option value="javascript">javascript</option><option value="typescript">typescript</option></select></label>'
  + '<div class="flex flex-wrap items-center gap-2">'
  + '<button class="inline-flex items-center justify-center rounded-md border font-medium transition-colors '
  + 'disabled:cursor-not-allowed select-none bg-brand-600 hover:bg-brand-500 text-on-accent border-transparent '
  + 'disabled:bg-surface-800 disabled:text-surface-400 disabled:border-surface-700 text-sm px-3.5 py-2 gap-2" '
  + 'id="terminal-start" type="submit">Start sandbox session</button></div><p class="text-sm text-surface-400">'
  + 'Each command: up to 300 s and 1 MB of output. The session closes after 15 minutes without a command, and '
  + 'after 60 minutes at most. No network.</p></form></div></section>';
const BEFORE_TERMINAL_UNAVAILABLE =
  '<section data-testid="terminal-panel" aria-labelledby="terminal-heading" class="min-w-0 space-y-4 text-sm">'
  + '<h3 id="terminal-heading" tabindex="-1" class="text-base font-semibold text-white decoration-brand-400 '
  + 'decoration-2 underline-offset-4 focus:outline-none focus-visible:underline">Sandbox terminal</h3>'
  + '<p class="max-w-prose rounded-lg border px-3 py-2 border-surface-700 bg-surface-800/50 text-surface-200">'
  + 'Runs in an isolated container with no network, on a copy of the files \u2014 not in your folders, not in the '
  + 'repository. Results here are not official evidence.</p>'
  + '<details class="group rounded-lg border border-surface-700 px-3 py-2">'
  + '<summary class="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-white '
  + '[&amp;::-webkit-details-marker]:hidden">'
  + '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" '
  + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide '
  + 'lucide-chevron-right h-4 w-4 shrink-0 text-surface-400 transition-transform group-open:rotate-90" '
  + 'aria-hidden="true"><path d="m9 18 6-6-6-6"></path></svg>Server policy</summary>'
  + '<dl class="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"><dt class="text-surface-400">'
  + 'The pinned commit can be opened before the plan is approved</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">yes (TERMINAL_SNAPSHOT_BEFORE_APPROVAL)</dd>'
  + '<dt class="text-surface-400">A command that passes a limit ends the session</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">yes (TERMINAL_END_SESSION_ON_TIMEOUT)</dd>'
  + '<dt class="text-surface-400">The run&#x27;s reviewer can read this terminal</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">no (TERMINAL_REVIEWER_CAN_READ)</dd>'
  + '<dt class="text-surface-400">Time per command</dt><dd class="min-w-0 break-words text-surface-100">'
  + '300 s (TERMINAL_COMMAND_TIMEOUT_SECONDS)</dd><dt class="text-surface-400">Output per command</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">1 MB (TERMINAL_OUTPUT_MAX_BYTES)</dd>'
  + '<dt class="text-surface-400">Idle limit</dt><dd class="min-w-0 break-words text-surface-100">'
  + '15 minutes (TERMINAL_IDLE_SECONDS)</dd><dt class="text-surface-400">Session limit</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">60 minutes (TERMINAL_SESSION_MAX_SECONDS)</dd>'
  + '<dt class="text-surface-400">Commands per session</dt><dd class="min-w-0 break-words text-surface-100">'
  + '200 (TERMINAL_COMMANDS_PER_SESSION)</dd><dt class="text-surface-400">Workspace</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">'
  + '64 MB and 4096 files (TERMINAL_WORKSPACE_MAX_MB, TERMINAL_WORKSPACE_MAX_FILES)</dd>'
  + '<dt class="text-surface-400">Memory</dt><dd class="min-w-0 break-words text-surface-100">'
  + '256 MB (TERMINAL_MEMORY_MB)</dd><dt class="text-surface-400">CPUs</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">1 (TERMINAL_CPUS)</dd><dt class="text-surface-400">'
  + 'Processes</dt><dd class="min-w-0 break-words text-surface-100">64 (TERMINAL_PIDS_LIMIT)</dd></dl>'
  + '<p class="mt-2 text-sm text-surface-400">'
  + 'The operator changes these in the backend .env. A change applies to new sessions; reviewer access changes at '
  + 'once.</p></details><p role="status" class="break-words text-surface-200"></p><div class="space-y-4">'
  + '<form class="space-y-3"><fieldset class="space-y-2">'
  + '<legend class="block text-sm font-medium text-surface-200">Files</legend>'
  + '<label class="flex items-start gap-2">'
  + '<input type="radio" name="terminal-source" disabled="" class="mt-1 shrink-0" value="candidate"/>'
  + '<span class="min-w-0"><span class="block font-medium text-white">Approved changes</span>'
  + '<span class="block break-words text-sm text-surface-400">'
  + 'The run&#x27;s plan is not approved, so its changes cannot run in the sandbox. Use the pinned commit '
  + 'instead.</span></span></label><label class="flex items-start gap-2">'
  + '<input type="radio" name="terminal-source" disabled="" class="mt-1 shrink-0" value="snapshot"/>'
  + '<span class="min-w-0"><span class="block font-medium text-white">Pinned commit</span>'
  + '<span class="block break-words text-sm text-surface-400">'
  + 'This server opens the pinned commit only after the plan is approved.</span></span></label></fieldset>'
  + '<label class="block text-sm font-medium text-surface-200">'
  + 'Toolchain<select class="mt-1.5 block w-full rounded-md border border-surface-600 bg-surface-950 px-3 text-sm '
  + 'text-white placeholder:text-surface-400 disabled:cursor-not-allowed disabled:border-surface-700 '
  + 'disabled:bg-surface-900 disabled:text-surface-300 py-2"><option value="python" selected="">python</option>'
  + '<option value="javascript">javascript</option><option value="typescript">typescript</option></select></label>'
  + '<div class="flex flex-wrap items-center gap-2">'
  + '<button class="inline-flex items-center justify-center rounded-md border font-medium transition-colors '
  + 'disabled:cursor-not-allowed select-none bg-brand-600 hover:bg-brand-500 text-on-accent border-transparent '
  + 'disabled:bg-surface-800 disabled:text-surface-400 disabled:border-surface-700 text-sm px-3.5 py-2 gap-2" '
  + 'disabled="" id="terminal-start" type="submit">Start sandbox session</button></div>'
  + '<p class="text-sm text-surface-400">'
  + 'Each command: up to 300 s and 1 MB of output. The session closes after 15 minutes without a command, and '
  + 'after 60 minutes at most. No network.</p></form></div></section>';
const BEFORE_TERMINAL_SESSION =
  '<section data-testid="terminal-panel" aria-labelledby="terminal-heading" class="min-w-0 space-y-4 text-sm">'
  + '<h3 id="terminal-heading" tabindex="-1" class="text-base font-semibold text-white decoration-brand-400 '
  + 'decoration-2 underline-offset-4 focus:outline-none focus-visible:underline">Sandbox terminal</h3>'
  + '<p class="max-w-prose rounded-lg border px-3 py-2 border-surface-700 bg-surface-800/50 text-surface-200">'
  + 'Runs in an isolated container with no network, on a copy of the files \u2014 not in your folders, not in the '
  + 'repository. Results here are not official evidence.</p>'
  + '<details class="group rounded-lg border border-surface-700 px-3 py-2">'
  + '<summary class="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-white '
  + '[&amp;::-webkit-details-marker]:hidden">'
  + '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" '
  + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide '
  + 'lucide-chevron-right h-4 w-4 shrink-0 text-surface-400 transition-transform group-open:rotate-90" '
  + 'aria-hidden="true"><path d="m9 18 6-6-6-6"></path></svg>Server policy</summary>'
  + '<dl class="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"><dt class="text-surface-400">'
  + 'The pinned commit can be opened before the plan is approved</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">yes (TERMINAL_SNAPSHOT_BEFORE_APPROVAL)</dd>'
  + '<dt class="text-surface-400">A command that passes a limit ends the session</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">yes (TERMINAL_END_SESSION_ON_TIMEOUT)</dd>'
  + '<dt class="text-surface-400">The run&#x27;s reviewer can read this terminal</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">no (TERMINAL_REVIEWER_CAN_READ)</dd>'
  + '<dt class="text-surface-400">Time per command</dt><dd class="min-w-0 break-words text-surface-100">'
  + '300 s (TERMINAL_COMMAND_TIMEOUT_SECONDS)</dd><dt class="text-surface-400">Output per command</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">1 MB (TERMINAL_OUTPUT_MAX_BYTES)</dd>'
  + '<dt class="text-surface-400">Idle limit</dt><dd class="min-w-0 break-words text-surface-100">'
  + '15 minutes (TERMINAL_IDLE_SECONDS)</dd><dt class="text-surface-400">Session limit</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">60 minutes (TERMINAL_SESSION_MAX_SECONDS)</dd>'
  + '<dt class="text-surface-400">Commands per session</dt><dd class="min-w-0 break-words text-surface-100">'
  + '200 (TERMINAL_COMMANDS_PER_SESSION)</dd><dt class="text-surface-400">Workspace</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">'
  + '64 MB and 4096 files (TERMINAL_WORKSPACE_MAX_MB, TERMINAL_WORKSPACE_MAX_FILES)</dd>'
  + '<dt class="text-surface-400">Memory</dt><dd class="min-w-0 break-words text-surface-100">'
  + '256 MB (TERMINAL_MEMORY_MB)</dd><dt class="text-surface-400">CPUs</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">1 (TERMINAL_CPUS)</dd><dt class="text-surface-400">'
  + 'Processes</dt><dd class="min-w-0 break-words text-surface-100">64 (TERMINAL_PIDS_LIMIT)</dd></dl>'
  + '<p class="mt-2 text-sm text-surface-400">'
  + 'The operator changes these in the backend .env. A change applies to new sessions; reviewer access changes at '
  + 'once.</p></details><p role="status" class="break-words text-surface-200"></p><div class="space-y-4">'
  + '<div class="space-y-3"><div class="space-y-2">'
  + '<dl class="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]"><dt class="text-surface-400">Source</dt>'
  + '<dd class="min-w-0 text-surface-100">Pinned commit</dd><dt class="text-surface-400">Image</dt>'
  + '<dd class="font-mono text-[13px] min-w-0 break-all text-surface-100">'
  + 'bhiv-coding-python@sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff</dd>'
  + '<dt class="text-surface-400">Files</dt><dd class="font-mono text-[13px] min-w-0 break-all text-surface-100">'
  + 'abcdef012345 (6 files)</dd></dl><p class="text-surface-200">Ran in: offline test double (no container ran)</p>'
  + '<dl class="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]"><dt class="text-surface-400">Status</dt>'
  + '<dd class="min-w-0 text-surface-100">active</dd><dt class="text-surface-400">Limits</dt>'
  + '<dd class="min-w-0 break-words text-surface-100">'
  + 'Each command: up to 300 s and 1 MB of output. The session closes after 15 minutes without a command, and '
  + 'after 60 minutes at most. No network.</dd></dl></div>'
  + '<button class="inline-flex items-center justify-center rounded-md border font-medium transition-colors '
  + 'disabled:cursor-not-allowed select-none bg-transparent border-surface-600 text-surface-200 '
  + 'hover:bg-surface-800 hover:text-white disabled:bg-transparent disabled:text-surface-500 '
  + 'disabled:border-surface-800 text-sm px-3.5 py-2 gap-2">Close session</button>'
  + '<form aria-label="Run a command" class="space-y-2"><label class="block text-sm font-medium text-surface-200">'
  + 'Command<input type="text" autoComplete="off" spellcheck="false" aria-describedby="terminal-command-hint" '
  + 'class="mt-1.5 block w-full rounded-md border border-surface-600 bg-surface-950 px-3 text-sm text-white '
  + 'placeholder:text-surface-400 disabled:cursor-not-allowed disabled:border-surface-700 disabled:bg-surface-900 '
  + 'disabled:text-surface-300 py-2 font-mono" value=""/></label>'
  + '<p id="terminal-command-hint" class="text-sm text-surface-400">'
  + 'A command is 1 to 2000 characters on one line, without control characters or invisible formatting '
  + 'characters.</p><button class="inline-flex items-center justify-center rounded-md border font-medium '
  + 'transition-colors disabled:cursor-not-allowed select-none bg-brand-600 hover:bg-brand-500 text-on-accent '
  + 'border-transparent disabled:bg-surface-800 disabled:text-surface-400 disabled:border-surface-700 text-sm '
  + 'px-3.5 py-2 gap-2" disabled="" type="submit">Run command</button></form></div></div></section>';

// ---------------------------------------------------------------- AC-1: the intake names the stacked base

/** The server's planned-stack text (backend app/specs/service.py STACK_PLAN_TEXT, for S-1.1 and S-1.2). */
const STACK_TEXT =
  "This run starts from the repository's pinned commit plus Builder's own copy of the accepted changes of S-1.1 and S-1.2. Nothing is written to your repository.";
const PLANNED = [
  { story_key: 'S-1.1', epic_key: 'E-1', run_id: 'run-0a1b2c3d4e5', status: 'accepted', satisfied: true },
  { story_key: 'S-1.2', epic_key: 'E-1', run_id: 'run-1a1b2c3d4e5', status: 'accepted', satisfied: true },
];
const STACK_PARAGRAPH = `<p class="break-words text-surface-200">${escaped(STACK_TEXT)}</p>`;
const notice = (value: StoryPrefill, extra: { withheld?: boolean; allProviders?: boolean } = {}) =>
  renderToStaticMarkup(
    <StaticRouter location="/coding"><StoryRunNotice story={{ status: 'ready', value }} taskId="task-1" {...extra} /></StaticRouter>,
  );
/** `before` with `insert` placed right before `marker` (the one change the stack makes). */
const inserted = (before: string, marker: string, insert: string) => {
  const at = before.indexOf(marker);
  expect(at).toBeGreaterThan(0);
  return before.slice(0, at) + insert + before.slice(at);
};

describe('S-10.2 AC-1: the intake shows the server’s planned-stack text', () => {
  it('shows the stack text after the notes, before the blockers and the Spec tab link, in the server’s words', () => {
    const value = normalizePrefill({ ...PREFILL, stack: { runs: PLANNED, text: STACK_TEXT } });
    expect(value.stack?.text).toBe(STACK_TEXT);
    expect(notice(value)).toBe(inserted(BEFORE_STORY_RUN_NOTICE, '<a class="inline-block', STACK_PARAGRAPH));
    const blocked = notice({ ...value, blockers: [BLOCKER] }, { withheld: true, allProviders: true });
    expect(blocked).toBe(inserted(BEFORE_STORY_RUN_NOTICE_BLOCKED, '<div role="alert"', STACK_PARAGRAPH));
    // The server's text as sent, never the Spec tab's words (stackPlanText), and never green.
    expect(text(blocked)).not.toContain('Starts from:');
    expect(STACK_PARAGRAPH).not.toMatch(GREEN);
  });

  it('renders exactly as before the edit without a stack, or with an empty text', () => {
    expect(notice(PREFILL)).toBe(BEFORE_STORY_RUN_NOTICE);
    expect(notice({ ...PREFILL, blockers: [BLOCKER] }, { withheld: true, allProviders: true })).toBe(BEFORE_STORY_RUN_NOTICE_BLOCKED);
    // P8's normalizer keeps `stack` only with a `runs` list and gives `text` '' when it is not a string.
    const untitled = normalizePrefill({ ...PREFILL, stack: { runs: PLANNED, text: 7 } });
    expect(untitled.stack).toEqual({ runs: PLANNED, text: '' });
    expect(notice(untitled)).toBe(BEFORE_STORY_RUN_NOTICE);
    expect(notice(normalizePrefill({ ...PREFILL, stack: { text: STACK_TEXT } }))).toBe(BEFORE_STORY_RUN_NOTICE);
  });
});

// ---------------------------------------------------------------- AC-2: the Terminal names the stacked base

describe('S-10.2 AC-2: the Terminal labels a stacked run’s pinned files and words its hints for that base', () => {
  it('has the exact stacked texts, and keeps today’s labels and hints', () => {
    expect(STACKED_SOURCE_LABEL).toBe('Pinned commit plus stacked stories');
    expect(STACKED_SOURCE_HINT).toBe("The run's base: the pinned commit plus the accepted changes of the stories it depends on, without this run's changes.");
    expect(STACKED_CANDIDATE_HINT).toBe("The run's approved plan applied to the pinned commit plus the accepted changes of the stories it depends on.");
    expect(SOURCE_LABELS).toEqual({ candidate: 'Approved changes', snapshot: 'Pinned commit' });
    expect(SOURCE_HINTS).toEqual({
      candidate: "The run's approved plan applied to the pinned files.",
      snapshot: "The operator-approved files at the run's pinned commit, without the model's changes.",
    });
    expect(STACKED_REASONS).toEqual({
      [NOT_APPROVED]: "The run's plan is not approved, so its changes cannot run in the sandbox. Use the pinned commit plus stacked stories instead.",
      [NEEDS_APPROVAL]: 'This server opens the pinned commit plus stacked stories only after the plan is approved.',
    });
  });

  it('names the stacked base only for a stacked run’s pinned commit', () => {
    expect(sourceLabel('snapshot', STACKED)).toBe(STACKED_SOURCE_LABEL);
    expect(sourceLabel('candidate', STACKED)).toBe(SOURCE_LABELS.candidate);
    for (const run of [RUN, withStack({ ...STACK, runs: [] }), withStack({ ...STACK, runs: 'S-1.1' }), withStack(null), undefined, null]) {
      expect(sourceLabel('snapshot', run)).toBe(SOURCE_LABELS.snapshot);
      expect(sourceLabel('candidate', run)).toBe(SOURCE_LABELS.candidate);
    }
    // Read defensively: the panel tests pass a run without details (B-4).
    const partial = { id: 'run-1', owner_id: 'owner-1', reviewer_id: 'reviewer-1', status: 'approved' } as unknown as CodingRun;
    expect(sourceLabel('snapshot', partial)).toBe(SOURCE_LABELS.snapshot);
    expect(sourceNote(viewOf().eligibility, 'snapshot', partial)).toBe(SOURCE_HINTS.snapshot);
  });

  it('gives a stacked run’s hints, while the server’s unavailable reason still wins', () => {
    const both = viewOf().eligibility;
    expect(sourceNote(both, 'snapshot', STACKED)).toBe(STACKED_SOURCE_HINT);
    expect(sourceNote(both, 'candidate', STACKED)).toBe(STACKED_CANDIDATE_HINT);
    expect(sourceNote(both, 'snapshot', RUN)).toBe(SOURCE_HINTS.snapshot);
    expect(sourceNote(both, 'candidate', RUN)).toBe(SOURCE_HINTS.candidate);
    expect(sourceNote(both, 'snapshot')).toBe(SOURCE_HINTS.snapshot);
    const ownerOnly = "Only the run's owner can use its sandbox terminal.";
    const refused = viewOf({ eligibility: { candidate: { available: false, reason: ownerOnly }, snapshot: { available: false, reason: ownerOnly } } }).eligibility;
    expect(sourceNote(refused, 'snapshot', STACKED)).toBe(ownerOnly);
    expect(sourceNote(refused, 'candidate', STACKED)).toBe(ownerOnly);
    const silent = viewOf({ eligibility: { candidate: { available: false, reason: null }, snapshot: { available: false, reason: null } } }).eligibility;
    expect(sourceNote(silent, 'snapshot', STACKED)).toBe(UNKNOWN_SOURCE_TEXT);
    expect(sourceNote(null, 'candidate', STACKED)).toBe(UNKNOWN_SOURCE_TEXT);
  });

  it('reads the server’s two pinned-commit reasons for the stacked base, by exact match only (A-26 CR-28 b)', () => {
    const reasons = viewOf({ eligibility: UNAVAILABLE }).eligibility;
    expect(sourceNote(reasons, 'candidate', STACKED)).toBe(
      "The run's plan is not approved, so its changes cannot run in the sandbox. Use the pinned commit plus stacked stories instead.",
    );
    expect(sourceNote(reasons, 'snapshot', STACKED)).toBe('This server opens the pinned commit plus stacked stories only after the plan is approved.');
    // Every reason of a run without a stack is shown as sent.
    for (const run of [RUN, undefined]) {
      expect(sourceNote(reasons, 'candidate', run)).toBe(NOT_APPROVED);
      expect(sourceNote(reasons, 'snapshot', run)).toBe(NEEDS_APPROVAL);
    }
    // Any other reason, also one that only contains a server text or names an Object property, is shown as sent.
    for (const reason of [`${NOT_APPROVED} Ask the operator.`, NEEDS_APPROVAL.toLowerCase(), 'constructor', 'toString', '']) {
      const eligibility = viewOf({ eligibility: { candidate: { available: false, reason }, snapshot: { available: false, reason } } }).eligibility;
      expect(sourceNote(eligibility, 'snapshot', STACKED)).toBe(eligibility.snapshot.reason ?? UNKNOWN_SOURCE_TEXT);
    }
  });

  it('uses the label and hints in the panel’s source radios and session facts', () => {
    const available = render(STACKED, { view: viewOf() });
    expect(available).toContain(
      `<span class="block font-medium text-white">Approved changes</span><span class="block break-words text-sm text-surface-400">${escaped(STACKED_CANDIDATE_HINT)}</span>`,
    );
    expect(available).toContain(
      `<span class="block font-medium text-white">${STACKED_SOURCE_LABEL}</span><span class="block break-words text-sm text-surface-400">${escaped(STACKED_SOURCE_HINT)}</span>`,
    );
    expect(radio(available, 'candidate')).toContain('checked=""');
    expect(radio(available, 'snapshot')).not.toContain('disabled=""');
    expect(count(text(available), 'Pinned commit plus stacked stories')).toBe(1);
    // Only the radios' texts change: the rest is today's markup.
    expect(available.replace(escaped(STACKED_CANDIDATE_HINT), escaped(SOURCE_HINTS.candidate)).replace(STACKED_SOURCE_LABEL, SOURCE_LABELS.snapshot).replace(escaped(STACKED_SOURCE_HINT), escaped(SOURCE_HINTS.snapshot))).toBe(BEFORE_TERMINAL_AVAILABLE);

    const unavailable = render(STACKED, { view: viewOf({ eligibility: UNAVAILABLE }) });
    const plain = text(unavailable);
    expect(plain).toContain("The run's plan is not approved, so its changes cannot run in the sandbox. Use the pinned commit plus stacked stories instead.");
    expect(plain).toContain('This server opens the pinned commit plus stacked stories only after the plan is approved.');
    expect(plain).not.toContain(NOT_APPROVED);
    expect(plain).not.toContain(NEEDS_APPROVAL);
    expect(radio(unavailable, 'snapshot')).toContain('disabled=""');
    expect(button(unavailable, 'Start sandbox session')).toContain('disabled=""');

    const session = render(STACKED, { view: viewOf(), session: sessionOf({ source: 'snapshot' }) });
    expect(session).toContain(`<dt class="text-surface-400">Source</dt><dd class="min-w-0 text-surface-100">${STACKED_SOURCE_LABEL}</dd>`);
    expect(session.replace(STACKED_SOURCE_LABEL, SOURCE_LABELS.snapshot)).toBe(BEFORE_TERMINAL_SESSION);
    expect(render(STACKED, { view: viewOf(), session: sessionOf({ source: 'candidate' }) })).toContain(
      '<dt class="text-surface-400">Source</dt><dd class="min-w-0 text-surface-100">Approved changes</dd>',
    );
    // The fixed label stays, once: results are not official evidence.
    for (const html of [available, unavailable, session]) {
      expect(count(text(html), FIXED_LABEL)).toBe(1);
      expect(html).not.toMatch(GREEN);
    }
  });

  it('renders the panel exactly as before the edit for a run without a stack', () => {
    expect(render(RUN, { view: viewOf() })).toBe(BEFORE_TERMINAL_AVAILABLE);
    expect(render(RUN, { view: viewOf({ eligibility: UNAVAILABLE }) })).toBe(BEFORE_TERMINAL_UNAVAILABLE);
    expect(render(RUN, { view: viewOf(), session: sessionOf({ source: 'snapshot' }) })).toBe(BEFORE_TERMINAL_SESSION);
    expect(render(withStack({ ...STACK, runs: [] }), { view: viewOf({ eligibility: UNAVAILABLE }) })).toBe(BEFORE_TERMINAL_UNAVAILABLE);
  });

  it('wires the label and the hints in the panel, and only there (source pins, B-17)', () => {
    const panel = source('components/terminal/TerminalPanel.tsx');
    expect(panel).toContain('{session.source ? sourceLabel(session.source, run) : NOT_REPORTED}');
    expect(panel).toContain('<Facts session={session} readOnly={readOnly} run={run} />');
    expect(panel).toContain('{sourceLabel(item, run)}');
    expect(panel).toContain('{sourceNote(view.eligibility, item, run)}');
    expect(panel).not.toContain('SOURCE_LABELS');
    // The alert keeps the server's sentence as it was sent: the rewording is only the radios' note.
    expect(panel).toContain("setAlert({ text: errorMessage(error), from: 'action' })");
    expect(count(panel, 'STACKED_')).toBe(0);
  });
});

// ---------------------------------------------------------------- AC-3: no green token in the Terminal's files

describe('S-10.2 AC-3: no file under src/components/terminal contains a green token (WS14)', () => {
  it('scans every file, comments included', () => {
    const folder = fileURLToPath(new URL('./components/terminal/', import.meta.url));
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]));
    const found = files(folder);
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((file) => GREEN.test(readFileSync(file, 'utf8')))).toEqual([]);
    for (const value of [STACKED_SOURCE_LABEL, STACKED_SOURCE_HINT, STACKED_CANDIDATE_HINT, ...Object.values(STACKED_REASONS)]) expect(value).not.toMatch(GREEN);
  });
});
