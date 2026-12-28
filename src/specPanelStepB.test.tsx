// WS15 step B, frontend S-9.2 (architecture A-19; packet P9 with its Amendment B, B-3 and B-6 to
// B-14): the Spec tab's step B surfaces by static render with seeds and a stubbed fetch: the focus
// notice and the switch dialog, the impact report of an approved version, the story actions through
// the panel, the patch series, the done coverage and the server's switches, and the step A markup
// kept byte for byte without the new fields. No jsdom, no server, no model and no browser here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError, setApiBaseUrl } from './services/api';
import { chipTone, codeClass, statusChipClass, toneBox, toneText } from './components/coding/ui';
import { FIELD_HINT_CLASS, FIELD_LABEL_CLASS } from './components/common/fieldStyles';
import { ArtifactCard, type CardActions, type CardBlocks } from './components/specs/ArtifactCard';
import { REASON_LENGTH_TEXT } from './components/specs/editing';
import { FocusNotice } from './components/specs/FocusNotice';
import { IMPACT_LOADING_TEXT, ImpactPanel, NO_EARLIER_VERSION_TEXT, comparedWithText } from './components/specs/ImpactPanel';
import { TRACK_LABELS } from './components/specs/labels';
import {
  ADVISORY_PATCH_SUFFIX,
  DOUBLE_PATCH_SUFFIX,
  KEPT_PATCH_SUFFIX,
  NOTHING_TO_EXPORT_TEXT,
  PATCH_EXPORT_OFF_TEXT,
  PatchSeriesCard,
  downloadBlocker,
  patchItemText,
} from './components/specs/PatchSeriesCard';
import { storyStatuses } from './components/specs/board';
import { REACTIVATE_SPEC } from './components/specs/ReactivateDialog';
import {
  SPEC_TITLE_ID,
  SpecPanel,
  acceptanceKeptText,
  closesOnRefusal,
  failureText,
  intentGapRecordedText,
  refusalMessage,
  sendStoryAction,
  switchFromFocus,
  type SpecPanelSeed,
} from './components/specs/SpecPanel';
import { CHOOSE_TRACK_TEXT, SWITCH_DIALOG_ID, SWITCH_REASON_HINT, SwitchDialog, keepDirectProblem } from './components/specs/SwitchDialog';
import {
  ABANDONED_FOCUS_TEXT,
  FOCUS_NOTE,
  IMPACT_CLOSE,
  IMPACT_OPEN,
  KEEP_ACCEPTANCE,
  KEEP_DIRECT,
  KEEP_DIRECT_OWN_REASON,
  PATCH_DOWNLOAD,
  PATCH_FORMAT_DIFF,
  PATCH_FORMAT_MBOX,
  PATCH_PREVIEW,
  REPORT_GAP,
  REVIEW_RECOMMENDATION,
  SWITCHES_SUMMARY,
  SWITCH_CLOSE,
  SWITCH_CONFIRM,
  SWITCH_TITLE,
  coverageText,
  downloadSavedText,
  focusDecisionText,
  patchListText,
  policyRows,
} from './components/specs/stepB';
import {
  SPEC_POLICY_KEYS,
  type ArtifactEntry,
  type ImpactView,
  type PatchPreview,
  type SpecConfig,
  type SpecCoverage,
  type SpecPolicy,
  type SpecState,
  type StoryEntry,
  type StorySetView,
  type TaskFocus,
  type TaskFocusDirect,
  type TriageView,
  type VersionSummary,
} from './types/specs';

const mockAuth = vi.fn();
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockAuth() }));
afterEach(() => {
  vi.unstubAllGlobals();
  setApiBaseUrl('');
});

const OWNER = 'owner-0001';
const MENTOR = 'mentor-0002';
const READER = 'reader-0003';
const SHA = 'b'.repeat(64);
const OFF_TEXT = 'Model drafting is off on this server. Use a template draft.';

const config = (): SpecConfig => ({
  enabled: true,
  drafting: { available: false, reason: { code: 'spec_drafting_off', text: OFF_TEXT }, budget_remaining: 0 },
  packet: { soft: 6000, hard: 12000 },
  rules_version: '2026-12-22.1',
});
const decision = (overrides: Partial<TriageView> = {}): TriageView => ({
  id: 'tri-1',
  task_id: 'task-1',
  input_sha256: SHA,
  rules_version: '2026-12-22.1',
  score: 1,
  margin: 3,
  rule_track: 'direct',
  signals: [],
  question: false,
  options: ['direct', 'light', 'full'],
  final_track: 'direct',
  decided_by: 'rules',
  override_reason: null,
  created_by: OWNER,
  created_at: '2026-12-23T09:00:00Z',
  model_call_estimate: { full: 5, light: 2, epics: null, epics_assumed: true, basis: 'One model call per AI draft.' },
  ...overrides,
});
const version = (overrides: Partial<VersionSummary> = {}): VersionSummary => ({
  id: 'ver-req-1',
  spec_id: 'spec-1',
  kind: 'requirements',
  epic_key: '',
  version: 1,
  status: 'draft',
  origin: 'template',
  provider: null,
  content_sha256: SHA,
  revision: 1,
  stale: false,
  stale_reasons: [],
  lint: { errors: 0, warnings: 1 },
  required_roles: ['editor'],
  approvals: [],
  author_ids: [OWNER],
  created_by: OWNER,
  created_at: '2026-12-23T09:00:00Z',
  updated_at: '2026-12-23T09:00:00Z',
  ...overrides,
});
const entry = (latest: VersionSummary, approved: VersionSummary | null = null): ArtifactEntry => ({
  kind: latest.kind,
  epic_key: latest.epic_key,
  latest,
  approved,
});
const story = (key: string, overrides: Partial<StoryEntry> = {}): StoryEntry => ({
  key,
  title: `Story ${key}`,
  status: 'ready',
  run_id: null,
  run_status: null,
  wave: 1,
  depends_on: [],
  size: 'M',
  risk: 'medium',
  packet_tokens: 840,
  ...overrides,
});
const storySet = (overrides: Partial<StorySetView> = {}): StorySetView => ({
  epic_key: '',
  stories_artifact_id: 'ver-st-1',
  stories_version: 1,
  stories_status: 'approved',
  stale: false,
  readiness: { verdict: 'PASS', findings: [] },
  waves: { by_story: { 'S-1.1': 1 }, order: [['S-1.1']], external: [], cycle: [] },
  stories: [story('S-1.1')],
  dropped: [],
  ...overrides,
});
const state = (overrides: Partial<SpecState> = {}): SpecState => ({
  schema_version: 'spec-state/1.0',
  as_of: '2026-12-23T09:00:00Z',
  task: { id: 'task-1', title: 'Calculator', plan_approved: true, plan_sha256: SHA },
  spec: {
    id: 'spec-1',
    task_id: 'task-1',
    track: 'light',
    status: 'active',
    revision: 3,
    triage_id: 'tri-2',
    task_plan_sha256: SHA,
    created_by: OWNER,
    created_at: '2026-12-23T09:00:00Z',
    updated_at: '2026-12-23T09:00:00Z',
    plan_current: true,
  },
  track: 'light',
  triage: {
    spec_decision: decision({ id: 'tri-2', final_track: 'light', decided_by: 'user', override_reason: 'Two modules change.' }),
    latest: null,
  },
  artifacts: [],
  story_sets: [],
  next_actions: [],
  counts: null,
  model_call_estimate: { full: 5, light: 2, epics: null, epics_assumed: true, basis: 'One model call per AI draft.' },
  ...overrides,
});
// Approval times stay null and the state has no as_of, so the markup holds no local date or time.
const approval = (user: string, role: string, selfAuthored: boolean) => ({
  user_id: user,
  role,
  decision: 'approve',
  sha256: SHA,
  self_authored: selfAuthored,
  note: null,
  at: null,
});

function panel(
  initial: SpecPanelSeed,
  props: { canEdit?: boolean; archived?: boolean; isMentor?: boolean; nameOf?: (accountId: string) => string | null } = {},
  viewer: { id: string; role: 'builder' | 'candidate' } = { id: OWNER, role: 'builder' },
) {
  mockAuth.mockReturnValue({ user: { email: `${viewer.id}@example.com`, full_name: null, ...viewer } });
  return renderToStaticMarkup(
    <SpecPanel
      taskId="task-1"
      canEdit={props.canEdit ?? true}
      archived={props.archived ?? false}
      isMentor={props.isMentor}
      nameOf={props.nameOf}
      initial={initial}
    />,
  ).replace(/<!-- -->/g, '');
}

/** (a) Direct, no spec. */
const stepASeedA = (): SpecPanelSeed => ({ config: config(), triage: { latest: null, history: [] }, state: null });
/** (b) A light spec: approved requirements and stories, S-1.1 accepted (run-9), S-1.2 in review (run-8) after S-1.1. */
const stepASeedB = (): SpecPanelSeed => {
  const requirements = version({ status: 'approved', revision: 3, approvals: [approval(OWNER, 'editor', true)] });
  const stories = version({ id: 'ver-st-1', kind: 'stories', status: 'approved', revision: 2, approvals: [approval(OWNER, 'editor', true)] });
  return {
    config: config(),
    triage: { latest: null, history: [] },
    state: state({
      as_of: null,
      artifacts: [entry(requirements, requirements), entry(stories, stories)],
      story_sets: [
        storySet({
          waves: { by_story: { 'S-1.1': 1, 'S-1.2': 2 }, order: [['S-1.1'], ['S-1.2']], external: [], cycle: [] },
          stories: [
            story('S-1.1', { status: 'accepted', run_id: 'run-9', run_status: 'accepted_local_review' }),
            story('S-1.2', { status: 'in_review', run_id: 'run-8', run_status: 'completed_pending_review', wave: 2, depends_on: ['S-1.1'] }),
          ],
        }),
      ],
    }),
  };
};

