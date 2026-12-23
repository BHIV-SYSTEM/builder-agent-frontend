import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../common/Button';
import { Digest } from '../coding/Digest';
import { chipTone, codeClass, fieldClass, hintClass, labelClass, statusChipClass, toneBox } from '../coding/ui';
import { codingApi } from '../../services/coding';
import type { CodingCapabilities } from '../../types/coding';
import {
  CONSTRAINTS_TEXT_MAX,
  EMPTY_FORM,
  ID_MAX,
  failureLead,
  OBJECT_TEXT_MAX,
  OPERATORS,
  STAGE_RECORDS_NOTE,
  SUMSCRIPT_INTENT,
  buildDecision,
  pristine,
  readValidation,
  submitBlocker,
  validationFailure,
  validationLabel,
  yesNo,
  type DecisionForm,
  type ValidationFailure,
  type ValidationView,
} from './sumscript';

export const VALIDATOR_TITLE_ID = 'decision-validator-title';
export const RESULT_TITLE_ID = 'decision-validator-result';
export const SUBMIT_LABEL = 'Compile and validate locally';
export const SYNTHETIC_NOTE =
  "Use synthetic development data only. The forward and enforce stages may write records to the validator's local store. The validator's execute route is never called, and nothing here is canonical BHIV evidence.";
export const CONFIRM_TEXT =
  'This is synthetic development data, and the validator may record its forwarding and enforcement stages in its local store.';
export const BUSY_TEXT = 'Compiling and validating on the local validator. This can take up to about two and a half minutes.';
const PROBLEMS_ID = 'decision-validator-problems';
const BLOCKER_ID = 'decision-validator-blocker';
const HINT_IDS = {
  actors: 'decision-validator-actors-hint',
  constraints: 'decision-validator-constraints-hint',
  context: 'decision-validator-context-hint',
} as const;

const sheet = 'rounded-lg border border-surface-800 bg-surface-900 p-4 sm:p-5';
const jsonField = `${fieldClass} ${codeClass}`;

export interface ValidatorSeed {
  form?: Partial<DecisionForm>;
  confirmed?: boolean;
  /** An answer of POST /coding/sumscript/compile-validate (read with the tolerant reader). */
  result?: unknown;
  failure?: ValidationFailure;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
      <dt className="text-surface-400">{label}</dt>
      <dd className="min-w-0 break-words text-surface-200">{children}</dd>
    </div>
  );
}

/** The answer: never green; the validator's confirmation is not a SUM-SCRIPT execution. */
function ResultView({ view, liveVerified }: { view: ValidationView; liveVerified: boolean | null }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // A new answer takes focus, so it is read out and in view (one focus move per answer).
  useEffect(() => {
    heading.current?.focus();
  }, [view]);
  return (
    <section aria-labelledby={RESULT_TITLE_ID} className="mt-5 space-y-3 border-t border-surface-800 pt-4">
      <h3 id={RESULT_TITLE_ID} ref={heading} tabIndex={-1} className="text-base font-semibold text-white">
        Result
      </h3>
      <p>
        <span className={`${statusChipClass} ${chipTone.neutral}`}>{validationLabel(view)}</span>
      </p>
      <dl className="grid gap-1.5 text-sm">
        <Fact label="Execution ID">{view.executionId ? <span className={codeClass}>{view.executionId}</span> : 'not reported'}</Fact>
        <Fact label="Trace ID">{view.traceId ? <span className={codeClass}>{view.traceId}</span> : 'not reported'}</Fact>
        <Fact label="cet_hash">
          <Digest value={view.cetHash} label="cet_hash" />
        </Fact>
        <Fact label="SUM-SCRIPT execution invoked">{yesNo(view.executionInvoked)}</Fact>
        <Fact label="Canonical evidence">{yesNo(view.canonicalEvidence)}</Fact>
        <Fact label="Live verified">{yesNo(liveVerified)}</Fact>
      </dl>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium text-brand-300">Ordered steps and stage answers (the validator&apos;s data)</summary>
        {/* The validator's own data: inert text, never markup. */}
        <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md border border-surface-800 bg-surface-950 p-3 text-[13px] text-surface-100">
          {JSON.stringify(view.raw, null, 2)}
        </pre>
      </details>
    </section>
  );
}

/**
 * The local SUM-SCRIPT decision validator (rebuilt from origin/fix/sumscript-validator-ui on the
 * current design): a TransferFunds decision (ids, actors, constraints and context as JSON), a
 * confirmation that the data is synthetic, then POST /coding/sumscript/compile-validate. The
 * client checks mirror the backend's strict schema; the server decides. The answer is shown as
 * "Validated by the local validator (this is not SumScript execution)" in a neutral chip, never
 * green, with live verification stated plainly. A failure is shown in the server's words, and an
 * open outcome says that stages may already have written local records.
 */
