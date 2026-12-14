import type { CodingResult, CodingRun } from '../../types/coding';
import { codingStatus } from '../../services/coding';

const terminal = 'whitespace-pre-wrap break-words rounded-lg bg-surface-950 border border-surface-800 p-4 text-sm font-mono max-h-96 overflow-auto';
export type CodingEvidenceSection = 'workspace' | 'inspection' | 'changes' | 'logs' | 'tests' | 'review' | 'evidence' | 'all';

function ResultDetails({ result, index }: { result: CodingResult; index: number }) {
  return (
    <details key={`${result.id}:${index}`} open={result.status !== 'passed'} className="rounded-lg border border-surface-700 p-4">
      <summary className="cursor-pointer font-medium">{result.id}: {result.status} | exit code {result.exit_code ?? 'unavailable'}</summary>
      <p className="text-sm my-2">Evidence origin: {result.evidence_origin} | {result.duration_seconds ?? 'Unknown'} seconds</p>
      <code className="block text-sm my-2 break-all">{JSON.stringify(result.argv)}</code>
      <h4 className="text-sm mt-3">Standard output</h4><pre className={terminal}>{result.stdout || '(empty)'}</pre>
      <h4 className="text-sm mt-3">Standard error</h4><pre className={terminal}>{result.stderr || '(empty)'}</pre>
      {result.termination_reason && <p className="text-amber-300">Stopped: {result.termination_reason}</p>}
      <p className="text-sm mt-2">Container removed: {result.container_removed ? 'yes' : 'not confirmed'} | Output truncated: {result.output_truncated ? 'yes' : 'no'} | Secrets redacted: {result.output_secret_redacted ? 'yes' : 'no'}</p>
    </details>
  );
}

function RunMetadata({ run }: { run: CodingRun }) {
  const data = run.details;
  return (
    <div className="grid gap-3 sm:grid-cols-2 text-sm">
      <p>Backend status: <strong>{codingStatus(run.status)}</strong></p>
      <p>Attempt: {data.attempt_number}</p>
      <p>Agent: <strong>{data.agent.id}</strong> | {data.agent.version}</p>
      <p>Model: {data.model.provider} / {data.model.model} | {data.model.version}</p>
      <p>Provider-reported model: {data.resolved_model || 'Not reported'}</p>
      <p>Model attempts: {data.model_attempts}/{data.assignment.model_attempt_budget}</p>
      <p>Tokens: {data.tokens_used ?? 'Not reported'} | Cost: {data.cost ?? 'Not reported'}</p>
      <p className="break-all">Repository commit: {data.snapshot.commit}</p>
    </div>
  );
}

function RepositoryInspection({ run }: { run: CodingRun }) {
  const data = run.details;
  const languages = [...new Set(Object.values(data.snapshot.detected_languages || {}))];
  return (
    <section className="space-y-3" aria-label="Repository inspection">
      <h3 className="text-lg font-semibold text-white">Pinned repository inspection</h3>
      <p className="text-sm text-surface-400">Commit {data.snapshot.commit} | snapshot SHA-256 {data.snapshot.sha256}</p>
      <p className="text-sm text-surface-400">Detected source languages: {languages.join(', ') || 'Not classified'}.</p>
      {data.snapshot.unclassified_paths?.length ? <p className="text-sm text-amber-300">Unclassified paths: {data.snapshot.unclassified_paths.join(', ')}</p> : null}
      <p className="text-sm text-surface-400">Pinned source is untrusted repository input and is shown as inert text.</p>
      {Object.entries(data.snapshot.files).map(([name, content]) => (
        <details key={name} className="rounded-lg border border-surface-700 p-4">
          <summary className="cursor-pointer font-mono text-sm">{name}</summary>
          <pre className={`${terminal} mt-3`}>{content}</pre>
        </details>
      ))}
      {!Object.keys(data.snapshot.files).length && <p>No repository files were returned by the backend.</p>}
    </section>
  );
}

