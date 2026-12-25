// WS4 Stage 1 UI (F2): Today (Morning: AIM, End of day), the AIM preview and confirm, the end-of-day
// cards, both clocks, the Dashboard reminder and the Settings card. Static renders and stubbed fetch
// against typed fixtures of the Stage 1 contract (2.17, 2.19 E11–E18); the backend is built separately.
// Niyantran is never contacted here: the fixtures are synthetic.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { ApiError, setApiBaseUrl } from './services/api';
import { confirmAim, dailyApi, EOD_DRAFTS_TIMEOUT_MS, EOD_DRAFTS_TIMEOUT_TEXT } from './services/daily';
import { PROGRESS_ALLOWED_STATUSES, normalizeTaskStatus, progressGate } from './services/niyantran';
import {
  aimErrorText,
  aimResultText,
  AimPreviewView,
  AIM_CONFIRM_LABEL,
  AIM_DIALOG_TITLE,
  confirmRequest,
  currentAimText,
  initialLineDrafts,
  newIntent,
  VISIBILITY_NOTE,
} from './components/daily/AimPreviewDialog';
import { aimLineProblems, LEDGER_STATE_TEXT, mergeAim, PREVIEW_STATE_TEXT } from './components/daily/aimMerge';
import {
  bothClocks,
  COMPANY_TIMEZONE,
  instantAt,
  offsetMinutes,
  todayReminder,
  utcOffsetLabel,
  workDayOf,
  zoneLabel,
} from './components/daily/clocks';
import {
  clockChoice,
  DAILY_CARD_TITLE,
  DailyPreferencesView,
  savedText,
} from './components/daily/DailyPreferencesCard';
import {
  EOD_LABELS,
  EodTaskCard,
  eodFormDraft,
  lowerThanObserved,
  NO_AIM_WARNING,
  previewWarnings,
  progressPostOutcome,
  REPLAYED_POST_TEXT,
  shownEodState,
  SUGGESTION_LABEL,
  textSourceText,
} from './components/daily/EodTaskCard';
import { FILL_HELPER_SHA256 } from './components/daily/fillHelper';
import { OPEN_TODAY_LINK_ID, REMINDER_TEXT, TodayAimAction, TodayBody, TodayFooter } from './components/daily/TodaySection';
import {
  PANEL_PROGRESS_LABELS,
  PROGRESS_ALREADY_RECORDED,
  PROGRESS_OUTCOME_UNKNOWN,
  ProgressNoteForm,
  ProgressPreviewDialog,
} from './components/niyantran/NiyantranPanel';
import { DashboardPage } from './pages/DashboardPage';
import { SettingsPage } from './pages/SettingsPage';
import {
  aimPostBlocker,
  eodDraftsFailureText,
  NO_AIM_POSTED_TEXT,
  taskDraftFrom,
  TODAY_AIM_BUTTON_ID,
  TODAY_AIM_TITLE_ID,
  TodayView,
  workDayLine,
} from './pages/TodayPage';
import type { AimPreview, DailyPreferences, DailyTaskView, DailyToday, EodTaskDraft } from './types/daily';

const mockUseAuth = vi.fn();
const mockUseHealth = vi.fn();
const mockUseProjects = vi.fn();
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockUseAuth() }));
vi.mock('./hooks/useHealth', () => ({ useHealth: () => mockUseHealth() }));
vi.mock('./hooks/useProjects', () => ({ useProjects: () => mockUseProjects() }));

const BUILDER = { id: 'builder-0001', email: 'builder@example.com', role: 'builder', full_name: 'Fixture Builder' };
beforeEach(() => {
  mockUseAuth.mockReturnValue({ user: BUILDER, logout: vi.fn() });
  mockUseHealth.mockReturnValue({ health: null, loading: true, error: null, refetch: vi.fn() });
  mockUseProjects.mockReturnValue({ projects: [], activeProject: null, loading: false, setActiveProjectId: vi.fn() });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setApiBaseUrl('');
});

const decode = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ''));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const BASE = 'http://daily.test/api/v1';
const DUBAI = 'Asia/Dubai';

// ---------------------------------------------------------------- fixtures (contract 2.19 E11, E14, E16, E17)

