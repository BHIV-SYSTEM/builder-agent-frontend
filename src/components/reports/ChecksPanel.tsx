import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api';
import { errorCode, errorText } from '../../services/coding';
import { reportsApi } from '../../services/reports';
import { Button } from '../common/Button';
import { CommandButton, placedCommands } from '../commands/CommandButton';
import { useCommandList, type CommandListState } from '../commands/useCommandList';
import { checkRunningLine, useCommandRunner, type RunMessage } from '../commands/useCommandRunner';
import { formatWhen } from '../coding/activity';
import { codeClass, factLabelClass, fieldClass, hintClass, labelClass, toneBox, toneText } from '../coding/ui';
import { ReportView } from './ReportView';
import {
  DOUBLE_SUFFIX,
  EMPTY_TEXT,
  FOCUS_HINT,
  FOCUS_LABEL,
  KIND_LABELS,
  OLDER_BUTTON,
  PANEL_HEADING,
  POLICY_SUMMARY,
  PREFILL_BUTTON,
  PREFILL_TOO_LONG,
} from './reportText';
import type { CodingRun } from '../../types/coding';
import type { DecisionValue, ReportList, ReportSummary, ReportView as ReportViewData, ReviewPolicy } from '../../types/reports';

/*
 * The Coding run page's Checks tab (Stage 2 part 3; ARCHITECTURE.md A-19 with A-26 CR-3 and CR-14,
 * Amendment B-4 and B-6; D-R17, D-R18, D-R39, D-R50 (c), D-R104, D-R105): the Review, Security and
 * Audit buttons of the run's command list with their reasons, an optional focus, the run's reports
 * (newest first, stale ones labelled), one report in full (ReportView) and, for the run's owner,
 * the decisions and "Use approved findings in a revision".
 *
 * - Everything shown is advisory: amber or neutral only (INV-8), the task bar's rose classes only
 *   for a command's error. Texts are reportText.ts's, the few below, or the server's; never the
 *   focus or a note (INV-9).
 * - The prefill fetches R4's text and hands `{ text, goal_text }` to the page, which fills the
 *   Revised assignment box; nothing is ever submitted here (INV-11).
 * - `seed` is the first state for static renders (effects do not run there); with a seed no effect
 *   runs (no request, no poll), but the handlers still send their requests. The page never passes one.
 */

export const NOT_VISIBLE_TEXT = 'Reports are not visible to you on this server.';
export const STILL_RUNNING_TEXT = 'Still running. Reload to check again.';
export const STALE_REPORT_LABEL = 'Stale';
export const PREFILL_UNREADABLE_TEXT = 'The server sent no revision text, so nothing was added to the box.';
/** Polling while a listed report is running or finishing: every 5 s, at most 72 times (TARGET). */
export const CHECKS_POLL_MS = 5000;
export const CHECKS_POLL_LIMIT = 72;
/** An empty policy value (D-R105). */
const EMPTY_VALUE = '(empty)';

/** The reports shown: R1's first page merged with the older pages read so far. */
export interface ChecksList {
  reports: ReportSummary[];
  nextBefore: string | null;
  /** True once an older page was read (the first page's re-reads then keep the older cursor). */
  older: boolean;
}

/** The first state, for static renders (effects do not run there). The browser never passes one. */
export interface ChecksSeed {
  off?: string | null;
  commands?: CommandListState;
  list?: ChecksList;
  view?: ReportViewData | null;
  policy?: ReviewPolicy | null;
  polls?: number;
  prefill?: 'too_long' | 'unreadable' | null;
  error?: string | null;
  message?: RunMessage | null;
  /** The focus field's text. */
  focus?: string;
  /** The person's pick in the list. */
  picked?: string | null;
  /** The decision in flight, for static renders of the one-decision rule (D-R117 FR-F2). */
  deciding?: DecisionInFlight | null;
}

/** A decision in flight: the report and the finding it is sent for. */
export interface DecisionInFlight {
  reportId: string;
  findingId: string;
}

