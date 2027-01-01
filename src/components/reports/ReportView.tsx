import { Fragment, useState, type ReactNode } from 'react';
import { Button } from '../common/Button';
import { formatWhen, shortDigest } from '../coding/activity';
import { chipTone, codeClass, factLabelClass, fieldClass, hintClass, labelClass, statusChipClass, toneBox, toneText } from '../coding/ui';
import { modelCallSummary } from '../models/modelText';
import { SEVERITIES } from '../../types/reports';
import type {
  DecisionValue,
  PlainRecord,
  ReportFinding,
  ReportLocation,
  ReportView as ReportViewData,
  Severity,
  ThreatModelView,
  ThreatQuestions,
} from '../../types/reports';
import {
  APPROVE_BUTTON,
  AUTHOR_LABELS,
  BANNER,
  BASIS_LABELS,
  CONDITIONAL_TEXTS,
  COVERAGE_LABELS,
  DECISIONS_FINAL_HINT,
  DISMISS_BUTTON,
  DOUBLE_SUFFIX,
  EV_RESULT_LABELS,
  EXCERPT_LABEL,
  FAILURE_TEXTS,
  KIND_LABELS,
  MERMAID_LABEL,
  NOTE_LABEL,
  RUNNING_TEXT,
  SEVERITY_LABELS,
  STALE_TEXT,
  VERDICT_TEXTS,
  evTone,
  verdictTone,
} from './reportText';

/*
 * One advisory review report in full (Stage 2 part 3; ARCHITECTURE.md A-19 with A-26 CR-2 and
 * Amendment B-5; D-R19, D-R62, D-R100, D-R105). It is pure: props in, markup out. It makes no
 * request and runs no effect; its only state is each finding's note text, and the panel sends a
 * decision (onDecide).
 *
 * - The banner is BANNER, fixed here; the server's own copy is never read.
 * - The limits are the server's, exactly as sent and in its order: the view never adds, fills,
 *   re-derives or reorders one. A report the offline review double answered says no model was
 *   called (D-R62, INV-8), so building them here from the mirrored texts would be untrue there.
 * - Every model-, file- or server-written value is a text child (inert): none goes into an
 *   attribute a browser acts on, and nothing sets inner HTML (contract 6.13).
 * - Tones are amber or neutral only (INV-8, D-R15): verdictTone and evTone, toneBox.warning for
 *   a failed report's text and the stale notice (D-R105).
 */

const DOUBLE_ORIGIN = 'offline_test_double';

/** The limits list's heading (A-19's words). */
export const LIMITS_HEADING = 'Not checked and limits';
/** The Findings section's one "decisions are final" hint (D-R116 item 8), which the decision buttons name. */
export const FINAL_HINT_ID = 'report-decisions-final-hint';
/** A decided finding's decision (D-R105). */
export const DECISION_LABELS: Readonly<Record<string, string>> = { approved_for_fix: 'Approved for fixing', dismissed: 'Dismissed' };
/** The four questions of the OWASP Threat Modeling Cheat Sheet (A-24, D-R105). */
export const THREAT_QUESTION_LABELS: Readonly<Record<keyof ThreatQuestions, string>> = {
  working_on: 'What are we working on?',
  can_go_wrong: 'What can go wrong?',
  doing_about_it: 'What are we going to do about it?',
  good_enough: 'Did we do a good enough job?',
};
/** The view's own labels: section headings, facts and table columns. */
export const VIEW_LABELS = {
  report: 'report',
  untitledReport: 'Report',
  requestedBy: 'Requested by',
  created: 'Created',
  completed: 'Completed',
  model: 'Model',
  agentIdentity: 'Agent identity',
  persona: 'Persona',
  rubrics: 'Rubrics',
  focus: 'Focus',
  summary: 'Summary',
  findings: 'Findings',
  basis: 'Basis',
  claimedBasis: 'Claimed by the model, lowered by Builder',
  where: 'Where',
  evidence: 'Cited support',
  recommendation: 'Recommendation',
  decidedOn: 'on',
  coverage: 'Rubric coverage',
  evidenceChecks: 'Evidence checks (computed by Builder)',
  threatModel: 'Threat model (agent-judged)',
  elements: 'Elements',
  flows: 'Data flows',
  boundaries: 'Trust boundaries',
  threats: 'Threats (STRIDE)',
  ledger: 'Claims ledger (computed by Builder)',
  ledgerEmpty: 'Builder listed no execution claims for this run.',
  dataUse: 'Data use',
  classesSent: 'Classes sent',
  classesWithheld: 'Classes withheld',
  noneSent: 'None recorded.',
  noneWithheld: 'None withheld.',
  digests: 'Digests',
} as const;
const COVERAGE_COLUMNS = ['Item', 'Title', 'Status', 'Reason', 'Label', 'Note'];
const EV_COLUMNS = ['Check', 'Title', 'Result', 'Detail', 'Label'];
const ELEMENT_COLUMNS = ['Id', 'Name', 'Kind', 'Zone'];
const FLOW_COLUMNS = ['Id', 'From', 'To', 'Data'];
const BOUNDARY_COLUMNS = ['Id', 'Name', 'Zones'];
const THREAT_COLUMNS = ['Target', 'Category', 'Description', 'Mitigation', 'Status', 'Rubric item'];
const LEDGER_COLUMNS = ['Marker', 'Evidence', 'Result'];

