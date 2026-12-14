import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../components/common/Button';
import { CodingEvidence } from '../components/editor/CodingEvidence';
import { SumScriptValidator } from '../components/editor/SumScriptValidator';
import { useAuth } from '../context/AuthContext';
import { codingApi, codingStatus } from '../services/coding';
import type { CodingCapabilities, CodingRun, CodingRunSummary } from '../types/coding';

const input = 'w-full rounded-lg border border-surface-700 bg-surface-950 px-3 py-2 text-base text-white focus:outline-none focus:ring-2 focus:ring-brand-500';
const panel = 'rounded-xl border border-surface-800 bg-surface-900/40 p-5 space-y-4';
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Request failed. Reload to check its outcome.';

function download(value: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CodingPage() {
  const { user } = useAuth();
  const [capabilities, setCapabilities] = useState<CodingCapabilities | null>(null);
  const [runs, setRuns] = useState<CodingRunSummary[]>([]);
  const [run, setRun] = useState<CodingRun | null>(null);
  const [error, setError] = useState('');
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
  const currentId = useRef<string | null>(null);
  const mounted = useRef(true);
  const repository = capabilities?.repositories.find(item => item.id === repositoryId);
  const owner = !!run && run.owner_id === user?.id;
  const reviewer = !!run && run.reviewer_id === user?.id && !owner;

  const load = useCallback(async () => {
    const current = epoch.current;
    try {
      const next = await codingApi.capabilities();
      if (!mounted.current || current !== epoch.current) return;
      setCapabilities(next);
      if (next.repositories.length) {
        const items = await codingApi.list();
        if (mounted.current && current === epoch.current) setRuns(items);
      }
    } catch (failure) { if (mounted.current && current === epoch.current) setError(errorText(failure)); }
  }, []);

  useEffect(() => {
    mounted.current = true;
    epoch.current += 1; currentId.current = null;
    setRun(null); setRuns([]); setError('');
    void load();
    return () => { mounted.current = false; epoch.current += 1; };
  }, [user?.id, load]);

  useEffect(() => {
    if (!run || (!['running', 'planning'].includes(run.status) && !['Generating plan', 'Executing commands'].includes(busy))) return;
    const id = run.id;
    const current = epoch.current;
    const timer = setInterval(() => {
      void codingApi.get(id).then(next => {
        if (mounted.current && epoch.current === current && currentId.current === id) setRun(previous => previous && previous.revision > next.revision ? previous : next);
      }).catch(() => { /* the explicit request/reload reports failures */ });
    }, 1500);
    return () => clearInterval(timer);
  }, [run?.id, run?.status, busy]);

  async function selectRun(id: string) {
    const current = ++epoch.current;
    currentId.current = id; setRun(null); setError(''); setReviewComment(''); setRevisionGoal('');
    try {
      const next = await codingApi.get(id);
      if (mounted.current && current === epoch.current) setRun(next);
    } catch (failure) { if (mounted.current && current === epoch.current) setError(errorText(failure)); }
  }

  async function act(label: string, request: () => Promise<CodingRun>) {
    const current = epoch.current;
    const action = ++operation.current;
    setBusy(label); setError('');
    try {
      const next = await request();
      if (!mounted.current || current !== epoch.current || action !== operation.current) return;
      currentId.current = next.id;
      setRun(next);
      void load();
    } catch (failure) {
      if (mounted.current && current === epoch.current && action === operation.current) setError(errorText(failure) + ' Reload to confirm the outcome. Retrying plan/run/intake reuses the saved request.');
    } finally {
      if (mounted.current && action === operation.current) setBusy('');
    }
  }

  async function exportData(kind: 'evidence' | 'dataset') {
    try {
      const value = kind === 'dataset' ? await codingApi.dataset() : run && await codingApi.evidence(run);
      if (value) download(value, kind === 'dataset' ? 'coding-feedback.json' : `coding-${run?.id}.json`);
    } catch (failure) { setError(errorText(failure)); }
  }

  return <div className="max-w-6xl mx-auto space-y-6 text-base text-surface-200">
    <header><h1 className="text-2xl font-semibold text-white">Coding Runtime</h1><p className="text-surface-400 mt-2">Inspect approved source, review a plan, run isolated tests and submit the result for review.</p><p className="text-sm text-surface-500 mt-2 break-all">Your account ID: {user?.id}</p></header>
    <div className="rounded-lg border border-amber-800 bg-amber-950/20 p-4 text-amber-200"><strong>Development test workflow.</strong> BHIV platform handoffs are pending. This workspace cannot deploy code, approve its own work or close SETU assignments.</div>
    {error && <div role="alert" className="rounded-lg border border-red-700 bg-red-950/20 p-4 text-red-200">{error}</div>}
    {busy && <p role="status" className="text-brand-300">{busy}…</p>}
    {!capabilities && <p role="status">Loading server capabilities…</p>}
    {capabilities && <>
      <section className={panel} aria-label="Runtime configuration">
        <div className="flex flex-wrap justify-between gap-3"><h2 className="text-lg font-semibold text-white">Available capabilities</h2><Button variant="outline" onClick={() => { setError(''); void load(); }}>Refresh capabilities</Button></div>
        {capabilities.agent && <p>{capabilities.agent.id} · version {capabilities.agent.version} · supervisor {capabilities.agent.supervisor}</p>}
        <p>Runtime enabled: {capabilities.enabled ? 'yes' : 'no'}. Toolchain configuration alone does not prove a successful execution.</p>
        {capabilities.blockers.map(item => <p key={item.code} className="text-amber-300">{item.message}</p>)}
        <div className="flex flex-wrap gap-3">{capabilities.toolchains.map(tool => <p key={tool.language} className="rounded border border-surface-700 px-3 py-2 text-sm">{tool.language}: {tool.status.replace(/_/g, ' ')}</p>)}</div>
        <details><summary className="cursor-pointer">BHIV integration status</summary><ul className="grid sm:grid-cols-2 gap-2 mt-3 text-sm">{capabilities.integration_status.map(item => <li key={item.component}>{item.component}: {item.status.replace(/_/g, ' ')}</li>)}</ul></details>
      </section>
      <SumScriptValidator key={user?.id || 'anonymous'} runtimeEnabled={capabilities.enabled} status={capabilities.sumscript_validator?.status} liveVerified={capabilities.sumscript_validator?.live_verified} />
      <div className="grid lg:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)] gap-6">
        <form className={panel} onSubmit={event => {
          event.preventDefault();
          if (!user || !repository || !deadline) return;
          void act('Inspecting repository', () => codingApi.create(user.id, { mode: 'manual_test', task_ref: taskRef, repository_id: repositoryId, model_profile_id: modelId, reviewer_id: reviewerId, goal, acceptance_criteria: criteria, non_goals: nonGoals, write_paths: scope, deadline: new Date(deadline).toISOString(), execution_budget_seconds: 90, model_attempt_budget: 2 }));
        }}>
          <h2 className="text-lg font-semibold text-white">Authorised development assignment</h2>
          <label className="block">Manual test reference<input required maxLength={150} value={taskRef} onChange={e => setTaskRef(e.target.value)} className={input} placeholder="Your approved development task reference" /></label>
          <label className="block">Approved repository<select required className={input} value={repositoryId} onChange={e => {
            const next = capabilities.repositories.find(item => item.id === e.target.value);
            setRepositoryId(e.target.value); setScope(next?.write_paths || []); setReviewerId(next?.reviewer_ids[0] || '');
          }}><option value="">Select repository</option>{capabilities.repositories.filter(item => item.can_create).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="block">Server model profile<select required className={input} value={modelId} onChange={e => setModelId(e.target.value)}><option value="">Select provider/model</option>{capabilities.models.map(model => <option key={model.id} value={model.id} disabled={!model.configured}>{model.provider} / {model.model} · {model.version}{model.configured ? '' : ' · not configured'}</option>)}</select></label>
          <p className="text-sm text-surface-400">Model profiles and credentials are configured by the backend operator. Keys never belong in this form.</p>
          <label className="block">Distinct reviewer account<select required className={input} value={reviewerId} onChange={e => setReviewerId(e.target.value)}><option value="">Select approved reviewer</option>{repository?.reviewer_ids.map(id => <option key={id} value={id}>{id}</option>)}</select></label>
          {repository && <fieldset className="space-y-2"><legend>Permitted file changes</legend>{repository.write_paths.map(name => <label key={name} className="flex items-center gap-3 text-sm"><input type="checkbox" checked={scope.includes(name)} onChange={e => setScope(current => e.target.checked ? [...current, name] : current.filter(p => p !== name))} />{name}</label>)}</fieldset>}
          <label className="block">Assignment<textarea required minLength={10} maxLength={6000} rows={3} className={input} value={goal} onChange={e => setGoal(e.target.value)} /></label>
          <label className="block">Acceptance criteria<textarea required minLength={5} maxLength={3000} rows={2} className={input} value={criteria} onChange={e => setCriteria(e.target.value)} /></label>
          <label className="block">Out of scope<textarea required maxLength={2000} rows={2} className={input} value={nonGoals} onChange={e => setNonGoals(e.target.value)} /></label>
          <label className="block">Deadline (your local time)<input required type="datetime-local" className={input} value={deadline} onChange={e => setDeadline(e.target.value)} /></label>
          <p className="text-sm text-surface-400">Budget: at most two model calls and 90 seconds of execution, subject to operator caps.</p>
          <Button type="submit" disabled={!!busy || !capabilities.enabled || !!capabilities.blockers.length || !scope.length}>Inspect approved repository</Button>
        </form>
        <aside className={panel}><h2 className="text-lg font-semibold text-white">Your runs and reviews</h2>
          {!runs.length && <p className="text-surface-400">No visible development runs.</p>}
          {runs.map(item => <button key={item.id} onClick={() => void selectRun(item.id)} className={`block w-full text-left border rounded-lg p-3 ${run?.id === item.id ? 'border-brand-500 bg-brand-950/30' : 'border-surface-700'}`}><span className="block font-medium break-words">{item.task_ref}</span><span className="text-sm text-surface-400">{codingStatus(item.status)}</span></button>)}
          <Button variant="outline" onClick={() => void exportData('dataset')} disabled={!runs.length}>Export feedback dataset</Button>
          <p className="text-sm text-surface-400">Feedback and evaluation visibility only. RL training, native inference verification and model promotion remain pending.</p>
        </aside>
      </div>
    </>}
    {run && <section className={panel} aria-label="Selected coding run">
      <div className="flex flex-wrap justify-between gap-3"><div><h2 className="text-xl font-semibold text-white">{run.details.assignment.task_ref}</h2><p>{codingStatus(run.status)} · attempt {run.details.attempt_number}</p></div><div className="flex gap-2"><Button variant="outline" onClick={() => void selectRun(run.id)}>Reload run</Button><Button variant="outline" onClick={() => void exportData('evidence')}>Export evidence</Button></div></div>
      <p>{run.details.assignment.goal}</p>
      <CodingEvidence run={run} />
      <div className="flex flex-wrap gap-3">
        {owner && ['inspected', 'planning'].includes(run.status) || owner && run.status === 'blocked' && !run.details.execution ? <Button disabled={!!busy} onClick={() => void act('Generating plan', () => codingApi.plan(user!.id, run))}>Generate implementation plan</Button> : null}
        {owner && run.status === 'awaiting_approval' && <Button disabled={!!busy} onClick={() => void act('Approving exact plan', () => codingApi.approve(run))}>Approve this plan and file scope</Button>}
        {owner && ['approved', 'running'].includes(run.status) && <Button disabled={!!busy} onClick={() => void act('Executing commands', () => codingApi.execute(user!.id, run))}>Run approved changes and tests</Button>}
        {['inspected', 'planning', 'awaiting_approval', 'approved', 'running', 'blocked'].includes(run.status) && <Button variant="danger" onClick={() => void act('Cancelling run', () => codingApi.cancel(run))}>Cancel and revoke run</Button>}
      </div>
      {reviewer && ['completed_pending_review', 'blocked', 'test_failed', 'timed_out'].includes(run.status) && <div className="space-y-3 border-t border-surface-700 pt-4"><h3 className="text-lg font-semibold">Reviewer decision</h3><label className="block">Review feedback<textarea minLength={3} maxLength={2000} className={input} value={reviewComment} onChange={e => setReviewComment(e.target.value)} /></label><div className="flex flex-wrap gap-3">{(['accept', 'reject', 'request_revision'] as const).map(decision => <Button key={decision} disabled={!!busy || reviewComment.trim().length < 3 || decision === 'accept' && run.status !== 'completed_pending_review'} variant={decision === 'reject' ? 'danger' : 'outline'} onClick={() => void act('Recording review', () => codingApi.review(run, decision, reviewComment))}>{decision === 'accept' ? 'Accept local result' : decision === 'reject' ? 'Reject' : 'Request revision'}</Button>)}</div><p className="text-sm text-surface-400">Local review does not replace PARIKSHAK validation or close a SETU assignment.</p></div>}
      {owner && ['revision_requested', 'rejected', 'blocked', 'test_failed', 'timed_out', 'cancelled'].includes(run.status) && <div className="border-t border-surface-700 pt-4 space-y-3"><label className="block">Revised assignment<textarea minLength={10} maxLength={6000} className={input} value={revisionGoal} onChange={e => setRevisionGoal(e.target.value)} /></label><Button disabled={!!busy || revisionGoal.trim().length < 10} onClick={() => void act('Creating revision', () => codingApi.revise(user!.id, run, revisionGoal))}>Create a new reviewed attempt</Button></div>}
    </section>}
  </div>;
}
