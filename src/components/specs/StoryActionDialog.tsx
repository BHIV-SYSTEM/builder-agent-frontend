import { useEffect, useRef, useState } from 'react';
import { Button } from '../common/Button';
import { FIELD_CLASS, FIELD_HINT_CLASS, FIELD_LABEL_CLASS } from '../common/fieldStyles';
import { Modal, preventRepeatedEnter } from '../common/Modal';
import { toneText } from '../coding/ui';
import { errorText } from '../../services/coding';
import {
  ACTION_CLOSE,
  GAP_CONFIRM,
  GAP_QUESTION,
  KEEP_ACCEPTANCE,
  KEEP_CONFIRM,
  KEEP_QUESTION,
  REPORT_GAP,
  gapReasonProblem,
} from './stepB';

/** Under the reason field (P9 Amendment B-5): the server's bounds (A-7) and what Builder does with it. */
export const GAP_REASON_HINT = '5 to 600 characters. Builder keeps it with the story.';

/**
 * Sends a story action's reason through the caller's `onSend`, trimmed. Gives null when it
 * resolved, or the refusal in the server's words with its code (`errorText`) when it threw.
 */
export async function sendReason(onSend: (reason: string) => Promise<void>, reason: string): Promise<string | null> {
  try {
    await onSend(reason.trim());
    return null;
  } catch (error) {
    return errorText(error);
  }
}

/**
 * One dialog for the two story actions (A-19, A-26 CR-5, P9 Amendment B-5): an intent-gap report
 * (`mode="report"`) or keeping an acceptance without a new run (`mode="keep"`), each with a
 * person's reason of 5 to 600 characters (`gapReasonProblem`).
 *
 * Contract (the Spec tab and the Coding page both use it unchanged): it calls no service and holds
 * no policy, status or role rule; the caller decides when it opens and what `onSend` sends. It
 * calls `onClose` after `onSend` resolves. When `onSend` throws, it shows `errorText` of the throw
 * in role="alert" and stays open with the reason. Its confirm button is disabled while sending.
 */
export function StoryActionDialog({
  id,
  mode,
  storyKey,
  onSend,
  onClose,
  returnFocus,
}: {
  /** The dialog's id; its hint and blocker ids derive from it. */
  id: string;
  mode: 'report' | 'keep';
  storyKey: string;
  /** Sends the trimmed reason; resolves when the server recorded it, throws its refusal otherwise. */
  onSend: (reason: string) => Promise<void>;
  onClose: () => void;
  /** Where focus goes when the dialog closes and its opener is gone. */
  returnFocus?: Parameters<typeof Modal>[0]['returnFocus'];
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const report = mode === 'report';
  const hintId = `${id}-hint`;
  const blockerId = `${id}-blocker`;
  const blocker = gapReasonProblem(reason);
  async function confirm() {
    if (blocker || busy) return;
    setBusy(true);
    setError('');
    try {
      const failure = await sendReason(onSend, reason);
      if (!live.current) return;
      if (failure === null) onClose();
      else setError(failure);
    } finally {
      if (live.current) setBusy(false);
    }
  }
  return (
    <Modal
      id={id}
      title={report ? REPORT_GAP : KEEP_ACCEPTANCE}
      description={`Story ${storyKey}.`}
      busy={busy}
      onClose={onClose}
      returnFocus={returnFocus}
    >
      <div>
        <label className={FIELD_LABEL_CLASS}>
          {report ? GAP_QUESTION : KEEP_QUESTION}
          <textarea
            rows={3}
            className={`mt-1.5 ${FIELD_CLASS} py-2`}
            value={reason}
            disabled={busy}
            aria-describedby={hintId}
            onChange={(event) => {
              setReason(event.target.value);
              setError('');
            }}
          />
        </label>
        <p id={hintId} className={`mt-1 ${FIELD_HINT_CLASS}`}>
          {GAP_REASON_HINT}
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
            loading={busy}
            disabled={!!blocker}
            aria-describedby={blocker ? blockerId : undefined}
            onKeyDown={preventRepeatedEnter}
            onClick={() => void confirm()}
          >
            {report ? GAP_CONFIRM : KEEP_CONFIRM}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            {ACTION_CLOSE}
          </Button>
        </div>
        {blocker && (
          <p id={blockerId} className={FIELD_HINT_CLASS}>
            {blocker}
          </p>
        )}
      </div>
    </Modal>
  );
}
