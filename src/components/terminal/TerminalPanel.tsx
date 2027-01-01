import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '../common/Button';
import { codeClass, factLabelClass, fieldClass, hintClass, labelClass, toneBox, toneText } from '../coding/ui';
import { answerDefinite } from '../../services/artifacts';
import { closeSession, getSession, listForRun, runCommand, startSession } from '../../services/terminal';
import {
  CHECK_AGAIN_LABEL,
  CLEANUP_PENDING_TEXT,
  CLOSE_LABEL,
  CLOSING_TEXT,
  DIGEST_LABELS,
  EXIT_BADGE_CLASS,
  FACT_LABELS,
  FIXED_LABEL,
  HEADING,
  INPUT_LABEL,
  LOADING_TEXT,
  NOT_REPORTED,
  POLICY_HEADING,
  POLICY_NOTE,
  READ_ONLY_TEXT,
  RUN_LABEL,
  SESSION_FOLLOW_UP_READS,
  SOURCE_LEGEND,
  SOURCES,
  START_LABEL,
  STARTING_TEXT,
  TOOLCHAIN_LABEL,
  chosenLanguage,
  commandHistory,
  commandRetryText,
  commandStopText,
  commandTone,
  endReasonText,
  errorMessage,
  exitBadgeText,
  filesText,
  focusAfterClose,
  focusAfterStart,
  focusOnRender,
  highestKnownSeq,
  initialSource,
  inputAfterRun,
  isOpenSession,
  isWorking,
  limitsText,
  mayEndSession,
  mergeChunks,
  mergeCommands,
  newestKnownSessionId,
  originText,
  outputCaption,
  policyRows,
  recall,
  recheckDelayMs,
  secondsText,
  sessionOverdue,
  sessionStatusText,
  settleDelayMs,
  sourceLabel,
  sourceNote,
  statusWord,
  terminalOff,
  truncationText,
  validateCommand,
  watchCommand,
  type FocusTarget,
} from './terminal';
import type { CodingRun } from '../../types/coding';
import type { TerminalChunk, TerminalCommandView, TerminalRunView, TerminalSessionView, TerminalSource } from '../../types/terminal';

/**
 * How one session read ended: applied ('read'), a lost answer or a 5xx that is not final ('lost'),
 * a definite refusal ('refused'), or superseded by a newer read or the unmount ('stale').
 */
type ReadOutcome = 'read' | 'lost' | 'refused' | 'stale';

/*
 * The Coding page's Terminal tab (WS14 terminal v1; architecture A-13, A-17; packet P3 Amendment B).
 * One sandbox session per run owner, in the server's network-off container: start it, run
 * commands, read their output and close it. Output is inert text inside <pre>, never HTML; the
 * fixed label shows once in every state; exit badges stay neutral. The server decides everything
 * (access, sources, limits, statuses); this panel only shows its answers.
 */

type Busy = 'start' | 'close' | 'run';
type Alert = { text: string; from: 'action' | 'poll' };

/** The first state, for static renders (effects do not run there). The browser never passes one. */
export interface TerminalSeed {
  loading?: boolean;
  off?: string | null;
  view?: TerminalRunView | null;
  session?: TerminalSessionView | null;
  chunks?: Record<string, TerminalChunk[]>;
  error?: string | null;
  /** A request in flight (a start, a close or a command). */
  busy?: Busy | null;
  /** The server refused the last start (REQ-32): Start stays disabled until Check again. */
  refused?: boolean;
}

const HEADING_ID = 'terminal-heading';
const HINT_ID = 'terminal-command-hint';
const ALERT_ID = 'terminal-alert';
const START_ID = 'terminal-start';
const CHECK_AGAIN_ID = 'terminal-check-again';
// Terminal chrome is always dark, like .ide-terminal and the Tests tab (CodingEvidence.tsx).
const BAR_CLASS =
  'flex min-w-0 cursor-pointer list-none flex-wrap items-center justify-between gap-2 bg-[#1E2328] px-3 py-1.5 font-mono text-[13px] text-[#C1C8CF] [&::-webkit-details-marker]:hidden';
const OUTPUT_CLASS = 'ide-terminal max-h-80 overflow-auto rounded-none border-0';
const BOX_CLASS = 'max-w-prose rounded-lg border px-3 py-2';