// The markup of both seeds, captured once with the components as they were before P9 (Amendment
// B-14, A-26 CR-29 c: verify/p9-step-a-markup.json, sha256 2c65a6f9...6441f) and pasted here as
// literals. Never regenerate them from the edited components.
const STEP_A_MARKUP_DIRECT = [
  '<div class="rounded-lg border border-surface-800 bg-surface-900 p-4 sm:p-5">',
  '<div class="flex flex-wrap items-start justify-between gap-3"><div class="min-w-0">',
  '<h3 id="spec-title" tabindex="-1" class="text-lg font-semibold text-white">Spec</h3>',
  '<p class="mt-1 max-w-prose text-sm text-surface-300">A larger task can be planned as a spec first: requirements, an architecture on the full track, then stories that each become one focused coding run. A person approves every version; nothing is approved by a timer, by default or by a model.</p>',
  '</div>',
  '<button class="inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:cursor-not-allowed select-none bg-transparent border-transparent text-surface-300 hover:text-white hover:bg-surface-800 disabled:bg-transparent disabled:text-surface-500 text-sm px-3.5 py-2 gap-2" id="spec-reload" type="button">',
  '<span class="shrink-0">',
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-refresh-cw h-4 w-4" aria-hidden="true">',
  '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"></path><path d="M21 3v5h-5"></path>',
  '<path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"></path><path d="M8 16H3v5"></path></svg>',
  '</span>Reload spec</button></div><p role="status" aria-live="polite" class="sr-only"></p>',
  '<div class="mt-4 space-y-4">',
  '<section aria-labelledby="spec-triage-title" class="rounded-lg border border-surface-800 bg-surface-950 p-4">',
  '<h4 id="spec-triage-title" tabindex="-1" class="text-base font-semibold text-white">Track</h4>',
  '<p class="mt-1 text-base font-medium text-white">Direct — one agent, no spec</p>',
  '<p class="mt-1 max-w-prose text-sm text-surface-300">Builder creates no spec and makes no model call for a Direct task. Start coding works from the approved plan as before.</p>',
  '<p class="mt-1 max-w-prose text-sm text-surface-300">No track is recorded for this task yet. Direct is the default.</p>',
  '<div class="mt-3 flex flex-wrap gap-2">',
  '<button class="inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:cursor-not-allowed select-none bg-surface-800 hover:bg-surface-700 text-surface-100 border-surface-700 disabled:bg-surface-900 disabled:text-surface-400 disabled:border-surface-800 text-sm px-3.5 py-2 gap-2" type="button">Check the track</button>',
  '<button class="inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:cursor-not-allowed select-none bg-transparent border-surface-600 text-surface-200 hover:bg-surface-800 hover:text-white disabled:bg-transparent disabled:text-surface-500 disabled:border-surface-800 text-sm px-3.5 py-2 gap-2" type="button">Use a different track</button>',
  '</div></section></div></div>',
].join('');
const STEP_A_MARKUP_LIGHT = [
  '<div class="rounded-lg border border-surface-800 bg-surface-900 p-4 sm:p-5">',
  '<div class="flex flex-wrap items-start justify-between gap-3"><div class="min-w-0">',
  '<h3 id="spec-title" tabindex="-1" class="text-lg font-semibold text-white">Spec</h3>',
  '<p class="mt-1 max-w-prose text-sm text-surface-300">A larger task can be planned as a spec first: requirements, an architecture on the full track, then stories that each become one focused coding run. A person approves every version; nothing is approved by a timer, by default or by a model.</p>',
  '</div>',
  '<button class="inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:cursor-not-allowed select-none bg-transparent border-transparent text-surface-300 hover:text-white hover:bg-surface-800 disabled:bg-transparent disabled:text-surface-500 text-sm px-3.5 py-2 gap-2" id="spec-reload" type="button">',
  '<span class="shrink-0">',
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-refresh-cw h-4 w-4" aria-hidden="true">',
  '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"></path><path d="M21 3v5h-5"></path>',
  '<path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"></path><path d="M8 16H3v5"></path></svg>',
  '</span>Reload spec</button></div><p role="status" aria-live="polite" class="sr-only"></p>',
  '<div class="mt-4 space-y-4">',
  '<section aria-labelledby="spec-triage-title" class="rounded-lg border border-surface-800 bg-surface-950 p-4">',
  '<h4 id="spec-triage-title" tabindex="-1" class="text-base font-semibold text-white">Track</h4>',
  '<p class="mt-1 text-base font-medium text-white">Light spec — one short spec and a few focused runs</p>',
  '<dl class="mt-3 grid gap-1 text-sm"><div class="flex min-w-0 flex-wrap gap-x-1.5">',
  '<dt class="text-surface-400">Decision</dt>',
  '<dd class="min-w-0 break-words text-surface-200">Chosen by a person. Reason: Two modules change.</dd></div>',
  '<div class="flex min-w-0 flex-wrap gap-x-1.5"><dt class="text-surface-400">Rules&#x27; track</dt>',
  '<dd class="min-w-0 break-words text-surface-200">Direct — one agent, no spec (score 1, margin 3, rules 2026-12-22.1)</dd>',
  '</div></dl>',
  '<p class="mt-3 max-w-prose text-sm text-surface-300">If every artifact is drafted with AI, the full track takes about 5 model calls (the epic count is assumed until approved requirements name the epics); the light track about 2. Template and hand-written drafts make no model call.</p>',
  '<p class="mt-1 max-w-prose text-sm text-surface-400">One model call per AI draft.</p>',
  '<div class="mt-3 flex flex-wrap gap-2">',
  '<button class="inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:cursor-not-allowed select-none bg-transparent border-surface-600 text-surface-200 hover:bg-surface-800 hover:text-white disabled:bg-transparent disabled:text-surface-500 disabled:border-surface-800 text-sm px-3.5 py-2 gap-2" type="button">Use a different track</button>',
  '</div></section><div class="space-y-1 text-sm text-surface-300">',
  '<p>Light spec — one short spec and a few focused runs. Spec active, revision 3.</p></div>',
  '<p id="spec-drafting-reason" class="max-w-prose text-sm text-surface-300">Draft with AI: Model drafting is off on this server. Use a template draft.</p>',
  '<article aria-labelledby="spec-card-requirements" class="rounded-lg border border-surface-800 bg-surface-950 p-4">',
  '<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">',
  '<h4 id="spec-card-requirements" tabindex="-1" class="text-base font-semibold text-white">Requirements</h4>',
  '<div class="flex flex-wrap items-center gap-2 text-sm"><span class="text-surface-300">Version 1</span>',
  '<span class="inline-flex max-w-full items-center rounded border px-2 py-0.5 text-sm font-semibold border-amber-500/30 bg-amber-500/15 text-amber-300">Approved by its author (not independent review)</span>',
  '<span class="text-surface-300">Template</span></div></div><dl class="mt-3 grid gap-1.5 text-sm">',
  '<div class="flex min-w-0 flex-wrap items-baseline gap-x-1.5"><dt class="text-surface-400">Digest</dt>',
  '<dd class="min-w-0 break-words text-surface-200">',
  '<span class="inline-flex max-w-full flex-wrap items-baseline gap-x-3 gap-y-1">',
  '<span data-digest="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" class="min-w-0 font-mono text-[13px] text-surface-100">',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span>bbbb</span></span>',
  '<button type="button" aria-label="Copy Requirements version 1 digest" class="inline-flex shrink-0 items-center gap-1 rounded-sm text-sm font-medium text-brand-300 underline-offset-2 hover:underline">',
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-copy h-3.5 w-3.5" aria-hidden="true">',
  '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect>',
  '<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path></svg>Copy</button>',
  '<span role="status" class="sr-only"></span></span></dd></div>',
  '<div class="flex min-w-0 flex-wrap items-baseline gap-x-1.5"><dt class="text-surface-400">Validation</dt>',
  '<dd class="min-w-0 break-words text-surface-200">Schema valid (Builder stores only valid documents). EARS lint: 0 errors, 1 warning.</dd>',
  '</div><div class="flex min-w-0 flex-wrap items-baseline gap-x-1.5"><dt class="text-surface-400">Approvals</dt>',
  '<dd class="min-w-0 break-words text-surface-200">A task editor approved it as its author. Required approvers: a task editor.</dd>',
  '</div></dl><details class="mt-3 text-sm">',
  '<summary class="cursor-pointer font-medium text-brand-300">Markdown of version 1</summary>',
  '<p role="status" class="mt-2 text-surface-300">Loading the Markdown view…</p></details>',
  '<div class="mt-3 flex flex-wrap gap-2">',
  '<button class="inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:cursor-not-allowed select-none bg-surface-800 hover:bg-surface-700 text-surface-100 border-surface-700 disabled:bg-surface-900 disabled:text-surface-400 disabled:border-surface-800 text-sm px-2.5 py-1 gap-1.5" type="button">Start from template</button>',
  '<button class="inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:cursor-not-allowed select-none bg-transparent border-surface-600 text-surface-200 hover:bg-surface-800 hover:text-white disabled:bg-transparent disabled:text-surface-500 disabled:border-surface-800 text-sm px-2.5 py-1 gap-1.5" disabled="" type="button" aria-describedby="spec-drafting-reason">Draft with AI</button>',
  '</div></article>',
  '<article aria-labelledby="spec-card-stories" class="rounded-lg border border-surface-800 bg-surface-950 p-4">',
  '<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">',
  '<h4 id="spec-card-stories" tabindex="-1" class="text-base font-semibold text-white">Stories</h4>',
  '<div class="flex flex-wrap items-center gap-2 text-sm"><span class="text-surface-300">Version 1</span>',
  '<span class="inline-flex max-w-full items-center rounded border px-2 py-0.5 text-sm font-semibold border-amber-500/30 bg-amber-500/15 text-amber-300">Approved by its author (not independent review)</span>',
  '<span class="text-surface-300">Template</span></div></div><dl class="mt-3 grid gap-1.5 text-sm">',
  '<div class="flex min-w-0 flex-wrap items-baseline gap-x-1.5"><dt class="text-surface-400">Digest</dt>',
  '<dd class="min-w-0 break-words text-surface-200">',
  '<span class="inline-flex max-w-full flex-wrap items-baseline gap-x-3 gap-y-1">',
  '<span data-digest="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" class="min-w-0 font-mono text-[13px] text-surface-100">',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span class="mr-[0.4em]">bbbb</span><wbr/>',
  '<span class="mr-[0.4em]">bbbb</span><wbr/><span>bbbb</span></span>',
  '<button type="button" aria-label="Copy Stories version 1 digest" class="inline-flex shrink-0 items-center gap-1 rounded-sm text-sm font-medium text-brand-300 underline-offset-2 hover:underline">',
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-copy h-3.5 w-3.5" aria-hidden="true">',
  '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect>',
  '<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path></svg>Copy</button>',
  '<span role="status" class="sr-only"></span></span></dd></div>',
  '<div class="flex min-w-0 flex-wrap items-baseline gap-x-1.5"><dt class="text-surface-400">Validation</dt>',
  '<dd class="min-w-0 break-words text-surface-200">Schema valid (Builder stores only valid documents). EARS lint: 0 errors, 1 warning.</dd>',
  '</div><div class="flex min-w-0 flex-wrap items-baseline gap-x-1.5"><dt class="text-surface-400">Approvals</dt>',
  '<dd class="min-w-0 break-words text-surface-200">A task editor approved it as its author. Required approvers: a task editor.</dd>',
  '</div></dl><details class="mt-3 text-sm">',
  '<summary class="cursor-pointer font-medium text-brand-300">Markdown of version 1</summary>',
  '<p role="status" class="mt-2 text-surface-300">Loading the Markdown view…</p></details>',
  '<div class="mt-3 flex flex-wrap gap-2">',
  '<button class="inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:cursor-not-allowed select-none bg-surface-800 hover:bg-surface-700 text-surface-100 border-surface-700 disabled:bg-surface-900 disabled:text-surface-400 disabled:border-surface-800 text-sm px-2.5 py-1 gap-1.5" type="button">Start from template</button>',
  '<button class="inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:cursor-not-allowed select-none bg-transparent border-surface-600 text-surface-200 hover:bg-surface-800 hover:text-white disabled:bg-transparent disabled:text-surface-500 disabled:border-surface-800 text-sm px-2.5 py-1 gap-1.5" disabled="" type="button" aria-describedby="spec-drafting-reason">Draft with AI</button>',
  '</div></article><div class="space-y-4">',
  '<section aria-labelledby="spec-readiness-light" class="rounded-lg border border-surface-800 bg-surface-950 p-4">',
  '<div class="flex flex-wrap items-baseline gap-x-3 gap-y-2">',
  '<h4 id="spec-readiness-light" class="text-base font-semibold text-white">Readiness</h4>',
  '<span class="inline-flex max-w-full items-center rounded border px-2 py-0.5 text-sm font-semibold border-surface-700 bg-surface-800 text-surface-200">PASS</span>',
  '</div>',
  '<p class="mt-1 max-w-prose text-sm text-surface-300">Every readiness check passes. Checked on stories version 1 (approved).</p>',
  '<p class="mt-2 text-sm text-surface-300">No findings.</p><div class="mt-3 text-sm text-surface-300">',
  '<p>Waves: <span>1: <span class="font-mono text-[13px] text-surface-100">S-1.1</span></span>',
  '<span> · 2: <span class="font-mono text-[13px] text-surface-100">S-1.2</span></span></p></div></section>',
  '<section aria-labelledby="spec-board-light" class="rounded-lg border border-surface-800 bg-surface-950 p-4">',
  '<h4 id="spec-board-light" class="text-base font-semibold text-white">Story board</h4>',
  '<p class="mt-1 max-w-prose text-sm text-surface-400">A story turns green only when its run was verified from real container evidence and accepted by its distinct reviewer.</p>',
  '<div class="mt-3"><h5 class="text-sm font-semibold text-surface-200">Wave 1</h5>',
  '<ul class="divide-y divide-surface-800 border-b border-t border-surface-800"><li class="py-3">',
  '<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">',
  '<span id="spec-story-S-1-1" class="font-mono text-[13px] shrink-0 text-surface-100">S-1.1</span>',
  '<pre class="min-w-0 flex-1 whitespace-pre-wrap break-words font-sans text-sm font-medium text-white">Story S-1.1</pre>',
  '<span class="inline-flex max-w-full items-center rounded border px-2 py-0.5 text-sm font-semibold border-emerald-500/30 bg-emerald-500/15 text-emerald-300">Accepted</span>',
  '</div><p class="mt-1 text-sm text-surface-300">Size M · risk medium · packet about 840 tokens</p>',
  '<div class="mt-2 flex flex-wrap items-start gap-2">',
  '<a href="#/coding?task=task-1&amp;story=S-1.1" class="inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:cursor-not-allowed select-none bg-brand-600 hover:bg-brand-500 text-on-accent border-transparent disabled:bg-surface-800 disabled:text-surface-400 disabled:border-surface-700 text-sm px-2.5 py-1 gap-1.5" aria-describedby="spec-story-S-1-1">',
  '<span class="shrink-0">',
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-code-xml h-4 w-4" aria-hidden="true">',
  '<path d="m18 16 4-4-4-4"></path><path d="m6 8-4 4 4 4"></path><path d="m14.5 4-5 16"></path></svg>',
  '</span>Start story run</a>',
  '<a href="#/coding?run=run-9" class="inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:cursor-not-allowed select-none bg-transparent border-transparent text-surface-300 hover:text-white hover:bg-surface-800 disabled:bg-transparent disabled:text-surface-500 text-sm px-2.5 py-1 gap-1.5" aria-describedby="spec-story-S-1-1">Open the story&#x27;s latest run</a>',
  '</div></li></ul></div><div class="mt-3"><h5 class="text-sm font-semibold text-surface-200">Wave 2</h5>',
  '<ul class="divide-y divide-surface-800 border-b border-t border-surface-800"><li class="py-3">',
  '<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">',
  '<span id="spec-story-S-1-2" class="font-mono text-[13px] shrink-0 text-surface-100">S-1.2</span>',
  '<pre class="min-w-0 flex-1 whitespace-pre-wrap break-words font-sans text-sm font-medium text-white">Story S-1.2</pre>',
  '<span class="inline-flex max-w-full items-center rounded border px-2 py-0.5 text-sm font-semibold border-amber-500/30 bg-amber-500/15 text-amber-300">In review</span>',
  '</div>',
  '<p class="mt-1 text-sm text-surface-300">Size M · risk medium · packet about 840 tokens · after S-1.1</p>',
  '<div class="mt-2 flex flex-wrap items-start gap-2">',
  '<a href="#/coding?task=task-1&amp;story=S-1.2" class="inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:cursor-not-allowed select-none bg-brand-600 hover:bg-brand-500 text-on-accent border-transparent disabled:bg-surface-800 disabled:text-surface-400 disabled:border-surface-700 text-sm px-2.5 py-1 gap-1.5" aria-describedby="spec-story-S-1-2">',
  '<span class="shrink-0">',
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-code-xml h-4 w-4" aria-hidden="true">',
  '<path d="m18 16 4-4-4-4"></path><path d="m6 8-4 4 4 4"></path><path d="m14.5 4-5 16"></path></svg>',
  '</span>Start story run</a>',
  '<a href="#/coding?run=run-8" class="inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:cursor-not-allowed select-none bg-transparent border-transparent text-surface-300 hover:text-white hover:bg-surface-800 disabled:bg-transparent disabled:text-surface-500 text-sm px-2.5 py-1 gap-1.5" aria-describedby="spec-story-S-1-2">Open the story&#x27;s latest run</a>',
  '</div></li></ul></div></section></div></div></div>',
].join('');

