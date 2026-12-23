import { useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import { SumScriptValidator, type ValidatorSeed } from '../components/editor/SumScriptValidator';
import { statusWords, yesNo } from '../components/editor/sumscript';
import { toneText } from '../components/coding/ui';
import { codingApi, errorText } from '../services/coding';
import type { CodingCapabilities } from '../types/coding';

export const DECISION_VALIDATOR_PATH = '/developer-tools/decision-validator';
export const DECISION_VALIDATOR_TITLE = 'Decision Validator';
export const PAGE_INTRO =
  "The local SUM-SCRIPT decision validator: Builder compiles one TransferFunds decision and runs it through the validator's forward, enforce and validate stages at the operator's loopback address. It is separate from coding runs and from the SUM-SCRIPT language runtime: it never calls the validator's execute route and executes nothing.";
export const STATUS_LOADING = 'Loading the server status…';
const STATUS_TITLE_ID = 'decision-validator-status';
const sheet = 'rounded-lg border border-surface-800 bg-surface-900 p-4 sm:p-5';

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; capabilities: CodingCapabilities };

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
      <dt className="text-surface-400">{label}</dt>
      <dd className="min-w-0 break-words text-surface-200">{children}</dd>
    </div>
  );
}

/** What the server says about the gate and the validator (GET /coding/capabilities), in words. */
export function ValidatorStatus({ capabilities }: { capabilities: CodingCapabilities }) {
  const validator = capabilities.sumscript_validator;
  return (
    <>
      <dl className="mt-3 grid gap-1.5 text-sm">
        <Fact label="Coding Runtime gate">
          {capabilities.enabled ? 'on (server setting)' : 'off (server setting): the validator route refuses requests'}
        </Fact>
        <Fact label="Decision validator">{statusWords(validator?.status)}</Fact>
        <Fact label="Live verified">{yesNo(validator?.live_verified)}</Fact>
        <Fact label="Validator execute route called">{yesNo(validator?.execute_route_called)}</Fact>
      </dl>
      {capabilities.blockers.length > 0 && (
        <ul className={`mt-2 list-disc space-y-1 pl-5 text-sm ${toneText.warning}`}>
          {capabilities.blockers.map((blocker, index) => (
            <li key={`${blocker.code}-${index}`}>The server reports: {blocker.message}</li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * Developer Tools / Decision Validator (`/developer-tools/decision-validator`, builder accounts):
 * the server's status for the local SUM-SCRIPT decision validator, then the validator panel. It is
 * rebuilt from origin/fix/sumscript-validator-ui on the current design; the Coding Runtime page and
 * its routes are unchanged. The top bar's title is the page's h1, so the page starts at h2.
 */
export function DecisionValidatorPage({ initial }: { initial?: { capabilities?: CodingCapabilities; validator?: ValidatorSeed } }) {
  const { user } = useAuth();
  const [load, setLoad] = useState<Load>(() =>
    initial?.capabilities ? { status: 'ready', capabilities: initial.capabilities } : { status: 'loading' },
  );
  useEffect(() => {
    let active = true;
    setLoad((current) => (current.status === 'ready' ? current : { status: 'loading' }));
    codingApi
      .capabilities()
      .then((capabilities) => {
        if (active) setLoad({ status: 'ready', capabilities });
      })
      .catch((error: unknown) => {
        if (active) setLoad({ status: 'error', message: errorText(error) });
      });
    return () => {
      active = false;
    };
  }, [user?.id]);

  return (
    <div className="max-w-5xl space-y-6">
      <p className="max-w-prose text-base text-surface-300">{PAGE_INTRO}</p>
      <section aria-labelledby={STATUS_TITLE_ID} className={sheet}>
        <h2 id={STATUS_TITLE_ID} className="text-lg font-semibold text-white">
          Server status
        </h2>
        {load.status === 'loading' && (
          <p role="status" className="mt-2 text-sm text-surface-300">
            {STATUS_LOADING}
          </p>
        )}
        {load.status === 'error' && (
          <p role="alert" className={`mt-2 text-sm ${toneText.error}`}>
            The server status could not load: {load.message}
          </p>
        )}
        {load.status === 'ready' && <ValidatorStatus capabilities={load.capabilities} />}
      </section>
      {load.status === 'ready' && (
        <SumScriptValidator key={user?.id ?? 'signed-out'} capabilities={load.capabilities} initial={initial?.validator} />
      )}
    </div>
  );
}
