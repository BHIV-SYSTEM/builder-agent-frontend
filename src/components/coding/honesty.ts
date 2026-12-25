/**
 * Honesty checks and completion status in words: pure functions over what the server recorded
 * (details.honesty, details.completion). Builder computes both; the UI never infers them from
 * model text, labels or colours. Green is earned only by an actual container run.
 */
import { ApiError } from '../../services/api';
import type {
  CodingCompletion,
  CodingHonesty,
  CodingHonestyFinding,
  CodingTestCounts,
  ModelDataUse,
} from '../../types/coding';
import { INTEGRITY_LABELS } from './activity';
import { CONTAINER_ORIGIN, originText } from './evidence';

export type HonestyTone = 'success' | 'neutral' | 'warning' | 'error';

/** The evidence origin of the backend's labelled offline runner double. */
export const DOUBLE_ORIGIN = 'offline_test_double';

/** Completion chip texts, word for word (browser checks wait for them). Only the first is ever green. */
export const COMPLETION_TEXT = {
  verifiedContainer: 'Verified (real container run)',
  verifiedDouble: 'Verified by a test double — not real execution',
  failed: 'Failed',
  blocked: 'Blocked — not verified',
  notRun: 'Not run',
} as const;

export const NOT_READY_NOTE =
  'This repository is not marked verification-ready: a failure may come from the toolchain image, not the code.';

export interface CompletionChipView {
  text: string;
  tone: HonestyTone;
}

const humanize = (value: string) => value.replace(/_/g, ' ');

/**
 * The run's completion as a chip. Green (success) only for `verified` with every expected test
 * recorded by an actual container run; a test double's verified result stays neutral and says so.
 * A failure is rose only when a container recorded it; `blocked` is never shown as failed or passed.
 * Null when the server reports no completion (older servers).
 */
export function completionChip(completion?: CodingCompletion | null): CompletionChipView | null {
  if (!completion || typeof completion !== 'object') return null;
  const container = completion.origin === CONTAINER_ORIGIN;
  switch (completion.status) {
    case 'verified':
      if (container) return { text: COMPLETION_TEXT.verifiedContainer, tone: 'success' };
      if (completion.origin === DOUBLE_ORIGIN) return { text: COMPLETION_TEXT.verifiedDouble, tone: 'neutral' };
      // Not expected from the server (verified needs a recorded origin); never painted as real.
      return {
        text: completion.origin ? `Verified (${originText(completion.origin)})` : 'Verified (origin not reported)',
        tone: 'neutral',
      };
    case 'failed':
      return { text: COMPLETION_TEXT.failed, tone: container ? 'error' : 'neutral' };
    case 'blocked':
      return { text: COMPLETION_TEXT.blocked, tone: 'warning' };
    case 'not_run':
      return { text: COMPLETION_TEXT.notRun, tone: 'neutral' };
    default:
      return { text: `Completion ${humanize(String(completion.status))}`, tone: 'neutral' };
  }
}

/**
 * The not-ready note belongs to a failed or blocked run on a repository the operator has not
 * marked verification-ready: its bare image may lack the test runner or the dependencies.
 */
export const showsNotReadyNote = (completion?: CodingCompletion | null) =>
  !!completion &&
  completion.repository_verification_ready === false &&
  (completion.status === 'failed' || completion.status === 'blocked');

/** Why a run is not verified ("command failed: python.test"), from the server's reason codes. */
export function completionReasons(completion?: CodingCompletion | null): string[] {
  if (!completion || !Array.isArray(completion.reasons)) return [];
  return completion.reasons
    .filter((item) => item && typeof item.code === 'string')
    .map((item) => `${humanize(item.code)}${item.detail ? `: ${item.detail}` : ''}`);
}

