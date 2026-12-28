import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { codingApi } from '../../services/coding';
import type { CodingRun } from '../../types/coding';
import type { RunFocus } from '../../types/specs';
import { FOCUS_NOTE, LOWER_BOUND_NOTE, OPEN_SPEC_TAB, focusDecisionText } from '../specs/stepB';
import { toneBox } from './ui';

/** A focus read's outcome: the run view the server answered, or a failed read (D-B101). */
export type FocusReadOutcome = { ok: true; view: RunFocus } | { ok: false };

/**
 * The view to show after a focus read (D-B101). A read that answers replaces the view, also with
 * one that shows nothing. A read that fails (an older server's 404, an invalid rules file's 500, a
 * lost answer after a revision change) keeps the view already shown, so only a failed first load
 * leaves it null. A new run starts empty: the page keys the notice by the run id.
 */
export function nextFocusView(previous: RunFocus | null, outcome: FocusReadOutcome): RunFocus | null {
  return outcome.ok ? outcome.view : previous;
}

/**
 * The focus monitor's notice on the run page (WS15 step B, A-20, P10 Amendment B-9): the server's
 * recommendation for this run (GET /coding/runs/{id}/focus, read for its owner and reviewer, with
 * paths), the signals that fired and the note that it is a recommendation only (INV-5). A Direct
 * run's notice links to its task's Spec tab, where a task editor decides; a story run's Story
 * link is already in the run header.
 *
 * - Nothing (no wrapper) unless the view is enabled, applies and holds a recommendation, and
 *   nothing while the first read loads or after it failed (an older server's 404, an invalid
 *   rules file's 500, a lost answer): the notice is advisory. A later read that fails keeps the
 *   view already shown, and one that answers replaces it (D-B101, `nextFocusView`).
 * - With a recorded decision: only that decision, the person's reason inert, in the neutral tone
 *   (D-B100 N-1, as P9's FocusNotice).
 * - It reads again whenever the run's revision changes, so a recommendation that appears after
 *   planning shows without a reload. It writes nothing; nothing of it enters the run, its
 *   details, its exports or a digest (D-B27, REQ-12).
 * - `onAnswered` (D-B105) hears the run id after each read that answered (200 with any body, an
 *   off view included), which proves the server has step B; the page offers its intent-gap report
 *   only then. A failed read never calls it.
 *
 * `seed` is the first view for static renders (effects do not run there); the browser never
 * passes one. The page passes `actorName` and a `key` of the run id, so a view never shows for
 * another run.
 */
export function RunFocusNotice({ run, actorName, seed, onAnswered }: {
  run: Pick<CodingRun, 'id' | 'revision' | 'details'>;
  /** A person's name for an account id ("you", a known name, else the short id). */
  actorName: (accountId: string) => string;
  seed?: RunFocus | null;
  /** D-B105: called with the run id after a read answered (the route exists: the server has step B). */
  onAnswered?: (runId: string) => void;
}) {
  const [view, setView] = useState<RunFocus | null>(seed ?? null);
  // The newest callback, so an answer reaches it without the read running again.
  const answered = useRef(onAnswered);
  answered.current = onAnswered;
  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    codingApi.focus(run.id, controller.signal)
      .then(next => { if (current) { setView(previous => nextFocusView(previous, { ok: true, view: next })); answered.current?.(run.id); } })
      .catch(() => { if (current) setView(previous => nextFocusView(previous, { ok: false })); });
    return () => { current = false; controller.abort(); };
  }, [run.id, run.revision]);

  const recommendation = view?.enabled && view.applies ? view.recommendation : null;
  if (!view || !recommendation) return null;
  const taskId = run.details.assignment.task_id;
  if (view.decision) {
    return <div className="shrink-0 border-b border-surface-800 p-3">
      <div role="status" data-testid="run-focus-notice" className={`rounded-md border p-3 text-sm ${toneBox.neutral}`}>
        <p className="whitespace-pre-wrap break-words">{focusDecisionText(view.run_id, view.decision, actorName(view.decision.created_by))}</p>
      </div>
    </div>;
  }
  return <div className="shrink-0 border-b border-surface-800 p-3">
    <div role="status" data-testid="run-focus-notice" className={`rounded-md border p-3 text-sm ${toneBox.warning}`}>
      <p className="break-words">{recommendation.text}</p>
      {view.signals.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5">
        {view.signals.map((signal, index) => <li key={`${signal.code}-${index}`} className="break-words">{signal.text}</li>)}
      </ul>}
      <p className="mt-2">{FOCUS_NOTE}</p>
      {view.signals.some(signal => signal.code === 'context_share') && <p className="mt-2">{LOWER_BOUND_NOTE}</p>}
      {view.kind === 'direct' && taskId && <Link to={`/tasks/${encodeURIComponent(taskId)}?tab=spec`} className="mt-2 inline-block font-medium underline underline-offset-2">{OPEN_SPEC_TAB}</Link>}
    </div>
  </div>;
}