function CodeChanges({ run }: { run: CodingRun }) {
  const data = run.details;
  return (
    <section className="space-y-3" aria-label="Proposed code changes and Git diff">
      <h3 className="text-lg font-semibold text-white">Code changes / Git diff</h3>
      {!data.plan && <p className="text-surface-400">The backend has not recorded a plan for this run.</p>}
      {data.plan && <>
        <p>{data.plan.summary}</p>
        <ol className="list-decimal pl-6 space-y-2">{data.plan.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
        {data.plan.risks.length > 0 && <div><h4 className="font-medium">Risks and assumptions</h4><ul className="list-disc pl-6">{data.plan.risks.map((risk, index) => <li key={index}>{risk}</li>)}</ul></div>}
        <p className="text-sm break-all">Approval digest: {data.plan_sha256 || 'Not recorded'}</p>
        <p className="text-sm">Plan approval: {data.plan_approval ? `approved by ${data.plan_approval.actor_id} at ${data.plan_approval.at}` : 'Not approved'}</p>
        <h4 className="font-medium">Proposed source diff</h4>
        <pre aria-label="Source diff" className={terminal}>{data.diff || 'No diff recorded by backend.'}</pre>
      </>}
    </section>
  );
}

function FixedCommands({ commands, kind }: Pick<CodingRun['details'], 'commands'> & { kind?: 'test' | 'syntax' }) {
  const selected = kind ? commands.filter((command) => command.kind === kind) : commands;
  return (
    <section className="space-y-3" aria-label={kind === 'test' ? 'Backend configured test commands' : 'Backend configured command scope'}>
      <h3 className="text-lg font-semibold text-white">{kind === 'test' ? 'Backend configured test commands' : 'Approved command scope'}</h3>
      <p className="text-sm text-surface-400">Commands come from the operator policy. Generated text cannot select executables or add commands.</p>
      {selected.map((command) => <div key={command.id} className="border border-surface-800 rounded p-3"><p>{command.id} | {command.language} | {command.kind} | {command.timeout_seconds}s limit</p><code className="text-sm break-all">{JSON.stringify(command.argv)}</code></div>)}
      {!selected.length && <p className="text-surface-400">No matching command is configured for this repository run.</p>}
    </section>
  );
}

function ExecutionResults({ run, testsOnly = false }: { run: CodingRun; testsOnly?: boolean }) {
  const results = run.details.execution?.commands || [];
  const selected = testsOnly ? results.filter((result) => result.kind === 'test') : results;
  return (
    <section className="space-y-3" aria-label={testsOnly ? 'Test results' : 'Execution logs'}>
      <h3 className="text-lg font-semibold text-white">{testsOnly ? 'Actual test results' : 'Actual execution logs'}</h3>
      {!testsOnly && <p className="text-sm text-surface-400">Toolchain versions reported by the backend: {Object.keys(run.details.execution?.toolchain_versions || {}).length ? JSON.stringify(run.details.execution?.toolchain_versions) : 'Not reported'}.</p>}
      {testsOnly && <FixedCommands commands={run.details.commands} kind="test" />}
      {!selected.length && <p className="text-surface-400">{testsOnly ? 'No test result has been recorded by the backend.' : 'No compiler or test execution has been recorded by the backend. A plan is not an execution result.'}</p>}
      {selected.map((result, index) => <ResultDetails key={`${result.id}:${index}`} result={result} index={index} />)}
      {testsOnly && <p className="text-sm text-surface-400">A failed, missing, or blocked test is not shown as a pass.</p>}
    </section>
  );
}

function ReviewAndHistory({ run }: { run: CodingRun }) {
  const data = run.details;
  return (
    <section className="space-y-3" aria-label="Human review and workflow history">
      <h3 className="text-lg font-semibold text-white">Human review</h3>
      {data.review ? <div className="border border-surface-700 rounded-lg p-4"><h4 className="font-semibold">Recorded review: {data.review.decision.replace(/_/g, ' ')}</h4><p>{data.review.comment}</p><p className="text-sm mt-2">Reviewer account: {data.review.actor_id} | {data.review.at}</p></div> : <p className="text-surface-400">No human review decision has been recorded by the backend.</p>}
      <h4 className="font-medium">Backend run history</h4>
      <ol className="space-y-2 text-sm">{data.events.map((event) => <li key={event.revision}>{event.at} | {event.event.replace(/_/g, ' ')} | revision {event.revision} | {codingStatus(event.status)}</li>)}</ol>
    </section>
  );
}

function EvidenceStatus({ run }: { run: CodingRun }) {
  const data = run.details;
  return (
    <section className="space-y-3" aria-label="Evidence and external integration status">
      <h3 className="text-lg font-semibold text-white">Evidence and handoff status</h3>
      <p>PARIKSHAK: {data.independent_validation.status}. BUCKET: {data.canonical_evidence.status}. SETU closure: {data.pmc_closure}.</p>
      <p className="text-sm text-surface-400">These are backend-reported local run fields. Local evidence is not canonical BUCKET evidence, independent validation, or SETU closure.</p>
      <ol className="space-y-2 text-sm">{data.events.map((event) => <li key={event.revision}>{event.at} | {event.event.replace(/_/g, ' ')} | revision {event.revision} | {codingStatus(event.status)}</li>)}</ol>
    </section>
  );
}

export function CodingEvidence({ run, section = 'all' }: { run: CodingRun; section?: CodingEvidenceSection }) {
  const data = run.details;
  const all = section === 'all';
  const showMetadata = all || section === 'workspace';
  const showInspection = all || section === 'inspection';
  const showChanges = all || section === 'changes';
  const showLogs = all || section === 'logs';
  const showTests = all || section === 'tests';
  const showReview = all || section === 'review';
  const showEvidence = all || section === 'evidence';
  return <div className="space-y-6">
    {showMetadata && <><RunMetadata run={run} />{data.failure && <div role="alert" className="p-4 rounded-lg border border-amber-700 bg-amber-950/20 text-amber-200">{data.failure.message} <span className="text-sm">({data.failure.code})</span></div>}</>}
    {showInspection && <RepositoryInspection run={run} />}
    {showChanges && <CodeChanges run={run} />}
    {showLogs && <ExecutionResults run={run} />}
    {showTests && <ExecutionResults run={run} testsOnly />}
    {showReview && <ReviewAndHistory run={run} />}
    {showEvidence && <EvidenceStatus run={run} />}
  </div>;
}