const BOX_CLASS = 'max-w-prose rounded-lg border px-3 py-2';
const PRE_CLASS =
  'max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md border border-surface-800 bg-surface-950 p-3 font-mono text-[13px] text-surface-100';

/** A label of `labels` for an own key only (an unknown or inherited key gives null). */
const own = (labels: Readonly<Record<string, string>>, key: string | null | undefined): string | null =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : null;
const humanize = (value: string | null) => (value === null ? null : value.replace(/_/g, ' '));
const strOf = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const stringsOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

/** The model line: the model-call record's summary, else the stored profile's provider and model. */
export function reportModelLine(view: Pick<ReportViewData, 'model' | 'model_call'>): string | null {
  const summary = modelCallSummary(view.model_call);
  if (summary) return summary;
  const parts = [view.model.provider, view.model.model].filter((part): part is string => typeof part === 'string' && part !== '');
  if (!parts.length) return null;
  const line = parts.join(' · ');
  // As modelCallSummary does: a double's report never reads as a provider call.
  return view.model.origin === DOUBLE_ORIGIN ? `${line}${DOUBLE_SUFFIX}` : line;
}

/**
 * A finding's element ids, built from its place in the view (its shown severity group and its index
 * there), never from server text (D-R116 items 7 and 9).
 */
export function findingIds(group: number, index: number) {
  const base = `report-finding-${group}-${index}`;
  return { title: `${base}-title`, approve: `${base}-approve`, dismiss: `${base}-dismiss` };
}
export type FindingIds = ReturnType<typeof findingIds>;

/** "app/calc.py lines 10-14" (the backend's REVISION_WHERE form), or null without a path. */
export function locationText(location: ReportLocation | null): string | null {
  if (!location?.path) return null;
  if (location.line_start !== null && location.line_end !== null) return `${location.path} lines ${location.line_start}-${location.line_end}`;
  if (location.line_start !== null) return `${location.path} line ${location.line_start}`;
  return location.path;
}

/** A persona or rubric source: "security/1.0 · 999999999999…", or null without a version or id. */
const sourceText = (ref: PlainRecord): string | null => {
  const name = strOf(ref.version) ?? strOf(ref.id);
  return name ? `${name} · ${shortDigest(strOf(ref.sha256))}` : null;
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="min-w-0 space-y-2">
    <h4 className="font-semibold text-white">{title}</h4>
    {children}
  </section>;
}