const WEB = 'http://127.0.0.1:5174';
const NIYANTRAN_ID = '6756f0c2a1b2c3d4e5f60718';
const row = (overrides: Partial<DailyTaskView> = {}): DailyTaskView => ({
  task_id: 'task-imp',
  title: 'Fix arithmetic addition',
  imported: true,
  niyantran_task_id: NIYANTRAN_ID,
  niyantran_display_id: 'T-TSK-MXFXZX76-SZ1J',
  first_started_at: '2026-12-10T03:42:00Z',
  first_trigger: 'start_command',
  last_activity_at: '2026-12-10T09:00:00Z',
  stopped_at: null,
  aim_line: {
    id: 'line-1',
    state: 'draft',
    text: '[Builder T-TSK-MXFXZX76-SZ1J] Fix arithmetic addition: focus on parsing',
    marker_ref: 'T-TSK-MXFXZX76-SZ1J',
    sent_at: null,
  },
  eod_state: 'drafted',
  eod_draft: null,
  progress_link: `${WEB}/progress?taskId=${NIYANTRAN_ID}`,
  ...overrides,
});
const LOCAL_ROW = row({
  task_id: 'task-local',
  title: 'Write the parser notes',
  imported: false,
  niyantran_task_id: null,
  niyantran_display_id: null,
  aim_line: { id: 'line-2', state: 'draft', text: '[Builder B-1234abcd] Write the parser notes: continue the approved plan', marker_ref: 'B-1234abcd', sent_at: null },
  eod_state: 'none',
  progress_link: `${WEB}/progress`,
});
const today = (overrides: Partial<DailyToday> = {}): DailyToday => ({
  work_day: '2026-12-10',
  timezone: COMPANY_TIMEZONE,
  timezone_source: 'company_default',
  now_local: '2026-12-10T18:05:00+05:30',
  reminder: { enabled: true, time: '18:00', due: true },
  niyantran: { mode: 'local_test_account', linked: true, relink_required: false, web_url: WEB, dashboard_url: `${WEB}/dashboard` },
  attendance_note: 'This does not start or end your Niyantran attendance day.',
  tasks: [row(), LOCAL_ROW],
  ...overrides,
});
const eod = (overrides: Partial<EodTaskDraft> = {}): EodTaskDraft => ({
  task_id: 'task-imp',
  title: 'Fix arithmetic addition',
  imported: true,
  niyantran_task_id: NIYANTRAN_ID,
  niyantran_display_id: 'T-TSK-MXFXZX76-SZ1J',
  can_post: true,
  cannot_post_reasons: [],
  draft: {
    notes: 'Worked on Fix arithmetic addition: focus on parsing. The coding run was accepted.',
    achievements: 'Coding run accepted by a distinct reviewer; tests passed (offline test double).',
    blockers: 'None',
    suggested_percentage: 40,
    claims: [{ text: 'Coding run accepted by a distinct reviewer', evidence_ids: ['run:run-1@r9', 'review:run-1'], verified: true, label: '(offline test double)' }],
  },
  evidence: [{ id: 'run:run-1@r9', kind: 'run_status', summary: 'accepted_local_review', at: '2026-12-10T08:00:00Z' }],
  niyantran_current_progress: 30,
  niyantran_progress_observed_at: '2026-12-10T07:00:00Z',
  already_posted_today: false,
  progress_link: `${WEB}/progress?taskId=${NIYANTRAN_ID}`,
  copy_texts: { notes: 'n', achievements: 'a', blockers: 'None' },
  warnings: [
    { code: 'no_aim_posted_by_builder_today', message: NO_AIM_POSTED_TEXT },
    { code: 'status_moves_to_in_progress', message: 'Niyantran will move this task to In Progress' },
  ],
  ...overrides,
});
const LOCAL_EOD = eod({
  task_id: 'task-local',
  title: 'Write the parser notes',
  imported: false,
  niyantran_task_id: null,
  niyantran_display_id: null,
  can_post: false,
  cannot_post_reasons: ['not_imported'],
  progress_link: `${WEB}/progress`,
  warnings: [],
  niyantran_current_progress: null,
  niyantran_progress_observed_at: null,
});
const preview = (overrides: Partial<AimPreview> = {}): AimPreview => ({
  work_day: '2026-12-10',
  timezone: COMPANY_TIMEZONE,
  aim: { id: 'a'.repeat(24), date: '2026-12-10T00:00:00.000Z', updated_at: '2026-12-10T03:00:00Z', completion_status: 'Pending' },
  existing_text: 'Review the onboarding notes\n',
  existing_sha256: 'e'.repeat(64),
  expected_updated_at: '2026-12-10T03:00:00Z',
  lines: [
    { task_id: 'task-imp', line_id: 'line-1', ref: 'T-TSK-MXFXZX76-SZ1J', text: row().aim_line!.text, state: 'new', imported: true, included_by_default: true },
    { task_id: 'task-local', line_id: 'line-2', ref: 'B-1234abcd', text: LOCAL_ROW.aim_line!.text, state: 'new', imported: false, included_by_default: false },
    { task_id: 'task-3', line_id: 'line-3', ref: 'B-00000003', text: '[Builder B-00000003] Old task: continue the approved plan', state: 'already_present', imported: false, included_by_default: false },
    { task_id: 'task-4', line_id: 'line-4', ref: 'B-00000004', text: '[Builder B-00000004] Removed task: continue the approved plan', state: 'removed_by_user', imported: false, included_by_default: false },
  ],
  merged_text: 'Review the onboarding notes\n[Builder T-TSK-MXFXZX76-SZ1J] Fix arithmetic addition: focus on parsing',
  merged_sha256: 'm'.repeat(64),
  merged_length: 98,
  day_aligned: true,
  copy_only: false,
  can_post: true,
  cannot_post_reasons: [],
  warnings: [],
  visibility_note: 'Anyone signed in to Niyantran can read this.',
  ...overrides,
});
const PREFS: DailyPreferences = {
  timezone: null,
  effective_timezone: COMPANY_TIMEZONE,
  company_timezone: COMPANY_TIMEZONE,
  timezone_source: 'company_default',
  eod_reminder_enabled: true,
  eod_reminder_time: '18:00',
  aim_auto_post: false,
  aim_auto_post_available: false,
  fill_helper_available: true,
};

const card = (task: EodTaskDraft, overrides: Partial<Parameters<typeof EodTaskCard>[0]> = {}) =>
  renderToStaticMarkup(
    <EodTaskCard task={task} eodState="drafted" actorId={BUILDER.id} workDay="2026-12-10" webUrl={WEB} fillHelper aimKnownMissing={false} onPosted={vi.fn()} onStateChanged={vi.fn()} {...overrides} />,
  );

// ---------------------------------------------------------------- AT-WS4-15, AT-WS4-16 (unit part)

