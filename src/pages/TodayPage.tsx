import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CalendarCheck, ExternalLink, RefreshCw, Send } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/common/Button';
import { EmptyState } from '../components/common/EmptyState';
import { AimLineList } from '../components/daily/AimLineList';
import { AimPreviewDialog } from '../components/daily/AimPreviewDialog';
import { aimPostBlocker, cannotPostText } from '../components/daily/aimMerge';
import { COMPANY_TIMEZONE, nowInBothClocks, zoneLabel } from '../components/daily/clocks';
import { EodTaskCard, textSourceText } from '../components/daily/EodTaskCard';
import { ATTENDANCE_NOTE } from '../components/commands/useCommandRunner';
import { ApiError } from '../services/api';
import { errorText } from '../services/coding';
import { dailyApi, EOD_DRAFTS_TIMEOUT_TEXT } from '../services/daily';
import { isIntegrationDisabled, niyantranErrorText } from '../services/niyantran';
import type { AimPreview, DailyPreferences, DailyTaskView, DailyToday, EodDraft, EodTaskDraft } from '../types/daily';

/** The server's words for the "no aim yet" warning (contract 2.17.5), used when a stored draft lacks it. */
export const NO_AIM_POSTED_TEXT =
  'Builder has not posted an aim today. If your Niyantran aim is empty, Niyantran will create one from the task title when this note is posted.';
export const END_OF_DAY_ID = 'end-of-day';
/**
 * The notice after a failed draft request. D-W76: after a timeout the server may still be making the
 * drafts, so its text stands alone (reload, never ask again), never "could not be made".
 */
export const eodDraftsFailureText = (error: unknown) =>
  error instanceof ApiError && error.message === EOD_DRAFTS_TIMEOUT_TEXT
    ? EOD_DRAFTS_TIMEOUT_TEXT
    : `End-of-day drafts could not be made: ${errorText(error)}`;
/** "Preview and post AIM" and the section heading: where focus goes when the AIM preview closes. */
export const TODAY_AIM_BUTTON_ID = 'today-preview-aim';
export const TODAY_AIM_TITLE_ID = 'today-aim-title';

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;

/** Why Builder cannot post for a task right now (none when it can), from the day's Niyantran view. */
export function cannotPostCodes(row: Pick<DailyTaskView, 'imported'>, today: Pick<DailyToday, 'niyantran'>): string[] {
  const codes: string[] = [];
  if (!row.imported) codes.push('not_imported');
  if (today.niyantran.mode === 'off') codes.push('niyantran_off');
  else if (!today.niyantran.linked) codes.push('not_linked');
  else if (today.niyantran.relink_required) codes.push('relink_required');
  return codes;
}

/**
 * A card's draft from GET /daily/today: the stored per-task draft when the server kept the whole
 * E14 entry, otherwise the stored text with what the day itself tells (the post rules, the link and
 * the "no aim posted by Builder today" warning). Null when the task has no draft yet.
 */
export function taskDraftFrom(row: DailyTaskView, today: DailyToday): EodTaskDraft | null {
  const stored = record(row.eod_draft);
  if (!stored) return null;
  if (record(stored.draft)) {
    const full = stored as unknown as EodTaskDraft;
    return { ...full, warnings: Array.isArray(full.warnings) ? full.warnings : [], evidence: Array.isArray(full.evidence) ? full.evidence : [] };
  }
  if (typeof stored.notes !== 'string') return null;
  const draft = stored as unknown as EodDraft;
  const codes = cannotPostCodes(row, today);
  const builderAim = today.tasks.some((task) => task.aim_line?.state === 'sent');
  return {
    task_id: row.task_id,
    title: row.title,
    imported: row.imported,
    niyantran_task_id: row.niyantran_task_id,
    niyantran_display_id: row.niyantran_display_id,
    can_post: codes.length === 0,
    cannot_post_reasons: codes,
    draft: { ...draft, claims: Array.isArray(draft.claims) ? draft.claims : [] },
    evidence: [],
    niyantran_current_progress: null,
    niyantran_progress_observed_at: null,
    already_posted_today: row.eod_state === 'posted',
    progress_link: row.progress_link,
    copy_texts: { notes: draft.notes, achievements: draft.achievements, blockers: draft.blockers },
    warnings: builderAim ? [] : [{ code: 'no_aim_posted_by_builder_today', message: NO_AIM_POSTED_TEXT }],
  };
}