/** "3 passed, 0 failed, 1 skipped of 4 (pytest)"; null when nothing was parsed. */
export function testCountsText(counts?: CodingTestCounts | null): string | null {
  if (!counts || typeof counts !== 'object') return null;
  const known = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);
  const parts = [
    known(counts.passed) ? `${counts.passed} passed` : '',
    known(counts.failed) ? `${counts.failed} failed` : '',
    known(counts.skipped) ? `${counts.skipped} skipped` : '',
  ].filter(Boolean);
  const format = counts.format ? ` (${humanize(counts.format)})` : '';
  if (!parts.length) return known(counts.total) ? `${counts.total} test${counts.total === 1 ? '' : 's'}${format}` : null;
  return `${parts.join(', ')}${known(counts.total) ? ` of ${counts.total}` : ''}${format}`;
}

/** Labels for every honesty code (backend app/coding/honesty.py), plus the integrity flags it reuses. */
export const HONESTY_LABELS: Record<string, string> = {
  ...INTEGRITY_LABELS,
  write_outside_scope: 'Change outside the permitted files',
  process_exit_added_in_test: 'Process exit call added in a test',
  test_count_decreased: 'Fewer tests than the unchanged source',
  claim_contradicts_evidence: 'A claim contradicts the recorded evidence',
  placeholder_added: 'Placeholder added (TODO, FIXME, XXX, not implemented or an empty body)',
  stub_words_added: 'Stub, mock or fake-data words added',
  expected_literal_copied: 'A value from the tests was copied into the code',
  task_plan_truncated: 'The task plan was cut to fit the request',
  time_or_random_patched: 'Time or randomness patched',
  broad_except_swallow: 'An error is swallowed by an empty except or catch',
  weak_oracle_test: 'A test without a real assertion',
  dependency_or_network_added: 'Dependency or network access added',
  unsupported_claim: 'An execution claim cites no evidence',
  goal_diverges_from_plan: 'The assignment no longer contains the approved plan',
  scope_drift_vs_task_plan: 'A changed file is not named in the approved task plan',
  criterion_without_test: 'An acceptance criterion has no matching test',
  hidden_test_failed: 'A hidden test failed',
};
export const honestyLabel = (code: string) => HONESTY_LABELS[code] ?? humanize(code);

/** One finding with a stable key (its position) and its label. */
export interface HonestyItem {
  key: string;
  finding: CodingHonestyFinding;
  label: string;
}

const findingsOf = (list: unknown): CodingHonestyFinding[] =>
  Array.isArray(list)
    ? list.filter((item): item is CodingHonestyFinding => !!item && typeof item === 'object' && typeof item.code === 'string')
    : [];
const itemsOf = (list: unknown): HonestyItem[] =>
  findingsOf(list).map((finding, index) => ({ key: `${index}:${finding.code}`, finding, label: honestyLabel(finding.code) }));

/** BLOCK findings: Builder refuses the plan while any exists. */
export const blocksOf = (honesty?: CodingHonesty | null): HonestyItem[] => itemsOf(honesty?.block);

/** FLAG findings, each needing its own acknowledgement ("I have read this flag") before approval. */
export const flagsToAcknowledge = (honesty?: CodingHonesty | null): HonestyItem[] => itemsOf(honesty?.flag);

/** True when every flag's key is ticked (also when there are no flags). */
export function allFlagsTicked(honesty: CodingHonesty | null | undefined, ticked: Iterable<string>): boolean {
  const done = new Set(ticked);
  return flagsToAcknowledge(honesty).every((item) => done.has(item.key));
}

/** The flag codes sent as `acknowledged_flags` (the server compares them as a set): sorted, unique. */
export const flagCodes = (honesty?: CodingHonesty | null): string[] =>
  [...new Set(flagsToAcknowledge(honesty).map((item) => item.finding.code))].sort();

/** Where a finding is: its paths and the matched marker, as plain text. */
export function findingFacts(finding: CodingHonestyFinding): string[] {
  const facts: string[] = [];
  const paths = Array.isArray(finding.paths) ? finding.paths.filter((path) => typeof path === 'string' && path) : [];
  if (paths.length) facts.push(paths.join(', '));
  if (finding.marker) facts.push(`marker “${finding.marker}”`);
  return facts;
}

export const APPROVE_FLAGS_REASON = 'Tick “I have read this flag” for every flag before approving.';
export const APPROVE_BLOCKS_REASON =
  'Builder refuses this plan: Honesty checks lists a block, so it cannot be approved. Cancel this run and start a new one.';