/** What R4's answer gives the page's Revised assignment box (A-26 CR-3). */
export interface PrefillValue {
  text: string;
  goal_text: string;
}

export interface ChecksPanelProps {
  run: Pick<CodingRun, 'id'>;
  owner: boolean;
  /** The run's reviewer: no rule of its own in v1 (the server decides what a reviewer may read and run). */
  reviewer: boolean;
  /** The report a command's route opened (`report=` for this run), shown first. */
  openReportId: string | null;
  /** Fills the Revised assignment box; false when the result would not fit (it is left unchanged). */
  onPrefill: (value: PrefillValue) => boolean;
  seed?: ChecksSeed;
}

const IN_PROGRESS: readonly string[] = ['running', 'finishing'];
const inProgress = (reports: readonly Pick<ReportSummary, 'status'>[]) =>
  reports.some(report => report.status !== null && IN_PROGRESS.includes(report.status));

/** The next poll's delay: CHECKS_POLL_MS while a listed report is in progress and polls remain, else null. */
export function checksPollDelay(reports: readonly Pick<ReportSummary, 'status'>[], polls: number): number | null {
  return inProgress(reports) && polls < CHECKS_POLL_LIMIT ? CHECKS_POLL_MS : null;
}

/** True once CHECKS_POLL_LIMIT polls ran and a listed report is still in progress. */
export function checksPollGaveUp(reports: readonly Pick<ReportSummary, 'status'>[], polls: number): boolean {
  return inProgress(reports) && polls >= CHECKS_POLL_LIMIT;
}

/** The summaries that can be opened (a non-empty string id), each id once, in their order. */
const openable = (reports: readonly ReportSummary[], skip: ReadonlySet<string> = new Set()): ReportSummary[] => {
  const seen = new Set(skip);
  return reports.filter(report => {
    if (typeof report.id !== 'string' || !report.id || seen.has(report.id)) return false;
    seen.add(report.id);
    return true;
  });
};

/**
 * R1's first page read again: its reports, then every shown report it does not hold, in their
 * order. The older cursor stays once an older page was read; otherwise it is the first page's.
 */
export function withFirstPage(shown: ChecksList, first: ReportList): ChecksList {
  const fresh = openable(first.reports);
  const kept = openable(shown.reports, new Set(fresh.map(report => report.id as string)));
  return { reports: [...fresh, ...kept], nextBefore: shown.older ? shown.nextBefore : first.nextBefore, older: shown.older };
}

/** An older page appended: the shown reports, then the page's reports not already shown. */
export function withOlderPage(shown: ChecksList, page: ReportList): ChecksList {
  const kept = openable(shown.reports);
  const added = openable(page.reports, new Set(kept.map(report => report.id as string)));
  return { reports: [...kept, ...added], nextBefore: page.nextBefore, older: true };
}

/** The text that replaces the panel when R1 is refused: the server's for 503 feature_disabled, NOT_VISIBLE_TEXT for 404. */
export function panelBlock(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 503 && errorCode(error) === 'feature_disabled') return error.message;
  if (error.status === 404) return NOT_VISIBLE_TEXT;
  return null;
}

/**
 * "Use approved findings in a revision" (A-26 CR-3, B-4): one R4 read, then one `onPrefill` when it
 * gave both texts. 'filled' or 'too_long' by what `onPrefill` answered; 'unreadable' without the two
 * texts (no `onPrefill` then). An ApiError propagates.
 */
export async function requestPrefill(reportId: string, onPrefill: (value: PrefillValue) => boolean): Promise<'filled' | 'too_long' | 'unreadable'> {
  const answer = await reportsApi.revisionText(reportId);
  if (typeof answer.text !== 'string' || typeof answer.goal_text !== 'string') return 'unreadable';
  return onPrefill({ text: answer.text, goal_text: answer.goal_text }) ? 'filled' : 'too_long';
}

