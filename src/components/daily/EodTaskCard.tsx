import { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { CopyButton } from '../common/CopyButton';
import { FIELD_CLASS } from '../common/fieldStyles';
import {
  PROGRESS_ALREADY_RECORDED,
  ProgressNoteForm,
  ProgressPreviewDialog,
  progressAlreadyRecorded,
  progressFailureText,
  type ProgressFieldLabels,
} from '../niyantran/NiyantranPanel';
import { errorText } from '../../services/coding';
import { dailyApi } from '../../services/daily';
import { niyantranApi, PROGRESS_MAX, PROGRESS_MIN, PROGRESS_TEXT_MAX, progressProblems, progressRequest } from '../../services/niyantran';
import { absoluteTime } from '../../services/notifications';
import { buildFillCode } from './fillHelper';
import { CREDITS_TEXT, modelCallSummary } from '../models/modelText';
import type { DailyTaskView, EodState, EodTaskDraft } from '../../types/daily';
import type { NiyantranActionResult, NiyantranProgressDraft, NiyantranProgressRequest } from '../../types/niyantran';

/** Niyantran's own labels on its Progress page (client/src/pages/Progress.jsx at ae0ed40). */
export const EOD_LABELS: ProgressFieldLabels = {
  notes: "Today's Progress Notes",
  achievements: 'Key Achievements',
  blockers: 'Blockers or Challenges',
};
export const SUGGESTION_LABEL = "Builder's suggestion — you choose the percentage";
/** Shown in the progress preview when a read of Niyantran found no aim today (contract 3.5). */
export const NO_AIM_WARNING = "Niyantran will create today's aim from the task title, because no aim exists yet.";

/** Why a task cannot be posted from Builder, in words. */
const CANNOT_POST_TEXT: Record<string, string> = {
  not_imported: 'Not imported from Niyantran, so Builder cannot post it: copy the texts into Niyantran yourself.',
  niyantran_off: 'The Niyantran integration is off on this server: copy the texts into Niyantran yourself.',
  not_linked: 'Link your Niyantran account in Settings → Connected accounts to post from Builder, or copy the texts.',
  relink_required: 'Your Niyantran link expired: link your account again in Settings → Connected accounts, or copy the texts.',
  status_not_allowed: 'Niyantran shows this task in a status Builder does not post progress for (only Pending, Approved or In Progress).',
};
export const cannotPostReasonText = (code: string) => CANNOT_POST_TEXT[code] ?? `Not postable from Builder: ${code.replace(/_/g, ' ')}.`;

/** The end-of-day state of a task, in words. */
export const EOD_STATE_TEXT: Record<EodState, string> = {
  none: 'No end-of-day note yet.',
  drafted: 'Drafted, not posted yet.',
  posted: 'Posted to Niyantran from Builder today.',
  copied: 'Marked as posted in Niyantran by you.',
  skipped: 'Skipped for today.',
};

/** The form's starting values: Builder's draft, and its suggested percentage (never above 90). */
export function eodFormDraft(task: Pick<EodTaskDraft, 'draft'>): NiyantranProgressDraft {
  const suggested = Math.round(task.draft.suggested_percentage);
  return {
    progress_percentage: Number.isFinite(suggested) ? Math.min(PROGRESS_MAX, Math.max(PROGRESS_MIN, suggested)) : '',
    notes: task.draft.notes ?? '',
    achievements: task.draft.achievements ?? '',
    blockers: task.draft.blockers?.trim() ? task.draft.blockers : 'None',
  };
}

/** The UI-only warning when the chosen percentage is below what Niyantran last showed. */
export function lowerThanObserved(task: Pick<EodTaskDraft, 'niyantran_current_progress' | 'niyantran_progress_observed_at'>, chosen: number | ''): string | null {
  const observed = task.niyantran_current_progress;
  if (observed === null || observed === undefined || chosen === '' || chosen >= observed) return null;
  const when = task.niyantran_progress_observed_at ? ` (last observed ${absoluteTime(task.niyantran_progress_observed_at)})` : '';
  return `${chosen}% is lower than the ${observed}% Niyantran showed${when}; Niyantran would record the lower value.`;
}

/**
 * The warnings to read before confirming a note: the server's (in its words), with the "no aim"
 * warning made definite when a read of Niyantran found no aim today, plus a lower percentage.
 */
export function previewWarnings(task: Pick<EodTaskDraft, 'warnings' | 'niyantran_current_progress' | 'niyantran_progress_observed_at'>, chosen: number | '', aimKnownMissing: boolean): string[] {
  const out: string[] = [];
  let aimWarned = false;
  for (const warning of task.warnings) {
    if (warning.code === 'progress_lower_than_observed') continue;
    if (warning.code === 'no_aim_posted_by_builder_today') {
      aimWarned = true;
      out.push(aimKnownMissing ? NO_AIM_WARNING : warning.message);
    } else out.push(warning.message);
  }
  if (aimKnownMissing && !aimWarned) out.push(NO_AIM_WARNING);
  const lower = lowerThanObserved(task, chosen);
  if (lower) out.push(lower);
  return out;
}

export const REPLAYED_POST_TEXT = 'This progress note was already posted with the same request; nothing new was sent.';
export const postedText = (percentage: number) => `Progress note posted to Niyantran (${percentage}%).`;

/** The answer to "Confirm and post": the server's result, or the error it raised. */
export type ProgressPostAnswer = { result: Pick<NiyantranActionResult, 'replayed'>; percentage: number } | { error: unknown };
export interface ProgressPostOutcome {
  message: { kind: 'notice' | 'error'; text: string };
  /** This card just posted the note itself: it shows "posted" at once, with the message. */
  postedHere: boolean;
  /** Reload the day, so the server's own end-of-day state replaces the card's. */
  reload: boolean;
}

/**
 * What a confirmation did, for the card. A new post shows the posted state with its message (the
 * server marked today's row posted in the same commit) and the day reloads. A replay and 409
 * progress_already_recorded (Niyantran already had this note; nothing new was sent) reload the day
 * and let the server's state speak: the earlier send may belong to another day. Any other error
 * leaves the form: "not confirmed" when the outcome is unknown, "not posted" only when refused.
 */
export function progressPostOutcome(answer: ProgressPostAnswer): ProgressPostOutcome {
  if ('result' in answer)
    return answer.result.replayed
      ? { message: { kind: 'notice', text: REPLAYED_POST_TEXT }, postedHere: false, reload: true }
      : { message: { kind: 'notice', text: postedText(answer.percentage) }, postedHere: true, reload: true };
  if (progressAlreadyRecorded(answer.error))
    return { message: { kind: 'notice', text: PROGRESS_ALREADY_RECORDED }, postedHere: false, reload: true };
  return { message: { kind: 'error', text: progressFailureText(answer.error) }, postedHere: false, reload: false };
}

/** The state the card shows: posted as soon as this card posted the note, else the server's. */
export const shownEodState = (server: EodState, postedHere: boolean): EodState => (postedHere ? 'posted' : server);

/** "Template text (paid tier not confirmed)" and the like: where the draft's wording came from. */
export function textSourceText(source: string | null | undefined, reason: string | null | undefined): string {
  if (source === 'model')
    return 'Drafted by the model and checked against Builder’s evidence (AI-drafted text): read and edit it before posting.';
  // WS16: the profile's credits are used up; the fixed text is shown whole.
  if (reason === 'credits_exhausted') return `Template text. ${CREDITS_TEXT}`;
  const why: Record<string, string> = {
    paid_tier_required: 'paid tier not confirmed',
    // The legacy code the server keeps for AI_PROVIDER=none (gemini, anthropic and openai all draft).
    ai_provider_not_gemini: 'the server has no AI provider set',
    data_use_not_attested: 'data use is not confirmed for the server’s model provider',
    external_context_denied: 'Niyantran text may not be sent to the model',
    model_failed: 'the model draft did not pass Builder’s checks',
    // D-W76 (the backend's D-W67): a Claude or OpenAI build found the account's shared AI lease held.
    generation_busy: 'another AI request of this account was running',
  };
  return reason && why[reason] ? `Template text (${why[reason]}).` : 'Template text.';
}

export interface EodTaskCardProps {
  task: EodTaskDraft;
  eodState: EodState;
  actorId: string;
  workDay: string;
  /** The Niyantran web address, for the fill code; null when Niyantran is off. */
  webUrl: string | null;
  /** The optional fill helper (e) is offered (Settings shows it). */
  fillHelper: boolean;
  /** A read of Niyantran (an AIM preview) found no aim today. */
  aimKnownMissing: boolean;
  onPosted: (taskId: string) => void;
  onStateChanged: (row: DailyTaskView) => void;
}

/**
 * One task's end of day: Builder's draft in Niyantran's own labels, the percentage you choose
 * (never above 90), the evidence it is based on, and three ways to finish: Preview progress note →
 * Confirm and post (imported tasks), copy buttons with Open Niyantran Progress, and the optional
 * fill code. Nothing is sent before Confirm and post.
 */
export function EodTaskCard({ task, eodState, actorId, workDay, webUrl, fillHelper, aimKnownMissing, onPosted, onStateChanged }: EodTaskCardProps) {
  const [draft, setDraft] = useState<NiyantranProgressDraft>(() => eodFormDraft(task));
  const [problems, setProblems] = useState<string[]>([]);
  const [dialog, setDialog] = useState<NiyantranProgressRequest | null>(null);
  const [busy, setBusy] = useState<'' | 'post' | 'state'>('');
  const [message, setMessage] = useState<{ kind: 'notice' | 'error'; text: string } | null>(null);
  // Set when this card's own post succeeded: the form goes at once (no second post while the day reloads).
  const [postedHere, setPostedHere] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  // A new draft from the server (Draft again) replaces the texts; the same draft keeps your edits.
  const draftKey = JSON.stringify(task.draft);
  const seenDraft = useRef(draftKey);
  useEffect(() => {
    if (seenDraft.current === draftKey) return;
    seenDraft.current = draftKey;
    setDraft(eodFormDraft(task));
  }, [draftKey]);

  const idPrefix = `eod-${task.task_id}`;
  const shownState = shownEodState(eodState, postedHere);
  const done = shownState === 'posted' || shownState === 'copied' || shownState === 'skipped';
  const canPost = task.can_post && shownState !== 'posted';
  const chosen = draft.progress_percentage;
  const lower = lowerThanObserved(task, chosen);
  const texts = { notes: draft.notes.trim(), achievements: draft.achievements.trim(), blockers: draft.blockers.trim() || 'None' };

  const preview = () => {
    const found = progressProblems(draft);
    setProblems(found);
    if (!found.length) setDialog(progressRequest(draft));
  };
  const settle = (outcome: ProgressPostOutcome) => {
    setDialog(null);
    setMessage(outcome.message);
    if (outcome.postedHere) setPostedHere(true);
    if (outcome.reload) onPosted(task.task_id);
  };
  const confirm = async (request: NiyantranProgressRequest) => {
    setBusy('post');
    setMessage(null);
    try {
      const result = await niyantranApi.postProgress(actorId, task.task_id, request);
      if (live.current) settle(progressPostOutcome({ result, percentage: request.progress_percentage }));
    } catch (error) {
      if (live.current) settle(progressPostOutcome({ error }));
    } finally {
      if (live.current) setBusy('');
    }
  };
  const mark = async (state: 'copied' | 'skipped') => {
    setBusy('state');
    setMessage(null);
    try {
      const row = await dailyApi.setState({ task_id: task.task_id, work_day: workDay, eod_state: state });
      if (!live.current) return;
      setMessage({ kind: 'notice', text: state === 'copied' ? EOD_STATE_TEXT.copied : EOD_STATE_TEXT.skipped });
      onStateChanged(row);
    } catch (error) {
      if (live.current) setMessage({ kind: 'error', text: `Not saved: ${errorText(error)}` });
    } finally {
      if (live.current) setBusy('');
    }
  };
  const fillCode = async () =>
    JSON.stringify(
      await buildFillCode({
        webUrl: webUrl ?? '',
        taskId: task.niyantran_task_id ?? '',
        taskTitle: task.title,
        notes: texts.notes,
        achievements: texts.achievements,
        blockers: texts.blockers,
      }),
    );
  const titleId = `${idPrefix}-title`;
  // WS16: a Claude or OpenAI model draft names its provider, key label and model.
  const draftedBy = modelCallSummary(task.generation?.model_call);
  return (
    <section aria-labelledby={titleId} data-eod-task={task.task_id} className="space-y-4 rounded-lg border border-surface-800 bg-surface-900 p-4 sm:p-5">
      <div className="space-y-1">
        <h3 id={titleId} tabIndex={-1} className="break-words rounded-sm text-lg font-semibold text-white">
          {task.title}
        </h3>
        <p className="flex flex-wrap items-center gap-2 text-sm text-surface-300">
          {task.imported ? (
            <Badge variant="neutral">Niyantran {task.niyantran_display_id ?? task.niyantran_task_id ?? 'task'}</Badge>
          ) : (
            <Badge variant="neutral">Not imported from Niyantran</Badge>
          )}
          <span data-testid="eod-state">{EOD_STATE_TEXT[shownState] ?? shownState}</span>
        </p>
        {draftedBy && <p className="break-words text-sm text-surface-300">{`Drafted by ${draftedBy}`}</p>}
      </div>

      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-surface-400">{SUGGESTION_LABEL}</dt>
          <dd className="text-white">{task.draft.suggested_percentage}%</dd>
        </div>
        <div>
          <dt className="text-surface-400">Niyantran’s current progress</dt>
          <dd className="text-white">
            {task.niyantran_current_progress === null
              ? 'Not observed'
              : `${task.niyantran_current_progress}%${task.niyantran_progress_observed_at ? `, last observed ${absoluteTime(task.niyantran_progress_observed_at)}` : ''}`}
          </dd>
        </div>
      </dl>
      {task.niyantran_current_progress !== null && task.niyantran_current_progress > PROGRESS_MAX && (
        <p className="text-sm text-amber-200">
          Niyantran already shows {task.niyantran_current_progress}%. Builder never sends more than {PROGRESS_MAX}%, so a note
          from here would lower it; post in Niyantran yourself instead.
        </p>
      )}

      {task.draft.claims.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-surface-200">What the draft is based on</p>
          <ul className="space-y-1.5 text-sm">
            {task.draft.claims.map((claim, index) => (
              <li key={index} className="space-y-1">
                <span className="text-surface-100">
                  {claim.text}
                  {claim.label ? ` ${claim.label}` : ''}
                </span>
                {claim.evidence_ids.length > 0 && (
                  <span className="flex flex-wrap gap-1.5" aria-label="Evidence">
                    {claim.evidence_ids.map((id) => (
                      <span key={id} className="rounded border border-surface-700 bg-surface-950 px-1.5 font-mono text-[13px] text-surface-300">
                        {id}
                      </span>
                    ))}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {task.warnings.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-amber-200">
          {task.warnings
            .filter((warning) => warning.code !== 'progress_lower_than_observed')
            .map((warning) => (
              <li key={warning.code}>{warning.message}</li>
            ))}
        </ul>
      )}

      {!task.can_post && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-surface-300">
          {(task.cannot_post_reasons.length ? task.cannot_post_reasons : ['not_imported']).map((code) => (
            <li key={code}>{cannotPostReasonText(code)}</li>
          ))}
        </ul>
      )}

      {canPost && !done ? (
        <>
          <ProgressNoteForm
            draft={draft}
            problems={problems}
            busy={busy !== ''}
            labels={EOD_LABELS}
            idPrefix={idPrefix}
            onDraft={setDraft}
            onPreview={preview}
          />
          {lower && <p className="text-sm text-amber-200">{lower}</p>}
        </>
      ) : (
        <div className="space-y-3">
          {(['notes', 'achievements', 'blockers'] as const).map((field) => (
            <label key={field} className="flex flex-col gap-1.5 text-sm font-medium text-surface-200">
              {EOD_LABELS[field]}
              <textarea
                id={`${idPrefix}-${field}`}
                rows={field === 'notes' ? 3 : 2}
                maxLength={PROGRESS_TEXT_MAX}
                className={`${FIELD_CLASS} py-2`}
                value={draft[field]}
                disabled={busy !== ''}
                onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}
              />
            </label>
          ))}
        </div>
      )}

      <div className="space-y-2 border-t border-surface-800 pt-4">
        <p className="text-sm text-surface-300">Or finish on Niyantran’s own Progress page: copy each text, choose the percentage and press Submit there yourself.</p>
        <div className="flex flex-wrap items-center gap-2">
          <CopyButton label="Copy notes" text={texts.notes} />
          <CopyButton label="Copy achievements" text={texts.achievements} />
          <CopyButton label="Copy blockers" text={texts.blockers} />
          {task.progress_link && (
            <a
              href={task.progress_link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm font-medium text-brand-300 hover:underline"
            >
              Open Niyantran Progress
              <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          )}
        </div>
        {fillHelper && task.niyantran_task_id && webUrl && (
          <div className="space-y-1">
            <CopyButton label="Copy fill code" text={fillCode} copiedText="Fill code copied. Paste it into the fill helper on Niyantran's Progress page." />
            <p className="text-sm text-surface-400">
              For the fill helper (Settings → Daily AIM and end of day). It fills only the three texts on Niyantran’s
              Progress page; you choose the percentage and press Submit there.
            </p>
          </div>
        )}
        {!done && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy !== ''} loading={busy === 'state'} onClick={() => void mark('copied')}>
              I posted it in Niyantran myself
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy !== ''} onClick={() => void mark('skipped')}>
              Skip this task today
            </Button>
          </div>
        )}
      </div>

      {message && (
        <p
          role={message.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-md border p-3 text-sm ${
            message.kind === 'error' ? 'border-rose-800 bg-rose-950/30 text-rose-200' : 'border-surface-700 bg-surface-950 text-surface-100'
          }`}
        >
          {message.text}
        </p>
      )}

      {dialog && (
        <ProgressPreviewDialog
          request={dialog}
          displayId={task.niyantran_display_id}
          busy={busy === 'post'}
          labels={EOD_LABELS}
          warnings={previewWarnings(task, dialog.progress_percentage, aimKnownMissing)}
          onConfirm={() => void confirm(dialog)}
          onClose={() => setDialog(null)}
          returnFocus={() => [
            typeof document === 'undefined' ? null : document.getElementById(`${idPrefix}-preview`),
            typeof document === 'undefined' ? null : document.getElementById(titleId),
          ]}
        />
      )}
    </section>
  );
}