describe('End of day (AT-WS4-15)', () => {
  it('renders the end-of-day card with Niyantran labels, copy buttons and the right progress link', () => {
    const html = card(eod());
    const words = text(html);
    // Niyantran's own labels, prefilled with Builder's draft.
    for (const label of ["Today's Progress Notes", 'Key Achievements', 'Blockers or Challenges'])
      expect(decode(html)).toMatch(new RegExp(`<label class="[^"]*">${label}<textarea id="eod-task-imp-`));
    expect(html).toContain('>Worked on Fix arithmetic addition: focus on parsing. The coding run was accepted.</textarea>');
    expect(html).toMatch(/<input id="eod-task-imp-percentage" type="number" min="0" max="90"[^>]*value="40"/);
    expect(decode(words)).toContain(SUGGESTION_LABEL);
    expect(words).toContain('30%, last observed');
    // Evidence the draft is based on, labelled as a double where it is one.
    expect(words).toContain('Coding run accepted by a distinct reviewer (offline test double)');
    expect(html).toContain('>run:run-1@r9</span>');
    // Preview first; nothing posts from the form itself.
    expect(html).toMatch(/<button class="[^"]*" id="eod-task-imp-preview" type="submit">Preview progress note<\/button>/);
    expect(html).not.toContain('Confirm and post');
    for (const label of ['Copy notes', 'Copy achievements', 'Copy blockers', 'Copy fill code']) expect(html).toMatch(new RegExp(`</svg></span>${label}</button>`));
    expect(html).toMatch(new RegExp(`<a href="${WEB}/progress\\?taskId=${NIYANTRAN_ID}" target="_blank" rel="noopener noreferrer"[^>]*>Open Niyantran Progress`));
    expect(html).not.toMatch(/text-emerald-/);
    // Not imported: no posting from Builder, copy texts and the plain Progress page.
    const local = card(LOCAL_EOD, { eodState: 'none' });
    expect(local).not.toContain('Preview progress note');
    expect(text(local)).toContain('Not imported from Niyantran, so Builder cannot post it: copy the texts into Niyantran yourself.');
    expect(local).toMatch(new RegExp(`<a href="${WEB}/progress" target="_blank"`));
    expect(local).toContain('Copy notes');
    expect(local).not.toContain('Copy fill code');
    expect(decode(local)).toMatch(/<label class="[^"]*">Today's Progress Notes<textarea id="eod-task-local-notes"/);
    // The fill helper is optional: without it no fill code is offered.
    expect(card(eod(), { fillHelper: false })).not.toContain('Copy fill code');
    // Done states keep the copy buttons but drop the form.
    const done = card(eod(), { eodState: 'posted' });
    expect(text(done)).toContain('Posted to Niyantran from Builder today.');
    expect(done).not.toContain('Preview progress note');
  });

  it('labels where the end-of-day wording came from: template text or AI-drafted text', () => {
    expect(textSourceText('template', 'paid_tier_required')).toBe('Template text (paid tier not confirmed).');
    expect(textSourceText('template', 'ai_provider_not_gemini')).toBe('Template text (the server has no AI provider set).');
    expect(textSourceText('template', 'model_failed')).toBe('Template text (the model draft did not pass Builder’s checks).');
    expect(textSourceText('model', null)).toBe(
      'Drafted by the model and checked against Builder’s evidence (AI-drafted text): read and edit it before posting.',
    );
    const page = renderToStaticMarkup(
      <StaticRouter location="/today">
        <TodayView
          today={today({ tasks: [row()] })}
          drafts={{ 'task-imp': eod() }}
          draftSource={{ text_source: 'model', text_source_reason: null }}
          fillHelper={false}
          actorId={BUILDER.id}
          aimMissing={false}
          aimBusy={false}
          drafting={false}
          notice={null}
          onPreviewAim={vi.fn()}
          onDraft={vi.fn()}
          onCopiedLine={vi.fn()}
          onPosted={vi.fn()}
          onStateChanged={vi.fn()}
        />
      </StaticRouter>,
    );
    expect(text(page)).toContain('(AI-drafted text)');
  });

  it('keeps the panel labels unless a page asks for Niyantran’s, and never offers more than 90', () => {
    const draft = eodFormDraft(eod({ draft: { ...eod().draft, suggested_percentage: 95, blockers: '' } }));
    expect(draft).toEqual({ progress_percentage: 90, notes: eod().draft.notes, achievements: eod().draft.achievements, blockers: 'None' });
    const panelForm = renderToStaticMarkup(<ProgressNoteForm draft={draft} problems={[]} busy={false} onDraft={vi.fn()} onPreview={vi.fn()} onCancel={vi.fn()} />);
    expect(panelForm).toMatch(/<label class="[^"]*">Notes<textarea rows="3"/);
    expect(decode(panelForm)).toContain(PANEL_PROGRESS_LABELS.blockers);
    expect(panelForm).toContain('>Cancel</button>');
    const todayForm = renderToStaticMarkup(<ProgressNoteForm draft={draft} problems={[]} busy={false} labels={EOD_LABELS} idPrefix="x" onDraft={vi.fn()} onPreview={vi.fn()} />);
    expect(todayForm).not.toContain('>Cancel</button>');
    expect(todayForm).toContain('id="x-notes"');
    expect(textSourceText('template', 'paid_tier_required')).toBe('Template text (paid tier not confirmed).');
    expect(textSourceText('template', null)).toBe('Template text.');
    expect(textSourceText('model', null)).toContain('AI-drafted text');
  });
});

