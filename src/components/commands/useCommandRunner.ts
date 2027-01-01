import { useEffect, useRef, useState } from 'react';
import { commandFailure, commandsApi } from '../../services/commands';
import { dailyApi } from '../../services/daily';
import { isIntegrationDisabled, niyantranErrorText } from '../../services/niyantran';
import { normalizeReportSummary } from '../../services/reports';
import { BANNER } from '../reports/reportText';
import { rememberCommand } from './parse';
import type { CommandContextRef, InvokeResponse } from '../../types/commands';
import type { AimPreview, DailyStartResult, DailyStopResult } from '../../types/daily';

/** The label every /start and /stop surface carries (contract 3.5): Builder never touches attendance. */
export const ATTENDANCE_NOTE = 'This does not start or end your Niyantran attendance day.';

export interface RunMessage {
  kind: 'notice' | 'error';
  text: string;
  /** A follow-up place, for example Settings to link Niyantran again. */
  link?: { to: string; label: string };
}

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;

/** The AIM preview a /start returned (copy-only when Niyantran is off or not linked), or null. */
export function startPreviewOf(response: Pick<InvokeResponse, 'data'>): AimPreview | null {
  const preview = record(record(response.data)?.aim_preview);
  return preview && Array.isArray(preview.lines) ? (preview as unknown as AimPreview) : null;
}

/**
 * The AIM preview of a /start answer that carried none (a replay answers with data: null), read
 * again for its tasks; or why it could not be shown (for example, Niyantran is off: 503).
 */
export async function previewAgain(taskIds: string[]): Promise<AimPreview | { error: string }> {
  try {
    return await dailyApi.aimPreview({ task_ids: taskIds.length ? taskIds : null });
  } catch (error) {
    const why = isIntegrationDisabled(error)
      ? 'The Niyantran integration is off on this server; Today shows the line to copy.'
      : niyantranErrorText(error);
    return { error: `The AIM preview could not be shown again: ${why}` };
  }
}

/** The advisory review commands (Stage 2 part 3, A-18). */
const REVIEW_COMMANDS: readonly string[] = ['review', 'security', 'audit'];

/** Whether `name` is one of the advisory review commands /review, /security and /audit. */
export const isReviewCommand = (name: string | null): boolean => name !== null && REVIEW_COMMANDS.includes(name);

/**
 * A-18's running text, one function of the command name (D-R116 item 3): invokeMessage's running branch,
 * and the running line the Checks tab and the task bar's Checks group show while a check waits for its
 * answer. The apostrophe is the typographic one (U+2019).
 */
export const checkRunningText = (name: string): string => `/${name} is running. Its report appears on the run’s Checks tab.`;

/** The running line while `busy` names a review command (D-R116 item 3), else null (any other command, or none). */
export function checkRunningLine(busy: string | null): string | null {
  return busy !== null && isReviewCommand(busy) ? checkRunningText(busy) : null;
}

