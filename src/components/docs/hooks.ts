import { useCallback, useEffect, useRef, useState } from 'react';
import { isFinalJob, runtimeStatus } from '../../services/documents';
import { followJob, IDLE_WATCH, type JobWatchState, type WatchEvent } from './jobControl';
import { runtimeFailure, runtimeRecheckDue, watchJob, type RuntimeState } from './jobs';
import type { DocumentJobView, DocumentRuntime } from '../../types/documents';

export type { JobWatchState };

/**
 * One document job, polled every 1.5 s while it is queued or running (watchJob). Polling stops on
 * a final status and on unmount, and a transient poll error is reported without ending the job.
 * `watch` starts on a new job (stopping any earlier one); `onFinal` runs once, with the final view.
 * The state follows the pure rules of jobControl.followJob.
 */
export function useDocumentJob() {
  const [state, setState] = useState<JobWatchState>(IDLE_WATCH);
  const stop = useRef<(() => void) | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      stop.current?.();
      stop.current = null;
    };
  }, []);
  const apply = useCallback((event: WatchEvent) => setState((current) => followJob(current, event)), []);

  const watch = useCallback(
    (jobId: string, onFinal?: (job: DocumentJobView) => void) => {
      stop.current?.();
      apply({ type: 'watch', jobId });
      stop.current = watchJob(jobId, {
        onJob: (job) => {
          if (!live.current) return;
          apply({ type: 'view', jobId, job });
          if (isFinalJob(job.status)) onFinal?.(job);
        },
        onError: (error, final) => {
          if (live.current) apply({ type: 'poll_error', jobId, error, final });
        },
      });
    },
    [apply],
  );

  /** Shows a view the server answered directly (a cancel) and stops polling. */
  const show = useCallback(
    (job: DocumentJobView) => {
      stop.current?.();
      stop.current = null;
      apply({ type: 'show', job });
    },
    [apply],
  );

  const reset = useCallback(() => {
    stop.current?.();
    stop.current = null;
    apply({ type: 'reset' });
  }, [apply]);

  return { ...state, watch, show, reset };
}

/**
 * GET /documents/runtime for the controls that start document jobs. `enabled` false asks nothing
 * (a candidate account). `initial` renders without a server (static tests). `recheck` reads it
 * again at once ("Check again"); the window regaining focus or becoming visible reads it again at
 * most once per 30 s (review fix G30; the server caches its answer for 30 s). `checking` is true
 * while a read is in flight.
 */
export function useDocumentRuntime(enabled = true, initial?: DocumentRuntime): [RuntimeState, () => void, boolean] {
  const [state, setState] = useState<RuntimeState>(initial ? { status: 'ready', runtime: initial } : { status: 'loading' });
  const [round, setRound] = useState(0);
  const [checking, setChecking] = useState(false);
  const lastCheck = useRef<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const controller = new AbortController();
    lastCheck.current = Date.now();
    setChecking(true);
    if (round > 0) setState((current) => (current.status === 'ready' ? current : { status: 'loading' }));
    runtimeStatus(controller.signal).then(
      (runtime) => {
        if (!live) return;
        setState({ status: 'ready', runtime });
        setChecking(false);
      },
      (error: unknown) => {
        if (!live) return;
        setState(runtimeFailure(error));
        setChecking(false);
      },
    );
    return () => {
      live = false;
      controller.abort();
    };
  }, [enabled, round]);
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof document === 'undefined') return;
    const recheck = () => {
      if (document.visibilityState === 'hidden') return;
      if (runtimeRecheckDue(lastCheck.current, Date.now())) setRound((value) => value + 1);
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [enabled]);
  return [state, useCallback(() => setRound((value) => value + 1), []), checking];
}
