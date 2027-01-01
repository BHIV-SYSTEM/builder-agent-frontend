import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { dailyApi } from '../../services/daily';
import { AimPreviewDialog } from '../daily/AimPreviewDialog';
import { bothClocks, wallClock } from '../daily/clocks';
import { handleDocumentInput } from '../docs/documentCommands';
import { handleSpecInput } from '../specs/specCommands';
import { CommandButton, placedCommands, type PlacedCommand } from './CommandButton';
import { CommandInput } from './CommandInput';
import { openCommandPalette } from './paletteEvents';
import { submitInput } from './parse';
import { useCommandList, type CommandListState } from './useCommandList';
import { checkRunningLine, isReviewCommand, useCommandRunner, type RunMessage } from './useCommandRunner';
import type { CommandContextRef } from '../../types/commands';
import type { DailyToday } from '../../types/daily';

/** The note next to Start today and Stop for today (contract 3.5). */
export const TASK_BAR_ATTENDANCE_NOTE = 'Does not start or end your Niyantran attendance day';
export const TASK_BAR_TITLE_ID = 'task-commands-title';
/** The bar's "All commands (Ctrl+K)" button: always enabled, so focus can return to it. */
export const TASK_BAR_ALL_COMMANDS_ID = 'task-commands-all';
/** The Checks group's running line (D-R116 item 3): present and empty before a press, so its text is announced. */
export const TASK_BAR_RUNNING_ID = 'task-bar-checks-running';

/**
 * Where focus goes when the AIM preview opened by Start today closes. The button that opened it was
 * disabled while /start ran (the browser then moved focus to the page itself), so the dialog names
 * it explicitly: Start today again, else the bar's "All commands" button.
 */
export function startFocusTargets(doc: Pick<Document, 'querySelector' | 'getElementById'> | undefined = typeof document === 'undefined' ? undefined : document): (HTMLElement | null)[] {
  if (!doc) return [];
  return [
    doc.querySelector<HTMLElement>('[data-testid="task-command-bar"] button[data-command="start"]'),
    doc.getElementById(TASK_BAR_ALL_COMMANDS_ID),
  ];
}
/** Plain text in the task bar: there is no agent session to send it to in Stage 1. */
export const PLAIN_TEXT_REFUSAL =
  'Start with / to run a command, for example /start focus on parsing. Plain messages need an agent session, which arrives with the agent runtime (WS0); nothing was sent.';

const GROUPS: { placement: string; title: string }[] = [
  { placement: 'task_bar.today', title: 'Today' },
  { placement: 'task_bar.session', title: 'Session' },
  { placement: 'task_bar.checks', title: 'Checks' },
];

/** What the bar knows about this task's work day (from GET /daily/today). */
export interface TaskDayView {
  /** "Started today at 09:12 IST = 07:42 on this computer", or null when not started today. */
  started: string | null;
  /** Niyantran's own dashboard, where Start Day and End Day live; null when unknown or off. */
  dashboardUrl: string | null;
}

/** The task's line of the day: when it was first started in the work-day clock (both clocks). */
export function taskDayView(today: DailyToday | null, taskId: string, computer?: string): TaskDayView {
  if (!today) return { started: null, dashboardUrl: null };
  const row = today.tasks.find((task) => task.task_id === taskId);
  let started: string | null = null;
  if (row?.first_started_at) {
    const at = new Date(row.first_started_at);
    if (!Number.isNaN(at.getTime())) {
      const time = wallClock(today.timezone, at).hhmm;
      const how = row.first_trigger === 'coding_run' ? ' (a coding run started it)' : '';
      started = `Started today at ${bothClocks(time, today.timezone, { now: at, computer })}${how}.`;
    }
  }
  return { started, dashboardUrl: today.niyantran?.dashboard_url ?? null };
}

export interface TaskCommandBarViewProps {
  list: CommandListState;
  busy: string | null;
  message: RunMessage | null;
  day: TaskDayView;
  onRun: (name: string, prompt: string) => void;
  onSubmit: (raw: string) => boolean | Promise<boolean>;
}

function Group({
  title,
  items,
  idBase,
  busy,
  onRun,
  runningId,
}: {
  title: string;
  items: PlacedCommand[];
  idBase: string;
  busy: string | null;
  onRun: (name: string) => void;
  /** The Checks group's running line (D-R116 item 3); the other groups have none. */
  runningId?: string;
}) {
  const reasonId = (item: PlacedCommand) => `${idBase}-${item.name}-reason`;
  // A-18's running text while one of the review commands waits for its answer; /start and /stop have none.
  const runningLine = runningId ? checkRunningLine(busy) : null;
  return (
    <div role="group" aria-labelledby={`${idBase}-title`} className="min-w-0 space-y-2">
      <h3 id={`${idBase}-title`} className="text-sm font-semibold text-surface-200">
        {title}
      </h3>
      <ul className="flex flex-wrap items-start gap-x-3 gap-y-2">
        {items.map((item) => (
          <li key={item.name} className="flex min-w-0 max-w-[16rem] flex-col gap-1">
            <CommandButton
              item={item}
              variant={item.available ? 'secondary' : 'outline'}
              disabled={busy !== null}
              describedBy={reasonId(item)}
              runningId={runningLine !== null && isReviewCommand(item.name) ? runningId : undefined}
              onRun={onRun}
            />
            {!item.available && (
              <span id={reasonId(item)} className="text-sm text-surface-400">
                {item.reason}
              </span>
            )}
          </li>
        ))}
      </ul>
      {runningId && (
        <p id={runningId} role="status" className={runningLine !== null ? 'max-w-prose break-words text-sm text-surface-300' : 'sr-only'}>
          {runningLine}
        </p>
      )}
    </div>
  );
}