/** What an answered invocation means, in words (the server's own notes where it gave them). */
export function invokeMessage(response: InvokeResponse): RunMessage {
  const replay = response.replayed ? 'This command already ran with the same request; showing its recorded result. ' : '';
  if (isReviewCommand(response.command)) {
    if (response.status === 'queued' || response.status === 'running')
      return { kind: 'notice', text: `${replay}${checkRunningText(response.command)}` };
    if (response.status === 'completed') {
      const report = normalizeReportSummary(record(response.data)?.report);
      if (report?.status === 'completed' && report.verdict_text)
        return { kind: 'notice', text: `${replay}Report ready: ${report.verdict_text} ${BANNER}` };
      if (report?.status === 'failed' && report.error_text)
        return { kind: 'error', text: `${replay}The check failed: ${report.error_text} ${BANNER}` };
      return { kind: 'notice', text: `${replay}Opening the report on the run’s Checks tab.` };
    }
  }
  if (['refused', 'failed', 'cancelled'].includes(response.status))
    return { kind: 'error', text: `/${response.command} was ${response.status} by the server.` };
  if (response.status === 'queued' || response.status === 'running' || response.status === 'waiting_input')
    return { kind: 'notice', text: `${replay}/${response.command} is ${response.status.replace('_', ' ')}.` };
  const data = record(response.data);
  if (response.result?.kind === 'daily_start' || response.command === 'start') {
    const start = (data ?? {}) as Partial<DailyStartResult>;
    const note = typeof start.attendance_note === 'string' && start.attendance_note ? start.attendance_note : ATTENDANCE_NOTE;
    const started =
      start.created === false
        ? 'Already started today: Builder had recorded this task in your work day, so nothing new was recorded.'
        : 'Started today: Builder recorded this task in your work day.';
    const error = record(start.aim_preview_error);
    if (error)
      return {
        kind: 'notice',
        text: `${replay}${started} ${note} ${typeof error.message === 'string' ? error.message : 'The AIM preview could not be built.'}`,
        link: { to: '/settings', label: 'Open Settings to link Niyantran again' },
      };
    return { kind: 'notice', text: `${replay}${started} ${note}` };
  }
  if (response.result?.kind === 'daily_stop' || response.command === 'stop') {
    const stop = (data ?? {}) as Partial<DailyStopResult>;
    const count = Array.isArray(stop.drafts?.tasks) ? stop.drafts!.tasks.length : null;
    const note = typeof stop.attendance_note === 'string' && stop.attendance_note ? stop.attendance_note : ATTENDANCE_NOTE;
    const drafts = count === null ? 'End-of-day drafts are ready' : `End-of-day drafts for ${count} task${count === 1 ? '' : 's'} are ready`;
    return {
      kind: 'notice',
      text: `${replay}Stopped for today. ${drafts} on Today; nothing was sent to Niyantran. ${note}`,
      link: stop.relink ? { to: '/settings', label: 'Open Settings to link Niyantran again' } : undefined,
    };
  }
  return { kind: 'notice', text: `${replay}/${response.command} finished.` };
}

/**
 * Runs a command through POST /agent/commands/invoke and acts on the answer: a route opens that page
 * (with the result as its notice), a /start answer opens the AIM preview it carries. The server's
 * answer is authoritative; refusals keep their reasons.
 */
export function useCommandRunner({
  actorId,
  navigate,
}: {
  actorId: string;
  navigate: (to: string, options?: { state?: unknown }) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<RunMessage | null>(null);
  const [aim, setAim] = useState<{ preview: AimPreview; intro: string } | null>(null);
  const running = useRef(false);
  // D-R116 item 2 (review F2-3; B-6): whether the surface that holds this runner is still mounted. An
  // answer that arrives after it unmounted (the Checks tab or a task page left during a 5-minute check)
  // is dropped: no route opens and no state is set. The server keeps its record all the same, so a
  // report is listed on the run's Checks tab.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = async (name: string, prompt: string, context: CommandContextRef): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(name);
    setMessage(null);
    try {
      const response = await commandsApi.invoke({ command: name, prompt: prompt.trim() || undefined, context }, undefined, actorId);
      rememberCommand(name);
      if (!mounted.current) return false;
      const said = invokeMessage(response);
      if (response.open?.kind === 'route') {
        navigate(response.open.to, { state: { notice: said.text, link: said.link ?? null } });
        return true;
      }
      if (response.open?.kind === 'aim_preview') {
        let preview = startPreviewOf(response);
        if (!preview && response.replayed) {
          // A replayed /start carries no body (data: null), so its preview is read again: the same
          // read as "Preview and post AIM" (Niyantran's aim only; nothing is written).
          const again = await previewAgain(response.open.task_ids);
          if (!mounted.current) return false;
          if ('error' in again) {
            setMessage({ kind: 'error', text: `${said.text} ${again.error}`, link: said.link });
            return false;
          }
          preview = again;
        }
        // Nothing opened: the caller keeps its view (the palette stays open with this message).
        if (!preview) {
          setMessage(said);
          return false;
        }
        setAim({ preview, intro: said.text });
      }
      setMessage(said);
      return said.kind === 'notice';
    } catch (error) {
      if (mounted.current) setMessage({ kind: 'error', text: commandFailure(error).text });
      return false;
    } finally {
      running.current = false;
      if (mounted.current) setBusy(null);
    }
  };

  return { busy, message, setMessage, aim, closeAim: () => setAim(null), run };
}