describe('S-9.2 AC-3: without the new fields the panel renders exactly as today', () => {
  it('renders the two step A seeds byte for byte as before the change (no policy, no focus, no new entry field)', () => {
    expect(panel(stepASeedA())).toBe(STEP_A_MARKUP_DIRECT);
    expect(panel(stepASeedB())).toBe(STEP_A_MARKUP_LIGHT);
  });
});

// ---------------------------------------------------------------- step B fixtures and helpers

const decode = (html: string) =>
  html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
/** Each input, select and textarea that is not inside a <label> (labels never nest here). */
function unlabelled(html: string): string[] {
  const offenders: string[] = [];
  for (const match of html.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
    const before = html.slice(0, match.index);
    const opened = (before.match(/<label\b/g) ?? []).length;
    const closed = (before.match(/<\/label>/g) ?? []).length;
    if (opened <= closed) offenders.push(match[0].slice(0, 90));
  }
  return offenders;
}
const fieldCount = (html: string) => (html.match(/<(input|select|textarea)\b/g) ?? []).length;
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const button = (label: string) => new RegExp(`<button[^>]*>${escape(label)}</button>`);
const disabledButton = (label: string) => new RegExp(`<button[^>]*disabled=""[^>]*>${escape(label)}</button>`);
const count = (html: string, part: string) => html.split(part).length - 1;
/** The radios of one group in document order, with their value and whether each is checked. */
const radios = (html: string, name: string) =>
  [...html.matchAll(new RegExp(`<input type="radio" name="${name}"[^>]*>`, 'g'))].map((match) => ({
    value: /value="([^"]*)"/.exec(match[0])?.[1],
    checked: /checked=""/.test(match[0]),
  }));
const source = (file: string) =>
  readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), file), 'utf8').replace(/\r\n/g, '\n');

/** The server's default step B switches (GET /specs/config `policy`, A-7; backend app/core/config.py). */
const POLICY: SpecPolicy = {
  stacked_base: true,
  stack_run_choice: 'status_run',
  stack_max_bytes: 128000,
  stack_foreign_runs: 'task_editors',
  stack_evidence: 'real_only',
  packet_dependency_notes: 'facts',
  unordered_overlap: 'fail',
  focus_monitor: 'recommend',
  switch_template: true,
  stop_on_packet_change: true,
  reverify_on_intent_change: true,
  reverify_on_base_change: true,
  reverify_policy: 'editor_may_keep',
  intent_gap_reporters: 'editors_and_run_reviewer',
  done_gate: 'every_story',
  drop_needs_reason: true,
  done_epics: 'every_epic',
  done_plan_rule: 'story_intent',
  done_lists_stories: true,
  patch_export: true,
  patch_default_format: 'mbox',
  patch_index_lines: true,
  patch_max_bytes: 4194304,
  patch_author: 'Builder story export <story-export@builder.invalid>',
  patch_exporters: 'run_viewers',
};
const DEVIATION =
  'Operator-only deviation from D-A15: on this server, Done (verified run) does not need every story of the spec accepted.';
const stepBConfig = (overrides: Partial<SpecConfig> = {}): SpecConfig => ({ ...config(), policy: POLICY, policy_deviations: [], ...overrides });

const REC_TEXT = 'This Direct run grew past one focused change: a light spec splits it into stories.';
const SIGNALS = [
  { code: 'many_files', text: 'The run changed 9 files (the limit is 6).' },
  { code: 'many_modules', text: 'The run touched 4 modules (the limit is 3).' },
];
const SUGGESTED =
  'The focus monitor recommended the Light spec track after run run-d1ab: The run changed 9 files (the limit is 6); The run touched 4 modules (the limit is 3).';
const direct = (overrides: Partial<TaskFocusDirect> = {}): TaskFocusDirect => ({
  run_id: 'run-d1ab2c3d4e',
  recommendation: { action: 'switch_track', track: 'light', text: REC_TEXT },
  suggested_reason: SUGGESTED,
  signals: SIGNALS,
  decision: null,
  spec_status: null,
  ...overrides,
});
const taskFocus = (value: TaskFocusDirect | null): TaskFocus => ({ enabled: true, rules_version: '2026-12-24.1', direct: value, stories: [] });
const directSeed = (focus: TaskFocus | null, extra: Partial<SpecPanelSeed> = {}): SpecPanelSeed => ({
  config: stepBConfig(),
  triage: { latest: null, history: [] },
  state: null,
  focus,
  ...extra,
});
const WARNING_BOX = `<div role="status" class="rounded-md border p-3 text-sm ${toneBox.warning}">`;
const NEUTRAL_BOX = `<div role="status" class="rounded-md border p-3 text-sm ${toneBox.neutral}">`;

const coverage = (overrides: Partial<SpecCoverage> = {}): SpecCoverage => ({
  applies: true,
  accepted: 1,
  total: 3,
  text: '1 of 3 stories of the spec are accepted',
  missing_epics: [],
  stale_sets: [],
  old_plan_stories: [],
  ...overrides,
});
/** A light spec on a step B server: approved requirements and stories, one story per action case. */
const stepBState = (overrides: Partial<SpecState> = {}, setOverrides: Partial<StorySetView> = {}): SpecState => {
  const requirements = version({ status: 'approved', revision: 3, approvals: [approval(OWNER, 'editor', true)] });
  const stories = version({ id: 'ver-st-1', kind: 'stories', status: 'approved', revision: 2, approvals: [approval(OWNER, 'editor', true)] });
  return state({
    as_of: null,
    artifacts: [entry(requirements, requirements), entry(stories, stories)],
    story_sets: [
      storySet({
        stories: [
          story('S-1.1', { status: 'accepted', run_id: 'run-1', run_status: 'accepted_local_review', satisfied: true, stack: null }),
          story('S-1.2', { status: 'in_review', run_id: 'run-2', run_status: 'completed_pending_review', satisfied: false, stack: null }),
          story('S-1.3', { status: 'needs_work', run_id: 'run-3', run_status: 'rejected', satisfied: false, stack: null }),
          story('S-1.4', { status: 'reverify', run_id: 'run-4', run_status: 'accepted_local_review', satisfied: false, stack: null }),
          story('S-1.5', { status: 'changed_since_accepted', run_id: 'run-5', run_status: 'accepted_local_review', satisfied: false, stack: null }),
          story('S-1.6', { status: 'ready', satisfied: false, stack: null }),
        ],
        ...setOverrides,
      }),
    ],
    coverage: coverage(),
    ...overrides,
  });
};
const stepBSeed = (overrides: Partial<SpecState> = {}, extra: Partial<SpecPanelSeed> = {}, setOverrides: Partial<StorySetView> = {}): SpecPanelSeed => ({
  config: stepBConfig(),
  triage: { latest: null, history: [] },
  state: stepBState(overrides, setOverrides),
  ...extra,
});
/** Each story row's markup by its key (a row runs until the next row starts). */
function rows(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of html.split('<li class="py-3">').slice(1)) {
    const key = /^<div[^>]*><span id="spec-story-[^"]*"[^>]*>([^<]+)<\/span>/.exec(part)?.[1];
    if (key) out[key] = part;
  }
  return out;
}
/**
 * The element tree a component returns. Static markup holds no React keys and no props, so the
 * component is called inside another component's render (its hooks run there; effects do not).
 */