/**
 * The server's current decision switches and limits with their setting names (A-17, REQ-38): always
 * the run view's policy and limits (D-T36), never an ended session's older record. Closed by default.
 */
function PolicyDisclosure({ view }: { view: TerminalRunView }) {
  return <details className="group rounded-lg border border-surface-700 px-3 py-2">
    <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-white [&::-webkit-details-marker]:hidden">
      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-surface-400 transition-transform group-open:rotate-90" />{POLICY_HEADING}
    </summary>
    <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {policyRows(view.policy, view.limits).map((row) => <Fragment key={row.term}>
        <dt className={factLabelClass}>{row.term}</dt>
        <dd className="min-w-0 break-words text-surface-100">{row.value}</dd>
      </Fragment>)}
    </dl>
    <p className={`mt-2 ${hintClass}`}>{POLICY_NOTE}</p>
  </details>;
}

function Facts({ session, readOnly, run }: { session: TerminalSessionView; readOnly: boolean; run: CodingRun }) {
  const limits = limitsText(session.limits);
  const ended = session.status === 'ended' || session.status === 'cleanup_pending';
  return <div className="space-y-2">
    <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
      <dt className={factLabelClass}>{FACT_LABELS.source}</dt>
      <dd className="min-w-0 text-surface-100">{session.source ? sourceLabel(session.source, run) : NOT_REPORTED}</dd>
      <dt className={factLabelClass}>{FACT_LABELS.image}</dt>
      <dd className={`${codeClass} min-w-0 break-all text-surface-100`}>{session.image_ref ?? NOT_REPORTED}</dd>
      <dt className={factLabelClass}>{FACT_LABELS.files}</dt>
      <dd className={`${codeClass} min-w-0 break-all text-surface-100`}>{filesText(session)}</dd>
    </dl>
    <p className="text-surface-200">{originText(session)}</p>
    <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
      <dt className={factLabelClass}>{FACT_LABELS.status}</dt>
      <dd className="min-w-0 text-surface-100">{statusWord(session.status)}</dd>
      {limits && <>
        <dt className={factLabelClass}>{FACT_LABELS.limits}</dt>
        <dd className="min-w-0 break-words text-surface-100">{limits}</dd>
      </>}
    </dl>
    {ended && <p className="break-words text-surface-100">{endReasonText(session, readOnly)}</p>}
    {ended && typeof session.failure?.text === 'string' && <p className="break-words text-surface-200">{session.failure.text}</p>}
    {session.status === 'cleanup_pending' && <p className={`${BOX_CLASS} ${toneBox.warning}`}>{CLEANUP_PENDING_TEXT}</p>}
  </div>;
}

function CommandItem({ command, newest, chunks, session, onOpen }: {
  command: TerminalCommandView;
  newest: boolean;
  chunks: TerminalChunk[];
  session: TerminalSessionView;
  onOpen: (command: TerminalCommandView) => void;
}) {
  const number = command.seq ?? 0;
  return <li>
    <details open={newest} onToggle={(event) => { if (event.currentTarget.open) onOpen(command); }} className="overflow-hidden rounded-lg border border-[#2B3138]">
      <summary className={BAR_CLASS}>
        <span className="min-w-0 break-all">$ {command.command ?? ''}</span>
        <span className="flex shrink-0 items-center gap-2">
          <span className={EXIT_BADGE_CLASS}>{exitBadgeText(command)}</span>
          {command.duration_ms !== null && <span className="tabular-nums">{secondsText(command.duration_ms)} s</span>}
        </span>
      </summary>
      {/* A <pre> is a generic element, which ARIA does not let carry a name: the figure is named by its visually hidden caption (FE-T7, D-T58). */}
      <figure>
        <figcaption className="sr-only">{outputCaption(number)}</figcaption>
        <pre className={OUTPUT_CLASS}>
          {chunks.map((chunk) => <span key={chunk.seq} className={chunk.stream === 'stdout' ? undefined : 'text-[#C1C8CF]'}>{chunk.text}</span>)}
        </pre>
      </figure>
      {(command.excerpt_truncated || command.stdout_sha256 || command.stderr_sha256) && <div className="space-y-1 border-t border-[#2B3138] px-3 py-2 text-surface-300">
        {command.excerpt_truncated && <p className="break-words">{truncationText(session.limits)}</p>}
        <dl className="grid gap-x-3 gap-y-0.5 sm:grid-cols-[auto_minmax(0,1fr)]">
          {command.stdout_sha256 && <>
            <dt className={factLabelClass}>{DIGEST_LABELS.stdout}</dt>
            <dd className={`${codeClass} min-w-0 break-all`}>{command.stdout_sha256}</dd>
          </>}
          {command.stderr_sha256 && <>
            <dt className={factLabelClass}>{DIGEST_LABELS.stderr}</dt>
            <dd className={`${codeClass} min-w-0 break-all`}>{command.stderr_sha256}</dd>
          </>}
        </dl>
      </div>}
    </details>
  </li>;
}

