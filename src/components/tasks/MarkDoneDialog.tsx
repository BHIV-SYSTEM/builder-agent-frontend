import { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Button } from '../common/Button';
import { FIELD_CLASS, FIELD_HINT_CLASS, FIELD_LABEL_CLASS } from '../common/fieldStyles';
import { Modal, preventRepeatedEnter } from '../common/Modal';
import { ApiError } from '../../services/api';
import { errorText } from '../../services/coding';
import { tasksApi } from '../../services/tasks';
import type { BuilderTask, DoneGround, DoneOptions, TaskDoneRequest } from '../../types/tasks';
import {
  cannotMarkDoneText,
  DONE_GROUND_LABELS,
  DONE_REASON_MAX,
  markDoneBlocker,
  offeredGrounds,
  soleGround,
  storiesText,
  verifiedRunText,
  withheldGrounds,
} from './doneGround';

export const MARK_DONE_DIALOG_ID = 'mark-done-dialog';

type OptionsState =
  | { status: 'loading' }
  | { status: 'ready'; options: DoneOptions }
  | { status: 'error'; message: string };

/** The failure of GET /done-options in words: a 404 can mean an older server or a task no longer visible. */
function loadFailureText(error: unknown): string {
  if (error instanceof ApiError && error.status === 404)
    return 'The server did not return done options for this task (404). This server version may not have the done rule yet, or the task is no longer visible to you. Reload the task.';
  return `The grounds for marking this task done could not load: ${errorText(error)}`;
}

/** What each ground means, under its label. */
function groundNote(ground: DoneGround, options: DoneOptions): string {
  if (ground === 'verified_run') {
    const run = verifiedRunText(options.accepted_verified_run) ?? 'An accepted coding run of the current plan, verified from runner evidence.';
    const stories = storiesText(options);
    return stories ? `${run} ${stories}` : run;
  }
  if (ground === 'done_without_coding')
    return 'For a task that needed no code change. Builder refuses it once the task has a coding run.';
  const repository = options.repository_id ? ` ${options.repository_id}` : '';
  return `No Builder container run verified this work. Allowed only while the repository${repository} is not marked verification-ready; never shown as verified.`;
}

/**
 * "Mark this task done": opened when "Done" is saved as the task status. It loads the grounds the
 * server allows (GET /tasks/{id}/done-options), offers only those, asks for a reason when the ground
 * needs one and sends the choice with the save. `onConfirm` saves and resolves on success (the page
 * then closes the dialog); it throws on failure, which is shown here while the dialog stays open.
 * The confirm button ignores a held Enter, so a key held since the form never confirms.
 */