function treeOf(render: () => ReactNode): ReactNode {
  let tree: ReactNode = null;
  function Capture() {
    tree = render();
    return null;
  }
  renderToStaticMarkup(<Capture />);
  return tree;
}
/** Every element of `type` in a tree, in document order, through host elements and fragments. */
function elementsOf(tree: ReactNode, type: unknown): ReactElement[] {
  const found: ReactElement[] = [];
  const walk = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!isValidElement(node)) return;
    if (node.type === type) found.push(node);
    walk((node.props as { children?: ReactNode }).children);
  };
  walk(tree);
  return found;
}

// ---------------------------------------------------------------- S-9.2 AC-1: the focus notice

describe('S-9.2 AC-1: the focus notice beside the Track card (B-7, A-26 D-B45)', () => {
  it('shows the recommendation, its signals and the note in a warning status box, with the review button for a task editor', () => {
    const html = panel(directSeed(taskFocus(direct())));
    // Right after the Track card.
    expect(html).toContain(`</section>${WARNING_BOX}<p>${REC_TEXT}</p>`);
    expect(html).toContain(`<ul class="mt-2 list-disc space-y-1 pl-5"><li>${SIGNALS[0].text}</li><li>${SIGNALS[1].text}</li></ul>`);
    expect(html).toContain(`<p class="mt-2">${FOCUS_NOTE}</p>`);
    expect(FOCUS_NOTE).toBe('It is a recommendation only: nothing changes until a person decides.');
    expect(html).toMatch(new RegExp(`${escape(WARNING_BOX)}(?:(?!</div></div>).)*<button[^>]*type="button">${escape(REVIEW_RECOMMENDATION)}</button>`));
    expect(html).not.toMatch(disabledButton(REVIEW_RECOMMENDATION));
    // Never green, and nothing is decided by showing it.
    expect(html).not.toMatch(/emerald|green-/);
    expect(html).not.toContain('Decided for run');
  });

  it('offers no review button to a reader or on an archived task', () => {
    const reader = panel(directSeed(taskFocus(direct())), { canEdit: false }, { id: READER, role: 'builder' });
    const archived = panel(directSeed(taskFocus(direct())), { archived: true });
    for (const html of [reader, archived]) {
      expect(html).toContain(`${WARNING_BOX}<p>${REC_TEXT}</p>`);
      expect(html).toContain(FOCUS_NOTE);
      expect(html).not.toContain(REVIEW_RECOMMENDATION);
    }
  });

  it('disables the review button while the panel is busy (B-7; FocusNotice rendered directly, since the panel starts idle)', () => {
    const notice = (busy: boolean) =>
      renderToStaticMarkup(
        <FocusNotice focus={taskFocus(direct())} canEdit archived={false} busy={busy} actorName={() => 'you'} onReview={() => {}} />,
      ).replace(/<!-- -->/g, '');
    const sending = notice(true);
    expect(sending).toContain(`${WARNING_BOX}<p>${REC_TEXT}</p>`);
    expect(sending).toMatch(disabledButton(REVIEW_RECOMMENDATION));
    // Idle, the same notice offers the button enabled.
    const idle = notice(false);
    expect(idle).toMatch(button(REVIEW_RECOMMENDATION));
    expect(idle).not.toMatch(disabledButton(REVIEW_RECOMMENDATION));
  });

  it('renders nothing without a recommendation and a decision, without a direct view, or without a focus view', () => {
    const none = panel(directSeed(null));
    expect(panel(directSeed(taskFocus(null)))).toBe(none);
    expect(panel(directSeed(taskFocus(direct({ recommendation: null, suggested_reason: null, signals: [] }))))).toBe(none);
    expect(none).not.toContain(FOCUS_NOTE);
    expect(none).not.toContain('rounded-md border p-3 text-sm');
  });

  it('shows only the recorded decision in a neutral status box, naming the run and the person (B-2, D-B95 N-6)', () => {
    const PRIYA = 'Priya Rao <priya@example.com>';
    const decision = { triage_id: 'tri-9', final_track: 'direct', reason: 'Two small files only; it stays one run.', created_by: OWNER, created_at: null };
    const html = panel(directSeed(taskFocus(direct({ decision }))));
    const line = focusDecisionText('run-d1ab2c3d4e', decision, 'you');
    expect(line).toBe(`Decided for run run-d1ab: ${TRACK_LABELS.direct} by you: Two small files only; it stays one run.`);
    expect(html).toContain(`</section>${NEUTRAL_BOX}<p class="whitespace-pre-wrap break-words">${line}</p></div>`);
    expect(html).not.toContain(REC_TEXT);
    expect(html).not.toContain(FOCUS_NOTE);
    expect(html).not.toContain(REVIEW_RECOMMENDATION);
    // Another person's decision is named the way the task page names people.
    const theirs = panel(directSeed(taskFocus(direct({ decision: { ...decision, final_track: 'light', created_by: MENTOR } }))), {
      nameOf: (id) => (id === MENTOR ? PRIYA : null),
    });
    expect(text(theirs)).toContain(`Decided for run run-d1ab: ${TRACK_LABELS.light} by ${PRIYA}: Two small files only; it stays one run.`);
  });

  it('points an abandoned spec to the existing Reactivate button: no second one and no review button, and it stays', () => {
    const abandoned = stepBState({ spec: { ...state().spec, status: 'abandoned' } });
    const html = panel({ config: stepBConfig(), triage: { latest: null, history: [] }, state: abandoned, focus: taskFocus(direct({ spec_status: 'abandoned' })) });
    expect(html).toContain(`${WARNING_BOX}<p>${REC_TEXT}</p>`);
    expect(html).toContain(`<p class="mt-2">${FOCUS_NOTE}</p><p class="mt-2">${ABANDONED_FOCUS_TEXT}</p></div>`);
    expect(ABANDONED_FOCUS_TEXT).toBe('This task has an abandoned spec. Reactivate it to plan with stories.');
    expect(html).not.toContain(REVIEW_RECOMMENDATION);
    expect(count(html, `>${REACTIVATE_SPEC}</button>`)).toBe(1);
    // A decision recorded earlier keeps the abandoned text beside it.
    const decided = panel({
      config: stepBConfig(),
      triage: { latest: null, history: [] },
      state: abandoned,
      focus: taskFocus(direct({ spec_status: 'abandoned', decision: { triage_id: 't', final_track: 'direct', reason: null, created_by: OWNER, created_at: null } })),
    });
    expect(decided).toContain(`${NEUTRAL_BOX}<p class="whitespace-pre-wrap break-words">Decided for run run-d1ab: ${TRACK_LABELS.direct} by you</p><p class="mt-2">${ABANDONED_FOCUS_TEXT}</p></div>`);
    expect(count(decided, `>${REACTIVATE_SPEC}</button>`)).toBe(1);
  });
});

// ---------------------------------------------------------------- S-9.2 AC-1 and AC-2: the switch dialog

describe('S-9.2 AC-1 and AC-2: the switch dialog (B-8, A-26 CR-13)', () => {
  const dialog = (value: TaskFocusDirect) =>
    renderToStaticMarkup(<SwitchDialog direct={value} returnFocusId={SPEC_TITLE_ID} onConfirm={async () => {}} onClose={() => {}} />).replace(
      /<!-- -->/g,
      '',
    );

  it('titles the dialog, lists the recommended track first and checked, and prefills the server reason', () => {
    const html = dialog(direct());
    expect(html).toContain(`<div id="${SWITCH_DIALOG_ID}" role="dialog"`);
    expect(SWITCH_DIALOG_ID).toBe('spec-switch-dialog');
    expect(html).toContain(`<h2 id="${SWITCH_DIALOG_ID}-title" class="text-lg font-semibold text-white break-words">${SWITCH_TITLE}</h2>`);
    expect(html).toContain(`<div id="${SWITCH_DIALOG_ID}-description" class="mt-1 text-sm text-surface-400">${REC_TEXT}</div>`);
    expect(html).toContain('<legend class="mb-1 text-sm font-semibold text-white">Track</legend>');
    expect(radios(html, 'spec-switch-track')).toEqual([
      { value: 'light', checked: true },
      { value: 'full', checked: false },
    ]);
    expect(text(html)).toContain(`${TRACK_LABELS.light} ${TRACK_LABELS.full}`);
    // The reason: its label's first text node, prefilled with the server's suggestion (A-26 CR-13).
    expect(html).toMatch(new RegExp(`<label class="${escape(FIELD_LABEL_CLASS)}">Reason<textarea [^>]*aria-describedby="${SWITCH_DIALOG_ID}-reason-hint"[^>]*>${escape(SUGGESTED)}</textarea></label>`));
    expect(html).toMatch(/<textarea [^>]*maxlength="1000"/i);
    expect(html).toContain(`<p id="${SWITCH_DIALOG_ID}-reason-hint" class="mt-1 ${FIELD_HINT_CLASS}">${SWITCH_REASON_HINT}</p>`);
    expect(fieldCount(html)).toBe(3);
    expect(unlabelled(html)).toEqual([]);
    expect(html).not.toMatch(/<textarea[^>]*\saria-label=/);
  });

  it('sends the suggestion with one press, keeps Direct disabled with its own hint while the reason is the suggestion, and offers Not now', () => {
    const html = dialog(direct());
    expect(html).toMatch(button(SWITCH_CONFIRM));
    expect(html).not.toMatch(disabledButton(SWITCH_CONFIRM));
    expect(html).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-describedby="${SWITCH_DIALOG_ID}-keep-hint"[^>]*>${escape(KEEP_DIRECT)}</button>`));
    expect(html).toContain(`<p id="${SWITCH_DIALOG_ID}-keep-hint" class="${FIELD_HINT_CLASS}">${KEEP_DIRECT_OWN_REASON}</p>`);
    expect(KEEP_DIRECT_OWN_REASON).toBe('To keep Direct, replace the suggested text with your own reason.');
    expect(html).toMatch(button(SWITCH_CLOSE));
    expect(html).not.toMatch(disabledButton(SWITCH_CLOSE));
    expect(html).not.toContain('role="alert"');
    expect(html).not.toMatch(/emerald|green-/);
  });

  it('puts a full recommendation first, blocks Switch without a track, and blocks both without a reason', () => {
    expect(radios(dialog(direct({ recommendation: { action: 'switch_track', track: 'full', text: REC_TEXT } })), 'spec-switch-track')).toEqual([
      { value: 'full', checked: true },
      { value: 'light', checked: false },
    ]);
    const untracked = dialog(direct({ recommendation: { action: 'switch_track', track: null, text: REC_TEXT } }));
    expect(radios(untracked, 'spec-switch-track')).toEqual([
      { value: 'light', checked: false },
      { value: 'full', checked: false },
    ]);
    expect(untracked).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-describedby="${SWITCH_DIALOG_ID}-track-blocker"[^>]*>${escape(SWITCH_CONFIRM)}</button>`));
    expect(untracked).toContain(`<p id="${SWITCH_DIALOG_ID}-track-blocker" class="${FIELD_HINT_CLASS}">${CHOOSE_TRACK_TEXT}</p>`);
    expect(CHOOSE_TRACK_TEXT).toBe('Choose a track.');
    // Without a suggestion the reason starts empty: both choices wait for the person's reason.
    const empty = dialog(direct({ suggested_reason: null }));
    expect(empty).toMatch(new RegExp(`aria-describedby="${SWITCH_DIALOG_ID}-reason-hint"></textarea>`));
    expect(empty).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-describedby="${SWITCH_DIALOG_ID}-blocker"[^>]*>${escape(SWITCH_CONFIRM)}</button>`));
    expect(empty).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-describedby="${SWITCH_DIALOG_ID}-blocker"[^>]*>${escape(KEEP_DIRECT)}</button>`));
    expect(empty).toContain(`<p id="${SWITCH_DIALOG_ID}-blocker" class="${FIELD_HINT_CLASS}">${REASON_LENGTH_TEXT}</p>`);
    expect(empty).not.toContain(KEEP_DIRECT_OWN_REASON);
  });

  it('keeps Direct only with the person own words (keepDirectProblem)', () => {
    expect(keepDirectProblem(`  ${SUGGESTED}  `, SUGGESTED)).toBe(KEEP_DIRECT_OWN_REASON);
    expect(keepDirectProblem(SUGGESTED, `${SUGGESTED} `)).toBe(KEEP_DIRECT_OWN_REASON);
    expect(keepDirectProblem('Two small files only; it stays one run.', SUGGESTED)).toBeNull();
    expect(keepDirectProblem('abc', SUGGESTED)).toBe(REASON_LENGTH_TEXT);
    expect(keepDirectProblem('Two small files only.', null)).toBeNull();
    expect(keepDirectProblem('', undefined)).toBe(REASON_LENGTH_TEXT);
  });

  it('sends the edited reason and the chosen track, and the panel reloads after it (source pins: clicks do not run here)', () => {
    const dialogCode = source('components/specs/SwitchDialog.tsx');
    expect(dialogCode).toContain('await onConfirm(choice, reason.trim());');
    expect(dialogCode).toContain('if (track) void confirm(track);');
    expect(dialogCode).toContain("onClick={() => void confirm('direct')}");
    expect(dialogCode).toContain("const [reason, setReason] = useState(direct.suggested_reason ?? '');");
    const panelCode = source('components/specs/SpecPanel.tsx');
    expect(panelCode).toMatch(
      /<SwitchDialog\n\s*direct=\{switching\}\n\s*returnFocusId=\{SPEC_TITLE_ID\}\n\s*onConfirm=\{async \(track, reason\) => \{\n\s*let notice: string;\n\s*try \{\n\s*notice = await switchFromFocus\(\{ taskId, runId: switching\.run_id, track, reason \}\);\n\s*\} catch \(error\) \{\n(?:\s*\/\/[^\n]*\n)?\s*void refresh\(true\);\n\s*throw new Error\(failureText\(error\)\);\n\s*\}\n\s*await settle\(notice\);\n\s*setSwitching\(null\);\n\s*focusIfLost\(\);/,
    );
    expect(panelCode).toContain('onReview={(direct) => setSwitching(direct)}');
  });
});