export function TerminalPanel({ run, seed }: { run: CodingRun; seed?: TerminalSeed }) {
  const [loading, setLoading] = useState(seed ? !!seed.loading : true);
  const [off, setOff] = useState<string | null>(seed?.off ?? null);
  const [view, setView] = useState<TerminalRunView | null>(seed?.view ?? null);
  const [session, setSession] = useState<TerminalSessionView | null>(seed?.session ?? null);
  const [chunks, setChunks] = useState<Record<string, TerminalChunk[]>>(seed?.chunks ?? {});
  const [alert, setAlert] = useState<Alert | null>(seed?.error ? { text: seed.error, from: 'action' } : null);
  const [busy, setBusy] = useState<Busy | null>(seed?.busy ?? null);
  // A definite refusal of the last start (REQ-32, D-T38): Start stays disabled until Check again
  // has read the server's view again.
  const [refused, setRefused] = useState(!!seed?.refused);
  const [checking, setChecking] = useState(false);
  // The person's choices; the shown values fall back to the server's first option (derived below).
  const [source, setSource] = useState<TerminalSource | null>(null);
  const [language, setLanguage] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [cursor, setCursor] = useState<number | null>(null);
  // Bumped when a command that may have ended its session completes: restarts the re-read chain
  // with its quick reads (FE-T1, D-T52).
  const [followSerial, setFollowSerial] = useState(0);

  const seeded = useRef(!!seed);
  const live = useRef(true);
  const reloads = useRef(0);
  // Session reads in flight (reloadSession), so the re-read chain never starts a second one.
  const reading = useRef(0);
  // The quick reads left after a command that may have ended its session, and for which session.
  const followUp = useRef<{ sessionId: string | null; left: number }>({ sessionId: null, left: 0 });
  const watches = useRef(new Map<string, () => void>());
  const complete = useRef(new Set<string>());
  const chunksRef = useRef(chunks);
  chunksRef.current = chunks;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const commandFormRef = useRef<HTMLFormElement>(null);
  const focusNext = useRef<FocusTarget | null>(null);
  const focusInForm = useRef(false);
  const wasActive = useRef(false);

  const commands = session?.commands ?? [];
  const newest = commands.length ? commands[commands.length - 1] : null;
  // Controls only for the owner: the run view's viewer and, once a session is shown, its viewer too (B-4).
  const canUse = !!view && view.viewer.can_use && (!session || session.viewer.can_use);
  const readOnly = !canUse;
  // The run's reviewer reads the owner's terminal while TERMINAL_REVIEWER_CAN_READ is on (A-17).
  const reviewerView = !!view && !canUse && (view.viewer.role === 'reviewer' || session?.viewer.role === 'reviewer');
  const sessionOpen = !!session && isOpenSession(session.status);
  const active = !!session && session.status === 'active';
  const working = commands.some((item) => isWorking(item.status));
  const selected = source && view?.eligibility[source].available ? source : initialSource(view?.eligibility);
  const languages = view?.languages ?? [];
  const shownLanguage = chosenLanguage(languages, language);
  const inputProblem = validateCommand(input);
  const canStart = !!view && canUse && !sessionOpen && !busy && !refused && !checking && !!selected;
  const canRun = active && canUse && !busy && !working && !inputProblem;

  const reloadSession = async (sessionId: string): Promise<ReadOutcome> => {
    const ticket = ++reloads.current;
    reading.current += 1;
    try {
      const next = await getSession(sessionId);
      if (!live.current || ticket !== reloads.current) return 'stale';
      setSession((previous) =>
        previous && previous.id === sessionId ? { ...next, commands: mergeCommands(previous.commands ?? [], next.commands ?? []) } : previous,
      );
      setAlert((previous) => (previous?.from === 'poll' ? null : previous));
      return 'read';
    } catch (error) {
      if (!live.current || ticket !== reloads.current) return 'stale';
      setAlert({ text: errorMessage(error), from: 'poll' });
      return answerDefinite(error) ? 'refused' : 'lost';
    } finally {
      reading.current -= 1;
    }
  };

  /** Reads one command's output until it is complete; one watch per command at a time (B-5). */
  const watch = (sessionId: string, command: TerminalCommandView) => {
    const id = command.id;
    if (!id || watches.current.has(id) || complete.current.has(id)) return;
    const wasWorking = isWorking(command.status);
    const have = chunksRef.current[id] ?? [];
    const stop = watchCommand(
      sessionId,
      id,
      {
        onPoll: (page) => {
          if (!live.current) return;
          setChunks((previous) => ({ ...previous, [id]: mergeChunks(previous[id] ?? [], page.chunks) }));
          if (page.command.id === id)
            setSession((previous) =>
              previous && previous.id === sessionId ? { ...previous, commands: mergeCommands(previous.commands ?? [], [page.command]) } : previous,
            );
          setAlert((previous) => (previous?.from === 'poll' ? null : previous));
          if (page.complete) {
            watches.current.delete(id);
            complete.current.add(id);
            // The command's end may have ended the session (a timeout, the output limit): read it
            // now and, because the server ends the session in a later transaction than the
            // command's settle, on a quick chain until it leaves active (FE-T1, D-T52).
            if (wasWorking) {
              void reloadSession(sessionId);
              if (mayEndSession(page.command)) {
                followUp.current = { sessionId, left: SESSION_FOLLOW_UP_READS };
                setFollowSerial((serial) => serial + 1);
              }
            }
          }
        },
        onError: (error, final) => {
          if (!live.current) return;
          setAlert({ text: final ? commandStopText(error) : commandRetryText(error), from: 'poll' });
          if (final) watches.current.delete(id);
        },
      },
      { after: have.length ? have[have.length - 1].seq : 0 },
    );
    watches.current.set(id, stop);
  };

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  // Load the run view, then the newest session whatever its status (B-5).
  useEffect(() => {
    if (seeded.current) return;
    const controller = new AbortController();
    let current = true;
    void (async () => {
      try {
        const next = await listForRun(run.id, controller.signal);
        if (!current) return;
        setView(next);
        setLoading(false);
        const newestSession = next.sessions[0];
        if (newestSession) {
          setSession(newestSession);
          await reloadSession(newestSession.id);
        }
      } catch (error) {
        if (!current) return;
        setLoading(false);
        if (terminalOff(error)) setOff(errorMessage(error));
        else setAlert({ text: errorMessage(error), from: 'action' });
      }
    })();
    return () => {
      current = false;
      controller.abort();
    };
  }, [run.id]);

  // Every watch stops when the shown session changes and on unmount.
  useEffect(() => {
    const running = watches.current;
    return () => {
      running.forEach((stop) => stop());
      running.clear();
    };
  }, [session?.id]);

  // The newest command's output loads when its session loads and after Run command.
  useEffect(() => {
    if (session && newest) watch(session.id, newest);
  }, [session?.id, newest?.id]);

  // A starting or closing session is read again a second after each answer: a chain, not an
  // interval, so a slow answer is never superseded by the next tick and dropped. Like the re-read
  // chain below, it backs off after lost answers (settleDelayMs: 1 s, doubling up to 15 s) and
  // stops on a definite refusal, whose alert stays (the follow-up verifier's SF-C).
  const settling = !!session && (session.status === 'starting' || session.status === 'closing');
  useEffect(() => {
    if (!session || !settling) return;
    const id = session.id;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Lost answers in a row.
    let failures = 0;
    const next = () => {
      timer = setTimeout(() => {
        timer = null;
        void reloadSession(id).then((outcome) => {
          if (stopped) return;
          if (outcome === 'refused') {
            stopped = true;
            return;
          }
          if (outcome === 'lost') failures += 1;
          else if (outcome === 'read') failures = 0;
          next();
        });
      }, settleDelayMs(failures));
    };
    next();
    return () => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
    };
  }, [session?.id, settling]);

  // FE-T1 (D-T52): an active session is read again, so an end the server made by itself (the idle
  // or session limit, the kill switch, a revoked grant or run, a command's limit) shows without an
  // action. A chain of timeouts, never an interval: after nextSessionCheckMs (the nearer deadline
  // plus a second, else 30 s), or every TERMINAL_POLL_MS for up to SESSION_FOLLOW_UP_READS reads
  // after a command that may have ended it; also once on a window focus and when the page becomes
  // visible. Every read is reloadSession's (its ticket drops an older answer), and the chain never
  // starts a read while another is in flight. It backs off (recheckDelayMs, the R2 verifier's S1):
  // after a passed deadline that the server has not acted on yet, 5 s doubling up to 30 s; after
  // lost answers, at least 1 s, doubling up to 15 s, or the regular delay when that is longer. It
  // stops on a definite refusal (the terminal switched off, access removed; its alert stays), on a
  // start or close request, when the session leaves active or changes, and on unmount.
  const recheck = active && busy !== 'start' && busy !== 'close';
  useEffect(() => {
    if (!session || !recheck) return;
    const id = session.id;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Lost answers in a row, and reads made after the deadline passed.
    let failures = 0;
    let overdue = 0;
    const next = () => {
      const quick = followUp.current.sessionId === id && followUp.current.left > 0;
      const shown = sessionRef.current?.id === id ? sessionRef.current : session;
      const now = Date.now();
      const late = !quick && sessionOverdue(shown, now);
      if (!late) overdue = 0;
      timer = setTimeout(() => {
        timer = null;
        if (stopped) return;
        // A read in flight stands in for this one: never two at once.
        if (reading.current > 0) {
          next();
          return;
        }
        if (quick) followUp.current.left -= 1;
        if (late) overdue += 1;
        void reloadSession(id).then((outcome) => {
          if (stopped) return;
          if (outcome === 'refused') {
            stopped = true;
            return;
          }
          if (outcome === 'lost') failures += 1;
          else if (outcome === 'read') failures = 0;
          next();
        });
      }, recheckDelayMs(shown, now, { quick, failures, overdue }));
    };
    next();
    const readNow = () => {
      if (!stopped && reading.current === 0) void reloadSession(id);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') readNow();
    };
    window.addEventListener('focus', readNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      window.removeEventListener('focus', readNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [session?.id, recheck, followSerial]);

  // Focus (focusAfterStart, focusAfterClose, focusOnRender): the input after a start, else the
  // heading; Check again after a refused start; the heading after a close, and when the shown
  // session stops being active while focus was in the command form (a timeout, an end by the
  // server, a close elsewhere). After Check again: Start when it can be pressed, else the heading.
  useEffect(() => {
    const leftForm = wasActive.current && !active && focusInForm.current;
    focusNext.current = focusOnRender({ pending: focusNext.current, wasActive: wasActive.current, active, focusInForm: focusInForm.current });
    if (leftForm) focusInForm.current = false;
    wasActive.current = active;
    if (focusNext.current === 'input' && inputRef.current) {
      inputRef.current.focus();
      focusNext.current = null;
    } else if (focusNext.current === 'heading' && headingRef.current) {
      headingRef.current.focus();
      focusNext.current = null;
    } else if (focusNext.current === 'start' && !checking) {
      focusNext.current = null;
      const target = document.getElementById(START_ID);
      if (target instanceof HTMLButtonElement && !target.disabled) target.focus();
      else headingRef.current?.focus();
    } else if (focusNext.current === 'check') {
      focusNext.current = null;
      const target = document.getElementById(CHECK_AGAIN_ID);
      if (target instanceof HTMLButtonElement && !target.disabled) target.focus();
      else headingRef.current?.focus();
    }
  });

  const start = async (event: FormEvent) => {
    event.preventDefault();
    if (!view || !canStart || !selected) return;
    setBusy('start');
    setAlert(null);
    try {
      // The key belongs to this start and the newest session the panel knows for the run (FE-T2).
      const next = await startSession({ runId: run.id, source: selected, language: shownLanguage, newestSessionId: newestKnownSessionId(view, session) });
      if (!live.current) return;
      setChunks({});
      setSession({ ...next, commands: next.commands ?? [] });
      setInput('');
      setCursor(null);
      focusNext.current = focusAfterStart({ session: next });
    } catch (error) {
      if (!live.current) return;
      setAlert({ text: errorMessage(error), from: 'action' });
      // A definite refusal disables Start until Check again (REQ-32), and focus moves to Check
      // again (D-T55); a lost answer keeps Start, so a retry is the same request with the same key.
      if (answerDefinite(error)) setRefused(true);
      const target = focusAfterStart({ error });
      if (target) focusNext.current = target;
    } finally {
      if (live.current) setBusy(null);
    }
  };

  /** Reads the run view and its newest session again after a refused start (REQ-32, D-T38). */
  const checkAgain = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const next = await listForRun(run.id);
      if (!live.current) return;
      setView(next);
      setRefused(false);
      setAlert(null);
      const newestSession = next.sessions[0];
      if (newestSession) {
        if (newestSession.id !== session?.id) {
          setChunks({});
          setSession(newestSession);
        }
        void reloadSession(newestSession.id);
      }
      focusNext.current = 'start';
    } catch (error) {
      if (!live.current) return;
      if (terminalOff(error)) setOff(errorMessage(error));
      else setAlert({ text: errorMessage(error), from: 'action' });
    } finally {
      if (live.current) setChecking(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!session || !canRun) return;
    const sessionId = session.id;
    const text = input;
    setBusy('run');
    setAlert(null);
    try {
      // The key belongs to this text and the highest command seq the panel knows (FE-T2).
      const next = await runCommand(sessionId, text, highestKnownSeq(session.commands ?? []));
      if (!live.current) return;
      setSession((previous) =>
        previous && previous.id === sessionId ? { ...previous, commands: mergeCommands(previous.commands ?? [], [next]) } : previous,
      );
      // Emptied only after this 2xx: a refusal or a lost answer keeps the text, so a retry is the
      // same request with the same key.
      setInput((current) => inputAfterRun(current, text, true));
      setCursor(null);
      focusNext.current = 'input';
    } catch (error) {
      if (!live.current) return;
      setAlert({ text: errorMessage(error), from: 'action' });
      // A refusal may mean the session is no longer open (idle limit, closed elsewhere): read it again.
      if (answerDefinite(error)) void reloadSession(sessionId);
    } finally {
      if (live.current) setBusy(null);
    }
  };

  const close = async () => {
    if (!session || !active || !canUse || busy) return;
    const sessionId = session.id;
    setBusy('close');
    setAlert(null);
    try {
      const next = await closeSession(sessionId);
      if (!live.current) return;
      // The close answer has no commands: the history stays on screen, then the session is read again.
      setSession((previous) => (previous && previous.id === sessionId ? { ...next, commands: previous.commands ?? [] } : previous));
      focusNext.current = focusAfterClose({ session: next });
      void reloadSession(sessionId);
    } catch (error) {
      if (!live.current) return;
      setAlert({ text: errorMessage(error), from: 'action' });
      const target = focusAfterClose({ error });
      if (target) focusNext.current = target;
    } finally {
      if (live.current) setBusy(null);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    const history = commandHistory(commands);
    if (!history.length || (event.key === 'ArrowDown' && cursor === null)) return;
    event.preventDefault();
    const next = recall(history, cursor, event.key);
    setCursor(next.cursor);
    setInput(next.value);
  };

  const status = loading
    ? LOADING_TEXT
    : off
      ? off
      : busy === 'start'
        ? STARTING_TEXT
        : busy === 'close'
          ? CLOSING_TEXT
          : session
            ? sessionStatusText(session, readOnly)
            : '';
  const stoppedTone = !loading && !off && busy !== 'start' && busy !== 'close' && !!newest && commandTone(newest) === 'error';

  return <section data-testid="terminal-panel" aria-labelledby={HEADING_ID} className="min-w-0 space-y-4 text-sm">
    <h3 ref={headingRef} id={HEADING_ID} tabIndex={-1}
      className="text-base font-semibold text-white decoration-brand-400 decoration-2 underline-offset-4 focus:outline-none focus-visible:underline">{HEADING}</h3>
    <p className={`${BOX_CLASS} ${toneBox.neutral}`}>{FIXED_LABEL}</p>
    {!loading && !off && view && <PolicyDisclosure view={view} />}
    <p role="status" className={`break-words ${stoppedTone ? toneText.error : 'text-surface-200'}`}>{status}</p>
    {!off && alert && <p id={ALERT_ID} role="alert" className={`${BOX_CLASS} break-words ${toneBox.error}`}>{alert.text}</p>}
    {!off && reviewerView && <p className={`${BOX_CLASS} ${toneBox.neutral}`}>{READ_ONLY_TEXT}</p>}
    {!off && view && <div className="space-y-4">
      {session && <div className="space-y-3">
        <Facts session={session} readOnly={readOnly} run={run} />
        {active && canUse && <Button variant="outline" disabled={!!busy} onClick={() => void close()}>{CLOSE_LABEL}</Button>}
        {commands.length > 0 && <ol aria-label="Commands" className="space-y-2">
          {commands.map((item) => <CommandItem key={item.id} command={item} newest={item.id === newest?.id} chunks={chunks[item.id] ?? []} session={session}
            onOpen={(opened) => watch(session.id, opened)} />)}
        </ol>}
        {active && canUse && <form ref={commandFormRef} aria-label="Run a command" onSubmit={(event) => void submit(event)} className="space-y-2"
          onFocus={() => { focusInForm.current = true; }}
          onBlur={() => {
            // Where focus went is known once it has moved; a form that is gone (the session left
            // active) keeps the last answer, so focus then moves to the heading.
            setTimeout(() => {
              if (commandFormRef.current) focusInForm.current = commandFormRef.current.contains(document.activeElement);
            }, 0);
          }}>
          <label className={labelClass}>{INPUT_LABEL}
            <input ref={inputRef} type="text" autoComplete="off" spellCheck={false} value={input}
              aria-describedby={inputProblem ? HINT_ID : undefined}
              onChange={(event) => { setInput(event.target.value); setCursor(null); }}
              onKeyDown={onKeyDown}
              className={`${fieldClass} font-mono`} />
          </label>
          {inputProblem && <p id={HINT_ID} className={hintClass}>{inputProblem}</p>}
          <Button type="submit" disabled={!canRun}>{RUN_LABEL}</Button>
        </form>}
      </div>}
      {canUse && !sessionOpen && <form onSubmit={(event) => void start(event)} className="space-y-3">
        <fieldset className="space-y-2">
          <legend className={labelClass}>{SOURCE_LEGEND}</legend>
          {SOURCES.map((item) => {
            const available = view.eligibility[item].available;
            return <label key={item} className="flex items-start gap-2">
              <input type="radio" name="terminal-source" value={item} checked={selected === item} disabled={!available || !!busy}
                onChange={() => setSource(item)} className="mt-1 shrink-0" />
              <span className="min-w-0">
                <span className="block font-medium text-white">{sourceLabel(item, run)}</span>
                <span className={`block break-words ${hintClass}`}>{sourceNote(view.eligibility, item, run)}</span>
              </span>
            </label>;
          })}
        </fieldset>
        {languages.length > 1 && <label className={labelClass}>{TOOLCHAIN_LABEL}
          <select value={shownLanguage ?? ''} disabled={!!busy} onChange={(event) => setLanguage(event.target.value)} className={fieldClass}>
            {languages.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>}
        <div className="flex flex-wrap items-center gap-2">
          <Button id={START_ID} type="submit" disabled={!canStart}>{START_LABEL}</Button>
          {refused && <Button id={CHECK_AGAIN_ID} type="button" variant="outline" disabled={checking} aria-describedby={alert ? ALERT_ID : undefined}
            onClick={() => void checkAgain()}>{CHECK_AGAIN_LABEL}</Button>}
        </div>
        {limitsText(view.limits) && <p className={hintClass}>{limitsText(view.limits)}</p>}
      </form>}
    </div>}
  </section>;
}