/** Why "Preview and post AIM" is unavailable; shared with the Dashboard's Today section. */
export { aimPostBlocker };

/** "Work day 2026-12-10 in company time (IST). Now: 18:05 IST = 16:35 on this computer." */
export function workDayLine(today: Pick<DailyToday, 'work_day' | 'timezone' | 'timezone_source'>, now = new Date(), computer?: string): string {
  const clock = today.timezone === COMPANY_TIMEZONE ? 'company time (IST)' : `your work-day clock (${zoneLabel(today.timezone, now)})`;
  return `Work day ${today.work_day} in ${clock}. Now: ${nowInBothClocks(today.timezone, { now, computer })}.`;
}

type TodayState = { status: 'loading' } | { status: 'ready'; today: DailyToday } | { status: 'error'; message: string };

interface Notice {
  kind: 'notice' | 'error';
  text: string;
  link?: { to: string; label: string } | null;
}

export interface TodayViewProps {
  today: DailyToday;
  drafts: Record<string, EodTaskDraft>;
  draftSource: { text_source: string; text_source_reason: string | null } | null;
  fillHelper: boolean;
  actorId: string;
  aimMissing: boolean;
  aimBusy: boolean;
  drafting: boolean;
  notice: Notice | null;
  now?: Date;
  onPreviewAim: () => void;
  onDraft: (taskIds: string[] | null) => void;
  onCopiedLine: (task: DailyTaskView) => void;
  onPosted: () => void;
  onStateChanged: (row: DailyTaskView) => void;
}

