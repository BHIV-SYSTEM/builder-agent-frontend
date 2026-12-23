import { ApiError } from '../../services/api';
import { definiteRefusal, errorCode } from '../../services/coding';
import type { CodingCapabilities, SumScriptConstraint, SumScriptDecision } from '../../types/coding';

/**
 * The local SUM-SCRIPT decision validator's pure rules (Developer Tools, Decision Validator page):
 * the request body from the form, the client checks that mirror the backend's strict DecisionInput
 * (app/coding/sumscript.py) and the /coding request limit, a tolerant reader of the answer, and the
 * words for each outcome. The server decides: these checks only save a refused request.
 *
 * Honesty: "validated" is the local validator's confirmation of a compiled script. It is never
 * shown in green, it is not a SUM-SCRIPT execution (the backend never calls the validator's
 * execute route) and it is not canonical evidence. `live_verified: false` is said plainly.
 */

/** The only intent the supplied validator supports (the backend refuses any other with 422). */
export const SUMSCRIPT_INTENT = 'TransferFunds';
export const VALIDATED_LABEL = 'Validated by the local validator (this is not SumScript execution)';
export const STAGE_RECORDS_NOTE =
  "If the request reached the validator, some stages may already have written local records. Check the validator's local records before submitting again.";
export const ID_MAX = 200;
/** Characters of the actors and context fields (the backend bounds each object at about 16,000). */
export const OBJECT_TEXT_MAX = 16000;
/** Characters of the constraints field, so the three fields fit the request limit together. */
export const CONSTRAINTS_TEXT_MAX = 14000;
export const CONSTRAINTS_MAX = 100;
export const LEFT_MAX = 200;
/** The /coding request body limit (backend CodingRequestLimit: 413 request_too_large). */
export const BODY_MAX_BYTES = 48000;
export const OPERATORS: readonly SumScriptConstraint['operator'][] = ['==', '!=', '>', '<', '>=', '<='];

export interface DecisionForm {
  decisionId: string;
  traceId: string;
  actors: string;
  constraints: string;
  context: string;
}
export const EMPTY_FORM: DecisionForm = { decisionId: '', traceId: '', actors: '', constraints: '', context: '' };

export type DecisionCheck = { ok: true; body: SumScriptDecision } | { ok: false; problems: string[] };

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const chars = (text: string) => Array.from(text).length;

function parsed(text: string): { value: unknown } | null {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return null;
  }
}

/** A JSON object with at least one key, or the problem (named by the field, never its value). */
function objectField(name: string, text: string, problems: string[]): Json | null {
  if (!text.trim()) {
    problems.push(`${name} is empty.`);
    return null;
  }
  const result = parsed(text);
  if (!result) problems.push(`${name}: not valid JSON.`);
  else if (!isObject(result.value) || Object.keys(result.value).length === 0) problems.push(`${name} must be a JSON object with at least one key.`);
  else return result.value;
  return null;
}

function constraintsField(text: string, problems: string[]): SumScriptConstraint[] | null {
  if (!text.trim()) {
    problems.push('Constraints is empty.');
    return null;
  }
  const result = parsed(text);
  if (!result) {
    problems.push('Constraints: not valid JSON.');
    return null;
  }
  if (!Array.isArray(result.value) || result.value.length < 1 || result.value.length > CONSTRAINTS_MAX) {
    problems.push(`Constraints must be a JSON array of 1 to ${CONSTRAINTS_MAX} items.`);
    return null;
  }
  const before = problems.length;
  result.value.forEach((item, index) => {
    const at = `Constraint ${index + 1}`;
    if (!isObject(item) || Object.keys(item).length !== 3 || !('left' in item) || !('operator' in item) || !('right' in item)) {
      problems.push(`${at}: give exactly "left", "operator" and "right".`);
      return;
    }
    if (typeof item.left !== 'string' || chars(item.left) < 1 || chars(item.left) > LEFT_MAX)
      problems.push(`${at}: "left" must be text of 1 to ${LEFT_MAX} characters.`);
    if (typeof item.operator !== 'string' || !(OPERATORS as readonly string[]).includes(item.operator))
      problems.push(`${at}: "operator" must be one of ${OPERATORS.join(', ')}.`);
  });
  return problems.length === before ? (result.value as SumScriptConstraint[]) : null;
}

function idField(name: string, text: string, problems: string[]): string {
  const value = text.trim();
  if (!value) problems.push(`${name} is empty.`);
  else if (chars(value) > ID_MAX) problems.push(`${name} is longer than ${ID_MAX} characters.`);
  return value;
}

/** The form is untouched: nothing typed yet. */
export const pristine = (form: DecisionForm) => Object.values(form).every((value) => !value.trim());

/**
 * The request body (intent TransferFunds; the timestamp is the moment of sending), or every problem
 * the backend's strict schema would refuse with 422 or the request limit with 413. Problems name
 * fields and items, never their values.
 */