/**
 * The task command bar under the turn band: "Today" (Start today, Stop for today, with the
 * attendance note and a link to Niyantran's own dashboard), "Session" and "Checks" (disabled with
 * their reasons until the agent runtime ships), and a "Type / for a command" input. No hooks.
 */
export function TaskCommandBarView({ list, busy, message, day, onRun, onSubmit }: TaskCommandBarViewProps) {
  const commands = list.status === 'ready' ? list.list.commands : null;
  return (
    <section
      aria-labelledby={TASK_BAR_TITLE_ID}
      data-testid="task-command-bar"
      className="space-y-4 rounded-lg border border-surface-800 bg-surface-900 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={TASK_BAR_TITLE_ID} className="text-base font-semibold text-white">
          Commands for this task
        </h2>
        <button
          id={TASK_BAR_ALL_COMMANDS_ID}
          type="button"
          onClick={() => openCommandPalette()}
          className="text-sm font-medium text-brand-300 hover:underline"
        >
          All commands (Ctrl+K)
        </button>
      </div>
      <div className="grid gap-5 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
        {GROUPS.map((group) => (
          <div key={group.placement} className="min-w-0 space-y-2">
            <Group
              title={group.title}
              items={placedCommands(list, group.placement)}
              idBase={`task-bar-${group.placement.split('.')[1]}`}
              busy={busy}
              onRun={(name) => onRun(name, '')}
              runningId={group.placement === 'task_bar.checks' ? TASK_BAR_RUNNING_ID : undefined}
            />
            {group.placement === 'task_bar.today' && (
              <p className="text-sm text-surface-300">
                {TASK_BAR_ATTENDANCE_NOTE}
                {day.dashboardUrl ? (
                  <>
                    {' '}
                    <a
                      href={day.dashboardUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-brand-300 hover:underline"
                    >
                      Open Niyantran
                      <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
                      <span className="sr-only">(opens in a new tab)</span>
                    </a>
                  </>
                ) : (
                  '.'
                )}
              </p>
            )}
            {group.placement === 'task_bar.today' && day.started && <p className="text-sm text-surface-300">{day.started}</p>}
          </div>
        ))}
      </div>
      <CommandInput commands={commands} busy={busy !== null} onSubmit={onSubmit} />
      {message && (
        <div
          role={message.kind === 'error' ? 'alert' : 'status'}
          className={`space-y-1 rounded-md border p-3 text-sm ${
            message.kind === 'error' ? 'border-rose-800 bg-rose-950/30 text-rose-200' : 'border-surface-700 bg-surface-950 text-surface-100'
          }`}
        >
          <p>{message.text}</p>
          {message.link && (
            <Link to={message.link.to} className="font-medium text-brand-300 hover:underline">
              {message.link.label}
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * Mounted under the task's turn band for the task's creator and assigned builder (the people who
 * can start or stop it). Other participants use the palette (Ctrl+K or Commands), which lists every
 * command with its reason. Start today opens the AIM preview the server returns; Stop for today opens
 * Today → End of day. Neither starts or ends the Niyantran attendance day.
 */
export function TaskCommandBar({ taskId }: { taskId: string }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const context: CommandContextRef = { kind: 'task', id: taskId };
  const [refresh, setRefresh] = useState(0);
  const list = useCommandList(context, true, refresh);
  const runner = useCommandRunner({ actorId: user?.id ?? 'me', navigate });
  const [today, setToday] = useState<DailyToday | null>(null);
  const live = useRef(true);
  const loadToday = async () => {
    try {
      const value = await dailyApi.today();
      if (live.current) setToday(value);
    } catch {
      // The bar works without it: no started line and no Niyantran link.
      if (live.current) setToday(null);
    }
  };
  useEffect(() => {
    live.current = true;
    void loadToday();
    return () => {
      live.current = false;
    };
  }, [taskId]);

  const run = async (name: string, prompt: string) => {
    const ok = await runner.run(name, prompt, context);
    if (ok && name === 'start') void loadToday();
    if (!ok) setRefresh((value) => value + 1);
    return ok;
  };
  const submit = (raw: string) => {
    runner.setMessage(null);
    return submitInput(raw, list.status === 'ready' ? list.list.commands : null, {
      run,
      refuse: (text) => runner.setMessage({ kind: 'error', text }),
      help: (query) => openCommandPalette({ query, help: true }),
      // /docx, /pdf, /ocr, /html: this task's Documents tab, filtered (deviation D1: a prompt is not sent).
      document: (name, prompt) => handleDocumentInput(name, prompt, runner.setMessage),
      // /triage, /spec, /stories: this task's Spec tab (WS15 A-16); a prompt's note is a status, never sent.
      spec: (name, prompt) => handleSpecInput(name, prompt, runner.setMessage),
      textRefusal: PLAIN_TEXT_REFUSAL,
    });
  };

  return (
    <>
      <TaskCommandBarView
        list={list}
        busy={runner.busy}
        message={runner.message}
        day={taskDayView(today, taskId)}
        onRun={(name, prompt) => void run(name, prompt)}
        onSubmit={submit}
      />
      {runner.aim && (
        <AimPreviewDialog
          preview={runner.aim.preview}
          intro={runner.aim.intro}
          actorId={user?.id ?? 'me'}
          onClose={runner.closeAim}
          onPosted={() => void loadToday()}
          onRepreview={() => dailyApi.aimPreview({ task_ids: [taskId] })}
          returnFocus={() => startFocusTargets()}
        />
      )}
    </>
  );
}
