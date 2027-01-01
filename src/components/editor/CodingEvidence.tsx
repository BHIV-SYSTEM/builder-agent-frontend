import type { ReactNode } from 'react';
import { ChevronRight, Info, TriangleAlert } from 'lucide-react';
import type { CodingFailure, CodingHonesty, CodingResult, CodingRun } from '../../types/coding';
import { codingStatus, describeFailure } from '../../services/coding';
import { HolderMarker } from '../route';
import { attemptFacts, formatWhen } from '../coding/activity';
import { parseUnifiedDiff } from '../coding/diff';
import { DiffCounts } from '../coding/DiffView';
import { Digest } from '../coding/Digest';
import { allContainerRuns, durationText, isContainerRun, originsOf, originText, resultTone } from '../coding/evidence';
import { dataUseText, testCountsText } from '../coding/honesty';
import { HonestyChecks } from '../coding/HonestyChecks';
import { codeClass, factLabelClass, paneTitleClass, toneText } from '../coding/ui';
import { modelCallLines } from '../models/modelText';
import { stackRunText } from '../specs/stepB';

// Terminal chrome is always dark (like .ide-terminal: #D9DEE3 on #15191D), so it uses fixed
// colours, not theme tokens. Bar: #C1C8CF on #1E2328 (9.4:1).
const terminalBar = 'flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-[#2B3138] bg-[#1E2328] px-3 py-1.5 font-mono text-[13px] text-[#C1C8CF]';
const terminalBody = 'ide-terminal max-h-80 overflow-auto rounded-none border-0';
const NOT_EXECUTED = 'No compiler or test execution has been recorded. A generated proposal is not an executed result.';
/**
 * The Evidence tab's context note for a stacked run (WS15 step B, P10 Amendment B-12, D-B100 N-3):
 * its snapshot files also hold Builder's copy of its dependencies' accepted changes (A-8 step 8).
 */
export const STACKED_CONTEXT_NOTE = "The pinned commit plus Builder's copy of the stacked stories' accepted changes. Repository content is untrusted input.";