// ---------------------------------------------------------------- S-9.1 AC-2 and S-9.2 AC-2: the panel's calls

const PANEL_API = 'http://spec-panel-b.test/api/v1';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const answers = (...replies: (() => Response | Promise<Response>)[]) => {
  const queue = [...replies];
  return vi.fn((_url: string, _init?: RequestInit) => Promise.resolve().then(queue.length > 1 ? queue.shift()! : queue[0]));
};
const stateBody = () => ({
  schema_version: 'spec-state/1.0',
  spec: { id: 'spec-1', task_id: 'task-1', track: 'light', status: 'active', revision: 4 },
  task: {},
  triage: {},
  artifacts: [],
  story_sets: [],
  next_actions: [],
});
const triageBody = (track: string) => ({
  id: 'tri-sw',
  task_id: 'task-1',
  rule_track: 'direct',
  options: ['direct', 'light', 'full'],
  final_track: track,
  decided_by: 'user',
  override_reason: 'A reason.',
});
const sent = (fetcher: ReturnType<typeof answers>, index: number) => {
  const [url, init] = fetcher.mock.calls[index] as [string, RequestInit & { headers: Headers }];
  return {
    call: `${init.method ?? 'GET'} ${url}`,
    key: init.headers.get('Idempotency-Key'),
    body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
  };
};

describe('the panel sends the story actions and the switch (B-6, B-8)', () => {
  it('reports an intent gap and keeps an acceptance with the spec revision, and words the notices', async () => {
    setApiBaseUrl(PANEL_API);
    const fetcher = answers(() => json(stateBody()));
    vi.stubGlobal('fetch', fetcher);
    expect(await sendStoryAction({ id: 'spec-1', revision: 3 }, 'S-1.1', 'report', 'It asks for floats.')).toBe(intentGapRecordedText('S-1.1'));
    expect(await sendStoryAction({ id: 'spec-1', revision: 3 }, 'S-1.1', 'keep', 'Its change is already in the pinned commit.')).toBe(
      acceptanceKeptText('S-1.1'),
    );
    expect(sent(fetcher, 0)).toEqual({
      call: `POST ${PANEL_API}/specs/spec-1/stories/S-1.1/intent-gap`,
      key: null,
      body: { expected_revision: 3, reason: 'It asks for floats.' },
    });
    expect(sent(fetcher, 1)).toEqual({
      call: `POST ${PANEL_API}/specs/spec-1/stories/S-1.1/keep-acceptance`,
      key: null,
      body: { expected_revision: 3, reason: 'Its change is already in the pinned commit.' },
    });
    expect(intentGapRecordedText('S-1.1')).toBe('Story S-1.1: the intent gap is recorded.');
    expect(acceptanceKeptText('S-1.2')).toBe('Story S-1.2: the acceptance is kept without a new run (not re-verified).');
  });

  it('passes a refusal on, so the dialog shows it', async () => {
    setApiBaseUrl(PANEL_API);
    const NOT_ALLOWED = 'This server does not let a person keep an acceptance without a new run (SPEC_REVERIFY_POLICY is not editor_may_keep).';
    vi.stubGlobal('fetch', answers(() => json({ detail: NOT_ALLOWED, code: 'keep_not_allowed' }, 409)));
    await expect(sendStoryAction({ id: 'spec-1', revision: 3 }, 'S-1.4', 'keep', 'Merged already.')).rejects.toMatchObject({
      status: 409,
      message: NOT_ALLOWED,
    });
  });

  it('switches with exactly the four body keys and an Idempotency-Key, for a spec track and for Direct', async () => {
    setApiBaseUrl(PANEL_API);
    const fetcher = answers(
      () => json({ triage: triageBody('light'), spec: stateBody() }, 201),
      () => json({ triage: triageBody('direct'), spec: null }, 201),
    );
    vi.stubGlobal('fetch', fetcher);
    expect(await switchFromFocus({ taskId: 'task-p9-sw1', runId: 'run-p9-sw1', track: 'light', reason: SUGGESTED })).toBe(
      `${TRACK_LABELS.light} is recorded as your choice and the spec is started.`,
    );
    expect(await switchFromFocus({ taskId: 'task-p9-sw2', runId: 'run-p9-sw2', track: 'direct', reason: 'Two small files only.' })).toBe(
      `${TRACK_LABELS.direct} is recorded as your choice. No spec is created.`,
    );
    const first = sent(fetcher, 0);
    expect(first.call).toBe(`POST ${PANEL_API}/specs/switch`);
    expect(first.body).toStrictEqual({ task_id: 'task-p9-sw1', run_id: 'run-p9-sw1', track: 'light', reason: SUGGESTED });
    expect(first.key).toMatch(/^[A-Za-z0-9_.:-]{8,80}$/);
    const second = sent(fetcher, 1);
    expect(second.body).toStrictEqual({ task_id: 'task-p9-sw2', run_id: 'run-p9-sw2', track: 'direct', reason: 'Two small files only.' });
    expect(second.key).toMatch(/^[A-Za-z0-9_.:-]{8,80}$/);
    expect(second.key).not.toBe(first.key);
  });

  it('loads the task focus with the spec and tolerates its failure (source pin: effects do not run here)', () => {
    const code = source('components/specs/SpecPanel.tsx');
    expect(code).toMatch(
      /await Promise\.all\(\[\n\s*specsApi\.getConfig\(\),\n\s*specsApi\.getTriage\(taskId\),\n\s*specsApi\.getSpecForTask\(taskId\),\n(?:\s*\/\/[^\n]*\n)?\s*specsApi\.taskFocus\(taskId\)\.catch\(\(\) => null\),\n\s*\]\);/,
    );
    expect(code).toMatch(/setLoad\(\{ status: 'ready', config, triage, state \}\);\n\s*setFocus\(taskFocus\);/);
    expect(code).toContain('const [focus, setFocus] = useState<TaskFocus | null>(() => initial?.focus ?? null);');
  });

  it('opens the story action dialog from the board and sends its reason, then reloads (source pin: clicks do not run here)', () => {
    const code = source('components/specs/SpecPanel.tsx');
    expect(code).toContain('satisfied={satisfied}');
    expect(code).toContain('policy={policy}');
    expect(code).toContain('onAction={(key, mode) => setStoryAction({ key, mode })}');
    expect(code).toContain('const satisfied = state ? storySatisfied(state.story_sets) : {};');
    // D-B107: a keep refused with revision_conflict reloads, then closes the dialog and shows the
    // refusal in the panel; any other refusal (every report's) reloads beside the open dialog.
    expect(code).toMatch(
      /<StoryActionDialog\n\s*id="spec-story-action-dialog"\n\s*mode=\{storyAction\.mode\}\n\s*storyKey=\{storyAction\.key\}\n\s*returnFocus=\{\(\) => \[document\.getElementById\(SPEC_TITLE_ID\)\]\}\n\s*onClose=\{\(\) => setStoryAction\(null\)\}\n(?:\s*\/\/[^\n]*\n)?\s*onSend=\{async \(reason\) => \{\n\s*let notice: string;\n\s*try \{\n\s*notice = await sendStoryAction\(spec, storyAction\.key, storyAction\.mode, reason\);\n\s*\} catch \(error\) \{\n\s*if \(closesOnRefusal\(storyAction\.mode, error\)\) \{\n(?:\s*\/\/[^\n]*\n)?\s*const stale = await refresh\(true\);\n\s*if \(live\.current\) \{\n\s*setStoryAction\(null\);\n\s*setMessage\(refusalMessage\(error, stale\)\);\n\s*\}\n\s*throw new Error\(failureText\(error\)\);\n\s*\}\n(?:\s*\/\/[^\n]*\n)?\s*void refresh\(true\);\n\s*throw new Error\(failureText\(error\)\);\n\s*\}\n\s*await settle\(notice\);\n\s*\}\}/,
    );
    expect(code.split('closesOnRefusal(').length - 1).toBe(2);
  });

  it('closes the keep dialog on a revision conflict once the panel reloaded, with the refusal in the panel (D-B107, review F2-3)', () => {
    // The server's 409 revision_conflict text (backend app/specs/service.py).
    const CHANGED = 'This spec changed. Reload it before saving; your changes were not applied.';
    const conflict = new ApiError(409, CHANGED, { code: 'revision_conflict' });
    expect(closesOnRefusal('keep', conflict)).toBe(true);
    // A report stays in its dialog with the refusal (B-6), and so does every other refusal of a keep.
    expect(closesOnRefusal('report', conflict)).toBe(false);
    const NOT_ALLOWED = 'This server does not let a person keep an acceptance without a new run (SPEC_REVERIFY_POLICY is not editor_may_keep).';
    expect(closesOnRefusal('keep', new ApiError(409, NOT_ALLOWED, { code: 'keep_not_allowed' }))).toBe(false);
    expect(closesOnRefusal('keep', new ApiError(409, 'Only a story marked for re-verification …', { code: 'story_not_reverify' }))).toBe(false);
    expect(closesOnRefusal('keep', new ApiError(503, 'Off.', { code: 'feature_disabled' }))).toBe(false);
    // Only the 409 answer: the code on another status is not the conflict D-B107 names.
    expect(closesOnRefusal('keep', new ApiError(422, CHANGED, { code: 'revision_conflict' }))).toBe(false);
    expect(closesOnRefusal('keep', new Error(CHANGED))).toBe(false);
    expect(closesOnRefusal('keep', 'not an error')).toBe(false);
    // The panel's error line holds the server's words, and a failed reload beside them.
    expect(failureText(conflict)).toBe(CHANGED);
    expect(refusalMessage(conflict, null)).toEqual({ tone: 'error', text: CHANGED });
    const STALE = 'The spec could not refresh: Network error. Use Reload spec to see the current state.';
    expect(refusalMessage(conflict, STALE)).toEqual({ tone: 'error', text: `${CHANGED} ${STALE}` });
  });
});

