import { useState, type FormEvent } from 'react';
import { Button } from '../common/Button';
import { codingApi } from '../../services/coding';
import type { SumScriptConstraint, SumScriptValidationResult } from '../../types/coding';

const panel = 'rounded-xl border border-surface-800 bg-surface-900/40 p-5 space-y-4';
const input = 'w-full rounded-lg border border-surface-700 bg-surface-950 px-3 py-2 text-base text-white focus:outline-none focus:ring-2 focus:ring-brand-500';
const jsonInput = `${input} min-h-28 font-mono text-sm`;

function parseJson(value: string, name: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`${name} must contain valid JSON.`);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Request failed.';
}

interface SumScriptValidatorProps {
  runtimeEnabled: boolean;
  status?: string;
  liveVerified?: boolean;
}

export function SumScriptValidator({ runtimeEnabled, status, liveVerified }: SumScriptValidatorProps) {
  const [decisionId, setDecisionId] = useState('');
  const [traceId, setTraceId] = useState('');
  const [actorsJson, setActorsJson] = useState('');
  const [constraintsJson, setConstraintsJson] = useState('');
  const [contextJson, setContextJson] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [requestFailed, setRequestFailed] = useState(false);
  const [result, setResult] = useState<SumScriptValidationResult | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setRequestFailed(false);
    setConfirmed(false);
    setResult(null);

    let actors: unknown;
    let constraints: unknown;
    let context: unknown;
    try {
      if (!decisionId.trim() || !traceId.trim()) {
        throw new Error('Decision ID and Trace ID cannot be blank.');
      }
      actors = parseJson(actorsJson, 'Actors');
      constraints = parseJson(constraintsJson, 'Constraints');
      context = parseJson(contextJson, 'Context');
      if (!isObject(actors) || Object.keys(actors).length === 0) {
        throw new Error('Actors must be a non-empty JSON object.');
      }
      if (!Array.isArray(constraints) || constraints.length === 0) {
        throw new Error('Constraints must be a non-empty JSON array.');
      }
      if (!isObject(context) || Object.keys(context).length === 0) {
        throw new Error('Context must be a non-empty JSON object.');
      }
    } catch (failure) {
      setError(errorMessage(failure));
      return;
    }

    const body = {
      decision_id: decisionId.trim(),
      trace_id: traceId.trim(),
      intent: 'TransferFunds' as const,
      actors,
      constraints: constraints as SumScriptConstraint[],
      context,
      timestamp: new Date().toISOString(),
    };

    setBusy(true);
    try {
      setResult(await codingApi.compileValidateSumScript(body));
    } catch (failure) {
      setError(errorMessage(failure));
      setRequestFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return <section className={panel} aria-label="Local SUM-SCRIPT validator">
    <div>
      <h2 className="text-lg font-semibold text-white">Local SUM-SCRIPT decision validator</h2>
      <p className="mt-1 text-sm text-surface-400">This is a decision adapter, separate from coding tasks and the SumScript language runtime. The current backend accepts the <code>TransferFunds</code> intent only.</p>
      <p className="mt-2 text-sm text-amber-200">Use synthetic development data. Forwarding and enforcement can write stage records to the validator's local store. The validator's <code>/execute</code> route is never called, and this does not create canonical BHIV evidence.</p>
      {status && <p className="mt-2 text-xs text-surface-500">Backend status: {status.replace(/_/g, ' ')} - live verified: {liveVerified ? 'yes' : 'no'}</p>}
    </div>

    <form className="space-y-4" onSubmit={submit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">Decision ID<input required maxLength={200} className={input} value={decisionId} onChange={event => setDecisionId(event.target.value)} /></label>
        <label className="block">Trace ID<input required maxLength={200} className={input} value={traceId} onChange={event => setTraceId(event.target.value)} /></label>
      </div>
      <p className="text-sm text-surface-400">Intent: <code>TransferFunds</code>. Timestamp is generated when you submit.</p>
      <label className="block">Actors JSON<textarea required maxLength={16000} rows={4} className={jsonInput} value={actorsJson} onChange={event => setActorsJson(event.target.value)} placeholder={'{"account_id":"synthetic-account"}'} /></label>
      <label className="block">Constraints JSON<textarea required maxLength={20000} rows={4} className={jsonInput} value={constraintsJson} onChange={event => setConstraintsJson(event.target.value)} placeholder={'[{"left":"amount","operator":">","right":0}'} /></label>
      <label className="block">Context JSON<textarea required maxLength={16000} rows={4} className={jsonInput} value={contextJson} onChange={event => setContextJson(event.target.value)} placeholder={'{"reference":"synthetic-test"}'} /></label>

      <label className="flex items-start gap-3 text-sm text-surface-300">
        <input type="checkbox" className="mt-1" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
        <span>I confirm this is synthetic development data and understand the validator may record forwarding/enforcement stages locally.</span>
      </label>
      {!runtimeEnabled && <p className="text-sm text-amber-300">The backend reports submissions are disabled. The runtime gate stays closed until its configuration and isolation controls are verified.</p>}
      <Button type="submit" disabled={busy || !runtimeEnabled || !confirmed}>{busy ? 'Compiling and validating...' : 'Compile, forward and validate locally'}</Button>
    </form>

    {error && <div role="alert" className="rounded-lg border border-red-700 bg-red-950/20 p-3 text-sm text-red-200">
      <p>{error}</p>
      {requestFailed && <p className="mt-2">If the backend request reached the validator, some stages may already have written local records. Check the validator's local records before submitting again.</p>}
    </div>}
    {result && <div className="space-y-3" aria-live="polite">
      <p className="text-sm text-emerald-300">Validated - execution invoked: no - canonical evidence: no</p>
      <p className="break-all font-mono text-xs text-surface-300">cet_hash: {result.cet_hash}</p>
      <details>
        <summary className="cursor-pointer text-sm">View ordered steps and validator stage responses</summary>
        <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-950 p-3 text-xs text-surface-200">{JSON.stringify(result, null, 2)}</pre>
      </details>
    </div>}
  </section>;
}