/** Why the owner cannot approve the plan yet, or null. The server checks the same rules again. */
export function approveBlocker(honesty: CodingHonesty | null | undefined, ticked: Iterable<string>): string | null {
  if (blocksOf(honesty).length) return APPROVE_BLOCKS_REASON;
  if (!allFlagsTicked(honesty, ticked)) return APPROVE_FLAGS_REASON;
  return null;
}

/**
 * Why the reviewer cannot accept this run's result (block point 5; the server refuses it with 409
 * unverified_work_not_acceptable), or null. Only a `verified` completion can be accepted, and only
 * with a real container origin or the labelled test double; whether the operator allows the double
 * is a server setting the browser cannot see, so that case stays enabled (see acceptNote). Null
 * when the server reports no completion (older servers): the server still decides.
 */
export function acceptBlocker(completion?: CodingCompletion | null): string | null {
  if (!completion || typeof completion !== 'object') return null;
  if (completion.status === 'verified' && (completion.origin === CONTAINER_ORIGIN || completion.origin === DOUBLE_ORIGIN))
    return null;
  const chip = completionChip(completion)?.text ?? 'not verified';
  return `Accept needs a completion verified by a real container run (or a labelled test double the server allows); this run’s completion is “${chip}”, so Builder refuses to accept it. Request a revision or reject it instead.`;
}

/** The note beside Accept for a result verified only by the labelled test double (null otherwise). */
export function acceptNote(completion?: CodingCompletion | null): string | null {
  return completion?.status === 'verified' && completion.origin === DOUBLE_ORIGIN
    ? 'This result was verified by a labelled test double, not a real container run; the server accepts it only when the operator allows labelled doubles.'
    : null;
}

/** What the detector choice (decision 1) means, in words. */
export const DETECTOR_POLICY_TEXT: Record<string, string> = {
  block_placeholders:
    'Placeholders block unless a person allowed them; stub words and values copied from the tests are flags to read.',
  strict: 'Strict: placeholders, stub words and values copied from the tests block unless a person allowed them.',
  flag_placeholders:
    'Only the deterministic checks block; placeholders, stub words and values copied from the tests are flags to read.',
};

/** The provider data-use gate's data classes (backend app/core/data_use.py), in words. */
export const DATA_CLASS_TEXT: Record<string, string> = {
  repository_source: 'repository source',
  project_files: 'project files',
  task_text: 'task text',
  niyantran_text: 'Niyantran text',
  documents: 'documents',
  figma: 'Figma files',
  model_drafted_daily: 'end-of-day facts',
  agent_session: 'agent session messages',
};
export const dataClassText = (name: string) => DATA_CLASS_TEXT[name] ?? humanize(name);

/** "a", "a and b", "a, b and c". */
const wordList = (items: string[]) =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** Classes that are not repository material: a synthetic repository mark does not describe them. */
const NOT_REPOSITORY_CLASSES = new Set(['task_text', 'niyantran_text', 'documents', 'figma', 'model_drafted_daily', 'agent_session']);

/** Why the gate left classes out of a request (its refusal code), in words. */
const WITHHELD_REASON_TEXT: Record<string, string> = {
  paid_tier_required: 'the paid tier is not confirmed',
  external_context_denied: 'the operator has not consented to send them to Gemini',
  data_use_not_attested: 'the operator has not confirmed data use for this provider',
};

/** WS16: the provider word of the data-use texts; another provider keeps its raw name. */
const PROVIDER_WORDS: Record<string, string> = { gemini: 'Gemini', anthropic: 'Claude', openai: 'OpenAI' };
/** WS16: Claude and OpenAI have their own data-use confirmation (backend data_use_attested). */
const OWN_CONFIRMATION_PROVIDERS: ReadonlySet<string> = new Set(['anthropic', 'openai']);

const namesOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string' && !!name) : [];

/**
 * The planning call's data use, in words, from exactly what the gate recorded: its basis, the data
 * classes the request carried (`classes`), those sent because the operator stated they are synthetic
 * (`synthetic_data_classes`) and those the gate left out, with its reason (`withheld_classes`,
 * `withheld_reason`). A class is called left out only when the server says so.
 */
