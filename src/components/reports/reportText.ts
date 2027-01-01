/*
 * The texts of the advisory review reports (Stage 2 part 3, WS3 v1; ARCHITECTURE.md A-17 with A-26
 * and Amendment B-2 to B-5).
 *
 * The first part mirrors the backend's app/agent/reviews/texts.py verbatim: each text is its own
 * double-quoted literal on one line, with the backend's ASCII apostrophes and its placeholders, so the
 * backend's tests/test_review_docs.py finds every one of them here (D-R19, D-R94). Never reword one,
 * and never build one from parts. The server fills every limit it sends, so a view shows the server's
 * text; fillText is for a text the browser fills itself.
 *
 * The second part holds the UI's own labels, then the tones, which are amber or neutral only (INV-8).
 * Every text here is shown as inert text.
 */

// ---------------------------------------------------------------- mirrored from texts.py (A-4)

export const BANNER = "Advisory AI check. It does not replace the human reviewer or PARIKSHAK validation.";

/** Shown on every completed report, in this order; {count} is the number of files sent. */
export const ALWAYS_TEXTS: Readonly<Record<string, string>> = {
  one_model_call: "This report made one model call. It ran no tools, commands or tests, and it changed nothing.",
  no_findings_is_not_proof: "No findings does not mean the change is correct or secure.",
  evidence_checks_by_code: "Builder's code computed the evidence checks EV-01 to EV-09; the model only explained them.",
  agent_judged: "The model's judgements are agent-judged and advisory. A cited file, line or check exists, but that does not prove the finding is right.",
  files_reviewed: "Only the files Builder pinned for this run were reviewed ({count} files); the rest of the repository was not seen.",
  no_tests_or_attacks: "Tests and attacks in a disposable copy come with the agent runtime; this report did not test or attack anything.",
};

/** In place of one_model_call when the offline review double answered (A-26 CR-2). */
export const ONE_DOUBLE_CALL_TEXT = "This report made one call to the offline review double; no model was called. It ran no tools, commands or tests, and it changed nothing.";

/** In place of agent_judged on the offline review double's report (D-R62). */
export const DOUBLE_FIXED_ANSWERS_TEXT = "The offline review double's answers are fixed test answers, not model judgements. A cited file, line or check exists, but that does not prove the finding is right.";

/** Right after the always-shown texts on a completed report: the model-answered items' counts (A-26 CR-11). */
export const COVERAGE_COUNTS_TEXT = "Rubric coverage (agent-judged): {checked} checked, {not_applicable} not applicable and {not_checked} not checked of {total} model-answered items; Builder computed the nine evidence checks.";

/** A failed report's limits, in this order (A-26 CR-2). */
export const FAILED_LIMIT_TEXTS: Readonly<Record<string, string>> = {
  call_failed: "This check made at most one model call, and it produced no report. It ran no tools, commands or tests, and it changed nothing.",
  evidence_checks_only: "Builder's code computed the evidence checks EV-01 to EV-09; no model explained them.",
  no_tests_or_attacks: "Tests and attacks in a disposable copy come with the agent runtime; this report did not test or attack anything.",
};

/** In place of call_failed when the offline review double answered or raised (A-26 CR-2). */
export const DOUBLE_CALL_FAILED_TEXT = "This check made one call to the offline review double, and it produced no report; no model was called. It ran no tools, commands or tests, and it changed nothing.";

/** Shown when they apply, in this order. */
export const CONDITIONAL_TEXTS: Readonly<Record<string, string>> = {
  same_model_profile: "The same model profile wrote this run's plan.",
  profile_changed: "This run's model profile changed in the manifest after its plan; the review used the profile's current settings.",
  offline_review_double: "Offline test double: no model was called.",
  double_evidence: "The run's results come from the offline test double, not real execution.",
  task_plan_withheld: "The approved task plan was not sent ({reason}), so plan conformance was checked against the assignment only.",
  task_plan_off: "The approved task plan was not sent (REVIEW_SEND_TASK_PLAN is never), so plan conformance was checked against the assignment only.",
  task_plan_readers: "The approved task plan was not sent because a reader of this report cannot see the task, so plan conformance was checked against the assignment only.",
  task_plan_changed: "The task's plan changed after this run started, so plan conformance was checked against the assignment only.",
  task_plan_too_large: "The approved task plan did not fit the review's input limit, so plan conformance was checked against the assignment only.",
  story_packet_off: "The story's packet was not sent (REVIEW_SEND_TASK_PLAN is never), so the story's criteria were checked against the assignment only.",
  story_packet_readers: "The story's packet was not sent because a reader of this report cannot see the task, so the story's criteria were checked against the assignment only.",
  files_left_out: "{count} pinned files did not fit the review's input limit and were not reviewed.",
  changed_files_left_out: "The full new content of {count} changed files did not fit the review's input limit; only their diff was reviewed.",
  findings_capped: "{count} more findings were not stored (REVIEW_MAX_FINDINGS is {limit}).",
  text_redacted: "Text that looked like a credential was replaced with [REDACTED] in this report.",
  overclaim_words: "The model's text used a word Builder never uses in a report (compliant, certified, production-ready or IBM-approved); treat it as an unverified claim.",
  threat_model_rows_dropped: "{count} threat model rows named elements or flows that do not exist and were left out.",
  threat_model_ignored: "The model returned a threat model, which only /security reports keep; it was left out.",
  coverage_answers_ignored: "{count} coverage answers named no model-answered rubric item of this report and were left out.",
};

