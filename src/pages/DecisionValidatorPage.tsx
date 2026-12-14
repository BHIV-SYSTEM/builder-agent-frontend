import { useEffect, useState } from 'react';
import { SumScriptValidator } from '../components/editor/SumScriptValidator';
import { useAuth } from '../context/AuthContext';
import { codingApi } from '../services/coding';
import type { CodingCapabilities } from '../types/coding';

export function DecisionValidatorPage() {
  const { user } = useAuth();
  const [capabilities, setCapabilities] = useState<CodingCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void codingApi.capabilities().then((value) => {
      if (active) setCapabilities(value);
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : 'Backend status is unavailable.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [user?.id]);

  return (
    <div className="max-w-5xl mx-auto space-y-6 text-base text-surface-200">
      <header>
        <p className="text-sm text-brand-300">Developer Tools</p>
        <h1 className="text-2xl font-semibold text-white">Decision Validator</h1>
        <p className="text-surface-400 mt-2">The existing local TransferFunds decision validation flow. It is separate from Coding Tasks and the SUM-SCRIPT language runtime.</p>
      </header>
      <section className="rounded-lg border border-surface-800 bg-surface-900/40 p-4 space-y-2">
        <h2 className="font-semibold text-white">Backend status</h2>
        {loading && <p role="status">Loading current backend capabilities...</p>}
        {error && <p role="alert" className="text-rose-300">Backend status unavailable: {error}</p>}
        {capabilities && <>
          <p>Coding Runtime gate: {capabilities.enabled ? 'enabled by backend configuration' : 'disabled by backend configuration'}.</p>
          <p>Decision Validator: {capabilities.sumscript_validator?.status?.replace(/_/g, ' ') || 'status not reported'}.</p>
          <p>Live verified: {capabilities.sumscript_validator?.live_verified ? 'yes' : 'no'}.</p>
          {capabilities.blockers.map((blocker) => <p key={blocker.code} className="text-amber-300">{blocker.message}</p>)}
        </>}
      </section>
      <div className="rounded-lg border border-indigo-900/70 bg-indigo-950/20 p-4 text-sm text-indigo-200">
        This decision validator compiles and validates the supported TransferFunds decision through its local validator stages. It never calls the validator's execution route and does not execute SUM-SCRIPT language programs.
      </div>
      {capabilities && !error && <SumScriptValidator
        key={user?.id || 'anonymous'}
        runtimeEnabled={capabilities.enabled}
        status={capabilities.sumscript_validator?.status}
        liveVerified={capabilities.sumscript_validator?.live_verified}
      />}
    </div>
  );
}