/** The page's content: "Morning: AIM", "End of day" and the attendance footer. No hooks of its own. */
export function TodayView({
  today,
  drafts,
  draftSource,
  fillHelper,
  actorId,
  aimMissing,
  aimBusy,
  drafting,
  notice,
  now = new Date(),
  onPreviewAim,
  onDraft,
  onCopiedLine,
  onPosted,
  onStateChanged,
}: TodayViewProps) {
  const aimBlocked = aimPostBlocker(today);
  const undrafted = today.tasks.filter((task) => !drafts[task.task_id]);
  const note = today.attendance_note?.trim() || ATTENDANCE_NOTE;
  return (
    <div className="max-w-5xl space-y-10">
      <div className="space-y-2">
        <p className="max-w-prose text-base text-surface-300">
          The tasks you worked on today: Builder drafts one short AIM line per task and, at the end of the day, a progress
          note from the day’s evidence. Nothing goes to Niyantran until you preview and confirm it.
        </p>
        <p className="text-sm text-surface-300" data-testid="today-clock">
          {workDayLine(today, now)}{' '}
          <Link to="/settings" className="font-medium text-brand-300 hover:underline">
            Change the work-day clock
          </Link>
        </p>
        {notice && (
          <div
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={`space-y-1 rounded-md border p-3 text-sm ${
              notice.kind === 'error' ? 'border-rose-800 bg-rose-950/30 text-rose-200' : 'border-surface-700 bg-surface-950 text-surface-100'
            }`}
          >
            <p>{notice.text}</p>
            {notice.link && (
              <Link to={notice.link.to} className="font-medium text-brand-300 hover:underline">
                {notice.link.label}
              </Link>
            )}
          </div>
        )}
      </div>

      {today.tasks.length === 0 ? (
        <EmptyState
          headingLevel={2}
          icon={<CalendarCheck className="h-6 w-6" />}
          title="Nothing recorded today yet"
          description="Use Start today on a task’s page (or /start in the command palette, Ctrl+K). Starting a coding run on a task counts too. Builder then drafts the task’s AIM line here, and its end-of-day note later."
        />
      ) : (
        <>
          <section aria-labelledby={TODAY_AIM_TITLE_ID} className="space-y-4">
            <div className="space-y-1">
              <h2 id={TODAY_AIM_TITLE_ID} tabIndex={-1} className="rounded-sm text-xl font-semibold text-white">
                Morning: AIM
              </h2>
              <p className="max-w-prose text-sm text-surface-400">
                One line per task, added to your Niyantran aim for the day. Builder appends and never overwrites; anyone
                signed in to Niyantran can read the aim.
              </p>
            </div>
            <AimLineList tasks={today.tasks} onCopied={onCopiedLine} />
            <div className="flex flex-wrap items-center gap-3">
              <Button
                id={TODAY_AIM_BUTTON_ID}
                icon={<Send aria-hidden="true" className="h-4 w-4" />}
                loading={aimBusy}
                disabled={!!aimBlocked}
                aria-describedby={aimBlocked ? 'today-aim-blocked' : undefined}
                onClick={onPreviewAim}
              >
                Preview and post AIM
              </Button>
              {aimBlocked && (
                <span id="today-aim-blocked" className="max-w-prose text-sm text-surface-400">
                  {aimBlocked} Use Copy line to add a line to Niyantran yourself.
                </span>
              )}
            </div>
            {aimMissing && <p className="text-sm text-amber-200">Niyantran had no aim for you today when Builder last read it.</p>}
          </section>

          <section aria-labelledby="today-eod-title" className="space-y-4">
            <div id={END_OF_DAY_ID} tabIndex={-1} className="space-y-1 rounded-sm">
              <h2 id="today-eod-title" className="text-xl font-semibold text-white">
                End of day
              </h2>
              <p className="max-w-prose text-sm text-surface-400">
                Builder drafts each task’s note from the day’s records; you edit it, choose the percentage and confirm it
                task by task. Builder never sends more than 90% and never posts on its own.
              </p>
              {draftSource && <p className="text-sm text-surface-300">{textSourceText(draftSource.text_source, draftSource.text_source_reason)}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {undrafted.length > 0 && (
                <Button variant="secondary" loading={drafting} onClick={() => onDraft(undrafted.map((task) => task.task_id))}>
                  Draft end of day ({undrafted.length} task{undrafted.length === 1 ? '' : 's'})
                </Button>
              )}
              {Object.keys(drafts).length > 0 && (
                <Button variant="outline" icon={<RefreshCw aria-hidden="true" className="h-4 w-4" />} disabled={drafting} onClick={() => onDraft(null)}>
                  Draft again from today’s evidence
                </Button>
              )}
            </div>
            {Object.keys(drafts).length > 0 && (
              <p className="text-sm text-surface-400">Draft again replaces the texts below with a fresh draft.</p>
            )}
            <div className="space-y-5">
              {today.tasks
                .filter((task) => drafts[task.task_id])
                .map((task) => (
                  <EodTaskCard
                    key={task.task_id}
                    task={drafts[task.task_id]}
                    eodState={task.eod_state}
                    actorId={actorId}
                    workDay={today.work_day}
                    webUrl={today.niyantran.web_url}
                    fillHelper={fillHelper}
                    aimKnownMissing={aimMissing}
                    onPosted={onPosted}
                    onStateChanged={onStateChanged}
                  />
                ))}
            </div>
          </section>
        </>
      )}

      <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-surface-800 pt-4 text-sm text-surface-300">
        <p data-testid="today-attendance-note">{note}</p>
        {today.niyantran.dashboard_url && (
          <a
            href={today.niyantran.dashboard_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-brand-300 hover:underline"
          >
            Open Niyantran
            <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
      </footer>
    </div>
  );
}

/** Today: the day's AIM lines and end-of-day notes (route /today, builder accounts). */
export function TodayPage() {
  const { user } = useAuth();
  const location = useLocation();
  const [state, setState] = useState<TodayState>({ status: 'loading' });
  const [prefs, setPrefs] = useState<DailyPreferences | null>(null);
  const [drafts, setDrafts] = useState<Record<string, EodTaskDraft>>({});
  const [draftSource, setDraftSource] = useState<TodayViewProps['draftSource']>(null);
  const [drafting, setDrafting] = useState(false);
  const [aim, setAim] = useState<AimPreview | null>(null);
  const [aimBusy, setAimBusy] = useState(false);
  const [aimMissing, setAimMissing] = useState(false);
  const routed = record(location.state);
  const [notice, setNotice] = useState<Notice | null>(() =>
    typeof routed?.notice === 'string' ? { kind: 'notice', text: routed.notice, link: (record(routed.link) as Notice['link']) ?? null } : null,
  );
  const live = useRef(true);
  // Drafts the server sent whole (POST /daily/eod/drafts) stay until a newer one replaces them.
  const serverDrafts = useRef<Record<string, EodTaskDraft>>({});

  const load = useCallback(async () => {
    try {
      const [today, preferences] = await Promise.all([dailyApi.today(), dailyApi.preferences().catch(() => null)]);
      if (!live.current) return;
      setState({ status: 'ready', today });
      setPrefs(preferences);
      const next: Record<string, EodTaskDraft> = {};
      for (const row of today.tasks) {
        const draft = serverDrafts.current[row.task_id] ?? taskDraftFrom(row, today);
        if (draft) next[row.task_id] = draft;
      }
      setDrafts(next);
    } catch (error) {
      if (!live.current) return;
      setState({
        status: 'error',
        message:
          error instanceof ApiError && error.status === 404
            ? 'This Builder server has no Today page yet (GET /daily/today answered 404; it needs the Stage 1 backend).'
            : `Today did not load: ${errorText(error)}`,
      });
    }
  }, []);
  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
    };
  }, [load]);
  // Opened from Stop for today (/today#end-of-day): the End of day section takes focus.
  useEffect(() => {
    if (location.hash !== `#${END_OF_DAY_ID}` || state.status !== 'ready' || typeof document === 'undefined') return;
    const target = document.getElementById(END_OF_DAY_ID);
    target?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
  }, [location.hash, state.status]);

  const today = state.status === 'ready' ? state.today : null;
  const draft = async (taskIds: string[] | null) => {
    setDrafting(true);
    setNotice(null);
    try {
      const result = await dailyApi.eodDrafts({ work_day: today?.work_day ?? null, task_ids: taskIds, source: 'auto' });
      if (!live.current) return;
      for (const task of result.tasks) serverDrafts.current[task.task_id] = task;
      setDraftSource({ text_source: result.text_source, text_source_reason: result.text_source_reason });
      await load();
    } catch (error) {
      if (live.current) setNotice({ kind: 'error', text: eodDraftsFailureText(error) });
    } finally {
      if (live.current) setDrafting(false);
    }
  };
  const readAim = () => dailyApi.aimPreview({ task_ids: null });
  const previewAim = async () => {
    setAimBusy(true);
    setNotice(null);
    try {
      const preview = await readAim();
      if (!live.current) return;
      setAimMissing(preview.aim === null && !preview.copy_only);
      setAim(preview);
    } catch (error) {
      if (!live.current) return;
      setNotice({
        kind: 'error',
        text: isIntegrationDisabled(error)
          ? `${cannotPostText('integration_disabled')} Use Copy line below.`
          : `Your Niyantran aim could not be read: ${niyantranErrorText(error)}`,
      });
    } finally {
      if (live.current) setAimBusy(false);
    }
  };
  const copiedLine = (task: DailyTaskView) => {
    // Only while Builder cannot post: the line is then marked as copied by hand.
    if (!today || !task.aim_line || !aimPostBlocker(today) || task.aim_line.state !== 'draft') return;
    void dailyApi.setState({ task_id: task.task_id, work_day: today.work_day, aim_line_state: 'copy_only' }).then(
      () => void load(),
      () => undefined,
    );
  };

  if (state.status === 'loading')
    return (
      <p role="status" className="text-sm text-surface-300">
        Loading today…
      </p>
    );
  if (state.status === 'error')
    return (
      <div className="max-w-prose space-y-3">
        <p role="alert" className="text-sm text-rose-300">
          {state.message}
        </p>
        <Button variant="outline" onClick={() => void load()}>
          Retry
        </Button>
      </div>
    );
  return (
    <>
      <TodayView
        today={state.today}
        drafts={drafts}
        draftSource={draftSource}
        fillHelper={prefs?.fill_helper_available === true}
        actorId={user?.id ?? 'me'}
        aimMissing={aimMissing}
        aimBusy={aimBusy}
        drafting={drafting}
        notice={notice}
        onPreviewAim={() => void previewAim()}
        onDraft={(taskIds) => void draft(taskIds)}
        onCopiedLine={copiedLine}
        onPosted={() => void load()}
        onStateChanged={() => void load()}
      />
      {aim && (
        <AimPreviewDialog
          preview={aim}
          actorId={user?.id ?? 'me'}
          onClose={() => setAim(null)}
          onPosted={() => {
            setAimMissing(false);
            void load();
          }}
          onRepreview={readAim}
          returnFocus={() => {
            // The button was disabled while the preview loaded, so focus had moved to the page itself.
            if (typeof document === 'undefined') return [];
            return [document.getElementById(TODAY_AIM_BUTTON_ID), document.getElementById(TODAY_AIM_TITLE_ID)];
          }}
        />
      )}
    </>
  );
}