export function MarkDoneDialog({
  task,
  onConfirm,
  onClose,
  returnFocus,
  initialOptions,
}: {
  task: Pick<BuilderTask, 'id'>;
  onConfirm: (done: TaskDoneRequest) => Promise<void>;
  onClose: () => void;
  /** Where focus goes on close when the element that opened the dialog cannot take it. */
  returnFocus?: () => (HTMLElement | null)[];
  /** Options already loaded (static rendering in tests); otherwise they are loaded on open. */
  initialOptions?: DoneOptions;
}) {
  const [state, setState] = useState<OptionsState>(initialOptions ? { status: 'ready', options: initialOptions } : { status: 'loading' });
  const [ground, setGround] = useState<DoneGround | ''>(() => soleGround(initialOptions));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const live = useRef(true);
  const loads = useRef(0);

  async function load() {
    const request = ++loads.current;
    setState({ status: 'loading' });
    try {
      const options = await tasksApi.doneOptions(task.id);
      if (!live.current || request !== loads.current) return;
      setState({ status: 'ready', options });
      setGround((current) => (current && offeredGrounds(options).some((item) => item.ground === current) ? current : soleGround(options)));
    } catch (failure) {
      if (live.current && request === loads.current) setState({ status: 'error', message: loadFailureText(failure) });
    }
  }

  useEffect(() => {
    live.current = true;
    if (!initialOptions) void load();
    return () => {
      live.current = false;
      loads.current += 1;
    };
  }, [task.id]);

  const options = state.status === 'ready' ? state.options : null;
  const offered = offeredGrounds(options);
  const withheld = withheldGrounds(options);
  const chosen = offered.find((item) => item.ground === ground) ?? null;
  const blocker = state.status === 'loading' ? 'The grounds the server allows are loading.'
    : state.status === 'error' ? 'The grounds the server allows could not load (see above).'
    : markDoneBlocker(options, ground, reason);

  async function confirm() {
    if (blocker || busy || !chosen) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm({ ground: chosen.ground, reason: reason.trim() || null });
    } catch (failure) {
      if (live.current) setError(`The task was not marked done: ${errorText(failure)}`);
    } finally {
      if (live.current) setBusy(false);
    }
  }

  return (
    <Modal
      id={MARK_DONE_DIALOG_ID}
      title="Mark this task done"
      description="Choose why this task is done. Builder records the ground with the task's history. It does not close Niyantran or SETU work."
      busy={busy}
      onClose={onClose}
      returnFocus={returnFocus}
    >
      {state.status === 'loading' && <p role="status" className="text-sm text-surface-300">Loading the grounds the server allows…</p>}
      {state.status === 'error' && (
        <div role="alert" className="space-y-2 rounded-lg border border-rose-800 bg-rose-950/30 p-3 text-sm text-rose-200">
          <p className="break-words">{state.message}</p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      )}
      {options && !options.can_mark_done && (
        <div role="note" className="space-y-1 rounded-lg border border-amber-700 bg-amber-950/30 p-3 text-sm text-amber-200">
          <p className="font-medium">This task cannot be marked done now.</p>
          <ul className="list-disc space-y-0.5 pl-5">
            {(options.cannot_mark_done_reasons.length ? options.cannot_mark_done_reasons : ['not_allowed']).map((item) => (
              <li key={item}>{cannotMarkDoneText(item)}</li>
            ))}
          </ul>
        </div>
      )}
      {options && (
        <fieldset className="space-y-2" disabled={busy || !options.can_mark_done}>
          <legend className="mb-1 text-sm font-semibold text-white">Why is this task done?</legend>
          {offered.map((item) => (
            <label key={item.ground} className="flex cursor-pointer items-start gap-3 rounded-md border border-surface-700 px-3 py-2 text-sm">
              <input
                type="radio"
                name="done-ground"
                value={item.ground}
                checked={ground === item.ground}
                onChange={() => {
                  setGround(item.ground);
                  setError('');
                }}
                aria-describedby={`done-ground-${item.ground}-note`}
                className="mt-0.5 h-4 w-4 shrink-0 accent-brand-600"
              />
              <span className="min-w-0">
                <span className="font-medium text-white">{DONE_GROUND_LABELS[item.ground]}</span>
                <span id={`done-ground-${item.ground}-note`} className="block break-words text-surface-300">
                  {groundNote(item.ground, options)}
                </span>
              </span>
            </label>
          ))}
          {!offered.length && <p className="text-sm text-surface-300">No ground is available for this task now.</p>}
        </fieldset>
      )}
      {withheld.length > 0 && (
        <details className="text-sm text-surface-300">
          <summary className="cursor-pointer font-medium text-brand-300">Why other grounds are not offered ({withheld.length})</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {withheld.map((item) => (
              <li key={item.ground} className="break-words">
                {DONE_GROUND_LABELS[item.ground]}: {item.unavailable_reason || 'not available for this task now.'}
              </li>
            ))}
          </ul>
        </details>
      )}
      {chosen && (
        <label className={FIELD_LABEL_CLASS}>
          {chosen.reason_required ? 'Reason (required)' : 'Reason (optional)'}
          <textarea
            rows={3}
            maxLength={DONE_REASON_MAX}
            className={`mt-1.5 ${FIELD_CLASS} py-2`}
            value={reason}
            disabled={busy}
            aria-describedby="mark-done-reason-hint"
            onChange={(event) => {
              setReason(event.target.value);
              setError('');
            }}
          />
          <span id="mark-done-reason-hint" className={`mt-1 block ${FIELD_HINT_CLASS}`}>
            {chosen.reason_required ? 'Say why, in 5 to 1000 characters. It is kept with the task history.' : 'Optional; kept with the task history.'}
          </span>
        </label>
      )}
      {error && (
        <p role="alert" className="break-words text-sm text-rose-300">
          {error}
        </p>
      )}
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button
            loading={busy}
            disabled={!!blocker}
            aria-describedby={blocker ? 'mark-done-blocker' : undefined}
            onClick={() => void confirm()}
            onKeyDown={preventRepeatedEnter}
            icon={<CheckCircle2 className="h-4 w-4" />}
          >
            Mark done
          </Button>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
        </div>
        {blocker && (
          <p id="mark-done-blocker" className={FIELD_HINT_CLASS}>
            {blocker}
          </p>
        )}
      </div>
    </Modal>
  );
}