export function buildDecision(form: DecisionForm, now: Date = new Date()): DecisionCheck {
  const problems: string[] = [];
  const decisionId = idField('Decision ID', form.decisionId, problems);
  const traceId = idField('Trace ID', form.traceId, problems);
  const actors = objectField('Actors', form.actors, problems);
  const constraints = constraintsField(form.constraints, problems);
  const context = objectField('Context', form.context, problems);
  if (problems.length || !actors || !constraints || !context) return { ok: false, problems };
  const body: SumScriptDecision = {
    decision_id: decisionId,
    trace_id: traceId,
    intent: SUMSCRIPT_INTENT,
    actors,
    constraints,
    context,
    timestamp: now.toISOString(),
  };
  if (new TextEncoder().encode(JSON.stringify(body)).length > BODY_MAX_BYTES)
    return { ok: false, problems: [`The request is over the ${BODY_MAX_BYTES.toLocaleString('en-US')}-byte limit of coding requests. Shorten the decision.`] };
  return { ok: true, body };
}

/** The answer as the server sent it: a missing or wrong-typed field is null, never "yes". */
export interface ValidationView {
  validated: boolean;
  status: string | null;
  executionId: string | null;
  traceId: string | null;
  cetHash: string | null;
  executionInvoked: boolean | null;
  canonicalEvidence: boolean | null;
  /** The whole answer, shown as inert JSON text (the validator's own stage data). */
  raw: unknown;
}

const str = (value: unknown) => (typeof value === 'string' && value ? value : null);
const flag = (value: unknown) => (typeof value === 'boolean' ? value : null);

export function readValidation(raw: unknown): ValidationView {
  const value: Json = isObject(raw) ? raw : {};
  const status = str(value.status);
  return {
    validated: status === 'validated',
    status,
    executionId: str(value.execution_id),
    traceId: str(value.trace_id),
    cetHash: typeof value.cet_hash === 'string' && /^[a-f0-9]{64}$/.test(value.cet_hash) ? value.cet_hash : null,
    executionInvoked: flag(value.execution_invoked),
    canonicalEvidence: flag(value.canonical_evidence),
    raw,
  };
}

/** The result chip: the validator's confirmation in honest words, or the status it actually sent. */
export const validationLabel = (view: Pick<ValidationView, 'validated' | 'status'>) =>
  view.validated ? VALIDATED_LABEL : `The validator answered with status "${view.status ?? 'not reported'}"; nothing was validated.`;

/** "no", "yes" or "not reported", for a flag the server sent or left out. */
export const yesNo = (value: boolean | null | undefined) => (value === true ? 'yes' : value === false ? 'no' : 'not reported');

/** A server status code in words ("loopback_only_not_live_verified" → "Loopback only not live verified"). */
export const statusWords = (value: string | null | undefined) => {
  const text = String(value ?? '').split('_').join(' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Not reported';
};

/** A failed request, in words. */
export interface ValidationFailure {
  /** The server's words, with the code and field paths it names (never a submitted value). */
  text: string;
  /** The stages may have run: a lost answer, or a 5xx without the gate's code. */
  uncertain: boolean;
  /** The server answered with an error status; false when no readable answer arrived. */
  answered: boolean;
}

/**
 * A failure in the server's words. `uncertain` is true when the validator's stages may have run
 * and written local records: a lost answer, or a 5xx without a code (the backend's validator
 * failures carry none). 503 runtime_disabled is the gate, refused before any call, and every 4xx is
 * refused before the validator is called too.
 */
export function validationFailure(error: unknown): ValidationFailure {
  const message = error instanceof Error && error.message ? error.message : 'The request failed.';
  const code = errorCode(error);
  const raw = error instanceof ApiError && Array.isArray(error.data?.fields) ? (error.data.fields as unknown[]) : [];
  const fields = raw
    .filter((path): path is unknown[] => Array.isArray(path))
    .map((path) => path.filter((part) => (typeof part === 'string' && part !== 'body') || typeof part === 'number').join('.'))
    .filter(Boolean);
  const text = `${message}${code ? ` (${code})` : ''}${fields.length ? ` Fields: ${fields.slice(0, 10).join(', ')}.` : ''}`;
  return {
    text,
    uncertain: !definiteRefusal(error) && code !== 'runtime_disabled',
    answered: error instanceof ApiError && error.status > 0,
  };
}

/** The first line of a failure: "not validated" only when the server answered; else the outcome is open. */
export const failureLead = (failure: ValidationFailure) =>
  failure.answered
    ? `The decision was not validated: ${failure.text}`
    : `No readable answer arrived, so the outcome is not confirmed: ${failure.text}`;

/** Why the submit button is disabled, in order, or null when it may be pressed. */
export function submitBlocker({
  capabilities,
  confirmed,
  form,
  problems,
}: {
  capabilities: Pick<CodingCapabilities, 'enabled'>;
  confirmed: boolean;
  form: DecisionForm;
  problems: string[];
}): string | null {
  if (!capabilities.enabled) return 'The server reports the Coding Runtime gate is off, so this validator route refuses requests.';
  if (pristine(form)) return 'Fill in the decision first.';
  if (problems.length) return 'Fix the problems listed above first.';
  if (!confirmed) return 'Confirm that this is synthetic development data first.';
  return null;
}
