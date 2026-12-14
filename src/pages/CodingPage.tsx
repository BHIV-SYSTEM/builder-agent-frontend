import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '../components/common/Button';
import { CodingEvidence } from '../components/editor/CodingEvidence';
import { useAuth } from '../context/AuthContext';
import { codingApi, codingStatus } from '../services/coding';
import type { CodingCapabilities, CodingEvidenceReport, CodingRun, CodingRunSummary } from '../types/coding';

const input = 'w-full rounded-lg border border-surface-700 bg-surface-950 px-3 py-2 text-base text-white focus:outline-none focus:ring-2 focus:ring-brand-500';
const panel = 'rounded-xl border border-surface-800 bg-surface-900/40 p-5 space-y-4';
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Request failed. Reload to check its outcome.';
const sections = ['create', 'workspace', 'inspection', 'changes', 'logs', 'tests', 'review', 'evidence'] as const;
type Section = typeof sections[number];
const titles: Record<Section, string> = {
  create: 'Create Coding Task',
  workspace: 'Agent Workspace',
  inspection: 'Repository Inspection',
  changes: 'Code Changes / Git Diff',
  logs: 'Execution Logs',
  tests: 'Test Results',
  review: 'Human Review',
  evidence: 'Evidence Reports',
};
const descriptions: Record<Section, string> = {
  create: 'Create a bounded manual development assignment using an operator-approved repository and backend model profile.',
  workspace: 'Follow the current backend run state through inspection, planning, approval, isolated execution and review.',
  inspection: 'Review the pinned repository snapshot returned by the backend before generating a plan.',
  changes: 'Inspect the backend plan and diff, then approve the exact plan digest before any candidate files are written.',
  logs: 'Review command output, errors, exit codes and cleanup information returned by the backend runner.',
  tests: 'Review actual fixed test command results recorded by the backend. Missing results remain missing.',
  review: 'Record a distinct human reviewer decision against the backend run and its observed results.',
  evidence: 'Fetch and export the backend evidence report for a selected run.',
};