export function SumScriptValidator({ capabilities, initial }: { capabilities: CodingCapabilities; initial?: ValidatorSeed }) {
  const [form, setForm] = useState<DecisionForm>(() => ({ ...EMPTY_FORM, ...initial?.form }));
  const [confirmed, setConfirmed] = useState(initial?.confirmed ?? false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ValidationView | null>(() => (initial?.result === undefined ? null : readValidation(initial.result)));
  const [failure, setFailure] = useState<ValidationFailure | null>(initial?.failure ?? null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const check = buildDecision(form);
  const problems = check.ok ? [] : check.problems;
  const blocker = submitBlocker({ capabilities, confirmed, form, problems });
  const liveVerified = typeof capabilities.sumscript_validator?.live_verified === 'boolean' ? capabilities.sumscript_validator.live_verified : null;
  const set = (key: keyof DecisionForm) => (value: string) => setForm((current) => ({ ...current, [key]: value }));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || blocker) return;
    const built = buildDecision(form);
    if (!built.ok) return;
    setBusy(true);
    setFailure(null);
    setResult(null);
    try {
      const answer = await codingApi.compileValidateSumScript(built.body);
      if (live.current) setResult(readValidation(answer));
    } catch (error) {
      if (live.current) setFailure(validationFailure(error));
    } finally {
      if (live.current) setBusy(false);
    }
  }

  return (
    <section aria-labelledby={VALIDATOR_TITLE_ID} className={sheet}>
      <h2 id={VALIDATOR_TITLE_ID} className="text-lg font-semibold text-white">
        Validate one decision
      </h2>
      <p className="mt-1 max-w-prose text-sm text-surface-300">
        Intent: <span className={codeClass}>{SUMSCRIPT_INTENT}</span>, the only intent the validator supports. The timestamp is set
        when you submit.
      </p>
      <p role="note" className={`mt-3 max-w-prose rounded-md border p-3 text-sm ${toneBox.warning}`}>
        {SYNTHETIC_NOTE}
      </p>

      <form className="mt-4 space-y-4" onSubmit={(event) => void submit(event)} noValidate>
        <fieldset className="space-y-4" disabled={busy}>
          <legend className="sr-only">The decision</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Decision ID
              <input
                type="text"
                maxLength={ID_MAX}
                autoComplete="off"
                className={fieldClass}
                value={form.decisionId}
                onChange={(event) => set('decisionId')(event.target.value)}
              />
            </label>
            <label className={labelClass}>
              Trace ID
              <input
                type="text"
                maxLength={ID_MAX}
                autoComplete="off"
                className={fieldClass}
                value={form.traceId}
                onChange={(event) => set('traceId')(event.target.value)}
              />
            </label>
          </div>
          <div>
            <label className={labelClass}>
              Actors (JSON object)
              <textarea
                rows={4}
                maxLength={OBJECT_TEXT_MAX}
                spellCheck={false}
                className={jsonField}
                aria-describedby={HINT_IDS.actors}
                value={form.actors}
                onChange={(event) => set('actors')(event.target.value)}
              />
            </label>
            <p id={HINT_IDS.actors} className={`mt-1 ${hintClass}`}>
              For example {'{"account_id": "synthetic-account"}'}.
            </p>
          </div>
          <div>
            <label className={labelClass}>
              Constraints (JSON array)
              <textarea
                rows={4}
                maxLength={CONSTRAINTS_TEXT_MAX}
                spellCheck={false}
                className={jsonField}
                aria-describedby={HINT_IDS.constraints}
                value={form.constraints}
                onChange={(event) => set('constraints')(event.target.value)}
              />
            </label>
            <p id={HINT_IDS.constraints} className={`mt-1 ${hintClass}`}>
              1 to 100 items, each {'{"left": "amount", "operator": ">", "right": 0}'}; operators {OPERATORS.join(', ')}.
            </p>
          </div>
          <div>
            <label className={labelClass}>
              Context (JSON object)
              <textarea
                rows={4}
                maxLength={OBJECT_TEXT_MAX}
                spellCheck={false}
                className={jsonField}
                aria-describedby={HINT_IDS.context}
                value={form.context}
                onChange={(event) => set('context')(event.target.value)}
              />
            </label>
            <p id={HINT_IDS.context} className={`mt-1 ${hintClass}`}>
              For example {'{"reference": "synthetic-test"}'}.
            </p>
          </div>
          <label className="flex items-start gap-3 text-sm text-surface-200">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 accent-brand-600"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            <span>{CONFIRM_TEXT}</span>
          </label>
        </fieldset>
        {problems.length > 0 && !pristine(form) && (
          <div id={PROBLEMS_ID} role="note" className={`rounded-md border p-3 text-sm ${toneBox.warning}`}>
            <p className="font-medium">Fix these before submitting:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {problems.map((problem, index) => (
                <li key={`${index}-${problem}`} className="break-words">
                  {problem}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="space-y-2">
          <Button type="submit" loading={busy} disabled={!!blocker} aria-describedby={blocker ? BLOCKER_ID : undefined}>
            {SUBMIT_LABEL}
          </Button>
          {blocker && (
            <p id={BLOCKER_ID} className={hintClass}>
              {blocker}
            </p>
          )}
        </div>
      </form>

      {/* Kept mounted (empty while idle) so the busy line is announced. */}
      <p role="status" aria-live="polite" className={busy ? `mt-4 rounded-md border p-3 text-sm ${toneBox.neutral}` : 'sr-only'}>
        {busy ? BUSY_TEXT : ''}
      </p>
      {failure && (
        <div role="alert" className={`mt-4 space-y-2 rounded-md border p-3 text-sm ${toneBox.error}`}>
          <p className="break-words">{failureLead(failure)}</p>
          {failure.uncertain && <p>{STAGE_RECORDS_NOTE}</p>}
        </div>
      )}
      {result && <ResultView view={result} liveVerified={liveVerified} />}
    </section>
  );
}