// ---------------------------------------------------------------- S-9.2 AC-1: the panel on a step B server

describe('S-9.2 AC-1: the panel with the server policy (B-3, B-4, B-10 to B-12)', () => {
  it('shows each approved card the impact toggle, the story actions by their rules, the coverage, the patch card and the switches', () => {
    const html = panel(stepBSeed());
    // Both approved cards offer the impact report (closed until opened).
    for (const id of ['ver-req-1', 'ver-st-1'])
      expect(html).toMatch(new RegExp(`<button[^>]*aria-expanded="false" aria-controls="spec-impact-${id}"[^>]*>${escape(IMPACT_OPEN)}</button>`));
    const byKey = rows(html);
    const offers = Object.fromEntries(
      Object.entries(byKey).map(([key, row]) => [key, [button(REPORT_GAP).test(row) && 'report', button(KEEP_ACCEPTANCE).test(row) && 'keep'].filter(Boolean)]),
    );
    expect(offers).toEqual({
      'S-1.1': ['report'],
      'S-1.2': ['report'],
      'S-1.3': ['report', 'keep'],
      'S-1.4': ['keep'],
      'S-1.5': ['keep'],
      'S-1.6': [],
    });
    // The coverage line: neutral, right before the story sets.
    const line = `<p class="max-w-prose text-sm ${toneText.neutral}">${coverageText(coverage())}</p>`;
    expect(coverageText(coverage())).toBe('Done (verified run): 1 of 3 stories of the spec are accepted.');
    expect(html).toContain(`${line}<div class="space-y-4">`);
    // The patch card after the last story set, then the switches as the last part of the tab.
    const patchCard = html.indexOf('<section aria-labelledby="spec-patch-series-title"');
    expect(patchCard).toBeGreaterThan(html.lastIndexOf('Story board'));
    expect(html).toMatch(new RegExp(`<h4 id="spec-patch-series-title" class="text-base font-semibold text-white">Patch series</h4>`));
    expect(html).toMatch(button(PATCH_PREVIEW));
    const switches = html.indexOf(`<details class="text-sm"><summary class="cursor-pointer font-medium text-brand-300">${SWITCHES_SUMMARY}</summary>`);
    expect(switches).toBeGreaterThan(patchCard);
    expect(html.endsWith('</dl></details></div></div>')).toBe(true);
  });

  it('offers no keep action under block, and neither action on an archived task, an abandoned spec or a set that is not approved', () => {
    const block = panel(stepBSeed({}, { config: stepBConfig({ policy: { ...POLICY, reverify_policy: 'block' } }) }));
    expect(block).not.toContain(KEEP_ACCEPTANCE);
    expect(block).toMatch(button(REPORT_GAP));
    const advisory = panel(stepBSeed({}, { config: stepBConfig({ policy: { ...POLICY, reverify_policy: 'advisory' } }) }));
    expect(advisory).not.toContain(KEEP_ACCEPTANCE);
    for (const html of [
      panel(stepBSeed(), { archived: true }),
      panel(stepBSeed({ spec: { ...state().spec, status: 'abandoned' } })),
      panel(stepBSeed({}, {}, { stories_status: 'proposed' })),
      panel(stepBSeed(), { canEdit: false }, { id: READER, role: 'builder' }),
    ]) {
      expect(html).not.toContain(REPORT_GAP);
      expect(html).not.toContain(KEEP_ACCEPTANCE);
    }
    // While intent_gap_reporters is off (A-26 D-B44): no report on any row.
    const off = panel(stepBSeed({}, { config: stepBConfig({ policy: { ...POLICY, intent_gap_reporters: 'off' } }) }));
    expect(off).not.toContain(REPORT_GAP);
    expect(off).toMatch(button(KEEP_ACCEPTANCE));
  });

  it('shows no patch card without story sets, and the switches with or without a spec', () => {
    const noSets = panel(stepBSeed({ story_sets: [] }));
    expect(noSets).not.toContain('spec-patch-series-title');
    expect(noSets).toContain(SWITCHES_SUMMARY);
    const noSpec = panel(directSeed(null));
    expect(noSpec).toContain(`</section><details class="text-sm"><summary class="cursor-pointer font-medium text-brand-300">${SWITCHES_SUMMARY}</summary>`);
    expect(noSpec).not.toContain('spec-patch-series-title');
    expect(noSpec).not.toContain(IMPACT_OPEN);
  });

  it("lists every switch by its setting name with the server's value, and an operator deviation above the rows (A-26 CR-18)", () => {
    const rowsHtml = panel(directSeed(null));
    const settings = policyRows(POLICY);
    expect(settings).toHaveLength(SPEC_POLICY_KEYS.length);
    for (const row of settings) expect(rowsHtml).toContain(`<dt class="${codeClass} text-surface-200">${row.setting}</dt>`);
    expect(rowsHtml).toContain(`<dt class="${codeClass} text-surface-200">SPEC_STACKED_BASE</dt><dd class="min-w-0 break-words text-surface-100">true</dd>`);
    expect(rowsHtml).toContain(`<dt class="${codeClass} text-surface-200">SPEC_REVERIFY_POLICY</dt><dd class="min-w-0 break-words text-surface-100">editor_may_keep</dd>`);
    expect(text(rowsHtml)).toContain('SPEC_PATCH_AUTHOR Builder story export <story-export@builder.invalid>');
    expect(rowsHtml).not.toContain('role="note"');
    const deviated = panel(
      directSeed(null, {
        config: stepBConfig({
          policy: { ...POLICY, done_gate: 'one_verified_run' },
          policy_deviations: [{ setting: 'SPEC_DONE_GATE', value: 'one_verified_run', text: DEVIATION }],
        }),
      }),
    );
    const note = `<p role="note" class="mt-2 max-w-prose rounded-md border p-3 text-sm ${toneBox.warning}">${DEVIATION}</p>`;
    expect(deviated).toContain(`${SWITCHES_SUMMARY}</summary>${note}<dl class="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">`);
    expect(deviated).toContain(`SPEC_DONE_GATE</dt><dd class="min-w-0 break-words text-surface-100">one_verified_run</dd>`);
  });

  it('shows no coverage line while the done gate does not apply or the server sent none', () => {
    expect(coverageText(coverage({ applies: false, text: null }))).toBeNull();
    const notApplying = panel(stepBSeed({ coverage: coverage({ applies: false, text: null }) }));
    const without = panel(stepBSeed({ coverage: undefined }));
    for (const html of [notApplying, without]) expect(html).not.toContain('Done (verified run)');
  });

  it('keeps every field in a label, shows step B texts inert, and the only green is the accepted story chip', () => {
    const hostile = stepBState();
    hostile.story_sets[0].stories[3] = {
      ...hostile.story_sets[0].stories[3],
      status: 'accepted_kept',
      reason: { code: 'kept_by_person', text: 'A task editor kept this acceptance without a new run (not re-verified).', detail: '<script>alert(1)</script> kept' },
    };
    const html = panel({ config: stepBConfig(), triage: { latest: null, history: [] }, state: hostile, focus: null });
    expect(unlabelled(html)).toEqual([]);
    expect(html).not.toMatch(/<textarea[^>]*\saria-label=/);
    expect(html).not.toMatch(/<script/);
    const escaped = '&lt;script&gt;alert(1)&lt;/script&gt; kept';
    const at = html.indexOf(escaped);
    expect(at).toBeGreaterThan(-1);
    expect(html.indexOf(escaped, at + 1)).toBe(-1);
    expect(html.slice(html.lastIndexOf('<pre', at), at)).toMatch(/^<pre class="[^"]*whitespace-pre-wrap[^"]*">$/);
    const acceptedChip = `<span class="${statusChipClass} ${chipTone.success}">Accepted</span>`;
    expect(count(html, acceptedChip)).toBe(1);
    expect(count(html, 'bg-emerald-500/15')).toBe(1);
    expect(html.replace(acceptedChip, '')).not.toMatch(/emerald|green-/);
  });
});

// ---------------------------------------------------------------- S-9.2 AC-1: the impact report

const IMPACT: ImpactView = {
  schema: 'spec-impact/1',
  artifact_id: 'ver-st-2',
  kind: 'stories',
  epic_key: '',
  version: 2,
  status: 'approved',
  replaces: { id: 'ver-st-1', version: 1 },
  ids: { added: ['S-1.3'], changed: ['S-1.1', 'S-1.2'], removed: [], sections: [] },
  stories: {
    intent_changed: [
      { story_key: 'S-1.1', epic_key: '' },
      { story_key: 'S-1.3', epic_key: '' },
    ],
    needs_refresh: [
      { story_key: 'S-1.1', run_id: 'run-a1b2c3d4e5', stops_with: 'story_changed' },
      { story_key: 'S-1.2', run_id: 'run-b2c3d4e5f6', stops_with: 'stack_outdated' },
    ],
    reverify: [
      { story_key: 'S-1.1', run_id: 'run-c3d4e5f6a7', reason: 'changed_since_accepted' },
      { story_key: 'S-1.2', run_id: 'run-d4e5f6a7b8', reason: 'dependency_not_satisfied' },
    ],
    removed_with_epic: [{ story_key: 'S-2.1', epic_key: 'E-2' }],
    stale: ['stories@E-1'],
  },
  note: 'Builder reopened and closed nothing. <b>As sent.</b>',
  computed_at: '2026-12-28T10:00:00Z',
};