export function dataUseText(use?: ModelDataUse | null): string | null {
  if (!use || typeof use !== 'object') return null;
  const classes = namesOf(use.classes);
  const statedSynthetic = namesOf(use.synthetic_data_classes);
  const withheld = namesOf(use.withheld_classes);
  const provider =
    typeof use.provider === 'string' && Object.prototype.hasOwnProperty.call(PROVIDER_WORDS, use.provider)
      ? PROVIDER_WORDS[use.provider]
      : String(use.provider || 'the provider');
  // A Claude or OpenAI record: its own data-use confirmation, not Gemini's paid tier.
  const own = typeof use.provider === 'string' && OWN_CONFIRMATION_PROVIDERS.has(use.provider);
  const repository = use.synthetic_repository ? ` ${use.synthetic_repository}` : '';
  const parts: string[] = [];
  switch (use.basis) {
    case 'synthetic_repository':
      parts.push(
        own
          ? `Sent to ${provider} without the data-use confirmation: the operator marked the repository${repository} synthetic.`
          : `Sent to ${provider} without the paid-tier confirmation: the operator marked the repository${repository} synthetic.`,
      );
      break;
    case 'synthetic_data':
      parts.push(
        own
          ? `Sent to ${provider} without the data-use confirmation: the operator stated this data is synthetic test material.`
          : `Sent to ${provider} without the paid-tier confirmation: the operator stated this data is synthetic test material.`,
      );
      break;
    case 'synthetic_test_harness':
      parts.push('Synthetic test harness (test environment only).');
      break;
    case 'paid_tier_attested':
      parts.push(`Sent to ${provider} under the operator’s paid-tier confirmation.`);
      break;
    case 'data_use_attested':
      parts.push(`Sent to ${provider} under the operator’s data-use confirmation.`);
      break;
    case 'provider_not_gated':
      parts.push(`Provider ${use.provider} is not covered by the Gemini data-use gate (its own per-repository rule applies).`);
      break;
    default:
      parts.push(`${humanize(String(use.basis))}.`);
  }
  parts.push(classes.length ? `The request carried ${wordList(classes.map(dataClassText))}.` : 'The server did not report what the request carried.');
  if (statedSynthetic.length)
    parts.push(
      `The operator stated that the ${wordList(statedSynthetic.map(dataClassText))} on this server ${statedSynthetic.length > 1 ? 'are' : 'is'} synthetic test material.`,
    );
  // An older server records no stated-synthetic classes: there the repository mark covered the
  // whole request, the task and Niyantran text included.
  if (use.basis === 'synthetic_repository' && use.synthetic_data_classes === undefined) {
    const beyond = classes.filter((name) => NOT_REPOSITORY_CLASSES.has(name)).map(dataClassText);
    if (beyond.length) parts.push(`The repository mark also covered the ${wordList(beyond)} in this request.`);
  }
  if (withheld.length) {
    // A Claude or OpenAI record names its own provider when consent is missing (B-7); Gemini's text stays.
    const why = !use.withheld_reason
      ? ''
      : own && use.withheld_reason === 'external_context_denied'
        ? `the operator has not consented to send them to ${provider}`
        : WITHHELD_REASON_TEXT[use.withheld_reason] ?? humanize(use.withheld_reason);
    parts.push(`Left out of this request: the ${wordList(withheld.map(dataClassText))}${why ? `, because ${why}` : ''}.`);
  }
  return parts.join(' ');
}

/**
 * The recomputed honesty a refused approval returns (409 `flags_not_acknowledged` carries it),
 * so the page can show the flags the server checked. Null for any other error.
 */
export function honestyFromError(error: unknown): CodingHonesty | null {
  if (!(error instanceof ApiError)) return null;
  const honesty = (error.data as { honesty?: unknown } | null)?.honesty as CodingHonesty | undefined;
  return honesty && typeof honesty === 'object' && Array.isArray(honesty.flag) && Array.isArray(honesty.block)
    ? honesty
    : null;
}