/**
 * Whether the owner's decisions are final on this server (D-R116 item 8, review F2-2): R5 was read and
 * its REVIEW_DECISION_CHANGES is anything but owner_may_change (an unknown value counts as final). Without
 * R5's answer it is false, so the view claims nothing. The server's 409 decision_final stays the authority.
 */
export function decisionsAreFinal(policy: Pick<ReviewPolicy, 'policy'> | null): boolean {
  return policy !== null && policy.policy.REVIEW_DECISION_CHANGES !== 'owner_may_change';
}

/**
 * The decision in flight once the decision `ended` has settled (D-R117 FR-F2, one decision at a time
 * across the panel): cleared only while it still names that decision (the same report and finding), so
 * one decision never clears another's.
 */
export function afterDecision(current: DecisionInFlight | null, ended: DecisionInFlight): DecisionInFlight | null {
  return current !== null && current.reportId === ended.reportId && current.findingId === ended.findingId ? null : current;
}

/**
 * Whether focus may be given back to a pressed button (D-R116 items 3 and 7): only while it is on the
 * page itself, where the browser puts it once the focused button is disabled, so a control the person
 * moved to meanwhile keeps it.
 */
export function focusFellToPage(doc: Pick<Document, 'activeElement' | 'body'>): boolean {
  return !doc.activeElement || doc.activeElement === doc.body;
}

/** The button of the command `name` inside `root` (D-R116 item 3), found by its data-command; null without one. */
export function commandButtonIn(root: Pick<ParentNode, 'querySelectorAll'> | null, name: string): HTMLElement | null {
  if (!root) return null;
  return Array.from(root.querySelectorAll<HTMLElement>('button[data-command]')).find(button => button.getAttribute('data-command') === name) ?? null;
}

const own = (labels: Readonly<Record<string, string>>, key: string | null | undefined): string | null =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : null;

const TITLE_ID = 'checks-panel-title';
const FOCUS_HINT_ID = 'checks-focus-hint';
const PREFILL_REASON_ID = 'checks-prefill-reason';
/** The running line under the buttons (D-R116 item 3): present and empty before a press, so its text is announced. */
const RUNNING_ID = 'checks-running';
const reasonId = (name: string) => `checks-${name}-reason`;
const EMPTY_LIST: ChecksList = { reports: [], nextBefore: null, older: false };
const BOX_CLASS = 'max-w-prose rounded-lg border px-3 py-2';
// The task bar's message classes (TaskCommandBar.tsx): rose for a command's error, neutral otherwise.
const MESSAGE_CLASSES = {
  error: 'border-rose-800 bg-rose-950/30 text-rose-200',
  notice: 'border-surface-700 bg-surface-950 text-surface-100',
} as const;

/** The server's review switches (R5), closed by default, each setting with its value. */
function PolicyDisclosure({ policy }: { policy: ReviewPolicy }) {
  const settings = Object.entries(policy.policy);
  if (!settings.length) return null;
  return <details className="group rounded-lg border border-surface-700 px-3 py-2">
    <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-white [&::-webkit-details-marker]:hidden">
      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-surface-400 transition-transform group-open:rotate-90" />{POLICY_SUMMARY}
    </summary>
    <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {settings.map(([name, value]) => <Fragment key={name}>
        <dt className={`${codeClass} break-all ${factLabelClass}`}>{name}</dt>
        <dd className="min-w-0 break-words text-surface-100">{value === '' ? EMPTY_VALUE : String(value)}</dd>
      </Fragment>)}
    </dl>
  </details>;
}