describe('S-9.2 AC-1: the impact report (B-10, A-26 CR-2 and CR-7)', () => {
  const impactPanel = (initial?: { view?: ImpactView | null; error?: string | null }) =>
    renderToStaticMarkup(<ImpactPanel specId="spec-1" artifactId="ver-st-2" describedBy="spec-card-stories" initial={initial} />).replace(/<!-- -->/g, '');

  it('lists the ids, the stories with run links followed by their codes, the removed epic stories, the stale versions and the note inert', () => {
    const html = impactPanel({ view: IMPACT });
    expect(html).toMatch(
      new RegExp(`<button[^>]*type="button" aria-expanded="true" aria-controls="spec-impact-ver-st-2" aria-describedby="spec-card-stories">${escape(IMPACT_CLOSE)}</button>`),
    );
    const words = text(html);
    expect(words).toContain(comparedWithText(1));
    expect(comparedWithText(1)).toBe('Compared with version 1.');
    for (const fact of [
      'Added S-1.3',
      'Changed S-1.1, S-1.2',
      'Removed none',
      'Sections changed none',
      'Intent changed S-1.1, S-1.3',
      'Removed with their epic S-2.1 (E-2)',
      'Stale versions stories@E-1',
    ])
      expect(words).toContain(fact);
    expect(words).toContain('Needs refresh S-1.1 · run run-a1b2 · story_changed S-1.2 · run run-b2c3 · stack_outdated');
    expect(words).toContain('Re-verify S-1.1 · run run-c3d4 · changed_since_accepted S-1.2 · run run-d4e5 · dependency_not_satisfied');
    for (const run of ['run-a1b2c3d4e5', 'run-b2c3d4e5f6', 'run-c3d4e5f6a7', 'run-d4e5f6a7b8'])
      expect(html).toMatch(new RegExp(`<a href="#/coding\\?run=${run}"[^>]*>run ${run.slice(0, 8)}</a>`));
    expect(html).toContain('<pre class="whitespace-pre-wrap break-words font-sans text-sm text-surface-300">Builder reopened and closed nothing. &lt;b&gt;As sent.&lt;/b&gt;</pre>');
    expect(html).not.toMatch(/<b>/);
    expect(html).not.toMatch(/emerald|green-/);
  });

  it('says when there is no earlier version or nothing to list, shows a refusal, and starts closed', () => {
    const fresh = impactPanel({
      view: { ...IMPACT, replaces: null, stories: { ...IMPACT.stories, needs_refresh: [], reverify: [], removed_with_epic: [] } },
    });
    expect(text(fresh)).toContain(NO_EARLIER_VERSION_TEXT);
    expect(fresh).toContain('<h5 class="text-sm font-semibold text-surface-200">Needs refresh</h5><p class="mt-1 text-surface-300">none</p>');
    expect(fresh).toContain('<h5 class="text-sm font-semibold text-surface-200">Re-verify</h5><p class="mt-1 text-surface-300">none</p>');
    expect(text(fresh)).toContain('Removed with their epic none');
    const REFUSAL = 'Only an approved or superseded version has an impact report. (impact_not_available)';
    const refused = impactPanel({ error: REFUSAL });
    expect(refused).toContain(`<p role="alert" class="break-words text-sm ${toneText.error}">${REFUSAL}</p>`);
    expect(refused).toMatch(button(IMPACT_CLOSE));
    const closed = impactPanel();
    expect(closed).toMatch(new RegExp(`<button[^>]*aria-expanded="false" aria-controls="spec-impact-ver-st-2"[^>]*>${escape(IMPACT_OPEN)}</button>`));
    expect(closed).toContain('<div id="spec-impact-ver-st-2"></div>');
    expect(closed).not.toContain(IMPACT_LOADING_TEXT);
  });

  const BLOCKS: CardBlocks = { write: null, decide: null, draft: null, template: null, drafting: null };
  const ACTIONS: CardActions = { onTemplate: () => {}, onModelDraft: () => {}, onEdit: () => {}, onPropose: () => {}, onDecide: () => {}, onOpenMarkdown: () => {} };
  const card = (latest: VersionSummary | null, approved: VersionSummary | null, showImpact?: boolean) =>
    renderToStaticMarkup(
      <ArtifactCard
        entry={{ kind: 'requirements', epic_key: '', latest, approved }}
        viewerId={OWNER}
        canEdit
        isMentor={false}
        blocks={BLOCKS}
        busy={false}
        actions={ACTIONS}
        showImpact={showImpact}
      />,
    ).replace(/<!-- -->/g, '');

  it('offers the impact report on an approved or superseded latest version, or the approved version apart, at most once per card', () => {
    const approvedVersion = version({ status: 'approved', revision: 3, approvals: [approval(OWNER, 'editor', true)] });
    const shown = card(approvedVersion, approvedVersion, true);
    expect(count(shown, `>${IMPACT_OPEN}</button>`)).toBe(1);
    expect(shown).toMatch(new RegExp(`aria-controls="spec-impact-ver-req-1" aria-describedby="spec-card-requirements">${escape(IMPACT_OPEN)}</button>`));
    // Under the header and the drafted-with line, before the facts.
    expect(shown.indexOf(IMPACT_OPEN)).toBeLessThan(shown.indexOf('<dl class="mt-3 grid gap-1.5 text-sm">'));
    expect(count(card(version({ status: 'superseded' }), null, true), `>${IMPACT_OPEN}</button>`)).toBe(1);
    // A draft, a proposal or a rejected version alone offers none.
    for (const status of ['draft', 'proposed', 'rejected']) expect(card(version({ status }), null, true)).not.toContain(IMPACT_OPEN);
    // A newer draft beside the approved version: the approved one's report, after its line.
    const draft = version({ id: 'ver-req-2', version: 2, status: 'draft' });
    const apart = card(draft, approvedVersion, true);
    expect(count(apart, `>${IMPACT_OPEN}</button>`)).toBe(1);
    expect(apart).toContain('aria-controls="spec-impact-ver-req-1"');
    expect(apart.indexOf(IMPACT_OPEN)).toBeGreaterThan(apart.indexOf('Version 1 stays the approved version until a newer one is approved.'));
    // Without showImpact (a server without step B), no card offers it.
    for (const html of [card(approvedVersion, approvedVersion), card(draft, approvedVersion, false)]) expect(html).not.toContain(IMPACT_OPEN);
  });

  it('offers only the latest version its report when it is superseded or approved beside a different approved version (one panel per card)', () => {
    // A constructed card (no seed has this state): the latest version's report, never a second one for the approved version.
    const approvedVersion = version({ status: 'approved', revision: 3, approvals: [approval(OWNER, 'editor', true)] });
    for (const status of ['superseded', 'approved']) {
      const latest = version({ id: 'ver-req-2', version: 2, status, approvals: status === 'approved' ? [approval(OWNER, 'editor', true)] : [] });
      const html = card(latest, approvedVersion, true);
      // The approved version apart is there (its line shows), so a second panel could render.
      expect(html).toContain('Version 1 stays the approved version until a newer one is approved.');
      expect({ status, toggles: count(html, `>${IMPACT_OPEN}</button>`) }).toEqual({ status, toggles: 1 });
      expect(html).toMatch(new RegExp(`aria-controls="spec-impact-ver-req-2" aria-describedby="spec-card-requirements">${escape(IMPACT_OPEN)}</button>`));
      expect(html).not.toContain('spec-impact-ver-req-1');
    }
  });

  /** The ImpactPanel elements of the tree the card returns, with their React keys (static markup has none). */
  const impactPanels = (latest: VersionSummary | null, approved: VersionSummary | null) =>
    elementsOf(
      treeOf(() =>
        ArtifactCard({
          entry: { kind: 'requirements', epic_key: '', latest, approved },
          viewerId: OWNER,
          canEdit: true,
          isMentor: false,
          blocks: BLOCKS,
          busy: false,
          actions: ACTIONS,
          showImpact: true,
        }),
      ),
      ImpactPanel,
    ).map((element) => ({ key: element.key, artifactId: (element.props as { artifactId: string }).artifactId }));

  it('keys each impact panel by its version, so a new version mounts a fresh panel (D-B103, review F1-1)', () => {
    // React keeps a component's state while its type and key stay in one place, and the panel reads
    // its report once and keeps it. Keyed by the version, a card that moves to a new version mounts a
    // fresh, closed panel instead of showing the report the earlier version loaded.
    const v1 = version({ status: 'approved', revision: 3, approvals: [approval(OWNER, 'editor', true)] });
    const v2 = version({ id: 'ver-req-2', version: 2, status: 'approved', revision: 5, approvals: [approval(OWNER, 'editor', true)] });
    expect(impactPanels(v1, v1)).toEqual([{ key: 'ver-req-1', artifactId: 'ver-req-1' }]);
    expect(impactPanels(v2, v2)).toEqual([{ key: 'ver-req-2', artifactId: 'ver-req-2' }]);
    // The approved version apart from a newer draft has its own key, which follows it from v1 to v2.
    const draft2 = version({ id: 'ver-req-2', version: 2, status: 'draft' });
    const draft3 = version({ id: 'ver-req-3', version: 3, status: 'draft' });
    expect(impactPanels(draft2, v1)).toEqual([{ key: 'ver-req-1', artifactId: 'ver-req-1' }]);
    expect(impactPanels(draft3, v2)).toEqual([{ key: 'ver-req-2', artifactId: 'ver-req-2' }]);
    // A superseded latest version beside a newer approved one: the latest version's key.
    const superseded = version({ id: 'ver-req-4', version: 4, status: 'superseded' });
    expect(impactPanels(superseded, v2)).toEqual([{ key: 'ver-req-4', artifactId: 'ver-req-4' }]);
  });
});

// ---------------------------------------------------------------- S-9.2 AC-1: the patch series

const PREVIEW: PatchPreview = {
  schema: 'spec-patch-series/1',
  enabled: true,
  default_format: 'mbox',
  repository_id: 'arithmetic',
  commit: 'c'.repeat(40),
  patches: [
    {
      n: 1,
      story_key: 'S-1.1',
      epic_key: '',
      run_id: 'run-a1b2c3d4e5',
      evidence_origin: 'actual_container_execution',
      files: [{ path: 'calculator.py', action: 'modify' }],
    },
    {
      n: 2,
      story_key: 'S-1.2',
      epic_key: '',
      run_id: 'run-b2c3d4e5f6',
      evidence_origin: 'offline_test_double',
      files: [
        { path: 'parser.py', action: 'create' },
        { path: 'calculator.py', action: 'modify' },
      ],
    },
  ],
  already_present: [{ story_key: 'S-1.3', run_id: 'run-e5f6a7b8c9' }],
  left_out: [
    { story_key: 'S-2.1', code: 'set_stale', text: 'The stories for E-2 are out of date (an approval is pending), so Builder does not export story S-2.1.' },
    { story_key: 'S-2.2', code: 'dependency_left_out', text: 'Left out because story S-2.1 is left out.' },
  ],
  crlf: false,
  bytes: 2048,
  max_bytes: 4194304,
  apply_note: `Builder applied this to no repository. In your own clone at commit ${'c'.repeat(40)}: git am --keep-cr <file> for the patch series, or git apply <file> for the combined diff. Independent validation is pending.`,
};