function Table({ label, columns, rows }: { label: string; columns: string[]; rows: ReactNode[][] }) {
  return <div className="overflow-x-auto rounded-lg border border-surface-800">
    <table aria-label={label} className="w-full min-w-[32rem] text-left text-sm">
      <thead className="border-b border-surface-800 text-surface-400">
        <tr>{columns.map(column => <th key={column} scope="col" className="px-3 py-2 font-medium">{column}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-surface-800">
        {rows.map((cells, row) => <tr key={row}>
          {cells.map((cell, column) => <td key={column} className="break-words px-3 py-2 align-top text-surface-100">{cell}</td>)}
        </tr>)}
      </tbody>
    </table>
  </div>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <>
    <dt className={factLabelClass}>{label}</dt>
    <dd className="min-w-0 break-words text-surface-100">{children}</dd>
  </>;
}

function When({ value }: { value: string }) {
  return <time dateTime={value}>{formatWhen(value)}</time>;
}

interface FindingProps {
  finding: ReportFinding;
  /** The finding's element ids (findingIds). */
  ids: FindingIds;
  offered: boolean;
  /** The "decisions are final" hint's id while the view shows it (D-R116 item 8), which both buttons name. */
  finalHintId: string | undefined;
  note: string;
  onNote: (findingId: string, note: string) => void;
  deciding: string | null;
  decisionError: { findingId: string; text: string } | null;
  onDecide?: (findingId: string, decision: DecisionValue, note: string, control?: string) => void;
}

/** One finding: one element, so a reader (and P10's browser check) finds it by its author and severity. */
function Finding({ finding, ids, offered, finalHintId, note, onNote, deciding, decisionError, onDecide }: FindingProps) {
  const id = typeof finding.id === 'string' && finding.id ? finding.id : null;
  const facts = [own(AUTHOR_LABELS, finding.author), own(SEVERITY_LABELS, finding.severity)].filter((part): part is string => !!part);
  const basis = own(BASIS_LABELS, finding.basis);
  const claimed = finding.claimed_basis && finding.claimed_basis !== finding.basis ? own(BASIS_LABELS, finding.claimed_basis) : null;
  const where = locationText(finding.location);
  const flags = finding.flags.filter(flag => flag.text !== null);
  const decided = finding.decision ? own(DECISION_LABELS, finding.decision.decision) : null;
  const decidedText = decided && finding.decision ? <>
    {decided}
    {finding.decision.decided_at && <> {VIEW_LABELS.decidedOn} <When value={finding.decision.decided_at} /></>}
    {finding.decision.note && <>: <span className="whitespace-pre-wrap">{finding.decision.note}</span></>}
  </> : null;
  // D-R116 item 9 (review F2-4): the note and both buttons name the finding's title, and the buttons the final hint too.
  const buttonsDescribedBy = finalHintId ? `${ids.title} ${finalHintId}` : ids.title;
  return <li data-testid="report-finding" className="min-w-0 space-y-2 rounded-lg border border-surface-800 p-3">
    <p id={ids.title} className="break-words font-semibold text-white">
      {finding.title}
      {finding.rubric_ref !== null && <span className={`${codeClass} ml-2 font-normal text-surface-300`}>{finding.rubric_ref}</span>}
    </p>
    {facts.length > 0 && <p className="text-surface-300">{facts.join(' · ')}</p>}
    {basis && <p className="break-words"><span className={factLabelClass}>{VIEW_LABELS.basis}</span> {basis}</p>}
    {claimed && <p className="break-words"><span className={factLabelClass}>{VIEW_LABELS.claimedBasis}</span> {claimed}</p>}
    {flags.length > 0 && <ul className="list-disc space-y-1 pl-5 text-surface-300">
      {flags.map((flag, index) => <li key={index} className="break-words">{flag.text}</li>)}
    </ul>}
    {where && <p className="break-words"><span className={factLabelClass}>{VIEW_LABELS.where}</span> <span className={`${codeClass} break-all text-surface-100`}>{where}</span></p>}
    {finding.evidence.length > 0 && <div className="space-y-1">
      <p className={factLabelClass}>{VIEW_LABELS.evidence}</p>
      <ul className="space-y-2">
        {finding.evidence.map((item, index) => <li key={index} className="min-w-0 space-y-1">
          {item.ref !== null && <p className={`${codeClass} break-all text-surface-100`}>{item.ref}</p>}
          {item.excerpt !== null && <div className="space-y-1">
            <p className={hintClass}>{EXCERPT_LABEL}</p>
            <pre className={PRE_CLASS}>{item.excerpt}</pre>
          </div>}
        </li>)}
      </ul>
    </div>}
    {finding.recommendation !== null && <p className="whitespace-pre-wrap break-words"><span className={factLabelClass}>{VIEW_LABELS.recommendation}</span> {finding.recommendation}</p>}
    {/* D-R116 item 7: an offered finding's decided line is a status that is present (empty) before the decision, so the new decision is announced. */}
    {offered && id
      ? <p role="status" className={decidedText ? `break-words ${toneText.neutral}` : 'sr-only'}>{decidedText}</p>
      : decidedText && <p className={`break-words ${toneText.neutral}`}>{decidedText}</p>}
    {offered && id && <div className="space-y-2">
      <label className={labelClass}>{NOTE_LABEL}<textarea maxLength={500} rows={2} className={fieldClass} value={note} aria-describedby={ids.title}
        onChange={event => onNote(id, event.target.value)} /></label>
      <div className="flex flex-wrap gap-2">
        <Button id={ids.approve} type="button" size="sm" variant="outline" disabled={deciding !== null} aria-describedby={buttonsDescribedBy}
          onClick={() => onDecide?.(id, 'approved_for_fix', note, ids.approve)}>{APPROVE_BUTTON}</Button>
        <Button id={ids.dismiss} type="button" size="sm" variant="outline" disabled={deciding !== null} aria-describedby={buttonsDescribedBy}
          onClick={() => onDecide?.(id, 'dismissed', note, ids.dismiss)}>{DISMISS_BUTTON}</Button>
      </div>
      {decisionError?.findingId === id && <p role="alert" className={`break-words ${toneText.warning}`}>{decisionError.text}</p>}
    </div>}
  </li>;
}

function ThreatModel({ model, mermaid }: { model: ThreatModelView | null; mermaid: string | null }) {
  return <Section title={VIEW_LABELS.threatModel}>
    {model && <>
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
        {(Object.keys(THREAT_QUESTION_LABELS) as (keyof ThreatQuestions)[]).map(key => <Fragment key={key}>
          <Fact label={THREAT_QUESTION_LABELS[key]}>{model.questions[key]}</Fact>
        </Fragment>)}
      </dl>
      {model.elements.length > 0 && <Table label={VIEW_LABELS.elements} columns={ELEMENT_COLUMNS}
        rows={model.elements.map(item => [item.id, item.name, humanize(item.kind), item.zone])} />}
      {model.flows.length > 0 && <Table label={VIEW_LABELS.flows} columns={FLOW_COLUMNS}
        rows={model.flows.map(item => [item.id, item.source, item.target, item.data])} />}
      {model.boundaries.length > 0 && <Table label={VIEW_LABELS.boundaries} columns={BOUNDARY_COLUMNS}
        rows={model.boundaries.map(item => [item.id, item.name, item.zones.join(', ')])} />}
      {model.threats.length > 0 && <Table label={VIEW_LABELS.threats} columns={THREAT_COLUMNS}
        rows={model.threats.map(item => [item.target, humanize(item.category), item.description, item.mitigation, humanize(item.status), item.rubric_ref])} />}
    </>}
    {mermaid !== null && <div className="space-y-1">
      <p className={hintClass}>{MERMAID_LABEL}</p>
      <pre className={PRE_CLASS}>{mermaid}</pre>
    </div>}
  </Section>;
}

export interface ReportViewProps {
  view: ReportViewData;
  /** The viewer is the run's owner (the server still decides: `decisions_allowed`). */
  owner: boolean;
  /**
   * The finding whose decision is being sent. One decision at a time (D-R116 item 4): while it is set,
   * every finding's two buttons are disabled.
   */
  deciding?: string | null;
  /** A refused decision, shown beside that finding's buttons. */
  decisionError?: { findingId: string; text: string } | null;
  /** `control` is the pressed button's id, so the panel can give focus back to it (D-R116 item 7). */
  onDecide?: (findingId: string, decision: DecisionValue, note: string, control?: string) => void;
  /**
   * Whether the owner's decisions are final on this server (D-R116 item 8): the panel read R5 and its
   * REVIEW_DECISION_CHANGES is not owner_may_change. Without R5's answer it is false, so no hint claims
   * anything. The server's 409 decision_final stays the authority.
   */
  decisionsFinal?: boolean;
}

export function ReportView({ view, owner, deciding = null, decisionError = null, onDecide, decisionsFinal = false }: ReportViewProps) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const onNote = (findingId: string, note: string) => setNotes(previous => ({ ...previous, [findingId]: note }));
  const double = view.model.origin === DOUBLE_ORIGIN;
  const completed = view.status === 'completed';
  const offered = owner && view.decisions_allowed && completed;
  // D-R116 item 8 (review F2-2): one hint before the findings while decisions are offered and final.
  const finalHint = offered && decisionsFinal;
  const kind = own(KIND_LABELS, view.kind);
  const verdictText = completed ? view.verdict_text ?? own(VERDICT_TEXTS, view.verdict) : null;
  const failureText = view.status === 'failed' ? view.error_text ?? own(FAILURE_TEXTS, view.error_code) : null;
  const runningText = view.status === 'running' || view.status === 'finishing' ? view.running_text ?? RUNNING_TEXT : null;
  const staleText = view.stale ? view.stale_text ?? STALE_TEXT : null;
  const modelLine = reportModelLine(view);
  const persona = view.persona_ref ? sourceText(view.persona_ref) : null;
  const rubrics = (view.rubric_refs ?? []).map(sourceText).filter((text): text is string => text !== null);
  const reasons = view.verdict_reasons.filter(reason => reason.text !== null);
  const limits = view.limits.filter(limit => limit.text !== null);
  const groups: { severity: Severity | null; items: ReportFinding[] }[] = [
    ...SEVERITIES.map(severity => ({ severity, items: view.findings.filter(item => item.severity === severity) })),
    { severity: null, items: view.findings.filter(item => item.severity === null) },
  ].filter(group => group.items.length > 0);
  const dataUse = view.data_use
    ? { sent: stringsOf(view.data_use.classes), withheld: stringsOf(view.data_use.withheld_classes), reason: strOf(view.data_use.withheld_reason) }
    : null;
  const digests = Object.entries(view.digests ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string');

  return <article data-testid="report-view" aria-labelledby="report-view-title" className="min-w-0 space-y-4 text-sm">
    <header className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h4 id="report-view-title" className="text-base font-semibold text-white">{kind ? `${kind} ${VIEW_LABELS.report}` : VIEW_LABELS.untitledReport}</h4>
        {verdictText !== null && <span className={`${statusChipClass} ${chipTone[verdictTone(view.verdict)]}`}>{verdictText}</span>}
      </div>
      {double && <p className={toneText.neutral}>{CONDITIONAL_TEXTS.offline_review_double}</p>}
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
        {view.created_by && <Fact label={VIEW_LABELS.requestedBy}><span className={`${codeClass} break-all`}>{view.created_by}</span></Fact>}
        {view.created_at && <Fact label={VIEW_LABELS.created}><When value={view.created_at} /></Fact>}
        {view.completed_at && <Fact label={VIEW_LABELS.completed}><When value={view.completed_at} /></Fact>}
        {modelLine && <Fact label={VIEW_LABELS.model}>{modelLine}</Fact>}
        {view.agent_identity && <Fact label={VIEW_LABELS.agentIdentity}><span className={`${codeClass} break-all`}>{view.agent_identity}</span></Fact>}
        {persona && <Fact label={VIEW_LABELS.persona}><span className={`${codeClass} break-all`}>{persona}</span></Fact>}
        {rubrics.length > 0 && <Fact label={VIEW_LABELS.rubrics}><span className={`${codeClass} break-all`}>{rubrics.join(', ')}</span></Fact>}
      </dl>
    </header>
    <p role="note" className={`${BOX_CLASS} ${toneBox.neutral}`}>{BANNER}</p>
    {staleText !== null && <p className={`${BOX_CLASS} ${toneBox.warning}`}>{staleText}</p>}
    {failureText !== null && <p className={`${BOX_CLASS} break-words ${toneBox.warning}`}>{failureText}</p>}
    {runningText !== null && <p className={toneText.neutral}>{runningText}</p>}
    {view.focus !== null && <p className="break-words"><span className={factLabelClass}>{VIEW_LABELS.focus}</span> <span className="whitespace-pre-wrap">{view.focus}</span></p>}
    {view.summary !== null && <div className="space-y-1">
      {/* D-R62: the double's answers are fixed test answers, so its summary is not called agent-judged. */}
      <p className={factLabelClass}>{double ? VIEW_LABELS.summary : `${VIEW_LABELS.summary} · ${AUTHOR_LABELS.model}`}</p>
      <p className="max-w-prose whitespace-pre-wrap break-words text-surface-100">{view.summary}</p>
    </div>}
    {reasons.length > 0 && <ul className="max-w-prose list-disc space-y-1 pl-5">
      {reasons.map((reason, index) => <li key={index} className="break-words">{reason.text}</li>)}
    </ul>}
    {view.findings.length > 0 && <Section title={VIEW_LABELS.findings}>
      {!offered && view.decision_reason !== null && <p className={hintClass}>{view.decision_reason}</p>}
      {finalHint && <p id={FINAL_HINT_ID} className={hintClass}>{DECISIONS_FINAL_HINT}</p>}
      {groups.map((group, groupIndex) => <div key={group.severity ?? 'none'} className="space-y-2">
        {group.severity !== null && <h5 className="font-medium text-surface-200">{SEVERITY_LABELS[group.severity]}</h5>}
        <ul className="space-y-2">
          {group.items.map((finding, index) => <Finding key={`${finding.id ?? ''}:${index}`} finding={finding} ids={findingIds(groupIndex, index)} offered={offered}
            finalHintId={finalHint ? FINAL_HINT_ID : undefined}
            note={(finding.id && notes[finding.id]) || ''} onNote={onNote} deciding={deciding} decisionError={decisionError} onDecide={onDecide} />)}
        </ul>
      </div>)}
    </Section>}
    {view.coverage.length > 0 && <Section title={VIEW_LABELS.coverage}>
      <Table label={VIEW_LABELS.coverage} columns={COVERAGE_COLUMNS} rows={view.coverage.map(item => [
        <span className={codeClass}>{item.item}</span>,
        item.title,
        own(COVERAGE_LABELS, item.status),
        item.reason,
        item.label,
        item.note,
      ])} />
    </Section>}
    {view.evidence_checks.length > 0 && <Section title={VIEW_LABELS.evidenceChecks}>
      <Table label={VIEW_LABELS.evidenceChecks} columns={EV_COLUMNS} rows={view.evidence_checks.map(check => [
        <span className={codeClass}>{check.id}</span>,
        check.title,
        <span className={toneText[evTone(check.result)]}>{own(EV_RESULT_LABELS, check.result)}</span>,
        <>
          {check.detail}
          {check.note !== null && <span className="mt-1 block text-surface-300">{AUTHOR_LABELS.model}: {check.note}</span>}
        </>,
        humanize(check.label),
      ])} />
    </Section>}
    {(view.threat_model !== null || view.threat_model_mermaid !== null) && <ThreatModel model={view.threat_model} mermaid={view.threat_model_mermaid} />}
    {view.ledger !== null && <Section title={VIEW_LABELS.ledger}>
      {view.ledger.length > 0
        ? <Table label={VIEW_LABELS.ledger} columns={LEDGER_COLUMNS}
          rows={view.ledger.map(entry => [entry.marker, <span className={codeClass}>{entry.evidence_ids.join(', ')}</span>, humanize(entry.result)])} />
        : <p className="text-surface-300">{VIEW_LABELS.ledgerEmpty}</p>}
    </Section>}
    {limits.length > 0 && <Section title={LIMITS_HEADING}>
      <ul className="max-w-prose list-disc space-y-1 pl-5">
        {limits.map((limit, index) => <li key={index} className="break-words">{limit.text}</li>)}
      </ul>
    </Section>}
    {dataUse && <Section title={VIEW_LABELS.dataUse}>
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
        <Fact label={VIEW_LABELS.classesSent}>{dataUse.sent.length ? <span className={codeClass}>{dataUse.sent.join(', ')}</span> : VIEW_LABELS.noneSent}</Fact>
        <Fact label={VIEW_LABELS.classesWithheld}>
          {dataUse.withheld.length
            ? <span className={codeClass}>{dataUse.withheld.join(', ')}{dataUse.reason !== null && ` (${dataUse.reason})`}</span>
            : VIEW_LABELS.noneWithheld}
        </Fact>
      </dl>
    </Section>}
    {digests.length > 0 && <Section title={VIEW_LABELS.digests}>
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
        {digests.map(([key, value]) => <Fragment key={key}>
          <dt className={`${codeClass} ${factLabelClass}`}>{key}</dt>
          <dd className={`${codeClass} min-w-0 break-all text-surface-100`}>{value}</dd>
        </Fragment>)}
      </dl>
    </Section>}
  </article>;
}