export function ChecksPanel({ run, owner, openReportId, onPrefill, seed }: ChecksPanelProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const seeded = useRef(!!seed);
  const [refresh, setRefresh] = useState(0);
  const commandList = useCommandList({ kind: 'run', id: run.id }, !seeded.current, refresh);
  const runner = useCommandRunner({ actorId: user?.id ?? 'me', navigate });
  const [off, setOff] = useState<string | null>(seed?.off ?? null);
  // null until R1 answered once (then the list, or the empty text).
  const [list, setList] = useState<ChecksList | null>(seed?.list ?? null);
  const [listError, setListError] = useState<string | null>(seed?.error ?? null);
  const [policy, setPolicy] = useState<ReviewPolicy | null>(seed?.policy ?? null);
  const [polls, setPolls] = useState(seed?.polls ?? 0);
  const [picked, setPicked] = useState<string | null>(seed?.picked ?? null);
  // A linked report whose view belongs to another run: never shown, and the first listed one is selected.
  const [foreign, setForeign] = useState<string | null>(null);
  const [shown, setShown] = useState<ReportViewData | null>(seed?.view ?? null);
  const [viewError, setViewError] = useState<{ id: string; text: string } | null>(null);
  const [viewReads, setViewReads] = useState(0);
  const [focus, setFocus] = useState(seed?.focus ?? '');
  const [olderBusy, setOlderBusy] = useState(false);
  // The decision in flight. While it is set, the shown view's decision buttons are disabled, whichever
  // report is shown (D-R117 FR-F2).
  const [deciding, setDeciding] = useState<DecisionInFlight | null>(seed?.deciding ?? null);
  const [decisionError, setDecisionError] = useState<{ reportId: string; findingId: string; text: string } | null>(null);
  const [prefillBusy, setPrefillBusy] = useState(false);
  const [prefillNote, setPrefillNote] = useState<{ reportId: string; text: string } | null>(
    seed?.prefill && seed.view?.id ? { reportId: seed.view.id, text: seed.prefill === 'too_long' ? PREFILL_TOO_LONG : PREFILL_UNREADABLE_TEXT } : null,
  );

  const reports = list?.reports ?? [];
  const linked = openReportId && openReportId !== foreign ? openReportId : null;
  // The person's pick, else the report a command's route opened, else the newest listed one.
  const selectedId = picked ?? linked ?? reports[0]?.id ?? null;
  // Only the selected report's view, and only one of this run.
  const view = shown && shown.id === selectedId && shown.run_id === run.id ? shown : null;

  const live = useRef(true);
  const reads = useRef(0);
  // D-R116 item 4 (review F1-5): every R2 read of the view (the selection effect's and a decision's
  // re-read) takes a number, and only the newest read's answer is applied. A decision's re-read takes
  // one only while its report is still the selected one (D-R117 FR-F1).
  const viewSeq = useRef(0);
  const loaded = useRef(!!seed?.list);
  const polling = useRef(false);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  // The newest onPrefill, so an answer reads the box as it is when the answer arrives (B-4).
  const prefillRef = useRef(onPrefill);
  prefillRef.current = onPrefill;

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  // D-R116 item 3 (d): the Checks button just pressed. It is disabled while its check runs (the browser
  // then moves focus to the page), so once the answer came and the buttons are enabled again, focus goes
  // back to it. An effect: it runs only while the panel is mounted.
  const panelRef = useRef<HTMLElement>(null);
  const pressed = useRef<string | null>(null);
  useEffect(() => {
    if (runner.busy !== null || pressed.current === null) return;
    const name = pressed.current;
    pressed.current = null;
    if (typeof document !== 'undefined' && focusFellToPage(document)) commandButtonIn(panelRef.current, name)?.focus();
  }, [runner.busy]);

  // D-R116 item 7 (review F2-5): the decision button just pressed (its id in the view). Every decision
  // button is disabled while a decision runs, so once its re-read, or its failure, has settled and the
  // buttons are enabled again, focus goes back to it if it is in the page.
  const decidedControl = useRef<string | null>(null);
  useEffect(() => {
    if (deciding !== null || decidedControl.current === null) return;
    const control = decidedControl.current;
    decidedControl.current = null;
    if (typeof document !== 'undefined' && focusFellToPage(document)) document.getElementById(control)?.focus();
  }, [deciding]);

  /** R1's first page: on mount, for each new report link, after each command run, and at each poll (`counted`). */
  const readFirst = async (counted: boolean) => {
    const request = ++reads.current;
    try {
      const first = await reportsApi.list(run.id);
      if (!live.current || request !== reads.current) return;
      loaded.current = true;
      setOff(null);
      setListError(null);
      setList(previous => withFirstPage(previous ?? EMPTY_LIST, first));
      // Every read, a poll's or not (D-R116 item 6, review F1-4): a list that shows the selected report
      // with another status than its view reads the view again.
      const current = shownRef.current;
      const listed = first.reports.find(report => report.id === selectedRef.current);
      if (current && listed && listed.id === current.id && listed.status !== current.status) setViewReads(value => value + 1);
    } catch (error) {
      // A failed poll changes nothing shown; only a refused first read replaces the panel.
      if (counted || !live.current || request !== reads.current) return;
      const block = panelBlock(error);
      if (block !== null && !loaded.current) setOff(block);
      else setListError(errorText(error));
    } finally {
      if (counted) {
        polling.current = false;
        if (live.current) setPolls(value => value + 1);
      }
    }
  };

  // On mount and for each new report link (a command's route re-enters the page with report=): the
  // person's pick and the poll count start again, and R1's first page is read.
  useEffect(() => {
    if (seeded.current) return;
    setPicked(null);
    setPolls(0);
    void readFirst(false);
  }, [run.id, openReportId]);

  // R5 once: the server's switches for the disclosure; a failure shows none.
  useEffect(() => {
    if (seeded.current) return;
    let current = true;
    reportsApi.policy().then(
      next => {
        if (current) setPolicy(next);
      },
      () => {
        /* no disclosure */
      },
    );
    return () => {
      current = false;
    };
  }, []);

  // One timeout at a time while a listed report is in progress; each poll re-arms it once it settled.
  const delay = seeded.current || off !== null ? null : checksPollDelay(reports, polls);
  useEffect(() => {
    if (delay === null || polling.current) return;
    const timer = setTimeout(() => {
      polling.current = true;
      void readFirst(true);
    }, delay);
    return () => clearTimeout(timer);
  }, [delay, polls]);

  // The selected report's view: when the selection changes, and after a poll saw its status change.
  useEffect(() => {
    if (seeded.current || !selectedId) return;
    let current = true;
    const id = selectedId;
    const request = ++viewSeq.current;
    reportsApi.get(id).then(
      next => {
        if (!current || request !== viewSeq.current) return;
        if (next.id !== id || next.run_id !== run.id) {
          setForeign(id);
          setPicked(previous => (previous === id ? null : previous));
          return;
        }
        setShown(next);
        setViewError(null);
      },
      (error: unknown) => {
        if (current && request === viewSeq.current) setViewError({ id, text: errorText(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [run.id, selectedId, viewReads]);

  const runCheck = async (name: string) => {
    pressed.current = name;
    await runner.run(name, focus, { kind: 'run', id: run.id });
    if (!live.current) return;
    setRefresh(value => value + 1);
    void readFirst(false);
  };

  const readOlder = async (before: string) => {
    setOlderBusy(true);
    try {
      const page = await reportsApi.list(run.id, before);
      if (live.current) setList(previous => withOlderPage(previous ?? EMPTY_LIST, page));
    } catch (error) {
      if (live.current) setListError(errorText(error));
    } finally {
      if (live.current) setOlderBusy(false);
    }
  };

  /** The owner's decision on one finding (R3), then the report read again (R2) for its new state. */
  const decide = async (target: ReportViewData, findingId: string, decision: DecisionValue, note: string, control?: string) => {
    const id = target.id;
    if (!id) return;
    decidedControl.current = control ?? null;
    setDeciding({ reportId: id, findingId });
    setDecisionError(null);
    try {
      await reportsApi.decide(id, { finding_id: findingId, decision, note: note.trim() || null });
    } catch (error) {
      if (live.current) {
        setDecisionError({ reportId: id, findingId, text: errorText(error) });
        setDeciding(current => afterDecision(current, { reportId: id, findingId }));
      }
      return;
    }
    // D-R117 FR-F1: the re-read takes a view number only while the panel is mounted and its report is
    // still the selected one, so a pick made during R3 keeps its own read of the view. The check sits
    // inside this try, so the finally still clears the in-flight state.
    try {
      if (!live.current || selectedRef.current !== id) return;
      const request = ++viewSeq.current;
      try {
        const next = await reportsApi.get(id);
        // Only the newest read of the view, and only while that report is still the selected one: a
        // later pick keeps its own view.
        if (live.current && request === viewSeq.current && selectedRef.current === id && next.id === id && next.run_id === run.id) {
          setShown(next);
          setViewError(null);
        }
      } catch (error) {
        if (live.current && request === viewSeq.current && selectedRef.current === id) setViewError({ id, text: errorText(error) });
      }
    } finally {
      if (live.current) setDeciding(current => afterDecision(current, { reportId: id, findingId }));
    }
  };

  /** The prefill: only on the owner's press; an answer after unmount adds nothing (B-4). */
  const prefill = async (target: ReportViewData) => {
    const id = target.id;
    if (!id) return;
    setPrefillBusy(true);
    setPrefillNote(null);
    try {
      const outcome = await requestPrefill(id, value => (live.current ? prefillRef.current(value) : false));
      if (live.current && outcome !== 'filled')
        setPrefillNote({ reportId: id, text: outcome === 'too_long' ? PREFILL_TOO_LONG : PREFILL_UNREADABLE_TEXT });
    } catch (error) {
      if (live.current) setPrefillNote({ reportId: id, text: errorText(error) });
    } finally {
      if (live.current) setPrefillBusy(false);
    }
  };

  const placed = placedCommands(seed?.commands ?? commandList, 'coding_run.checks');
  // D-R116 item 3 (b): A-18's running text while this panel's check waits for its answer.
  const runningLine = checkRunningLine(runner.busy);
  const message = runner.message ?? seed?.message ?? null;
  const viewFailed = viewError && viewError.id === selectedId ? viewError.text : null;
  const prefillShown = view && prefillNote?.reportId === view.id ? prefillNote.text : null;
  const nextBefore = list?.nextBefore ?? null;

  if (off !== null)
    return <section data-testid="checks-panel" aria-labelledby={TITLE_ID} className="min-w-0 space-y-4 text-sm">
      <h3 id={TITLE_ID} className="text-base font-semibold text-white">{PANEL_HEADING}</h3>
      <p role="status" className={`${BOX_CLASS} break-words ${toneBox.neutral}`}>{off}</p>
    </section>;

  return <section ref={panelRef} data-testid="checks-panel" aria-labelledby={TITLE_ID} className="min-w-0 space-y-4 text-sm">
    <h3 id={TITLE_ID} className="text-base font-semibold text-white">{PANEL_HEADING}</h3>
    <div role="group" aria-labelledby={TITLE_ID} className="space-y-3">
      <ul className="flex flex-wrap items-start gap-x-3 gap-y-2">
        {placed.map(item => <li key={item.name} className="flex min-w-0 max-w-[16rem] flex-col gap-1">
          <CommandButton item={item} variant={item.available ? 'secondary' : 'outline'} disabled={runner.busy !== null}
            describedBy={reasonId(item.name)} runningId={runningLine !== null ? RUNNING_ID : undefined} onRun={name => void runCheck(name)} />
          {!item.available && <span id={reasonId(item.name)} className="text-sm text-surface-400">{item.reason}</span>}
        </li>)}
      </ul>
      <p id={RUNNING_ID} role="status" className={runningLine !== null ? `max-w-prose break-words ${toneText.neutral}` : 'sr-only'}>{runningLine}</p>
      <div className="max-w-prose space-y-1">
        <label className={labelClass}>{FOCUS_LABEL}<textarea maxLength={4000} rows={2} className={fieldClass} value={focus}
          aria-describedby={FOCUS_HINT_ID} onChange={event => setFocus(event.target.value)} /></label>
        <p id={FOCUS_HINT_ID} className={hintClass}>{FOCUS_HINT}</p>
      </div>
    </div>
    {message && <div role={message.kind === 'error' ? 'alert' : 'status'}
      className={`space-y-1 rounded-md border p-3 text-sm ${message.kind === 'error' ? MESSAGE_CLASSES.error : MESSAGE_CLASSES.notice}`}>
      <p className="break-words">{message.text}</p>
      {message.link && <Link to={message.link.to} className="font-medium text-brand-300 hover:underline">{message.link.label}</Link>}
    </div>}
    {policy && <PolicyDisclosure policy={policy} />}
    {listError !== null && <p role="alert" className={`break-words ${toneText.warning}`}>{listError}</p>}
    {list && (reports.length > 0
      ? <ul className="space-y-1">
        {reports.map(report => {
          const selected = report.id === selectedId;
          // D-R116 item 5 (review F1-3): the selected entry reads its view again (a retry after a
          // failed read); another entry is selected.
          return <li key={report.id ?? ''}>
            <button type="button" aria-current={selected ? 'true' : undefined} onClick={() => (selected ? setViewReads(value => value + 1) : setPicked(report.id))}
              className={`flex w-full min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-md px-3 py-2 text-left transition-colors ${selected ? 'bg-surface-800/70 text-white' : 'hover:bg-surface-800/40'}`}>
              <span className="font-semibold text-white">{own(KIND_LABELS, report.kind)}</span>
              {/* D-R116 item 11 (review F2-6): a report the offline review double answered says so after its kind. */}
              {report.model.double && <span className="text-surface-300">{DOUBLE_SUFFIX}</span>}
              <span className="min-w-0 break-words text-surface-200">{report.verdict_text ?? report.error_text ?? report.status}</span>
              {report.created_at && <time dateTime={report.created_at} className="text-surface-400">{formatWhen(report.created_at)}</time>}
              {report.stale && <span className={`font-medium ${toneText.warning}`}>{STALE_REPORT_LABEL}</span>}
            </button>
          </li>;
        })}
      </ul>
      : <p className="text-surface-300">{EMPTY_TEXT}</p>)}
    {nextBefore !== null && <Button type="button" size="sm" variant="outline" disabled={olderBusy} onClick={() => void readOlder(nextBefore)}>{OLDER_BUTTON}</Button>}
    {checksPollGaveUp(reports, polls) && <p role="status" className={toneText.neutral}>{STILL_RUNNING_TEXT}</p>}
    {viewFailed !== null
      ? <p role="alert" className={`break-words ${toneText.warning}`}>{viewFailed}</p>
      : view && <div className="space-y-3 border-t border-surface-800 pt-4">
        {owner && <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button type="button" size="sm" variant="outline" disabled={!view.revision_text_available || prefillBusy}
            aria-describedby={!view.revision_text_available && view.revision_text_reason !== null ? PREFILL_REASON_ID : undefined}
            onClick={() => void prefill(view)}>{PREFILL_BUTTON}</Button>
          {!view.revision_text_available && view.revision_text_reason !== null
            && <span id={PREFILL_REASON_ID} className={hintClass}>{view.revision_text_reason}</span>}
          {prefillShown !== null && <p role="alert" className={`break-words ${toneText.warning}`}>{prefillShown}</p>}
        </div>}
        {/* D-R117 FR-F2: one decision at a time across the panel. The in-flight state goes to whichever
            view is shown, so its decision buttons are disabled; the refusal text stays with its report. */}
        <ReportView key={view.id ?? ''} view={view} owner={owner} decisionsFinal={decisionsAreFinal(policy)}
          deciding={deciding ? deciding.findingId : null}
          decisionError={decisionError && decisionError.reportId === view.id ? { findingId: decisionError.findingId, text: decisionError.text } : null}
          onDecide={(findingId, decision, note, control) => void decide(view, findingId, decision, note, control)} />
      </div>}
  </section>;
}