describe('S-9.2 AC-1: the patch series card (B-11)', () => {
  const patchCard = (initial?: { preview?: PatchPreview | null; error?: string | null; saved?: string | null }, policy: SpecPolicy = POLICY) =>
    renderToStaticMarkup(<PatchSeriesCard specId="0123456789abcdef" policy={policy} initial={initial} />).replace(/<!-- -->/g, '');

  it('lists the patches (naming the double), the stories already in the commit and left out with the server texts, the note and the format', () => {
    const html = patchCard({ preview: PREVIEW });
    expect(patchListText(PREVIEW.patches[0], 2)).toBe('1/2 S-1.1 · run run-a1b2 · 1 file');
    expect(html).toContain(
      `<ol class="list-decimal space-y-1 pl-5 text-surface-200"><li class="break-words">1/2 S-1.1 · run run-a1b2 · 1 file</li><li class="break-words">2/2 S-1.2 · run run-b2c3 · 2 files${DOUBLE_PATCH_SUFFIX}</li></ol>`,
    );
    expect(DOUBLE_PATCH_SUFFIX).toBe(' · offline test double (no container ran)');
    expect(html).toContain('<p class="text-surface-200">Already in the commit: S-1.3.</p>');
    for (const item of PREVIEW.left_out)
      expect(html).toContain(`<li class="break-words"><span class="${codeClass} text-surface-100">${item.story_key}</span> ${item.text}</li>`);
    expect(html).toContain(`<pre class="whitespace-pre-wrap break-words font-sans text-sm text-surface-300">${PREVIEW.apply_note!.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>`);
    expect(html).toContain('<legend class="mb-1 text-sm font-semibold text-white">Format</legend>');
    expect(radios(html, 'spec-patch-format')).toEqual([
      { value: 'mbox', checked: true },
      { value: 'diff', checked: false },
    ]);
    expect(text(html)).toContain(`${PATCH_FORMAT_MBOX} ${PATCH_FORMAT_DIFF}`);
    expect(html).toMatch(button(PATCH_DOWNLOAD));
    expect(html).not.toMatch(disabledButton(PATCH_DOWNLOAD));
    expect(html).toMatch(button(PATCH_PREVIEW));
    expect(unlabelled(html)).toEqual([]);
    expect(html).not.toMatch(/emerald|green-/);
    expect(radios(patchCard({ preview: { ...PREVIEW, default_format: 'diff' } }), 'spec-patch-format')).toEqual([
      { value: 'mbox', checked: false },
      { value: 'diff', checked: true },
    ]);
  });

  it("disables the download with the server's reason: runs the person cannot open, or nothing to export", () => {
    expect(downloadBlocker(PREVIEW)).toBeNull();
    const hidden = {
      ...PREVIEW,
      left_out: [
        ...PREVIEW.left_out,
        { story_key: 'S-1.5', code: 'not_visible', text: "You cannot open story S-1.5's accepted run, so Builder does not export it." },
        { story_key: 'S-1.6', code: 'not_visible', text: "You cannot open story S-1.6's accepted run, so Builder does not export it." },
      ],
    };
    expect(downloadBlocker(hidden)).toBe('You cannot open the accepted runs of S-1.5 and S-1.6, so Builder does not export them.');
    const nothing = { ...PREVIEW, patches: [], already_present: [] };
    expect(downloadBlocker(nothing)).toBe(NOTHING_TO_EXPORT_TEXT);
    expect(NOTHING_TO_EXPORT_TEXT).toBe('No accepted story can be exported now. The preview lists why.');
    // Not visible wins over nothing to export (the server's order).
    expect(downloadBlocker({ ...hidden, patches: [] })).toBe('You cannot open the accepted runs of S-1.5 and S-1.6, so Builder does not export them.');
    const html = patchCard({ preview: nothing });
    expect(html).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-describedby="spec-patch-series-blocker"[^>]*>${escape(PATCH_DOWNLOAD)}</button>`));
    expect(html).toContain(`<p id="spec-patch-series-blocker" class="mt-1 ${FIELD_HINT_CLASS}">${NOTHING_TO_EXPORT_TEXT}</p>`);
    expect(html).not.toContain('<ol');
  });

  it('shows a refused preview without a listing or a download, the saved line, and the switched-off state', () => {
    const REFUSAL = 'The accepted stories were built on different repositories (alpha, beta). Export one story at a time. (patch_repositories_differ)';
    const refused = patchCard({ error: REFUSAL });
    expect(refused).toContain(`<p role="alert" class="mt-2 break-words text-sm ${toneText.error}">${REFUSAL}</p>`);
    expect(refused).not.toContain(PATCH_DOWNLOAD);
    expect(refused).not.toContain('spec-patch-format');
    const saved = patchCard({ preview: PREVIEW, saved: 'spec-01234567-stories.mbox' });
    expect(downloadSavedText('spec-01234567-stories.mbox')).toBe('Saved spec-01234567-stories.mbox. Builder applied it to no repository.');
    expect(saved).toContain(`<p role="status" class="mt-2 text-sm text-surface-200">${downloadSavedText('spec-01234567-stories.mbox')}</p>`);
    const off = patchCard(undefined, { ...POLICY, patch_export: false });
    expect(off).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*aria-describedby="spec-patch-series-off"[^>]*>${escape(PATCH_PREVIEW)}</button>`));
    expect(off).toContain(`<p id="spec-patch-series-off" class="mt-1 ${FIELD_HINT_CLASS}">${PATCH_EXPORT_OFF_TEXT}</p>`);
    expect(PATCH_EXPORT_OFF_TEXT).toBe('Patch export is switched off on this server.');
    expect(patchCard()).not.toMatch(disabledButton(PATCH_PREVIEW));
  });

  it('previews without a story key and downloads with the chosen format through the default saver (source pins: clicks do not run here)', () => {
    const code = source('components/specs/PatchSeriesCard.tsx');
    expect(code).toContain('const answer = await specsApi.patchPreview(specId);');
    expect(code).toContain('const name = await specsApi.downloadPatches(specId, { format });');
    expect(code).toMatch(/setPreview\(null\);\n\s*setError\(errorText\(failure\)\);/);
  });

  it('names a kept acceptance, and a re-verify story under advisory, in the combined diff words (D-B106, review F2-2)', () => {
    expect(KEPT_PATCH_SUFFIX).toBe(' · kept by a person, not re-verified');
    expect(ADVISORY_PATCH_SUFFIX).toBe(' · not re-verified (advisory)');
    /** The listed patches' texts, with the board's statuses and a policy. */
    const items = (statuses: Record<string, string> | undefined, policy: SpecPolicy = POLICY) => {
      const html = renderToStaticMarkup(<PatchSeriesCard specId="0123456789abcdef" policy={policy} statuses={statuses} initial={{ preview: PREVIEW }} />);
      const list = /<ol class="list-decimal space-y-1 pl-5 text-surface-200">(.*?)<\/ol>/.exec(html)?.[1] ?? '';
      return [...list.matchAll(/<li class="break-words">(.*?)<\/li>/g)].map((match) => match[1]);
    };
    // S-1.1 kept on real evidence; S-1.2 accepted on the double (its double named first, as the combined diff does).
    expect(items({ 'S-1.1': 'accepted_kept', 'S-1.2': 'accepted_on_double' })).toEqual([
      `1/2 S-1.1 · run run-a1b2 · 1 file${KEPT_PATCH_SUFFIX}`,
      `2/2 S-1.2 · run run-b2c3 · 2 files${DOUBLE_PATCH_SUFFIX}`,
    ]);
    // A re-verify story is advisory only under SPEC_REVERIFY_POLICY=advisory (the server exports it only then).
    const advisory: SpecPolicy = { ...POLICY, reverify_policy: 'advisory' };
    expect(items({ 'S-1.1': 'reverify', 'S-1.2': 'accepted_kept' }, advisory)).toEqual([
      `1/2 S-1.1 · run run-a1b2 · 1 file${ADVISORY_PATCH_SUFFIX}`,
      `2/2 S-1.2 · run run-b2c3 · 2 files${DOUBLE_PATCH_SUFFIX}${KEPT_PATCH_SUFFIX}`,
    ]);
    for (const reverify_policy of ['editor_may_keep', 'block'])
      expect(items({ 'S-1.1': 'reverify' }, { ...POLICY, reverify_policy })[0]).toBe('1/2 S-1.1 · run run-a1b2 · 1 file');
    // An accepted story, or no status known (no statuses passed): the listing as before.
    const before = ['1/2 S-1.1 · run run-a1b2 · 1 file', `2/2 S-1.2 · run run-b2c3 · 2 files${DOUBLE_PATCH_SUFFIX}`];
    expect(items(undefined)).toEqual(before);
    expect(items({ 'S-1.1': 'accepted', 'S-1.2': 'accepted_on_double' }, advisory)).toEqual(before);
    expect(items({})).toEqual(before);
    // The pure helper behind each item.
    expect(patchItemText(PREVIEW.patches[0], 2, 'accepted_kept', POLICY)).toBe(`1/2 S-1.1 · run run-a1b2 · 1 file${KEPT_PATCH_SUFFIX}`);
    expect(patchItemText(PREVIEW.patches[1], 2, 'reverify', advisory)).toBe(`2/2 S-1.2 · run run-b2c3 · 2 files${DOUBLE_PATCH_SUFFIX}${ADVISORY_PATCH_SUFFIX}`);
    expect(patchItemText(PREVIEW.patches[0], 2, undefined, advisory)).toBe('1/2 S-1.1 · run run-a1b2 · 1 file');
  });

  it("gets the board's story statuses and the policy from the panel (D-B106)", () => {
    mockAuth.mockReturnValue({ user: { id: OWNER, role: 'builder', email: `${OWNER}@example.com`, full_name: null } });
    const seed = stepBSeed();
    const cards = elementsOf(treeOf(() => SpecPanel({ taskId: 'task-1', canEdit: true, initial: seed })), PatchSeriesCard);
    expect(cards).toHaveLength(1);
    const props = cards[0].props as { statuses?: Record<string, string>; policy?: SpecPolicy };
    expect(props.statuses).toEqual(storyStatuses(seed.state!.story_sets));
    expect(props.statuses).toMatchObject({ 'S-1.1': 'accepted', 'S-1.4': 'reverify', 'S-1.5': 'changed_since_accepted' });
    expect(props.policy).toBe(POLICY);
  });
});

// ---------------------------------------------------------------- theme and accessibility

describe('S-9.2: theme and accessibility of the new components (B-14)', () => {
  it('takes every tone from ui.ts: no success tone, no dark: variant and no raw colour in the five new component files', () => {
    const COLOUR =
      /emerald|green-|(?<![\w-])dark:|#[0-9a-fA-F]{3,8}(?![\w-])|\b(?:rgba?|hsla?)\(|\.success\b|(?<![\w-])(?:bg|text|border|ring)-(?:amber|rose|red|orange|yellow|lime|green|emerald|teal)-\d/;
    for (const sample of ['text-emerald-300', 'toneBox.success', 'bg-amber-950/30', 'dark:bg-surface-900', '#14532d', 'rgba(0, 0, 0, 0.5)', 'text-rose-300'])
      expect(COLOUR.test(sample)).toBe(true);
    const files = ['FocusNotice', 'SwitchDialog', 'ImpactPanel', 'PatchSeriesCard', 'StoryActionDialog'].map((name) => `components/specs/${name}.tsx`);
    for (const file of files) {
      const offenders = source(file)
        .split('\n')
        .map((line, index) => ({ line, at: `${file}:${index + 1}` }))
        .filter(({ line }) => COLOUR.test(line))
        .map(({ at }) => at);
      expect(offenders).toEqual([]);
    }
  });

  it('never imports the panel from the new components (no cycle)', () => {
    for (const name of ['FocusNotice', 'SwitchDialog', 'ImpactPanel', 'PatchSeriesCard', 'StoryActionDialog'])
      expect(source(`components/specs/${name}.tsx`)).not.toMatch(/from '\.\/SpecPanel'/);
  });
});

// ---------------------------------------------------------------- D-B110: the browser runner's pins

describe('the browser runner pins the step B switches at their defaults (D-B110, review F3-4)', () => {
  it("sets the 25 switches and the spec model-call budget in the API's environment after the stacking flag; a restart's extra environment still wins", () => {
    const runner = source('../tests/browser_smoke.mjs');
    const apiEnv = runner.slice(runner.indexOf('  const apiEnv = {'), runner.indexOf('  const startApi = '));
    expect(apiEnv.startsWith('  const apiEnv = {')).toBe(true);
    // The server's defaults: POLICY above (GET /specs/config on a default server; upstream-backend/.env.example).
    expect(SPEC_POLICY_KEYS).toHaveLength(25);
    const rows = policyRows(POLICY);
    expect(rows).toHaveLength(25);
    const pins = [...rows.map((row) => `    ${row.setting}: '${row.value}',`), "    SPEC_MODEL_CALL_BUDGET: '0',"];
    // Each pin is one whole line, once.
    for (const pin of pins) expect({ pin, count: apiEnv.split(`\n${pin}\n`).length - 1 }).toEqual({ pin, count: 1 });
    // In A-7's order, after the stacking flag's pin, and no other SPEC_ setting in the base environment.
    const stacking = apiEnv.indexOf("\n    BHIV_BROWSER_STACKING: '',\n");
    expect(stacking).toBeGreaterThan(0);
    const at = pins.map((pin) => apiEnv.indexOf(`\n${pin}\n`));
    expect(at[0]).toBeGreaterThan(stacking);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(apiEnv.match(/^ {4}SPEC_[A-Z_]+:/gm)).toHaveLength(26);
    // A restart's extra environment is spread after the base one, so it still wins.
    expect(runner).toContain("env: { ...apiEnv, ...extraEnv, BHIV_BROWSER_LEGACY_SCHEMA: legacySchema ? '1' : '0' },");
  });
});