describe('Progress preview warnings (AT-WS4-22)', () => {
  it('warns that Niyantran will create the aim from the task title', () => {
    // A read of Niyantran found no aim today: the warning is definite.
    const known = previewWarnings(eod(), 40, true);
    expect(known).toContain("Niyantran will create today's aim from the task title, because no aim exists yet.");
    expect(known).not.toContain(NO_AIM_POSTED_TEXT);
    expect(known).toContain('Niyantran will move this task to In Progress');
    // Otherwise the server's own words: Builder has not posted an aim, the aim may or may not exist.
    expect(previewWarnings(eod(), 40, false)).toContain(NO_AIM_POSTED_TEXT);
    expect(previewWarnings(eod({ warnings: [] }), 40, true)).toEqual([NO_AIM_WARNING]);
    // A lower percentage than Niyantran showed is said before confirming.
    expect(previewWarnings(eod({ warnings: [] }), 20, false)[0]).toMatch(/^20% is lower than the 30% Niyantran showed \(last observed .+\); Niyantran would record the lower value\.$/);
    expect(lowerThanObserved(eod(), 30)).toBeNull();
    expect(lowerThanObserved(eod({ niyantran_current_progress: null }), 0)).toBeNull();
    const dialog = renderToStaticMarkup(
      <ProgressPreviewDialog
        request={{ progress_percentage: 40, notes: 'n', achievements: 'a', blockers: 'None', confirm: true }}
        displayId="T-TSK-MXFXZX76-SZ1J"
        busy={false}
        labels={EOD_LABELS}
        warnings={known}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(decode(dialog)).toContain(NO_AIM_WARNING);
    expect(decode(dialog)).toContain("<dt class=\"text-surface-400\">Today's Progress Notes</dt>");
    expect(dialog).toContain('Confirm and post');
    // The panel's dialog is unchanged when no labels or warnings are given.
    const panel = renderToStaticMarkup(
      <ProgressPreviewDialog request={{ progress_percentage: 40, notes: 'n', achievements: 'a', blockers: 'None', confirm: true }} displayId={null} busy={false} onConfirm={vi.fn()} onClose={vi.fn()} />,
    );
    expect(panel).toContain('<dt class="text-surface-400">Notes</dt>');
    expect(panel).not.toContain('progress-preview-warnings');
  });
});

// ---------------------------------------------------------------- AT-WS4-29: both clocks

describe('Work-day clock (AT-WS4-29)', () => {
  const morning = new Date('2026-12-10T05:00:00Z'); // 10:30 IST, 09:00 on a UTC+4 computer

  it('shows both clocks: 18:00 IST = 16:30 on this computer', () => {
    expect(bothClocks('18:00', COMPANY_TIMEZONE, { now: morning, computer: DUBAI })).toBe('18:00 IST = 16:30 on this computer');
    expect(zoneLabel(COMPANY_TIMEZONE)).toBe('IST');
    expect(zoneLabel(DUBAI, morning)).toBe('UTC+4:00');
    expect(utcOffsetLabel(-210)).toBe('UTC-3:30');
    expect(offsetMinutes(COMPANY_TIMEZONE, morning)).toBe(330);
    expect(instantAt(COMPANY_TIMEZONE, '2026-12-10', '18:00').toISOString()).toBe('2026-12-10T12:30:00.000Z');
    // The IST day ends at 22:30 on this computer; an early IST time is the previous day here.
    expect(bothClocks('01:00', COMPANY_TIMEZONE, { now: morning, computer: DUBAI })).toBe('01:00 IST = 23:30 on this computer (previous day)');
    expect(bothClocks('18:00', COMPANY_TIMEZONE, { now: morning, computer: COMPANY_TIMEZONE })).toBe('18:00 IST (this computer uses IST too)');
    const settings = renderToStaticMarkup(
      <DailyPreferencesView state={{ status: 'ready', prefs: PREFS }} saving={false} message={null} computer={DUBAI} now={morning} onSave={vi.fn()} onRetry={vi.fn()} />,
    );
    const words = text(settings);
    expect(words).toContain('Reminder at 18:00 IST = 16:30 on this computer.');
    expect(words).toContain('Now: 10:30 IST = 09:00 on this computer');
    for (const label of ['Work-day clock', 'Company time (IST)', "This computer's time zone", 'End-of-day reminder', 'Fill helper (bookmarklet)', 'Copy helper', 'SHA-256'])
      expect(words).toContain(label);
    expect(settings).toContain(`>${FILL_HELPER_SHA256}</dd>`);
    expect(settings).toMatch(/<input type="radio" name="work-day-clock"[^>]*checked="" value="company"\/>/);
    expect(settings).toMatch(/<input type="radio" name="work-day-clock" class="[^"]*" value="computer"\/>/);
    expect(words).toContain('Fragile: written for Niyantran ae0ed40.');
    expect(words).toContain('Start today and Stop for today never start or end your Niyantran attendance day');
    // No automatic posting in Stage 1.
    expect(words).toContain('it never posts your aim on its own');
    expect(settings).not.toMatch(/auto-?post/i);
    expect(DAILY_CARD_TITLE).toBe('Daily AIM and end of day');
  });

  it('follows the computer zone when chosen', () => {
    const chosen = { ...PREFS, timezone: DUBAI, effective_timezone: DUBAI, timezone_source: 'user_setting' as const };
    expect(clockChoice(chosen, DUBAI)).toBe('computer');
    expect(clockChoice(PREFS, DUBAI)).toBe('company');
    expect(clockChoice({ timezone: 'Europe/London' }, DUBAI)).toBe('other');
    expect(bothClocks('18:00', DUBAI, { now: morning, computer: DUBAI })).toBe('18:00 on this computer (UTC+4:00) = 19:30 IST');
    // Near midnight the work day depends on the clock: 00:30 IST on the 11th is 23:00 on the 10th here.
    const late = new Date('2026-12-10T19:00:00Z');
    expect(workDayOf(late, COMPANY_TIMEZONE)).toBe('2026-12-11');
    expect(workDayOf(late, DUBAI)).toBe('2026-12-10');
    // The reminder follows the chosen clock: 17:30 here is 19:00 IST.
    const rows = [{ eod_state: 'drafted' }];
    const at = new Date('2026-12-10T13:30:00Z');
    expect(todayReminder({ enabled: true, time: '18:00', timezone: DUBAI, work_day: '2026-12-10', tasks: rows }, at)).toBe(false);
    expect(todayReminder({ enabled: true, time: '18:00', timezone: COMPANY_TIMEZONE, work_day: '2026-12-10', tasks: rows }, at)).toBe(true);
    const settings = text(
      renderToStaticMarkup(
        <DailyPreferencesView state={{ status: 'ready', prefs: chosen }} saving={false} message={null} computer={DUBAI} now={morning} onSave={vi.fn()} onRetry={vi.fn()} />,
      ),
    );
    expect(settings).toContain('Reminder at 18:00 on this computer (UTC+4:00) = 19:30 IST.');
    expect(savedText({ timezone: DUBAI }, chosen)).toBe('Work-day clock: Asia/Dubai (UTC+4:00).');
    expect(savedText({ timezone: null }, PREFS)).toBe('Work-day clock: company time (IST).');
    expect(workDayLine(today(), morning, DUBAI)).toBe('Work day 2026-12-10 in company time (IST). Now: 10:30 IST = 09:00 on this computer.');
  });
});

// ---------------------------------------------------------------- AT-WS4-30: the Dashboard reminder

describe('End-of-day reminder (AT-WS4-30)', () => {
  const due = new Date('2026-12-10T12:31:00Z'); // 18:01 IST
  const before = new Date('2026-12-10T12:29:00Z'); // 17:59 IST

  it('shows End of day not done after the reminder time with unposted rows', () => {
    const input = { enabled: true, time: '18:00', timezone: COMPANY_TIMEZONE, work_day: '2026-12-10', tasks: [{ eod_state: 'drafted' }, { eod_state: 'posted' }] };
    expect(todayReminder(input, due)).toBe(true);
    expect(todayReminder(input, before)).toBe(false);
    expect(todayReminder({ ...input, enabled: false }, due)).toBe(false);
    expect(todayReminder({ ...input, tasks: [{ eod_state: 'posted' }, { eod_state: 'copied' }, { eod_state: 'skipped' }] }, due)).toBe(false);
    expect(todayReminder({ ...input, tasks: [] }, due)).toBe(false);
    // Rows of another day (the page stayed open past midnight) are not due.
    expect(todayReminder({ ...input, work_day: '2026-12-09' }, due)).toBe(false);
    expect(todayReminder({ ...input, time: '25:00' }, due)).toBe(false);
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const body = renderToStaticMarkup(
      <StaticRouter location="/">
        <TodayBody load={{ status: 'ready', value: today() }} now={due} computer={DUBAI} />
      </StaticRouter>,
    );
    expect(body).toMatch(/role="status" data-testid="eod-reminder"/);
    expect(text(body)).toContain(REMINDER_TEXT);
    expect(text(body)).toContain('2 tasks worked today have no end-of-day note posted, copied or skipped (reminder at 18:00 IST = 16:30 on this computer).');
    expect(text(body)).toContain('Fix arithmetic addition');
    // Shown in the page only: no notification or email request is made for it.
    expect(fetcher).not.toHaveBeenCalled();
    const early = renderToStaticMarkup(
      <StaticRouter location="/">
        <TodayBody load={{ status: 'ready', value: today() }} now={before} computer={DUBAI} />
      </StaticRouter>,
    );
    expect(early).not.toContain(REMINDER_TEXT);
    const footer = text(renderToStaticMarkup(
      <StaticRouter location="/">
        <TodayFooter load={{ status: 'ready', value: today() }} now={before} computer={DUBAI} />
      </StaticRouter>,
    ));
    expect(footer).toContain('Open Today');
    expect(footer).toContain('Reminder at 18:00 IST = 16:30 on this computer.');
    expect(text(renderToStaticMarkup(
      <StaticRouter location="/">
        <TodayBody load={{ status: 'error', message: 'x', error: new ApiError(404, 'Not Found') }} now={due} />
      </StaticRouter>,
    ))).toContain('needs the Stage 1 backend');
  });

  it('offers Preview and post AIM on the Dashboard, disabled with its reason while Builder cannot post', () => {
    const section = (value: DailyToday) =>
      renderToStaticMarkup(
        <StaticRouter location="/">
          <TodayBody load={{ status: 'ready', value }} now={before} computer={DUBAI} actions={<TodayAimAction today={value} actorId={BUILDER.id} onPosted={vi.fn()} />} />
        </StaticRouter>,
      );
    const linked = section(today());
    expect(linked).toMatch(/<button[^>]*>.*Preview and post AIM<\/button>/);
    expect(linked).not.toMatch(/<button[^>]*disabled=""[^>]*>.*Preview and post AIM/);
    const off = section(today({ niyantran: { mode: 'off', linked: false, relink_required: false, web_url: null, dashboard_url: null } }));
    expect(off).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="today-aim-[^"]+"[^>]*>.*Preview and post AIM<\/button>/);
    expect(text(off)).toContain('The Niyantran integration is off on this server, so copy the lines into your aim yourself.');
  });

  it('adds Today first among what needs you on the Dashboard', () => {
    const html = renderToStaticMarkup(
      <StaticRouter location="/">
        <DashboardPage />
      </StaticRouter>,
    );
    expect(html).toMatch(/<h3 id="needs-today-title"[^>]*>Today<\/h3>/);
    expect(html.indexOf('id="needs-today-title"')).toBeLessThan(html.indexOf('id="needs-tasks-title"'));
    expect(text(html)).toContain('Loading today…');
    expect(html).not.toMatch(/font-mono|uppercase|tracking-|text-emerald-/);
  });
});