export const STALE_TEXT = "The run changed after this report (its plan, approval or evidence records). Run the check again for a current report.";

export const RUNNING_TEXT = "The check is running. Its report appears here when the model answers.";

/** By verdict; every verdict text ends with a period. */
export const VERDICT_TEXTS: Readonly<Record<string, string>> = {
  inconclusive: "Inconclusive: the review could not cover everything it had to. See why below.",
  serious_findings: "Serious findings: a critical or high finding is confirmed by a failed evidence check.",
  changes_recommended: "Changes recommended: there are critical, high or medium findings to look at.",
  minor_findings: "Minor findings only.",
  no_findings: "No findings. This does not mean the change is correct or secure.",
};

/** A failed report's text, by its error code. */
export const FAILURE_TEXTS: Readonly<Record<string, string>> = {
  invalid_output: "The model's answer did not match the report schema. This check recorded no findings.",
  provider_unavailable: "The AI provider is unavailable. This check recorded no findings.",
  provider_timeout: "The AI provider did not answer in time. This check recorded no findings.",
  context_limit: "The review did not fit the model's limits. This check recorded no findings.",
  credits_exhausted: "This profile's credits are used up; choose another profile.",
  provider_refused: "The model declined this review. This check recorded no findings.",
  internal_error: "Builder could not finish this check. This check recorded no findings.",
};

/**
 * Fills each `{word}` placeholder whose word is an own key of `values` holding a string or a finite
 * number; every other placeholder stays as it is.
 */
export function fillText(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{([a-z_]+)\}/g, (placeholder: string, word: string) => {
    if (!Object.prototype.hasOwnProperty.call(values, word)) return placeholder;
    const value: unknown = values[word];
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return placeholder;
  });
}

// ---------------------------------------------------------------- the UI's own labels (A-17)

export const CHECKS_TAB_LABEL = 'Checks';
export const PANEL_HEADING = 'Advisory AI checks';
export const FOCUS_LABEL = 'Focus (optional)';
export const FOCUS_HINT = 'Sent to the reviewer as data, never as instructions. At most 4000 characters; no credentials or email addresses.';
export const EMPTY_TEXT = 'No checks on this run yet.';
export const POLICY_SUMMARY = 'Server policy';
export const MERMAID_LABEL = 'Mermaid source (shown as text; not rendered)';
export const EXCERPT_LABEL = 'Excerpt cut by Builder from the run’s records';
export const PREFILL_BUTTON = 'Use approved findings in a revision';
export const PREFILL_NOTICE = 'The approved findings were added to the Revised assignment box. Nothing is sent until you create the revised attempt.';
export const PREFILL_TOO_LONG = 'The approved findings do not fit in the Revised assignment box (6,000 characters). Shorten the text in the box first.';
export const OLDER_BUTTON = 'Show older checks';
export const APPROVE_BUTTON = 'Approve for fixing';
export const DISMISS_BUTTON = 'Dismiss';
export const NOTE_LABEL = 'Note (optional)';
/** The owner's hint where decisions are final (D-R116 item 8); the browser's own text, not a mirrored one. */
export const DECISIONS_FINAL_HINT = 'Decisions are final on this server: once you approve or dismiss a finding, you cannot change it.';
/** After a model line or a list entry's kind when the offline review double answered (D-R116 item 11), as modelCallSummary writes it. */
export const DOUBLE_SUFFIX = ' (offline test double)';

export const KIND_LABELS: Readonly<Record<string, string>> = { review: 'Review', security: 'Security', audit: 'Audit' };
export const SEVERITY_LABELS: Readonly<Record<string, string>> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Info' };
export const BASIS_LABELS: Readonly<Record<string, string>> = {
  confirmed_by_check: 'Confirmed by a failed evidence check',
  code_reading: 'From reading the code',
  suspected: 'Suspected (not supported by a check or a cited line)',
};
export const AUTHOR_LABELS: Readonly<Record<string, string>> = {
  builder: 'Builder finding (from a failed evidence check)',
  model: 'agent-judged (advisory)',
};
export const EV_RESULT_LABELS: Readonly<Record<string, string>> = {
  pass: 'Passed (computed by Builder)',
  fail: 'Failed (computed by Builder)',
  not_applicable: 'Not applicable',
  not_checked: 'Not checked',
};
export const COVERAGE_LABELS: Readonly<Record<string, string>> = { checked: 'Checked', not_applicable: 'Not applicable', not_checked: 'Not checked' };

// ---------------------------------------------------------------- tones (INV-8, D-R15)

/** A report's tone: amber (`warning`) or neutral, and nothing else. */
export type ReportTone = 'warning' | 'neutral';

const AMBER_VERDICTS: readonly string[] = ['inconclusive', 'serious_findings', 'changes_recommended'];

/** Amber for the three verdicts a person should look at; neutral for the other two and anything unknown. */
export function verdictTone(verdict: unknown): ReportTone {
  return typeof verdict === 'string' && AMBER_VERDICTS.includes(verdict) ? 'warning' : 'neutral';
}

/** Amber for a failed evidence check only; every other result, and anything unknown, is neutral. */
export function evTone(result: unknown): ReportTone {
  return result === 'fail' ? 'warning' : 'neutral';
}