const argvText = (argv: string[]) => argv.map(arg => (/[\s"'\\]/.test(arg) || !arg ? JSON.stringify(arg) : arg)).join(' ');

/** A label and its value, side by side (no middle-dot meta strings). */
function Fact({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return <div className={wide ? 'min-w-0 sm:col-span-2' : 'min-w-0'}>
    <dt className={factLabelClass}>{label}</dt>
    <dd className="mt-0.5 min-w-0 break-words text-surface-100">{children}</dd>
  </div>;
}

/** The bounded failure recorded on a run (allow-listed metadata, never raw model output). */
export function CodingFailureNotice({ failure }: { failure: CodingFailure }) {
  return <div role="alert" className="space-y-1 rounded-lg border border-rose-800 bg-rose-950/30 p-3 text-sm text-rose-200">
    <p className="flex gap-2 font-medium"><TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /><span>{failure.message} <span className={`${codeClass} font-normal`}>({failure.code})</span></span></p>
    {describeFailure(failure.details).map(line => <p key={line} className="pl-6">{line}</p>)}
  </div>;
}

/**
 * The exit code in the terminal bar. Green and red only for an actual container run; any other
 * origin (an offline test double, a fixture) stays graphite and says so.
 */
function ExitBadge({ result }: { result: CodingResult }) {
  const exit = result.exit_code ?? '—';
  if (!isContainerRun(result)) return <span className="shrink-0 rounded bg-[#2B3138] px-1.5 py-0.5 font-semibold text-[#D9DEE3]">exit {exit}, {originText(result.evidence_origin)}</span>;
  const ok = result.exit_code === 0 && result.status === 'passed';
  return <span className={`shrink-0 rounded px-1.5 py-0.5 font-semibold ${ok ? 'bg-[#14532d] text-[#bbf7d0]' : 'bg-[#7f1d1d] text-[#fecaca]'}`}>exit {exit}</span>;
}

/** A story run's advisory note (WS15 step A): "The plan does not cite AC-2, AC-3.", or null. */
export const uncitedCriteriaText = (checks?: CodingRun['details']['story_checks']) =>
  checks?.uncited?.length ? `The plan does not cite ${checks.uncited.join(', ')}.` : null;

function PlanEmptyState({ status }: { status: string }) {
  const text: Record<string, string> = {
    inspected: 'No plan yet. Generate an implementation plan to request a structured proposal from the pinned files.',
    planning: 'The model is preparing a structured plan. This view refreshes while the request runs.',
    blocked: 'No plan was recorded. The blocking cause is shown in the turn band above the tabs.',
    cancelled: 'No plan was recorded before the run was cancelled.',
  };
  return <p className="text-sm text-surface-300">{text[status] || 'No plan was recorded for this run.'}</p>;
}

/**
 * Plan tab: rationale, steps, risks, file scope, approval digests, honesty checks and model
 * attempts. The page passes the honesty to show (a refused approval may return a newer one), the
 * ticked flags and whether the viewer can acknowledge them; without them the run's own honesty is
 * shown read-only.
 */
export function CodingPlanPanel({ run, honesty, ticked, onTick, canAcknowledge = false }: {
  run: CodingRun;
  honesty?: CodingHonesty | null;
  ticked?: ReadonlySet<string>;
  onTick?: (key: string, checked: boolean) => void;
  canAcknowledge?: boolean;
}) {
  const data = run.details;
  const attempts = data.planning_attempts || [];
  const counts = new Map(parseUnifiedDiff(data.diff || '').map(file => [file.path, file]));
  const executed = !!data.execution?.commands?.length;
  const shownHonesty = honesty !== undefined ? honesty : data.honesty;
  const acknowledged = data.plan_approval?.acknowledged_flags ?? null;
  const dataUse = dataUseText(data.plan?.data_use);
  return <div className="space-y-5 text-sm">
    {data.plan ? <section aria-label="Implementation plan" className="space-y-3">
      <h3 className="text-base font-semibold text-white">Implementation plan</h3>
      <p className="max-w-prose whitespace-pre-wrap break-words text-base text-surface-200">{data.plan.summary}</p>
      <ol className="max-w-prose list-decimal space-y-1.5 pl-6 marker:text-surface-400">{data.plan.steps.map((step, index) => <li key={index} className="break-words">{step}</li>)}</ol>
      {data.plan.risks.length > 0 && <div className="space-y-1"><h4 className="font-semibold text-white">Risks and assumptions</h4><ul className="max-w-prose list-disc space-y-1 pl-6 marker:text-surface-400">{data.plan.risks.map((risk, index) => <li key={index} className="break-words">{risk}</li>)}</ul></div>}
      {(data.plan.changes || []).length > 0 && <div className="space-y-1">
        <h4 className="font-semibold text-white">File scope</h4>
        <ul className="space-y-1">{data.plan.changes.map(change => {
          const file = counts.get(change.path);
          return <li key={change.path} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
            <span className={`${codeClass} min-w-0 break-all text-white`}>{change.path}</span>
            <span className="text-surface-400">{change.action}</span>
            {file && <DiffCounts additions={file.additions} deletions={file.deletions} />}
          </li>;
        })}</ul>
      </div>}
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <Fact label="Approval digest (exact plan)" wide><Digest value={data.plan_sha256} label="approval digest" /></Fact>
        <Fact label="Prompt instruction digest"><Digest value={data.plan.instruction_sha256} label="prompt instruction digest" /></Fact>
        <Fact label="Response schema digest"><Digest value={data.plan.response_schema_sha256} label="response schema digest" /></Fact>
        {/* Newer servers: the base rules always come first in the system text, then standards, then the instruction. */}
        {data.plan.base_layer_sha256 && <Fact label={`Builder base rules digest${data.plan.base_layer_version ? ` (${data.plan.base_layer_version})` : ''}`}>
          <Digest value={data.plan.base_layer_sha256} label="Builder base rules digest" />
        </Fact>}
        {/* The sha256 of the L1 text sent with this call, not of standards/checklist.json ("Checklist sha256"). */}
        {data.plan.standards_sha256 && <Fact label={`Standards layer (L1) digest${data.plan.standards_version ? ` (${data.plan.standards_version})` : ''}`}>
          <Digest value={data.plan.standards_sha256} label="standards layer (L1) digest" />
        </Fact>}
        {data.plan.composed_system_sha256 && <Fact label="Composed system text digest"><Digest value={data.plan.composed_system_sha256} label="composed system text digest" /></Fact>}
        {data.plan.task_plan_sha256 && <Fact label="Approved task plan digest (server copy sent to the model)"><Digest value={data.plan.task_plan_sha256} label="approved task plan digest" /></Fact>}
        {data.plan.story_packet_sha256 && <Fact label="Story context packet digest (server copy sent to the model)"><Digest value={data.plan.story_packet_sha256} label="story context packet digest" /></Fact>}
        {dataUse && <Fact label="Model data use" wide>{dataUse}</Fact>}
      </dl>
      {uncitedCriteriaText(data.story_checks) && <p role="note" className={`max-w-prose ${toneText.warning}`}>{uncitedCriteriaText(data.story_checks)}</p>}
      {data.plan_approval && <p className="break-words">
        Plan approved by account <span className="break-all">{data.plan_approval.actor_id}</span> at <time dateTime={data.plan_approval.at}>{formatWhen(data.plan_approval.at)}</time> (authenticated owner action, not independent review).
        {!!data.plan_approval.acknowledged_flags?.length && <> Flags acknowledged at approval: <span className={codeClass}>{data.plan_approval.acknowledged_flags.join(', ')}</span>.</>}
      </p>}
    </section> : <PlanEmptyState status={run.status} />}
    {(data.plan || shownHonesty) && <HonestyChecks honesty={shownHonesty} ticked={ticked} onTick={onTick} canAcknowledge={canAcknowledge} acknowledged={acknowledged} />}
    <p className="max-w-prose rounded-lg border border-surface-700 bg-surface-800/50 px-3 py-2 text-surface-200">
      {executed ? 'This approved plan was materialised in an isolated workspace. Exit codes and logs are in Tests.' : run.status === 'running' ? 'Isolated execution is in progress; no command result is recorded yet.' : NOT_EXECUTED}
    </p>
    {attempts.length > 0 && <details className="group rounded-lg border border-surface-700 p-3" open={!!data.failure}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-white [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-surface-400 transition-transform group-open:rotate-90" />Model planning attempts ({attempts.length})
      </summary>
      <ol className="mt-3 space-y-2">{attempts.map((item, index) => {
        // Tokens and the reported model; a Claude or OpenAI call's record adds its summary (WS16).
        const facts = attemptFacts(item);
        return <li key={`${item.at}:${index}`} className="break-words">
          <span className="font-medium text-white">Attempt {item.attempt ?? '?'}</span>{', '}<time dateTime={item.at}>{formatWhen(item.at)}</time>{': '}{item.outcome.replace(/_/g, ' ')}
          {facts.length > 0 && <span className="text-surface-300"> ({facts.join(', ')})</span>}
          {describeFailure(item.details).map(line => <span key={line} className="block pl-4 text-surface-300">{line}</span>)}
        </li>;
      })}</ol>
    </details>}
  </div>;
}

/** One command's row: the recorded summary, kind, duration and evidence origin, aligned. */
function ResultRow({ result }: { result: CodingResult }) {
  const passed = result.status === 'passed';
  const tone = resultTone(result);
  const duration = durationText(result.duration_seconds);
  const container = isContainerRun(result);
  const counts = testCountsText(result.test_counts);
  return <details open={!passed} className="group border-b border-surface-800 last:border-b-0">
    <summary className="grid cursor-pointer list-none grid-cols-[1rem_minmax(0,1fr)] items-baseline gap-x-2 gap-y-0.5 px-3 py-2 hover:bg-surface-800/40 sm:grid-cols-[1rem_minmax(0,1fr)_4.5rem_4.5rem_minmax(8rem,11rem)] [&::-webkit-details-marker]:hidden">
      <ChevronRight aria-hidden="true" className="h-4 w-4 self-center text-surface-400 transition-transform group-open:rotate-90" />
      <span className={`${codeClass} min-w-0 break-all font-semibold ${tone === 'neutral' ? 'text-white' : toneText[tone]}`}>{result.id}: {result.status} · exit code {result.exit_code ?? 'unavailable'}</span>
      <span className="col-start-2 text-surface-300 sm:col-start-auto"><span className="sr-only">Kind: </span>{result.kind}</span>
      <span className="col-start-2 tabular-nums text-surface-300 sm:col-start-auto"><span className="sr-only">Duration: </span>{duration ?? 'not recorded'}</span>
      <span className={`col-start-2 min-w-0 break-words sm:col-start-auto ${container ? 'text-surface-200' : 'text-surface-300'}`}>
        <span className="sr-only">Evidence origin: </span>{originText(result.evidence_origin)}{!container && <span className="text-surface-400"> (stand-in)</span>}
      </span>
    </summary>
    <div className="space-y-2 px-3 pb-3 pl-9">
      <div className="overflow-hidden rounded-lg border border-[#2B3138]">
        <div className={terminalBar}><span className="min-w-0 break-all">$ {argvText(result.argv)}</span><ExitBadge result={result} /></div>
        <pre aria-label={`${result.id} standard output`} className={terminalBody}>{result.stdout || '(empty stdout)'}</pre>
        <div className={terminalBar}><span>stderr</span></div>
        <pre aria-label={`${result.id} standard error`} className={terminalBody}>{result.stderr || '(empty stderr)'}</pre>
      </div>
      {result.termination_reason && <p className="text-rose-300">Stopped: {result.termination_reason}</p>}
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-surface-300">
        <div className="flex gap-1.5"><dt className={factLabelClass}>Container removed</dt><dd>{result.container_removed ? 'yes' : 'not confirmed'}</dd></div>
        <div className="flex gap-1.5"><dt className={factLabelClass}>Output truncated</dt><dd>{result.output_truncated ? 'yes' : 'no'}</dd></div>
        <div className="flex gap-1.5"><dt className={factLabelClass}>Secrets redacted</dt><dd>{result.output_secret_redacted ? 'yes' : 'no'}</dd></div>
        {counts && <div className="flex gap-1.5"><dt className={factLabelClass}>Test counts</dt><dd>{counts}</dd></div>}
        {result.workspace === 'baseline' && <div className="flex gap-1.5"><dt className={factLabelClass}>Workspace</dt><dd>baseline (the pinned source before the change)</dd></div>}
        {result.image && <div className="flex min-w-0 gap-1.5"><dt className={factLabelClass}>Image</dt><dd className={`${codeClass} min-w-0 break-all`}>{result.image}</dd></div>}
      </dl>
    </div>
  </details>;
}

/** Tests tab: actual command results with exit codes, then the approved command scope. */
export function CodingTestsPanel({ run }: { run: CodingRun }) {
  const data = run.details;
  const results = data.execution?.commands || [];
  const versions = Object.entries(data.execution?.toolchain_versions || {});
  const container = allContainerRuns(results);
  return <div className="space-y-5 text-sm">
    <section aria-label="Execution evidence" className="space-y-3">
      <h3 className="text-base font-semibold text-white">Execution evidence</h3>
      {!results.length && <p className="text-surface-300">{run.status === 'running' ? 'Isolated execution is in progress; results appear here when the commands finish.' : NOT_EXECUTED}</p>}
      {results.length > 0 && !container && <p className="flex max-w-prose gap-2 rounded-lg border border-surface-700 bg-surface-800/50 px-3 py-2 text-surface-200">
        <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-surface-400" />
        <span>Recorded by: {originsOf(results).join(', ')}. These results are not container evidence, so they are shown without pass or fail colours.</span>
      </p>}
      {versions.length > 0 && <p>Recorded toolchain versions: {versions.map(([language, version]) => `${language} ${version}`).join(', ')}{!container && results.length > 0 ? ' (as reported by the runner named above)' : ''}</p>}
      {results.length > 0 && <div className="overflow-hidden rounded-lg border border-surface-800">
        <p aria-hidden="true" className="hidden grid-cols-[1rem_minmax(0,1fr)_4.5rem_4.5rem_minmax(8rem,11rem)] gap-x-2 border-b border-surface-800 bg-surface-800/40 px-3 py-1.5 text-surface-400 sm:grid">
          <span /><span>Command and result</span><span>Kind</span><span>Time</span><span>Evidence origin</span>
        </p>
        {results.map((result, index) => <ResultRow key={`${result.id}:${index}`} result={result} />)}
      </div>}
    </section>
    <section className="space-y-2" aria-label="Fixed test commands">
      <h3 className="text-base font-semibold text-white">Approved command scope</h3>
      <p className="text-surface-300">Commands are selected by the repository operator. Generated text cannot add commands.</p>
      {!data.commands.length && <p className="text-surface-300">No fixed commands recorded.</p>}
      <ul className="divide-y divide-surface-800 rounded-lg border border-surface-800">{data.commands.map(command => <li key={command.id} className="space-y-1 p-3">
        <p className="flex flex-wrap items-baseline gap-x-3"><span className={`${codeClass} font-semibold text-white`}>{command.id}</span><span className="text-surface-300">{command.kind}, {command.timeout_seconds} s limit</span></p>
        <code className={`${codeClass} block break-all text-surface-300`}>{JSON.stringify(command.argv)}</code>
      </li>)}</ul>
    </section>
  </div>;
}

/** Evidence tab: identity and digests, the pinned source context and external handoff status. */
export function CodingEvidence({ run }: { run: CodingRun }) {
  const data = run.details;
  const files = Object.entries(data.snapshot.files || {});
  // A Claude or OpenAI plan's model-call record (WS16); empty for Gemini, older servers and runs before a plan.
  const callLines = modelCallLines(data.model_call);
  // A stacked story run (WS15 step B, A-20): its base in words, each stacked story with its run; null otherwise.
  const stackText = stackRunText(data.snapshot.stack);
  const handoffs: [string, string][] = [
    ['PARIKSHAK validation', data.independent_validation.status],
    ['BUCKET canonical evidence', data.canonical_evidence.status],
    ['SETU closure', data.pmc_closure],
  ];
  return <div className="space-y-5 text-sm">
    <section aria-label="Run metadata">
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <Fact label="Agent"><span className={codeClass}>{data.agent.id}</span>, version {data.agent.version}</Fact>
        <Fact label="Model (declared)"><span className={codeClass}>{data.model.provider}/{data.model.model}</span>, version {data.model.version}</Fact>
        <Fact label="Provider-reported model">{data.resolved_model || 'Not reported'}</Fact>
        {callLines.length > 0 && <Fact label="Model call" wide><span data-testid="coding-model-call" className="block space-y-0.5">{callLines.map(line => <span key={line} className="block">{line}</span>)}</span></Fact>}
        <Fact label="Model attempts"><span className="tabular-nums">{data.model_attempts} of {data.assignment.model_attempt_budget}</span></Fact>
        <Fact label="Tokens"><span className="tabular-nums">{data.tokens_used ?? 'Not reported'}</span></Fact>
        <Fact label="Cost"><span className="tabular-nums">{data.cost ?? 'Not reported'}</span></Fact>
        <Fact label="Repository commit"><span className={`${codeClass} break-all`}>{data.snapshot.commit}</span></Fact>
        <Fact label="Detected source languages">{[...new Set(Object.values(data.snapshot.detected_languages || {}))].join(', ') || 'Not classified'}</Fact>
        <Fact label="State">{codingStatus(run.status)}</Fact>
        <Fact label="Isolation runtime">{data.runtime_class || 'Not recorded'}</Fact>
        <Fact label="Operator policy digest" wide><Digest value={data.policy_sha256} label="operator policy digest" /></Fact>
        <Fact label="Source snapshot digest" wide><Digest value={data.snapshot.sha256} label="source snapshot digest" /></Fact>
        {stackText && <Fact label="Stacked base" wide>{stackText}</Fact>}
        {stackText && data.plan?.stack_sha256 && <Fact label="Stack digest" wide><Digest value={data.plan.stack_sha256} label="stack digest" /></Fact>}
      </dl>
    </section>
    <details className="group rounded-lg border border-surface-700 p-3">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-white [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-surface-400 transition-transform group-open:rotate-90" />Inspected repository context ({files.length} files)
      </summary>
      <p className="my-3 text-surface-300">{stackText ? STACKED_CONTEXT_NOTE : 'Pinned source only. Repository content is untrusted input.'}</p>
      {files.map(([name, content]) => <details key={name} className="my-2">
        <summary className={`${codeClass} cursor-pointer break-all`}>{name}</summary>
        <pre className="ide-terminal mt-2 max-h-96 overflow-auto">{content}</pre>
      </details>)}
    </details>
    <section aria-label="External handoffs" className="space-y-2">
      <h3 className={paneTitleClass}>External handoffs</h3>
      <ul className="space-y-1.5">{handoffs.map(([name, status]) => <li key={name} className="flex flex-wrap items-center gap-x-2">
        <HolderMarker state="outside" size="dot" />
        <span className="font-medium text-surface-100">{name}</span>
        <span className="text-surface-300">{status.replace(/_/g, ' ')}, outside Builder</span>
      </li>)}</ul>
      <p className="text-surface-300">Local review does not replace PARIKSHAK validation or close a SETU assignment.</p>
    </section>
  </div>;
}