// ---------------------------------------------------------------- Today: Morning AIM, End of day, footer

describe('Today page', () => {
  const view = (value: DailyToday, overrides: Partial<Parameters<typeof TodayView>[0]> = {}) =>
    renderToStaticMarkup(
      <StaticRouter location="/today">
        <TodayView
          today={value}
          drafts={{ 'task-imp': eod() }}
          draftSource={{ text_source: 'template', text_source_reason: 'paid_tier_required' }}
          fillHelper
          actorId={BUILDER.id}
          aimMissing={false}
          aimBusy={false}
          drafting={false}
          notice={null}
          now={new Date('2026-12-10T05:00:00Z')}
          onPreviewAim={vi.fn()}
          onDraft={vi.fn()}
          onCopiedLine={vi.fn()}
          onPosted={vi.fn()}
          onStateChanged={vi.fn()}
          {...overrides}
        />
      </StaticRouter>,
    );

  it('shows the AIM lines, the end-of-day cards and the attendance footer', () => {
    const html = view(today());
    expect(html).toMatch(/<h2 id="today-aim-title"[^>]*>Morning: AIM<\/h2>/);
    expect(html).toMatch(/<h2 id="today-eod-title"[^>]*>End of day<\/h2>/);
    expect(html).toContain('id="end-of-day"');
    expect(html).toMatch(/<button[^>]*>.*Preview and post AIM<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>.*Preview and post AIM/);
    expect(text(html)).toContain(LEDGER_STATE_TEXT.draft);
    expect(text(html)).toContain('Template text (paid tier not confirmed).');
    expect(text(html)).toContain('Draft end of day (1 task)');
    expect(text(html)).toContain('This does not start or end your Niyantran attendance day.');
    expect(html).toMatch(new RegExp(`<a href="${WEB}/dashboard" target="_blank" rel="noopener noreferrer"[^>]*>Open Niyantran`));
    expect(html).not.toMatch(/auto-?post/i);
    // Niyantran off: the AIM cannot be posted from Builder, the lines are copied by hand.
    const off = today({ niyantran: { mode: 'off', linked: false, relink_required: false, web_url: null, dashboard_url: null } });
    const offHtml = view(off);
    expect(offHtml).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="today-aim-blocked"[^>]*>.*Preview and post AIM/);
    expect(text(offHtml)).toContain('The Niyantran integration is off on this server, so copy the lines into your aim yourself.');
    expect(offHtml).not.toContain('Open Niyantran<');
    expect(aimPostBlocker(today({ tasks: [] }))).toBe('No AIM line is drafted today yet.');
    expect(aimPostBlocker(today())).toBeNull();
    // Nothing worked today yet.
    expect(text(view(today({ tasks: [] }), { drafts: {} }))).toContain('Nothing recorded today yet');
  });

  it('builds a card from a stored draft with the rules the day itself tells', () => {
    const stored = { notes: 'n', achievements: 'a', blockers: 'None', suggested_percentage: 20, claims: [] };
    const day = today({ tasks: [row({ eod_draft: stored }), LOCAL_ROW] });
    const draft = taskDraftFrom(day.tasks[0], day)!;
    expect(draft).toMatchObject({ can_post: true, cannot_post_reasons: [], progress_link: `${WEB}/progress?taskId=${NIYANTRAN_ID}` });
    expect(draft.warnings).toEqual([{ code: 'no_aim_posted_by_builder_today', message: NO_AIM_POSTED_TEXT }]);
    // Once Builder posted an aim line today, the warning does not apply.
    const sent = today({ tasks: [row({ eod_draft: stored, aim_line: { ...row().aim_line!, state: 'sent' } })] });
    expect(taskDraftFrom(sent.tasks[0], sent)!.warnings).toEqual([]);
    const local = taskDraftFrom({ ...LOCAL_ROW, eod_draft: stored }, day)!;
    expect(local).toMatchObject({ can_post: false, cannot_post_reasons: ['not_imported'] });
    const unlinked = today({ niyantran: { ...today().niyantran, linked: false } });
    expect(taskDraftFrom(row({ eod_draft: stored }), unlinked)!.cannot_post_reasons).toEqual(['not_linked']);
    // A stored whole E14 entry is used as is.
    expect(taskDraftFrom(row({ eod_draft: eod() }), day)).toEqual(eod());
    expect(taskDraftFrom(row({ eod_draft: null }), day)).toBeNull();
  });
});

// ---------------------------------------------------------------- the AIM preview and confirm (E17, E18)

