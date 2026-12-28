import { Bot, ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import type { CodingRun } from '../../types/coding';
import { modelCallLines } from '../models/modelText';
import { stackedSourceSuffix } from '../specs/stepB';
import { formatWhen, gateLabel, integrityView, registryTag, timelineItems } from './activity';
import { Digest } from './Digest';
import { allContainerRuns, originsOf } from './evidence';
import { blocksOf, findingFacts } from './honesty';
import { codeClass, paneTitleClass, toneText } from './ui';

/**
 * Compact execution state; the Tests & terminal tab holds the logs. Pass and fail colours only
 * for an actual container run: a test double's results stay neutral and name their origin.
 */
export function ExecutionSummary({ run }: { run: CodingRun }) {
  const results = run.details.execution?.commands || [];
  const failed = results.filter(item => item.status !== 'passed').length;
  const container = allContainerRuns(results);
  let text = 'Not executed';
  let tone: keyof typeof toneText = 'neutral';
  if (run.status === 'running') text = 'Isolated execution in progress';
  else if (results.length) {
    text = `${results.length} command${results.length === 1 ? '' : 's'}: ${results.length - failed} passed, ${failed} not passed`;
    tone = container ? (failed ? 'error' : 'success') : 'neutral';
  } else if (run.details.execution) { text = 'Execution stopped before any command result'; tone = 'error'; }
  return <section aria-label="Execution summary" className="space-y-1">
    <h3 className={paneTitleClass}>Execution</h3>
    <p className={`text-sm ${toneText[tone]}`}>{text}</p>
    {results.length > 0 && <p className="text-sm text-surface-300">Evidence origin: {originsOf(results).join(', ')}{container ? '' : ' (not container evidence)'}</p>}
  </section>;
}

const DOT = { error: 'bg-rose-500', success: 'bg-emerald-500', warning: 'bg-amber-500', neutral: 'bg-surface-400' } as const;

/** Run events and model calls in time order (bounded metadata only). */
export function RunTimeline({ run }: { run: CodingRun }) {
  const items = timelineItems(run);
  return <section aria-label="Run timeline" className="space-y-2">
    <h3 className={paneTitleClass}>Timeline</h3>
    {!items.length && <p className="text-sm text-surface-300">No events recorded.</p>}
    <ol className="relative space-y-3 border-l border-surface-700 pl-4">
      {items.map(item => <li key={item.key} className="relative text-sm">
        <span aria-hidden="true" className={`absolute -left-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface-900 ${DOT[item.tone]}`} />
        <p className={`font-medium ${item.tone === 'neutral' ? 'text-surface-100' : toneText[item.tone]}`}>{item.title}</p>
        <p className="tabular-nums text-surface-400"><time dateTime={item.at}>{formatWhen(item.at)}</time></p>
        {item.detail.map((line, index) => <p key={index} className="break-words text-surface-300">{line}</p>)}
      </li>)}
    </ol>
  </section>;
}

/**
 * details.integrity from the backend's test-integrity assessment; absent on older servers. Above
 * it, the honesty checks' blocks (details.honesty.block): findings for which Builder refuses the
 * plan, kept apart from the flags a person reads. The integrity texts are unchanged.
 */
export function IntegrityFlags({ run }: { run: CodingRun }) {
  const view = integrityView(run.details.integrity);
  const blocks = blocksOf(run.details.honesty);
  return <>
    {blocks.length > 0 && <section aria-label="Honesty blocks" className="space-y-2">
      <h3 className={`${paneTitleClass} flex items-center gap-2`}><ShieldX aria-hidden="true" className="h-4 w-4 text-rose-300" />Blocks</h3>
      <p className="text-sm text-surface-300">Builder refuses this plan because of these honesty checks. The Plan tab lists every check.</p>
      <ul className="space-y-1.5">
        {blocks.map((item) => {
          const where = findingFacts(item.finding).join(' · ');
          return <li key={item.key} className="rounded-md border border-rose-800 bg-rose-950/30 px-2.5 py-1.5 text-sm text-rose-200">
            <span className="font-medium">{item.label}</span> <span className={codeClass}>({item.finding.code})</span>
            {where && <span className={`${codeClass} block break-all`}>{where}</span>}
          </li>;
        })}
      </ul>
    </section>}
    <IntegrityAssessment view={view} />
  </>;
}

function IntegrityAssessment({ view }: { view: ReturnType<typeof integrityView> }) {
  return <section aria-label="Integrity assessment" className="space-y-2">
    <h3 className={`${paneTitleClass} flex items-center gap-2`}>
      {view.flags.length ? <ShieldAlert aria-hidden="true" className="h-4 w-4 text-amber-300" /> : <ShieldCheck aria-hidden="true" className="h-4 w-4 text-surface-400" />}
      Integrity flags
    </h3>
    {view.state === 'absent' && <p className="text-sm text-surface-300">Not reported by this server version. No integrity result is assumed.</p>}
    {view.state === 'pending' && <p className="text-sm text-surface-300">Assessed once a plan is proposed. No integrity result is assumed before that.</p>}
    {/* A static heuristic over the proposed text: never shown as a verified outcome. */}
    {view.state === 'reported' && !view.flags.length && <p className="text-sm text-surface-200">No integrity flags raised for the proposed changes.</p>}
    {view.flags.length > 0 && <ul className="space-y-1.5">
      {view.flags.map((flag, index) => <li key={`${flag.code}:${index}`} className="rounded-md border border-amber-800 bg-amber-950/30 px-2.5 py-1.5 text-sm text-amber-200">
        <span className="font-medium">{flag.label}</span> <span className={codeClass}>({flag.code})</span>
        {flag.detail && <span className={`${codeClass} block break-all`}>{flag.detail}</span>}
      </li>)}
    </ul>}
    {view.protectedChecked === false && <p className="text-sm text-amber-300">Protected paths were not checked (no protected list available), so the integrity gate cannot pass.</p>}
    {view.state === 'reported' && <p className="text-sm text-surface-300">
      Integrity gate: <span className={`font-semibold ${view.gate === 'fail' ? 'text-amber-300' : 'text-surface-100'}`}>{gateLabel(view.gate)}</span>.
      {' '}This is the integrity check only. Reward eligibility also requires actual container execution and an execution verdict; it is decided in the evaluation dataset, not here. No training is performed.
    </p>}
    {view.method && <p className="text-sm text-surface-300">Method: {view.method}; evidence for a reviewer, not proof of intent.</p>}
  </section>;
}

/**
 * What steered the run: agent identity, model and pinned source. A Claude or OpenAI plan's
 * model-call record (WS16) adds its provider, key label, models, any fallback and, for the
 * labelled offline double, that no provider was called; a run without one renders as before.
 */
export function AgentIdentity({ run }: { run: CodingRun }) {
  const { agent, model, snapshot } = run.details;
  const callLines = modelCallLines(run.details.model_call);
  return <section aria-label="Agent identity" className="space-y-1.5 text-sm">
    <h3 className={`${paneTitleClass} flex items-center gap-2`}><Bot aria-hidden="true" className="h-4 w-4 text-surface-400" />Agent identity</h3>
    <p className="break-words"><span className={codeClass}>{agent.id}@{agent.version}</span> <span className="text-surface-300">({registryTag(agent.registry_status)})</span></p>
    {agent.builder_studio && <div className="space-y-0.5 text-surface-300">
      <p>Builder Studio version{agent.version_id ? <> <span className={`${codeClass} break-all`}>{agent.version_id}</span></> : null}</p>
      <p>Instruction digest: <Digest value={agent.instruction_sha256} label="agent instruction digest" /></p>
    </div>}
    {agent.instruction_version && <p className="text-surface-300">Instructions: <span className={codeClass}>{agent.instruction_version}</span></p>}
    <p className="text-surface-300">Supervisor: {agent.supervisor || 'Not recorded'}</p>
    <p className="break-words text-surface-300">Model: <span className={codeClass}>{model.provider}/{model.model}</span>, declared version {model.version}</p>
    <p className="break-words text-surface-300">Provider-reported model: {run.details.resolved_model || 'Not reported'}</p>
    {callLines.length > 0 && <div data-testid="activity-model-call" className="space-y-0.5">
      {callLines.map(line => <p key={line} className="break-words text-surface-300">{line}</p>)}
    </div>}
    <p className="break-all text-surface-300">Source: <span className={codeClass}>{run.details.assignment.repository_id}@{snapshot.commit.slice(0, 12)}{stackedSourceSuffix(snapshot.stack)}</span></p>
  </section>;
}
