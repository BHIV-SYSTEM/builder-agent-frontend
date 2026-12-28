import { useEffect, useRef, useState } from 'react';
import { Button } from '../common/Button';
import { FIELD_CLASS, FIELD_HINT_CLASS, FIELD_LABEL_CLASS } from '../common/fieldStyles';
import { Modal, preventRepeatedEnter } from '../common/Modal';
import { toneText } from '../coding/ui';
import type { SpecTrack, TaskFocusDirect, Track } from '../../types/specs';
import { REASON_MAX, reasonProblem } from './editing';
import { trackLabel } from './labels';
import { KEEP_DIRECT, KEEP_DIRECT_OWN_REASON, SWITCH_CLOSE, SWITCH_CONFIRM, SWITCH_TITLE } from './stepB';

export const SWITCH_DIALOG_ID = 'spec-switch-dialog';
/** The Track dialog's words for a missing track and for the reason (TriageCard.tsx). */
export const CHOOSE_TRACK_TEXT = 'Choose a track.';
export const SWITCH_REASON_HINT = '5 to 1000 characters. Builder keeps it with the decision.';
const REASON_HINT_ID = `${SWITCH_DIALOG_ID}-reason-hint`;
const TRACK_BLOCKER_ID = `${SWITCH_DIALOG_ID}-track-blocker`;
const BLOCKER_ID = `${SWITCH_DIALOG_ID}-blocker`;
const KEEP_HINT_ID = `${SWITCH_DIALOG_ID}-keep-hint`;

/**
 * Why keeping Direct cannot be sent yet (A-26 CR-13): the reason rule of `reasonProblem`, then
 * the person's own text: a reason that is still the server's suggestion (both trimmed) gives
 * `KEEP_DIRECT_OWN_REASON`. Null when it can be sent.
 */
export function keepDirectProblem(reason: string, suggested: string | null | undefined): string | null {
  return reasonProblem(reason) ?? (reason.trim() === (suggested ?? '').trim() ? KEEP_DIRECT_OWN_REASON : null);
}

/**
 * The person's one decision on the focus monitor's recommendation for a Direct run (A-13, A-19,
 * P9 Amendment B-8): move the task to the recommended spec track (or the other one), or stay on
 * Direct for this run, each with a reason of 5 to 1000 characters. The reason starts as the
 * server's suggested text (no path); staying on Direct needs the person's own words. Builder records
 * the choice only when the person confirms (INV-5). `onConfirm` resolves when the choice is
 * recorded (the panel then closes the dialog) and throws on failure, which is shown here in
 * role="alert" while the dialog stays open with the reason.
 */
export function SwitchDialog({
  direct,
  returnFocusId,
  onConfirm,
  onClose,
}: {
  direct: TaskFocusDirect;
  /** Where focus goes when the dialog closes and its opener is gone (the Spec heading). */
  returnFocusId?: string;
  onConfirm: (track: Track, reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const recommended: SpecTrack | null = direct.recommendation?.track ?? null;
  // The recommended track first, checked at the start, so one press sends the recommendation.
  const choices: SpecTrack[] = recommended === 'full' ? ['full', 'light'] : ['light', 'full'];
  const [track, setTrack] = useState<SpecTrack | ''>(recommended ?? '');
  const [reason, setReason] = useState(direct.suggested_reason ?? '');
  const [sending, setSending] = useState<Track | null>(null);
  const [error, setError] = useState('');
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const busy = sending !== null;
  const reasonBlocker = reasonProblem(reason);
  const trackBlocker = track ? null : CHOOSE_TRACK_TEXT;
  const keepBlocker = keepDirectProblem(reason, direct.suggested_reason);
  const ownReasonNeeded = !reasonBlocker && keepBlocker === KEEP_DIRECT_OWN_REASON;
  const switchDescribedBy = [trackBlocker ? TRACK_BLOCKER_ID : '', reasonBlocker ? BLOCKER_ID : ''].filter(Boolean).join(' ') || undefined;
  const keepDescribedBy = reasonBlocker ? BLOCKER_ID : ownReasonNeeded ? KEEP_HINT_ID : undefined;

  async function confirm(choice: Track) {
    if (busy) return;
    if (choice === 'direct' ? keepBlocker : trackBlocker || reasonBlocker) return;
    setSending(choice);
    setError('');
    try {
      await onConfirm(choice, reason.trim());
    } catch (failure) {
      if (live.current) setError(failure instanceof Error ? failure.message : 'The decision was not recorded.');
    } finally {
      if (live.current) setSending(null);
    }
  }

  return (
    <Modal
      id={SWITCH_DIALOG_ID}
      title={SWITCH_TITLE}
      description={direct.recommendation?.text}
      busy={busy}
      onClose={onClose}
      returnFocus={() => (returnFocusId ? [document.getElementById(returnFocusId)] : [])}
    >
      <fieldset className="space-y-2" disabled={busy}>
        <legend className="mb-1 text-sm font-semibold text-white">Track</legend>
        {choices.map((choice) => (
          <label key={choice} className="flex cursor-pointer items-start gap-3 rounded-md border border-surface-700 px-3 py-2 text-sm">
            <input
              type="radio"
              name="spec-switch-track"
              value={choice}
              checked={track === choice}
              onChange={() => {
                setTrack(choice);
                setError('');
              }}
              className="mt-0.5 h-4 w-4 shrink-0 accent-brand-600"
            />
            <span className="min-w-0 font-medium text-white">{trackLabel(choice)}</span>
          </label>
        ))}
      </fieldset>
      <div>
        <label className={FIELD_LABEL_CLASS}>
          Reason
          <textarea
            rows={3}
            maxLength={REASON_MAX}
            className={`mt-1.5 ${FIELD_CLASS} py-2`}
            value={reason}
            disabled={busy}
            aria-describedby={REASON_HINT_ID}
            onChange={(event) => {
              setReason(event.target.value);
              setError('');
            }}
          />
        </label>
        <p id={REASON_HINT_ID} className={`mt-1 ${FIELD_HINT_CLASS}`}>
          {SWITCH_REASON_HINT}
        </p>
      </div>
      {error && (
        <p role="alert" className={`break-words text-sm ${toneText.error}`}>
          {error}
        </p>
      )}
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            loading={busy && sending !== 'direct'}
            disabled={!!trackBlocker || !!reasonBlocker || busy}
            aria-describedby={switchDescribedBy}
            onKeyDown={preventRepeatedEnter}
            onClick={() => {
              if (track) void confirm(track);
            }}
          >
            {SWITCH_CONFIRM}
          </Button>
          <Button
            type="button"
            variant="secondary"
            loading={sending === 'direct'}
            disabled={!!keepBlocker || busy}
            aria-describedby={keepDescribedBy}
            onKeyDown={preventRepeatedEnter}
            onClick={() => void confirm('direct')}
          >
            {KEEP_DIRECT}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            {SWITCH_CLOSE}
          </Button>
        </div>
        {trackBlocker && (
          <p id={TRACK_BLOCKER_ID} className={FIELD_HINT_CLASS}>
            {trackBlocker}
          </p>
        )}
        {reasonBlocker && (
          <p id={BLOCKER_ID} className={FIELD_HINT_CLASS}>
            {reasonBlocker}
          </p>
        )}
        {ownReasonNeeded && (
          <p id={KEEP_HINT_ID} className={FIELD_HINT_CLASS}>
            {KEEP_DIRECT_OWN_REASON}
          </p>
        )}
      </div>
    </Modal>
  );
}