function download(value: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function readStoredRun(userId: string) {
  try { return window.sessionStorage.getItem(`bhiv_coding:selected_run:${userId}`) || ''; }
  catch { return ''; }
}

function saveStoredRun(userId: string, runId: string) {
  try { window.sessionStorage.setItem(`bhiv_coding:selected_run:${userId}`, runId); }
  catch { /* URL selection remains available when session storage is unavailable. */ }
}

function toolchainLabel(status: string) {
  if (status === 'configured_not_execution_verified') return 'Configured; isolated execution not verified';
  if (status === 'blocked') return 'Blocked by backend';
  return status.replace(/_/g, ' ');
}

export function CodingPage() {
  const { user } = useAuth();
  const { section: routeSection } = useParams<{ section: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const view: Section = sections.includes(routeSection as Section) ? routeSection as Section : 'workspace';
  const [capabilities, setCapabilities] = useState<CodingCapabilities | null>(null);
  const [runs, setRuns] = useState<CodingRunSummary[]>([]);
  const [run, setRun] = useState<CodingRun | null>(null);
  const [report, setReport] = useState<CodingEvidenceReport | null>(null);
  const [error, setError] = useState('');
  const [reportError, setReportError] = useState('');
  const [busy, setBusy] = useState('');
  const [repositoryId, setRepositoryId] = useState('');
  const [modelId, setModelId] = useState('');
  const [reviewerId, setReviewerId] = useState('');
  const [scope, setScope] = useState<string[]>([]);
  const [taskRef, setTaskRef] = useState('');
  const [goal, setGoal] = useState('');
  const [criteria, setCriteria] = useState('');
  const [nonGoals, setNonGoals] = useState('No production access, deployments or dependency changes.');
  const [deadline, setDeadline] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [revisionGoal, setRevisionGoal] = useState('');
  const epoch = useRef(0);
  const operation = useRef(0);
  const selection = useRef(0);
  const reportRequest = useRef(0);
  const currentId = useRef<string | null>(null);
  const mounted = useRef(true);
  const selectedRunId = searchParams.get('run') || (user?.id ? readStoredRun(user.id) : '');
  const repository = capabilities?.repositories.find((item) => item.id === repositoryId);
  const owner = !!run && run.owner_id === user?.id;
  const reviewer = !!run && run.reviewer_id === user?.id && !owner;
  const runtimeAllowed = !!capabilities?.enabled && !capabilities.blockers.length;
  const executionAllowed = !!run && runtimeAllowed && run.details.commands.length > 0
    && run.details.commands.every((command) => capabilities?.toolchains.some(
      (toolchain) => toolchain.language === command.language && toolchain.status === 'execution_verified',
    ));

  const load = useCallback(async () => {
    const current = epoch.current;
    try {
      const next = await codingApi.capabilities();
      if (!mounted.current || current !== epoch.current) return;
      setCapabilities(next);
      const items = await codingApi.list();
      if (mounted.current && current === epoch.current) setRuns(items);
    } catch (failure) {
      if (mounted.current && current === epoch.current) setError(errorText(failure));
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    epoch.current += 1;
    currentId.current = null;
    setRun(null);
    setRuns([]);
    setError('');
    void load();
    return () => { mounted.current = false; epoch.current += 1; };
  }, [user?.id, load]);

  useEffect(() => {
    if (!selectedRunId || !user?.id) {
      currentId.current = null;
      setRun(null);
      return;
    }
    if (currentId.current === selectedRunId) return;
    const token = ++selection.current;
    currentId.current = selectedRunId;
    saveStoredRun(user.id, selectedRunId);
    setRun(null);
    setError('');
    void codingApi.get(selectedRunId).then((next) => {
      if (mounted.current && selection.current === token && currentId.current === selectedRunId) setRun(next);
    }).catch((failure: unknown) => {
      if (mounted.current && selection.current === token) {
        currentId.current = null;
        setError(errorText(failure));
      }
    });
  }, [selectedRunId, user?.id]);

  useEffect(() => {
    if (!run || (!['running', 'planning'].includes(run.status) && !['Generating plan', 'Executing commands'].includes(busy))) return;
    const id = run.id;
    const current = epoch.current;
    const timer = setInterval(() => {
      void codingApi.get(id).then((next) => {
        if (mounted.current && epoch.current === current && currentId.current === id) {
          setRun((previous) => previous && previous.revision > next.revision ? previous : next);
        }
      }).catch(() => { /* The explicit reload action reports request failures. */ });
    }, 1500);
    return () => clearInterval(timer);
  }, [run?.id, run?.status, busy]);

  useEffect(() => {
    if (view !== 'evidence' || !run) {
      setReport(null);
      setReportError('');
      return;
    }
    const token = ++reportRequest.current;
    setReport(null);
    setReportError('');
    void codingApi.evidence(run).then((value) => {
      if (mounted.current && reportRequest.current === token) setReport(value);
    }).catch((failure: unknown) => {
      if (mounted.current && reportRequest.current === token) setReportError(errorText(failure));
    });
    return () => { reportRequest.current += 1; };
  }, [view, run?.id, run?.revision]);

  function selectRun(id: string) {
    if (run?.id === id) {
      void refreshRun();
      return;
    }
    const token = ++selection.current;
    currentId.current = id;
    setRun(null);
    setError('');
    setReviewComment('');
    setRevisionGoal('');
    setReport(null);
    if (user?.id) saveStoredRun(user.id, id);
    setSearchParams({ run: id });
    void codingApi.get(id).then((next) => {
      if (mounted.current && selection.current === token && currentId.current === id) setRun(next);
    }).catch((failure: unknown) => {
      if (mounted.current && selection.current === token) {
        currentId.current = null;
        setError(errorText(failure));
      }
    });
  }

  async function refreshRun() {
    if (!run) return;
    setError('');
    try {
      const next = await codingApi.get(run.id);
      if (mounted.current && currentId.current === run.id) setRun(next);
    } catch (failure) { setError(errorText(failure)); }
  }

  async function act(label: string, request: () => Promise<CodingRun>) {
    const current = epoch.current;
    const action = ++operation.current;
    setBusy(label);
    setError('');
    try {
      const next = await request();
      if (!mounted.current || current !== epoch.current || action !== operation.current) return;
      currentId.current = next.id;
      setRun(next);
      setReport(null);
      if (user?.id) saveStoredRun(user.id, next.id);
      const nextSection = label === 'Creating task and inspecting repository' ? '/coding/inspection'
        : label === 'Generating plan' && next.status === 'awaiting_approval' ? '/coding/changes'
        : label === 'Approving exact plan' && next.status === 'approved' ? '/coding/logs'
        : label === 'Executing approved commands' ? '/coding/tests'
        : '';
      if (nextSection) navigate(`${nextSection}?run=${encodeURIComponent(next.id)}`);
      else if (searchParams.get('run') !== next.id) setSearchParams({ run: next.id });
      void load();
    } catch (failure) {
      if (mounted.current && current === epoch.current && action === operation.current) {
        setError(`${errorText(failure)} Reload to confirm the outcome. Retrying plan/run/intake reuses the saved request.`);
      }
    } finally {
      if (mounted.current && action === operation.current) setBusy('');
    }
  }

  async function exportDataset() {
    try { download(await codingApi.dataset(), 'coding-feedback.json'); }
    catch (failure) { setError(errorText(failure)); }
  }

  async function downloadReport() {
    if (!run) return;
    setReportError('');
    try {
      const value = await codingApi.evidence(run);
      setReport(value);
      download(value, `coding-${run.id}-evidence.json`);
    } catch (failure) { setReportError(errorText(failure)); }
  }

  const runPicker = view !== 'create' ? <section className={`${panel} !p-4`} aria-label="Selected run">
    <div className="flex flex-wrap items-center gap-3">
      <label className="min-w-64 flex-1">Selected coding run
        <select className={input} value={run?.id || selectedRunId} onChange={(event) => event.target.value && selectRun(event.target.value)}>
          <option value="">Select a backend run</option>
          {runs.map((item) => <option key={item.id} value={item.id}>{item.task_ref} | {codingStatus(item.status)}</option>)}
        </select>
      </label>
      {run && <p className="text-sm text-surface-300">{run.details.assignment.task_ref} | {codingStatus(run.status)} | revision {run.revision}</p>}
      {!run && selectedRunId && <p role="status" className="text-sm text-surface-400">Loading selected run from backend...</p>}
      <Button variant="outline" onClick={() => void refreshRun()} disabled={!run || !!busy}>Reload backend status</Button>
    </div>
  </section> : null;

  const capabilityPanel = capabilities ? <section className={panel} aria-label="Backend coding runtime capabilities">
    <div className="flex flex-wrap justify-between gap-3">
      <h2 className="text-lg font-semibold text-white">Backend-reported capabilities</h2>
      <Button variant="outline" onClick={() => { setError(''); void load(); }}>Refresh capabilities</Button>
    </div>
    {capabilities.agent && <p>Agent {capabilities.agent.id} | version {capabilities.agent.version} | supervisor {capabilities.agent.supervisor} | {capabilities.agent.registry_status.replace(/_/g, ' ')}</p>}
    <p>Coding Runtime gate: {capabilities.enabled ? 'enabled by backend configuration' : 'disabled by backend configuration'}. The frontend does not enable this gate.</p>
    {capabilities.blockers.map((item) => <p key={item.code} className="text-amber-300">{item.message}</p>)}
    <div>
      <h3 className="font-medium text-white">Language execution toolchains</h3>
      <p className="text-xs text-surface-400">These statuses come from the runtime capabilities API. Configured does not mean execution has been verified.</p>
      <div className="flex flex-wrap gap-3 mt-2">{capabilities.toolchains.map((tool) => <p key={tool.language} className="rounded border border-surface-700 px-3 py-2 text-sm">{tool.language}: {toolchainLabel(tool.status)}</p>)}</div>
    </div>
    <details><summary className="cursor-pointer">External platform handoff status</summary><ul className="grid sm:grid-cols-2 gap-2 mt-3 text-sm">{capabilities.integration_status.map((item) => <li key={item.component}>{item.component}: {item.status.replace(/_/g, ' ')} | live verified: {item.live_verified ? 'yes' : 'no'}</li>)}</ul></details>
    <p className="text-sm text-surface-400">The TransferFunds Decision Validator is a separate developer tool. Its status does not indicate that a SUM-SCRIPT language toolchain is available.</p>
  </section> : null;

  const runList = <section className={panel} aria-label="Backend coding runs">
    <h2 className="text-lg font-semibold text-white">Coding runs returned by backend</h2>
    {!runs.length && <p className="text-surface-400">The backend returned no visible coding runs.</p>}
    <div className="space-y-2">{runs.map((item) => <button key={item.id} onClick={() => selectRun(item.id)} className={`block w-full text-left border rounded-lg p-3 ${run?.id === item.id ? 'border-brand-500 bg-brand-950/30' : 'border-surface-700'}`}><span className="block font-medium break-words">{item.task_ref}</span><span className="text-sm text-surface-400">{codingStatus(item.status)} | revision {item.revision}</span></button>)}</div>
  </section>;

  const noRun = <section className={panel}><h2 className="text-lg font-semibold text-white">No coding run selected</h2><p className="text-surface-400">Select a run returned by the backend, or create a coding task first.</p><Link className="text-brand-300 underline" to="/coding/create">Create Coding Task</Link></section>;

  const reviewerPanel = run && reviewer && ['completed_pending_review', 'blocked', 'test_failed', 'timed_out'].includes(run.status) ? <div className="space-y-3 border-t border-surface-700 pt-4">
    <h3 className="text-lg font-semibold">Reviewer decision</h3>
    <p className="text-sm text-surface-400">This account is the distinct reviewer recorded by the backend assignment.</p>
    <label className="block">Review feedback<textarea minLength={3} maxLength={2000} className={input} value={reviewComment} onChange={(event) => setReviewComment(event.target.value)} /></label>
    <div className="flex flex-wrap gap-3">{(['accept', 'reject', 'request_revision'] as const).map((decision) => <Button key={decision} disabled={!!busy || reviewComment.trim().length < 3 || (decision === 'accept' && run.status !== 'completed_pending_review')} variant={decision === 'reject' ? 'danger' : 'outline'} onClick={() => void act('Recording human review', () => codingApi.review(run, decision, reviewComment))}>{decision === 'accept' ? 'Accept local result' : decision === 'reject' ? 'Reject' : 'Request revision'}</Button>)}</div>
    <p className="text-sm text-surface-400">Local review does not replace PARIKSHAK validation or close a SETU assignment.</p>
  </div> : null;

  const ownerRevision = run && owner && ['revision_requested', 'rejected', 'blocked', 'test_failed', 'timed_out', 'cancelled'].includes(run.status) ? <div className="border-t border-surface-700 pt-4 space-y-3">
    <label className="block">Revised assignment<textarea minLength={10} maxLength={6000} className={input} value={revisionGoal} onChange={(event) => setRevisionGoal(event.target.value)} /></label>
    <Button disabled={!!busy || revisionGoal.trim().length < 10} onClick={() => void act('Creating revised attempt', () => codingApi.revise(user!.id, run, revisionGoal))}>Create a new reviewed attempt</Button>
  </div> : null;

  return <div className="max-w-6xl mx-auto space-y-6 text-base text-surface-200">
    <header>
      <p className="text-sm text-brand-300">BHIV Coding Agent</p>
      <h1 className="text-2xl font-semibold text-white">{titles[view]}</h1>
      <p className="text-surface-400 mt-2">{descriptions[view]}</p>
      <p className="text-sm text-surface-500 mt-2 break-all">Authenticated account ID: {user?.id || 'Not available'}</p>
    </header>
    <div className="rounded-lg border border-amber-800 bg-amber-950/20 p-4 text-amber-200"><strong>Development coding workflow.</strong> Commands and run state come from the backend. The workspace cannot deploy code, approve its own work or close SETU assignments.</div>
    {error && <div role="alert" className="rounded-lg border border-red-700 bg-red-950/20 p-4 text-red-200">{error}</div>}
    {busy && <p role="status" className="text-brand-300">{busy}...</p>}
    {!capabilities && <p role="status">Loading backend coding capabilities...</p>}
    {capabilities && <>
      {view === 'create' && <>
        {capabilityPanel}
        <form className={panel} onSubmit={(event) => {
          event.preventDefault();
          if (!user || !repository || !deadline || !runtimeAllowed) return;
          void act('Creating task and inspecting repository', () => codingApi.create(user.id, { mode: 'manual_test', task_ref: taskRef, repository_id: repositoryId, model_profile_id: modelId, reviewer_id: reviewerId, goal, acceptance_criteria: criteria, non_goals: nonGoals, write_paths: scope, deadline: new Date(deadline).toISOString(), execution_budget_seconds: 90, model_attempt_budget: 2 }));
        }}>
          <h2 className="text-lg font-semibold text-white">Development assignment</h2>
          <p className="text-sm text-surface-400">This creates a manual development run through the backend API. No external PMC assignment or approval is inferred.</p>
          <label className="block">Manual development reference<input required maxLength={150} value={taskRef} onChange={(event) => setTaskRef(event.target.value)} className={input} placeholder="Approved development reference" /></label>
          <label className="block">Approved repository<select required className={input} value={repositoryId} onChange={(event) => {
            const next = capabilities.repositories.find((item) => item.id === event.target.value);
            setRepositoryId(event.target.value); setScope(next?.write_paths || []); setReviewerId(next?.reviewer_ids[0] || '');
          }}><option value="">Select repository</option>{capabilities.repositories.filter((item) => item.can_create).map((item) => <option key={item.id} value={item.id}>{item.name} | pinned {item.commit.slice(0, 12)}</option>)}</select></label>
          {repository && <div className="rounded border border-surface-700 p-3 space-y-2"><p className="font-medium">Repository command scope returned by backend</p>{repository.commands.map((command) => <p key={command.id} className="text-sm">{command.id} | {command.language} | {command.kind} | {command.timeout_seconds}s</p>)}<p className="text-xs text-surface-400">The selected repository's fixed commands determine which available languages can run.</p></div>}
          <label className="block">Backend model profile<select required className={input} value={modelId} onChange={(event) => setModelId(event.target.value)}><option value="">Select provider/model</option>{capabilities.models.map((model) => <option key={model.id} value={model.id} disabled={!model.configured}>{model.provider} / {model.model} | {model.version}{model.configured ? '' : ' | not configured'}</option>)}</select></label>
          <p className="text-sm text-surface-400">Profiles and credentials are configured by the backend operator. Provider keys never belong in this form.</p>
          <label className="block">Distinct reviewer account<select required className={input} value={reviewerId} onChange={(event) => setReviewerId(event.target.value)}><option value="">Select approved reviewer</option>{repository?.reviewer_ids.map((id) => <option key={id} value={id}>{id}</option>)}</select></label>
          {repository && <fieldset className="space-y-2"><legend>Allowed write paths</legend>{repository.write_paths.map((name) => <label key={name} className="flex items-center gap-3 text-sm"><input type="checkbox" checked={scope.includes(name)} onChange={(event) => setScope((current) => event.target.checked ? [...current, name] : current.filter((path) => path !== name))} />{name}</label>)}</fieldset>}
          <label className="block">Assignment<textarea required minLength={10} maxLength={6000} rows={3} className={input} value={goal} onChange={(event) => setGoal(event.target.value)} /></label>
          <label className="block">Acceptance criteria<textarea required minLength={5} maxLength={3000} rows={2} className={input} value={criteria} onChange={(event) => setCriteria(event.target.value)} /></label>
          <label className="block">Out of scope<textarea required maxLength={2000} rows={2} className={input} value={nonGoals} onChange={(event) => setNonGoals(event.target.value)} /></label>
          <label className="block">Deadline (your local time)<input required type="datetime-local" className={input} value={deadline} onChange={(event) => setDeadline(event.target.value)} /></label>
          <p className="text-sm text-surface-400">The assignment records at most two model attempts and 90 seconds of requested execution, subject to backend policy caps.</p>
          {!runtimeAllowed && <p className="text-amber-300">Task creation is unavailable because the backend reports the runtime disabled or blocked. The frontend does not open the gate.</p>}
          <Button type="submit" disabled={!!busy || !runtimeAllowed || !scope.length}>Create task and inspect repository</Button>
        </form>
      </>}

      {view === 'workspace' && <>
        {capabilityPanel}
        <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.8fr)] gap-6">
          {runList}
          <section className={panel} aria-label="Current agent workspace state">
            <h2 className="text-lg font-semibold text-white">Current run state</h2>
            {run ? <>
              <p className="text-xl font-semibold">{run.details.assignment.task_ref}</p>
              <p>Backend status: <strong>{codingStatus(run.status)}</strong> | revision {run.revision}</p>
              <p>{run.details.assignment.goal}</p>
              <CodingEvidence run={run} section="workspace" />
              <div className="flex flex-wrap gap-2">
                {run.status === 'inspected' && <Link className="text-brand-300 underline" to="/coding/inspection">Review repository snapshot</Link>}
                {run.status === 'awaiting_approval' && <Link className="text-brand-300 underline" to="/coding/changes">Review plan and approval</Link>}
                {run.status === 'approved' && <Link className="text-brand-300 underline" to="/coding/logs">Open execution logs</Link>}
                {['completed_pending_review', 'test_failed', 'timed_out'].includes(run.status) && <Link className="text-brand-300 underline" to="/coding/review">Open human review</Link>}
                <Link className="text-brand-300 underline" to="/coding/evidence">Open evidence report</Link>
              </div>
            </> : noRun}
          </section>
        </div>
        {runs.length > 0 && <section className={panel}><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-surface-400">The list above is returned by the authenticated coding runs API.</p><Button variant="outline" onClick={() => void exportDataset()}>Export backend feedback dataset</Button></div></section>}
      </>}

      {view !== 'create' && <>
        {runPicker}
        {!run && !selectedRunId && noRun}
        {selectedRunId && !run && <p role="status">Loading the selected run from the backend...</p>}
      </>}

      {view === 'inspection' && run && <section className={panel}>
        <CodingEvidence run={run} section="inspection" />
        {owner && ['inspected', 'blocked'].includes(run.status) && !run.details.execution && <div className="space-y-2"><p className="text-sm text-surface-400">Plan generation uses the backend model profile and server-controlled scope.</p><Button disabled={!!busy || !runtimeAllowed} onClick={() => void act('Generating plan', () => codingApi.plan(user!.id, run))}>Generate implementation plan</Button>{!runtimeAllowed && <p className="text-sm text-amber-300">Plan generation is unavailable while the backend reports the runtime disabled or blocked.</p>}</div>}
        {run.status === 'awaiting_approval' && <Link className="text-brand-300 underline" to="/coding/changes">Continue to Code Changes / Git Diff</Link>}
      </section>}

      {view === 'changes' && run && <section className={panel}>
        <CodingEvidence run={run} section="changes" />
        {owner && run.status === 'awaiting_approval' && <div className="space-y-2 border-t border-surface-700 pt-4"><p className="text-amber-200">Human approval is required before candidate files are materialized.</p><Button disabled={!!busy || !run.details.plan_sha256} onClick={() => void act('Approving exact plan', () => codingApi.approve(run))}>Approve this exact plan and file scope</Button></div>}
        {run.status === 'approved' && <Link className="text-brand-300 underline" to="/coding/logs">Continue to isolated execution</Link>}
      </section>}

      {view === 'logs' && run && <section className={panel}>
        {owner && ['approved', 'running'].includes(run.status) && <div className="space-y-2"><p className="text-sm text-surface-400">The backend executes only its fixed repository command policy in the configured isolated runtime.</p><Button disabled={!!busy || !executionAllowed} onClick={() => void act('Executing approved commands', () => codingApi.execute(user!.id, run))}>Run approved changes and tests</Button>{!runtimeAllowed && <p className="text-sm text-amber-300">Execution is unavailable because backend capabilities report the runtime disabled or blocked.</p>}{runtimeAllowed && !executionAllowed && <p className="text-sm text-amber-300">Execution stays blocked because the backend has not reported an execution-verified toolchain for every fixed command in this run.</p>}</div>}
        <CodingEvidence run={run} section="logs" />
      </section>}

      {view === 'tests' && run && <section className={panel}><CodingEvidence run={run} section="tests" /></section>}

      {view === 'review' && run && <section className={panel}>
        <CodingEvidence run={run} section="review" />
        {reviewerPanel}
        {!reviewer && <p className="text-sm text-surface-400">Review controls are available only to the distinct reviewer account recorded for this run.</p>}
        {ownerRevision}
      </section>}

      {view === 'evidence' && run && <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold text-white">Backend evidence report</h2><Button onClick={() => void downloadReport()} disabled={!!busy}>Fetch and download report</Button></div>
        {reportError && <p role="alert" className="text-rose-300">{reportError}</p>}
        {!report && !reportError && <p role="status" className="text-surface-400">Loading the report from the backend...</p>}
        {report && <div className="grid gap-2 sm:grid-cols-2 text-sm"><p>Schema: {report.schema_version}</p><p>Canonical evidence: {report.canonical ? 'yes' : 'no'}</p><p>Destination: {report.destination}</p><p>Run: {report.run.id} | revision {report.run.revision} | {codingStatus(report.run.status)}</p><p className="break-all sm:col-span-2">Report SHA-256: {report.sha256}</p><p className="break-all sm:col-span-2">Review target SHA-256: {report.review_target_sha256}</p></div>}
        <CodingEvidence run={run} section="evidence" />
        <div className="border-t border-surface-700 pt-4"><Button variant="outline" onClick={() => void exportDataset()} disabled={!runs.length}>Export backend feedback dataset</Button><p className="mt-2 text-sm text-surface-400">Dataset export contains observed backend run records only. It does not claim validated learning or training.</p></div>
      </section>}
    </>}
  </div>;
}
