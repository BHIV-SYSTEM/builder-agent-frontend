import { Button } from '../common/Button';
import { toneBox } from '../coding/ui';
import type { TaskFocus, TaskFocusDirect } from '../../types/specs';
import { ABANDONED_FOCUS_TEXT, FOCUS_NOTE, REVIEW_RECOMMENDATION, focusDecisionText } from './stepB';

/**
 * The focus monitor's notice for a Direct task (A-19, P9 Amendment B-7), beside the Track card: the
 * server's recommendation for the task's newest Direct run (GET /specs/focus: counts only, no path),
 * the signals that fired and the note that it is a recommendation only. A task editor opens the
 * switch dialog from it; nothing changes until a person decides (INV-5).
 *
 * - Nothing without a recommendation and without a decision (the server sends the newest Direct
 *   run either way), and nothing while the task's spec is active (the server sends no `direct`).
 * - With a recorded decision: only that decision (the person's reason is part of the line, as
 *   text), in the neutral tone, since nothing is left to decide (D-B95 N-6).
 * - With an abandoned spec (A-26 D-B45): the note points to the panel's own Reactivate button; it
 *   offers no button of its own, and it stays while the spec is abandoned.
 *
 * It never imports the panel; the panel passes `actorName` and `onReview`.
 */
export function FocusNotice({
  focus,
  canEdit,
  archived,
  busy,
  actorName,
  onReview,
}: {
  focus: TaskFocus | null;
  canEdit: boolean;
  archived: boolean;
  busy: boolean;
  /** A person's name for an account id ("you", the task people's names, else the short id). */
  actorName: (accountId: string) => string;
  /** Opens the switch dialog for this run's recommendation. */
  onReview: (direct: TaskFocusDirect) => void;
}) {
  const direct = focus?.direct ?? null;
  if (!direct) return null;
  const abandoned = direct.spec_status === 'abandoned';
  if (direct.decision) {
    return (
      <div role="status" className={`rounded-md border p-3 text-sm ${toneBox.neutral}`}>
        <p className="whitespace-pre-wrap break-words">
          {focusDecisionText(direct.run_id, direct.decision, actorName(direct.decision.created_by))}
        </p>
        {abandoned && <p className="mt-2">{ABANDONED_FOCUS_TEXT}</p>}
      </div>
    );
  }
  const recommendation = direct.recommendation;
  if (!recommendation) return null;
  return (
    <div role="status" className={`rounded-md border p-3 text-sm ${toneBox.warning}`}>
      <p>{recommendation.text}</p>
      {direct.signals.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {direct.signals.map((signal, index) => (
            <li key={`${signal.code}-${index}`}>{signal.text}</li>
          ))}
        </ul>
      )}
      <p className="mt-2">{FOCUS_NOTE}</p>
      {abandoned ? (
        <p className="mt-2">{ABANDONED_FOCUS_TEXT}</p>
      ) : canEdit && !archived ? (
        <div className="mt-3">
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => onReview(direct)}>
            {REVIEW_RECOMMENDATION}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