describe('AIM preview and confirm', () => {
  it('merges like the server: append, never overwrite', () => {
    expect(mergeAim('A\n', ['L'])).toBe('A\nL');
    expect(mergeAim('A  \n\n', ['L1', 'L2'])).toBe('A\nL1\nL2');
    expect(mergeAim('', ['L'])).toBe('L');
    expect(mergeAim(null, ['L1', 'L2'])).toBe('L1\nL2');
    const ref = 'T-TSK-1';
    expect(aimLineProblems('[Builder T-TSK-1] Fix it: parsing', ref)).toEqual([]);
    expect(aimLineProblems('[Builder T-TSK-1] Fix it — parsing', ref)[0]).toContain('ASCII');
    expect(aimLineProblems(`[Builder T-TSK-1] ${'x'.repeat(150)}`, ref)[0]).toContain('at most 150 characters');
    expect(aimLineProblems('[Builder T-TSK-1] mail ana@example.com', ref)).toContain('Remove email addresses: the aim is visible across the organisation.');
    expect(aimLineProblems('[Builder T-TSK-1] run `rm`', ref)).toContain('Remove code and backticks.');
    expect(aimLineProblems('Fix it', ref)[0]).toContain('Keep “[Builder T-TSK-1]” at the start');
  });

  it('previews the lines with their states, the merged text and the visibility note', () => {
    const value = preview();
    const html = renderToStaticMarkup(
      <AimPreviewView preview={value} drafts={initialLineDrafts(value)} busy={false} error={null} onToggle={vi.fn()} onEdit={vi.fn()} onConfirm={vi.fn()} onClose={vi.fn()} />,
    );
    const words = text(html);
    expect(html).toContain(`<h2 id="aim-preview-dialog-title" class="text-lg font-semibold text-white break-words">${AIM_DIALOG_TITLE}</h2>`);
    expect(words).toContain(VISIBILITY_NOTE);
    for (const state of ['New', 'Already in your aim', PREVIEW_STATE_TEXT.removed_by_user]) expect(words).toContain(state);
    // Imported lines start ticked; others are opt-in (the aim is visible across the organisation).
    const boxes = html.match(/<input type="checkbox"[^>]*>/g)!;
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).toContain('checked=""');
    expect(boxes[1]).not.toContain('checked=""');
    expect(words).toContain('Not imported from Niyantran: added only when you tick it.');
    expect(words).toContain('Your aim now');
    expect(words).toContain('Review the onboarding notes');
    const merged = mergeAim(value.existing_text, [row().aim_line!.text]);
    expect(merged).toBe(value.merged_text);
    expect(words).toContain(`Your aim after posting (${merged.length} characters)`);
    expect(html).toContain('<mark class="rounded-sm bg-brand-500/15 text-white">[Builder T-TSK-MXFXZX76-SZ1J] Fix arithmetic addition: focus on parsing</mark>');
    expect(html).toMatch(new RegExp(`<button[^>]*>.*${AIM_CONFIRM_LABEL}</button>`));
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>.*Confirm and post to Niyantran/);
    // The confirm body: the ticked lines as edited, against the aim text the preview showed.
    expect(confirmRequest(value, initialLineDrafts(value))).toEqual({
      confirm: true,
      work_day: '2026-12-10',
      expected_aim_sha256: 'e'.repeat(64),
      expected_updated_at: '2026-12-10T03:00:00Z',
      lines: [{ task_id: 'task-imp', text: row().aim_line!.text }],
    });
    // Closed aim or Niyantran off: copy only, no confirm.
    const closed = renderToStaticMarkup(
      <AimPreviewView
        preview={preview({ copy_only: true, can_post: false, cannot_post_reasons: ['aim_closed'], lines: [{ ...value.lines[0], state: 'skipped_closed' }] })}
        drafts={initialLineDrafts(preview({ lines: [{ ...value.lines[0], state: 'skipped_closed' }] }))}
        busy={false}
        error={null}
        onToggle={vi.fn()}
        onEdit={vi.fn()}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(closed).not.toContain(AIM_CONFIRM_LABEL);
    expect(text(closed)).toContain('Your aim is closed for today; copy the line instead.');
    expect(closed).toContain('Copy line');
    // After the answer the dialog says what happened instead of offering Confirm again.
    const answered = renderToStaticMarkup(
      <AimPreviewView preview={value} drafts={initialLineDrafts(value)} busy={false} error={null} result={aimResultText({ state: 'sent', replayed: false, lines: [{ task_id: 'task-imp', line_id: 'line-1', state: 'sent' }] })} onToggle={vi.fn()} onEdit={vi.fn()} onConfirm={vi.fn()} onClose={vi.fn()} />,
    );
    expect(answered).not.toContain(AIM_CONFIRM_LABEL);
    expect(text(answered)).toContain('Posted 1 line to your Niyantran aim. Niyantran showed exactly the text Builder sent.');
  });

  it('calls a post sent only when Niyantran echoed it, and says what to do after a refusal', () => {
    expect(aimResultText({ state: 'unverified', replayed: false, lines: [] }).text).toContain('differs from what Builder sent');
    expect(aimResultText({ state: 'outcome_unknown', replayed: false, lines: [] }).text).toContain('The outcome is not known');
    expect(aimResultText({ state: 'outcome_unknown', replayed: false, lines: [] }).text).not.toContain('Posted');
    const changed = new ApiError(409, 'Your aim changed.', { detail: 'Your aim changed.', code: 'aim_changed' });
    expect(aimErrorText(changed)).toEqual({ text: 'Your Niyantran aim changed since this preview, so nothing was sent. Preview again to see the current text.', repreview: true });
    expect(aimErrorText(new ApiError(409, 'Closed.', { detail: 'Closed.', code: 'aim_closed' })).repreview).toBe(false);
    expect(aimErrorText(new ApiError(0, 'Network failure.')).text).toContain('The outcome is not known');
  });

  it('confirms with an Idempotency-Key that survives a lost answer', async () => {
    const answer = { state: 'sent', aim: null, merged_sha256: 'm'.repeat(64), lines: [], action_ids: ['act-1'], replayed: false, visibility_note: VISIBILITY_NOTE };
    const fetcher = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockImplementation(async () => json(answer));
    vi.stubGlobal('fetch', fetcher);
    setApiBaseUrl(BASE);
    const body = confirmRequest(preview(), initialLineDrafts(preview()));
    await expect(confirmAim(BUILDER.id, body)).rejects.toMatchObject({ status: 0 });
    await expect(confirmAim(BUILDER.id, body)).resolves.toMatchObject({ state: 'sent' });
    const keyOf = (index: number) => new Headers(fetcher.mock.calls[index][1].headers).get('Idempotency-Key');
    expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/integrations/niyantran/aim/confirm`);
    expect(keyOf(0)).toMatch(/^[A-Za-z0-9_.:-]{8,60}$/);
    expect(keyOf(1)).toBe(keyOf(0));
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual(body);
    await confirmAim(BUILDER.id, body);
    expect(keyOf(2)).not.toBe(keyOf(1));
  });

  it('calls only the daily and AIM routes of the contract', async () => {
    const fetcher = vi.fn().mockImplementation(async () => json({}));
    vi.stubGlobal('fetch', fetcher);
    setApiBaseUrl(BASE);
    await dailyApi.today('2026-12-09');
    await dailyApi.start({ task_id: 't1', focus: 'focus on parsing' });
    await dailyApi.stop({ task_id: null, note: 'blocked on review' });
    await dailyApi.eodDrafts({ task_ids: ['t1'] });
    await dailyApi.setState({ task_id: 't1', work_day: '2026-12-10', eod_state: 'copied' });
    await dailyApi.preferences();
    await dailyApi.updatePreferences({ eod_reminder_time: '17:30' });
    await dailyApi.aimPreview({ task_ids: null });
    const calls = fetcher.mock.calls.map(([url, options]) => `${options.method ?? 'GET'} ${String(url).replace(BASE, '')}`);
    expect(calls).toEqual([
      'GET /daily/today?work_day=2026-12-09',
      'POST /daily/start',
      'POST /daily/stop',
      'POST /daily/eod/drafts',
      'POST /daily/state',
      'GET /daily/preferences',
      'PATCH /daily/preferences',
      'POST /integrations/niyantran/aim/preview',
    ]);
    expect(JSON.parse(fetcher.mock.calls[3][1].body)).toEqual({ source: 'auto', task_ids: ['t1'] });
    // Never attendance, salary, aim sync or start/end-day routes.
    for (const [url] of fetcher.mock.calls) expect(String(url)).not.toMatch(/attendance|salary|sync|start-?day|end-?day|biometric|device-?session/i);
  });

  it('gives end-of-day drafts a 5-minute window and, after a timeout, says to reload, never to ask again (D-W76)', async () => {
    expect(EOD_DRAFTS_TIMEOUT_MS).toBe(300000);
    expect(EOD_DRAFTS_TIMEOUT_TEXT).toBe(
      'The end-of-day draft request timed out after 5 minutes, but the server may still be making the drafts. Reload to see the drafts; do not request them again.',
    );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let signal: AbortSignal | undefined;
      const fetcher = vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            signal = init.signal ?? undefined;
            signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
          }),
      );
      vi.stubGlobal('fetch', fetcher);
      setApiBaseUrl(BASE);
      const outcome = dailyApi.eodDrafts({ task_ids: ['t1'] }).catch((error: unknown) => error);
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());
      // Not the 15 s default: one Claude or OpenAI draft may take up to 120 s, one task after another.
      vi.advanceTimersByTime(15001);
      expect(signal?.aborted).toBe(false);
      vi.advanceTimersByTime(EOD_DRAFTS_TIMEOUT_MS - 15001);
      expect(signal?.aborted).toBe(true);
      const error = await outcome;
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status: 0, message: EOD_DRAFTS_TIMEOUT_TEXT });
      expect((error as Error).message).not.toMatch(/retry/i);
      // The Today page shows it alone: the drafts may still be made, so never "could not be made".
      expect(eodDraftsFailureText(error)).toBe(EOD_DRAFTS_TIMEOUT_TEXT);
    } finally {
      vi.useRealTimers();
    }
    // Any other failure keeps its own text, and the page keeps its prefix.
    vi.stubGlobal('fetch', vi.fn(async () => json({ detail: 'Not allowed.', code: 'forbidden' }, 403)));
    setApiBaseUrl(BASE);
    const refused = await dailyApi.eodDrafts({ task_ids: ['t1'] }).catch((error: unknown) => error);
    expect(refused).toMatchObject({ status: 403, message: 'Not allowed.' });
    expect(eodDraftsFailureText(refused)).toBe('End-of-day drafts could not be made: Not allowed. (forbidden)');
  });
});

// ---------------------------------------------------------------- the status allow-list (contract 3.3)

describe('Progress status allow-list', () => {
  it('posts only for Pending, Approved or In Progress and keeps the closed-state reason', () => {
    expect(PROGRESS_ALLOWED_STATUSES).toEqual(['Pending', 'Approved', 'In Progress']);
    const linked = { mode: 'local_test_account', base_url: 'http://127.0.0.1:5050', web_url: WEB, configured: true, configuration_error: null, linked: true, account: { subject: 's', email: 'dev@localhost.invalid', name: 'Dev', role: 'User', linked_at: null, token_expires_at: null, relink_required: false }, reachable: true };
    const status = (task_status: string) => normalizeTaskStatus({ observation: { task_status, assignee: { email: 'dev@localhost.invalid' } }, live: true });
    for (const allowed of ['Pending', 'Approved', 'In Progress'])
      expect(progressGate({ integration: linked, status: status(allowed), canAct: true })).toEqual({ enabled: true, reasons: [] });
    expect(progressGate({ integration: linked, status: status('Pending Validation'), canAct: true }).reasons).toEqual([
      'Niyantran shows this task as Pending Validation; Builder posts progress only for Pending, Approved or In Progress tasks.',
    ]);
    expect(progressGate({ integration: linked, status: status('Returned'), canAct: true }).enabled).toBe(false);
    expect(progressGate({ integration: linked, status: status('Completed'), canAct: true }).reasons[0]).toContain('would lower its recorded progress');
  });
});

// ---------------------------------------------------------------- Stage 1 review fixes (F2)

describe('Stage 1 review fixes (daily)', () => {
  const posted = (percentage = 40) => progressPostOutcome({ result: { replayed: false }, percentage });

  it('BR-02: a confirmed post shows the posted state at once, with its message, and reloads the day', () => {
    expect(posted()).toEqual({ message: { kind: 'notice', text: 'Progress note posted to Niyantran (40%).' }, postedHere: true, reload: true });
    expect(shownEodState('drafted', true)).toBe('posted');
    expect(shownEodState('drafted', false)).toBe('drafted');
    expect(shownEodState('copied', false)).toBe('copied');
    // The card in the posted state: the exact string the browser check waits for, and no post form.
    const done = card(eod(), { eodState: shownEodState('drafted', posted().postedHere) });
    expect(text(done)).toContain('Posted to Niyantran from Builder today.');
    expect(done).not.toContain('Preview progress note');
    // A replay reloads and lets the server's state speak (the earlier send may be another day's).
    expect(progressPostOutcome({ result: { replayed: true }, percentage: 40 })).toEqual({
      message: { kind: 'notice', text: REPLAYED_POST_TEXT },
      postedHere: false,
      reload: true,
    });
  });

  it('F-02: an unknown outcome is "not confirmed", and progress_already_recorded is Niyantran already has this note', () => {
    // A Niyantran 5xx on a progress note: the server keeps it pending and says outcome_unknown.
    const unconfirmed = new ApiError(502, 'x', {
      detail: 'Niyantran did not confirm the progress note, so its outcome is unknown. Builder keeps it marked as in progress and will not send it again under the same Idempotency-Key: refresh the Niyantran status before sending anything again.',
      code: 'niyantran_error',
      outcome_unknown: true,
    });
    const answer = progressPostOutcome({ error: unconfirmed });
    expect(answer.message.kind).toBe('error');
    expect(answer.message.text.startsWith(`Progress note not confirmed: ${PROGRESS_OUTCOME_UNKNOWN} Niyantran did not confirm the progress note`)).toBe(true);
    expect(PROGRESS_OUTCOME_UNKNOWN).toBe('outcome unknown — it may have been stored; check Niyantran before re-sending.');
    expect(answer.message.text).not.toContain('not posted');
    expect(answer).toMatchObject({ postedHere: false, reload: false });
    // request_in_progress and a lost answer: unknown too.
    for (const error of [new ApiError(409, 'x', { detail: 'Still in progress.', code: 'request_in_progress' }), new ApiError(0, 'Network failure.')])
      expect(progressPostOutcome({ error }).message.text.startsWith(`Progress note not confirmed: ${PROGRESS_OUTCOME_UNKNOWN}`)).toBe(true);
    // A re-send Niyantran already had: a success that reloads the card; nothing new was sent.
    const recorded = new ApiError(409, 'x', {
      detail: 'Niyantran already has this progress note (sent earlier, when Builder could not confirm it). Builder recorded it as sent and did not send it again.',
      code: 'progress_already_recorded',
    });
    expect(progressPostOutcome({ error: recorded })).toEqual({ message: { kind: 'notice', text: PROGRESS_ALREADY_RECORDED }, postedHere: false, reload: true });
    expect(PROGRESS_ALREADY_RECORDED.startsWith('Niyantran already has this note')).toBe(true);
    // A definite refusal stays "not posted"; a failed reconcile (outcome unknown) does not.
    const closed = new ApiError(409, 'x', { detail: 'The Niyantran task is Completed; Builder does not post progress now.', code: 'niyantran_progress_closed' });
    expect(progressPostOutcome({ error: closed }).message.text).toBe('Progress note not posted: The Niyantran task is Completed; Builder does not post progress now.');
    const reconcile = new ApiError(409, 'x', { detail: 'Builder could not read your Niyantran progress entries.', code: 'progress_reconcile_failed', outcome_unknown: true });
    expect(progressPostOutcome({ error: reconcile }).message.text.startsWith('Progress note not confirmed:')).toBe(true);
  });

  it('F-03: a copy-only preview says Builder did not read the aim, never "no aim yet today"', () => {
    const copyOnly = preview({ aim: null, existing_text: '', existing_sha256: 'x'.repeat(64), expected_updated_at: null, day_aligned: null, copy_only: true, can_post: false, cannot_post_reasons: ['integration_disabled'] });
    expect(currentAimText(copyOnly)).toBe(
      'Not read: Builder did not read your Niyantran aim (the Niyantran integration is off on this server), so whether you have one today is not known.',
    );
    expect(currentAimText({ ...copyOnly, cannot_post_reasons: ['niyantran_relink_required'] })).toContain('(your Niyantran link must be renewed)');
    const html = text(renderToStaticMarkup(
      <AimPreviewView preview={copyOnly} drafts={initialLineDrafts(copyOnly)} busy={false} error={null} onToggle={vi.fn()} onEdit={vi.fn()} onConfirm={vi.fn()} onClose={vi.fn()} />,
    ));
    expect(html).toContain('Not read: Builder did not read your Niyantran aim');
    expect(html).not.toContain('(no aim yet today)');
    // A real read that found no aim, and an aim that was read.
    expect(currentAimText(preview({ aim: null, existing_text: '' }))).toBe('(no aim yet today)');
    expect(currentAimText(preview())).toBe('Review the onboarding notes\n');
    expect(currentAimText(preview({ existing_text: '' }))).toBe('(empty)');
  });

  it('F-04: a new preview confirms with a new request key; a retry from the same preview reuses it', async () => {
    const answer = { state: 'outcome_unknown', aim: null, merged_sha256: 'm'.repeat(64), lines: [], action_ids: ['act-1'], replayed: false, visibility_note: VISIBILITY_NOTE };
    const inProgress = json({ detail: 'A request with this Idempotency-Key is still in progress.', code: 'request_in_progress' }, 409);
    const fetcher = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(inProgress).mockImplementation(async () => json(answer));
    vi.stubGlobal('fetch', fetcher);
    setApiBaseUrl(BASE);
    const body = confirmRequest(preview(), initialLineDrafts(preview()));
    const keyOf = (index: number) => new Headers(fetcher.mock.calls[index][1].headers).get('Idempotency-Key');
    const first = newIntent();
    await expect(confirmAim(BUILDER.id, body, first)).rejects.toMatchObject({ status: 0 });
    // Same preview: the same key, answered from the server's record (still pending).
    await expect(confirmAim(BUILDER.id, body, first)).rejects.toMatchObject({ status: 409 });
    expect(keyOf(1)).toBe(keyOf(0));
    // Preview again: an identical body, but a new confirmation, so a new key the server decides on.
    await expect(confirmAim(BUILDER.id, body, newIntent())).resolves.toMatchObject({ state: 'outcome_unknown' });
    expect(keyOf(2)).not.toBe(keyOf(1));
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual(body);
    expect(newIntent()).not.toBe(newIntent());
  });

  it('F-11: the line check requires the marker, a space and text, like the server', () => {
    const ref = 'T-1';
    for (const line of ['[Builder T-1]', '[Builder T-1]x', '[Builder T-1]   ', 'x [Builder T-1] y'])
      expect(aimLineProblems(line, ref).some((problem) => problem.startsWith('Keep “[Builder T-1]” at the start, followed by a space'))).toBe(true);
    expect(aimLineProblems('[Builder T-1] Fix it: parsing', ref)).toEqual([]);
    expect(aimLineProblems('  [Builder T-1] Fix it  ', ref)).toEqual([]);
  });

  it('F-06: the Today AIM button and heading can take focus back when the preview closes', () => {
    const html = renderToStaticMarkup(
      <StaticRouter location="/today">
        <TodayView today={today({ tasks: [row()] })} drafts={{}} draftSource={null} fillHelper={false} actorId={BUILDER.id} aimMissing={false} aimBusy={false} drafting={false} notice={null}
          onPreviewAim={vi.fn()} onDraft={vi.fn()} onCopiedLine={vi.fn()} onPosted={vi.fn()} onStateChanged={vi.fn()} />
      </StaticRouter>,
    );
    expect(html).toMatch(new RegExp(`<button[^>]*id="${TODAY_AIM_BUTTON_ID}"[^>]*>.*Preview and post AIM</button>`));
    expect(html).toMatch(new RegExp(`<h2 id="${TODAY_AIM_TITLE_ID}" tabindex="-1"[^>]*>Morning: AIM</h2>`));
    // The Dashboard's Today footer link is the fallback there.
    expect(renderToStaticMarkup(<StaticRouter location="/"><TodayFooter load={null} now={new Date()} /></StaticRouter>)).toContain(`id="${OPEN_TODAY_LINK_ID}"`);
  });
});

describe('Settings', () => {
  it('adds the daily card under Your preferences, after Connected accounts', () => {
    const html = renderToStaticMarkup(<SettingsPage />);
    const you = html.indexOf('id="settings-you"');
    const connected = html.indexOf('>Connected accounts</h3>');
    const daily = html.indexOf(`>${DAILY_CARD_TITLE}</h3>`);
    expect(you).toBeGreaterThan(-1);
    expect(connected).toBeGreaterThan(you);
    expect(daily).toBeGreaterThan(connected);
    expect(text(html)).toContain('Loading your daily settings…');
    expect(html).not.toContain('text-emerald-');
  });
});
