import { useEffect, useRef, useState } from 'react';
import { Button } from '../common/Button';
import { FIELD_CLASS, FIELD_HINT_CLASS, FIELD_LABEL_CLASS } from '../common/fieldStyles';
import { Modal, preventRepeatedEnter } from '../common/Modal';
import { REASON_MAX, reasonProblem } from './editing';

export const REACTIVATE_DIALOG_ID = 'spec-reactivate-dialog';
export const REACTIVATE_SPEC = 'Reactivate spec';
export const CONFIRM_REACTIVATE = 'Reactivate the spec';
export const KEEP_ABANDONED = 'Keep it abandoned';
export const REACTIVATE_NOTE =
  'The spec becomes active again with every version it holds. Builder records your reason with the change.';
const REACTIVATE_HINT_ID = 'spec-reactivate-hint';
const REACTIVATE_BLOCKER_ID = 'spec-reactivate-blocker';

/**
 * Reactivate an abandoned spec: a task editor gives a reason of 5 to 1000 characters and the
 * panel sends PATCH /specs/{id} with `status: "active"` and the spec's expected_revision. The
 * server decides (an archived task is 409 task_archived; a spec that moved on is 409
 * revision_conflict). `onConfirm` resolves when done (the panel then closes the dialog) and throws
 * on failure, which is shown here while the dialog stays open with the reason.
 */
export function ReactivateDialog({
  onConfirm,
  onClose,
  returnFocusId,
}: {
  onConfirm: (reason: string) => Promise<void>;
  onClose: () => void;
  /** Where focus goes when the dialog closes and its opener is gone (the Spec heading). */
  returnFocusId?: string;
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
  const blocker = reasonProblem(reason);
  async function confirm() {
    if (blocker || busy) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm(reason.trim());
    } catch (failure) {
      if (live.current) setError(failure instanceof Error ? failure.message : 'The spec was not reactivated.');
    } finally {
      if (live.current) setBusy(false);
    }
  }
  return (
    <Modal
      id={REACTIVATE_DIALOG_ID}
      title={CONFIRM_REACTIVATE}
      description={REACTIVATE_NOTE}
      busy={busy}
      onClose={onClose}
      returnFocus={() => (returnFocusId ? [document.getElementById(returnFocusId)] : [])}
    >
      <div>
        <label className={FIELD_LABEL_CLASS}>
          Reason (required)
          <textarea
            rows={3}
            maxLength={REASON_MAX}
            className={`mt-1.5 ${FIELD_CLASS} py-2`}
            value={reason}
            disabled={busy}
            aria-describedby={REACTIVATE_HINT_ID}
            onChange={(event) => {
              setReason(event.target.value);
              setError('');
            }}
          />
        </label>
        <p id={REACTIVATE_HINT_ID} className={`mt-1 ${FIELD_HINT_CLASS}`}>
          5 to 1000 characters. Builder keeps it with the change.
        </p>
      </div>
      {error && (
        <p role="alert" className="break-words text-sm text-rose-300">
          {error}
        </p>
      )}
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            loading={busy}
            disabled={!!blocker}
            aria-describedby={blocker ? REACTIVATE_BLOCKER_ID : undefined}
            onKeyDown={preventRepeatedEnter}
            onClick={() => void confirm()}
          >
            {CONFIRM_REACTIVATE}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            {KEEP_ABANDONED}
          </Button>
        </div>
        {blocker && (
          <p id={REACTIVATE_BLOCKER_ID} className={FIELD_HINT_CLASS}>
            {blocker}
          </p>
        )}
      </div>
    </Modal>
  );
}
