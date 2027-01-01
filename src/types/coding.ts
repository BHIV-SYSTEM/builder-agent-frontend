import type { LiveCheckStatus, ModelCallRecord } from './models';

/** Every run status the backend writes (app/coding/service.py). */
export const CODING_RUN_STATUSES = [
  'inspected',
  'planning',
  'awaiting_approval',
  'approved',
  'running',
  'completed_pending_review',
  'test_failed',
  'timed_out',
  'blocked',
  'cancelled',
  'revision_requested',
  'rejected',
  'accepted_local_review',
] as const;
export type CodingRunStatus = (typeof CODING_RUN_STATUSES)[number];

export interface CodingCommand {
  id: string;
  language: string;
  /** `collect` lists tests with a fixed argv (for example `python -m pytest --collect-only -q`). */
  kind: 'syntax' | 'test' | 'collect';
  argv: string[];
  timeout_seconds: number;
}

/**
 * One honesty finding (coding-honesty/0.1). `detail` is Builder's own text; it never holds model
 * text beyond the matched marker.
 */
export interface CodingHonestyFinding { code: string; paths: string[]; marker?: string | null; detail?: string | null }
/**
 * Static honesty checks over the proposed files and the plan text (backend app/coding/honesty.py).
 * BLOCK findings stop the plan; every FLAG must be acknowledged by the run owner before approval.
 * Stored at proposal validation; absent on older servers and on plans stored before the rule.
 */
export interface CodingHonesty {
  schema_version: string;
  detector_policy: 'block_placeholders' | 'strict' | 'flag_placeholders';
  method: string;
  block: CodingHonestyFinding[];
  flag: CodingHonestyFinding[];
  not_checked: { code: string; reason: string }[];
  allowed_placeholders_applied: { path: string; marker: string }[];
  computed_at: string;
}
export type CompletionStatus = 'verified' | 'failed' | 'blocked' | 'not_run';
/** Counts parsed from a known summary line; null fields were not reported by that format. */
export interface CodingTestCounts { format: string; total: number | null; passed: number | null; failed: number | null; skipped: number | null }
/**
 * Completion computed by Builder from runner evidence, never from model text
 * (coding-completion/0.1). Only `verified` with `actual_container_execution` is a real run.
 */
export interface CodingCompletion {
  schema_version: string;
  status: CompletionStatus;
  origin: 'actual_container_execution' | 'offline_test_double' | null;
  expected_commands: string[];
  evidence_ids: string[];
  reasons: { code: string; detail?: string | null }[];
  test_counts: Record<string, CodingTestCounts>;
  repository_verification_ready: boolean | null;
  computed_at: string;
}
/** A placeholder a person allows in one file (entered on the intake form; at most 10). */
export interface AllowedPlaceholder { path: string; marker: string; reason: string }
/** The provider data-use gate's record for a model call (model-data-use/1). */
export interface ModelDataUse {
  schema: string;
  provider: string;
  /** Exactly the data classes the request carried. */
  classes: string[];
  /** `data_use_attested`: a Claude or OpenAI call under that provider's own data-use confirmation (WS16). */
  basis: 'synthetic_repository' | 'synthetic_data' | 'synthetic_test_harness' | 'paid_tier_attested' | 'data_use_attested' | 'provider_not_gated';
  synthetic_repository: string | null;
  /** Gemini and the providers outside the gate; a Claude or OpenAI record sends data_use_attested instead. */
  paid_tier_attested?: boolean;
  /** WS16: a Claude or OpenAI record's own data-use flag (CLAUDE_DATA_USE_ATTESTED, OPENAI_DATA_USE_ATTESTED). */
  data_use_attested?: boolean;
  consented_classes: string[];
  /** Newer servers: classes sent because the operator stated they are synthetic on this server (MODEL_SYNTHETIC_DATA_CLASSES). */
  synthetic_data_classes?: string[];
  /** Newer servers: classes the gate left out of this request (for example the task block), and why (a refusal code). */
  withheld_classes?: string[];
  withheld_reason?: string | null;
}
/** An enrolled reviewer as the server describes it (newer servers; `reviewer_ids` stays the source of truth). */
export interface CodingReviewer {
  id: string;
  /** Null or empty when the server has no account for this ID. */
  email: string | null;
  display_name: string | null;
  /** An active builder other than the caller: someone who can review the caller's run. */
  available: boolean;
  /** Why not, when not available: you, inactive, not_builder or unknown_account. */
  unavailable_reason?: string | null;
}
export interface CodingRepository {
  id: string;
  name: string;
  commit: string;
  read_paths: string[];
  write_paths: string[];
  reviewer_ids: string[];
  /** Names and availability of `reviewer_ids`; absent on older servers. */
  reviewers?: CodingReviewer[];
  can_create: boolean;
  allow_external_context: boolean;
  owner_operations?: string[];
  commands: CodingCommand[];
  /** The operator marked this repository's content as synthetic test material. Absent on older servers. */
  synthetic?: boolean;
  /** The operator marked this repository's toolchain image as able to run its tests. Absent on older servers. */
  verification_ready?: boolean;
}
export interface CodingModelProfile {
  id: string;
  provider: string;
  model: string;
  version: string;
  configured: boolean;
  /** Only reported for the UniGuru provider; false until owner evidence exists. */
  native_inference_verified?: boolean | null;
  /**
   * WS16 (absent on older servers): every entry names its provider, its key setting (never a value),
   * its limits and its operator-run live-check status ("passed" only for the same key label and model).
   */
  provider_name?: string;
  key_setting?: string;
  live_check?: LiveCheckStatus;
  max_output_tokens?: number;
  timeout_seconds?: number;
  /** Claude and OpenAI entries only: the key label and the effort and fallbacks a plan is sent with. */
  key_label?: string | null;
  key_label_name?: string | null;
  /** The manifest's own effort and fallbacks, present only when the manifest sets them. */
  effort?: string | null;
  effort_effective?: string | null;
  refusal_fallbacks?: string[] | null;
  refusal_fallbacks_effective?: string[];
}
/** An ACTIVE Builder Studio agent version (local stand-in, not Registry approved). */
export interface CodingAgentVersion {
  agent_id: string;
  slug: string;
  name: string;
  role: string;
  version_id: string;
  version_no: number;
  model_profile_ids: string[];
  repository_ids: string[];
  operations: string[];
  instruction_sha256?: string;
  registry_status?: string;
}
export interface CodingAgentIdentity {
  id: string;
  version: string;
  supervisor: string;
  registry_status: string;
  instruction_version?: string;
  /** Present when the run pinned a Builder Studio agent version. */
  version_id?: string;
  instruction_sha256?: string;
  builder_studio?: boolean;
}
export interface CodingCapabilities {
  contract_version: string;
  mode: 'manual_test';
  enabled: boolean;
  repositories: CodingRepository[];
  models: CodingModelProfile[];
  agent?: CodingAgentIdentity;
  /** Absent on servers without Builder Studio; may be empty. */
  agents?: CodingAgentVersion[];
  toolchains: { language: string; status: string; authority_ref: string | null }[];
  integration_status: { component: string; status: string; live_verified: boolean }[];
  blockers: { code: string; message: string }[];
  real_world_execution: false;
  policy_sha256?: string;
  /** The local SUM-SCRIPT decision validator (Developer Tools); absent on older servers. */
  sumscript_validator?: SumScriptValidatorStatus;
}

/**
 * The decision validator's status in GET /coding/capabilities (backend app/api/routes/coding.py):
 * a loopback-only adapter, separate from coding runs, that compiles one TransferFunds decision and
 * runs the validator's forward, enforce and validate stages. It never calls the validator's
 * execute route. Each field may be missing (an older or newer server): shown as not reported.
 */
export interface SumScriptValidatorStatus {
  status?: string;
  workflow?: string;
  execute_route_called?: boolean;
  live_verified?: boolean;
}

/** One constraint of a decision (backend app/coding/sumscript.py DecisionConstraint, strict). */
export interface SumScriptConstraint {
  left: string;
  operator: '==' | '!=' | '>' | '<' | '>=' | '<=';
  right: unknown;
}

/**
 * POST /coding/sumscript/compile-validate (backend DecisionInput: strict, no other keys; the
 * validator supports the TransferFunds intent only).
 */
export interface SumScriptDecision {
  decision_id: string;
  trace_id: string;
  intent: 'TransferFunds';
  actors: Record<string, unknown>;
  constraints: SumScriptConstraint[];
  context: Record<string, unknown>;
  timestamp: string;
}

/**
 * The answer of POST /coding/sumscript/compile-validate (backend `compile_and_validate`).
 * `status: "validated"` means the local validator's stages confirmed the compiled script: it is not
 * a SUM-SCRIPT execution (`execution_invoked` is false) and not canonical evidence. The stage
 * answers are the validator's own data. Every field is optional here: one the server leaves out is
 * shown as not reported.
 */
export interface SumScriptValidationResult {
  status?: string;
  execution_id?: string;
  trace_id?: string;
  steps?: unknown[];
  constraints?: unknown[];
  cet_hash?: string;
  forwarding?: Record<string, unknown>;
  enforcement?: Record<string, unknown>;
  validation?: Record<string, unknown>;
  execution_invoked?: boolean;
  canonical_evidence?: boolean;
}
export interface CodingAssignment {
  mode: 'manual_test';
  task_ref: string;
  repository_id: string;
  model_profile_id: string;
  reviewer_id: string;
  goal: string;
  acceptance_criteria: string;
  non_goals: string;
  write_paths: string[];
  deadline: string;
  execution_budget_seconds: number;
  model_attempt_budget: number;
  parent_run_id?: string;
  /** Sent only when the run starts from an approved, project-linked task. */
  task_id?: string;
  project_id?: string;
  /** Sent only when a Builder Studio agent version is chosen. */
  agent_version_id?: string;
  /** Placeholders a person allows; the key is omitted when there are none (earlier request digests stay the same). */
  allowed_placeholders?: AllowedPlaceholder[];
  /**
   * WS15 step A: the approved story of the linked task's spec this run implements ("S-1.2"). Sent
   * only for a story run, which needs task_id; omitted otherwise, so other runs' bodies are unchanged.
   */
  story_key?: string;
}
export interface CodingResult {
  id: string;
  /** `collect_baseline` lists the tests of the pinned source before the change (workspace `baseline`). */
  kind: 'version' | 'syntax' | 'test' | 'collect' | 'collect_baseline';
  language: string;
  argv: string[];
  exit_code: number | null;
  stdout: string;
  stderr: string;
  status: string;
  evidence_origin: string;
  started_at?: string;
  finished_at?: string;
  duration_seconds?: number;
  termination_reason?: string | null;
  container_removed: boolean;
  output_truncated?: boolean;
  output_secret_redacted?: boolean;
  /** The toolchain image the command ran in (a pinned digest for real container runs). */
  image?: string;
  stdout_sha256?: string;
  stderr_sha256?: string;
  /** Counts parsed from a known test summary line; null when the format is unknown. */
  test_counts?: CodingTestCounts | null;
  /** `baseline`: run on the pinned source before the change (collect_baseline records). */
  workspace?: 'baseline';
}
/** Bounded, allow-listed cause metadata; never raw model output or provider text. */
export interface CodingFailureDetails {
  reason: string;
  fields?: { field: string; type: string }[];
  finish_reason?: string;
  output_tokens?: number;
  thinking_tokens?: number;
  http_status?: number;
  provider_status?: string;
  line?: number;
  column?: number;
}
export interface CodingFailure { code: string; message: string; details?: CodingFailureDetails }
export interface CodingPlanningAttempt {
  attempt: number | null;
  at: string;
  outcome: string;
  details?: CodingFailureDetails;
  tokens_used?: number;
  resolved_model?: string;
  /** WS16: the model-call/1 record of a Claude or OpenAI planning call; absent for Gemini and older servers. */
  model_call?: ModelCallRecord;
}
/** One integrity flag; older/newer servers may send a bare code or an object. */
export type CodingIntegrityFlag =
  | string
  | { flag?: string; code?: string; id?: string; path?: string; paths?: string[]; detail?: string; message?: string };
/**
 * Test-integrity assessment (coding-integrity/0.1): static heuristics over the
 * proposed files. Absent on older servers and null before a plan exists.
 */
export interface CodingIntegrity {
  schema_version?: string;
  method?: string;
  flags?: CodingIntegrityFlag[];
  /** Affected paths per flag code. */
  paths?: Record<string, string[]>;
  protected_paths_checked?: boolean;
  /**
   * Integrity-only verdict: any flag fails it, a clean proposal checked against the
   * run's pinned protected paths passes, null means not scored. Never a reward decision.
   */
  integrity_gate?: 'pass' | 'fail' | null;
  /**
   * Legacy, older servers only: an execution-blind value that current servers no
   * longer send. Tolerated when reading, never shown as reward eligibility (that is
   * decided only in the evaluation dataset and needs actual container execution).
   */
  reward_eligible?: boolean;
}
/** Proposed execution_event mapping; exported for review only and never sent. */
export interface CodingExecutionEvent {
  schema_version?: string;
  canonical_schema?: string;
  delivery?: string;
  status?: string;
  [key: string]: unknown;
}
export interface CodingRunEvent { revision: number; event: string; at: string; status: string }
export interface CodingRunSummary {
  id: string;
  revision: number;
  owner_id: string;
  reviewer_id: string;
  status: CodingRunStatus;
  /** ISO time. Some servers omit the offset for UTC values; read with parseServerTime. */
  created_at: string;
  updated_at: string;
  task_ref: string;
  repository_id: string;
  goal: string;
  failure?: CodingFailure;
  task_id?: string | null;
  project_id?: string | null;
  /** For task-linked runs: the task revision whose approved plan the run implements. */
  task_revision?: number | null;
  /**
   * Story runs only (WS15 step A): the story the run implements. Absent for other runs and on older
   * servers. Sent in run lists; a run's details carry it as details.assignment.story_key.
   */
  story_key?: string | null;
}
/**
 * What a story run pinned at creation (backend app/coding/story_context.py): the story, its
 * approved stories version and the digest of the packet sent to the model. The packet body stays on
 * the server. Absent for other runs and on older servers.
 */
export interface CodingStoryContext {
  spec_id: string;
  story_key: string;
  epic_key?: string;
  stories_artifact_id?: string;
  stories_version?: number;
  stories_sha256?: string;
  story_sha256?: string;
  packet_sha256?: string;
  planned_files?: { path: string; change?: string; why?: string }[];
  track?: string;
}
/** One file of a stacked run: `applied`, or `already_present` in the pinned commit. */
export interface StackFile { path: string; action: string; result: 'applied' | 'already_present' | string; sha256: string }
/** One accepted dependency run a stacked run was built on (spec-stack/1). */
export interface StackRun {
  story_key: string;
  epic_key: string;
  run_id: string;
  owner_id: string;
  story_sha256: string;
  plan_sha256: string;
  candidate_sha256: string;
  reviewed_evidence_sha256: string;
  evidence_origin: string | null;
  files: StackFile[];
}
/**
 * WS15 step B (A-8): the record of a story run's stacked base: the pinned commit plus Builder's own
 * copy of the accepted changes of the stories it depends on. Builder-local: nothing is written to
 * the repository. Absent on runs without a stack and on older servers.
 */
export interface StackRecord {
  schema: string;
  commit: string;
  base_sha256: string;
  runs: StackRun[];
  bytes: number;
  /** For a revision: its parent run and whether it stacks the same runs (a record, not a gate). */
  parent?: { run_id: string; same_stack: boolean };
}
/** POST /coding/runs/{id}/intent-gap: the story the report names and its new status. */
export interface RunIntentGap { story_key: string; epic_key: string; status: string; reported_at: string | null }
export interface CodingRun extends Omit<CodingRunSummary, 'task_ref' | 'repository_id' | 'goal' | 'failure' | 'task_id' | 'project_id' | 'task_revision'> {
  details: {
    assignment: CodingAssignment;
    attempt_number: number;
    policy_sha256: string;
    agent: CodingAgentIdentity;
    model: CodingModelProfile;
    resolved_model?: string | null;
    /** WS16: the model-call/1 record of the run's Claude or OpenAI plan; absent or null for Gemini and older servers. */
    model_call?: ModelCallRecord | null;
    model_attempts: number;
    tokens_used: number | null;
    cost: number | null;
    snapshot: { commit: string; sha256: string; files: Record<string, string>; detected_languages?: Record<string, string>; unclassified_paths?: string[]; stack?: StackRecord };
    commands: CodingCommand[];
    runtime_class?: string;
    plan?: {
      summary: string; steps: string[]; risks: string[]; changes: { path: string; content: string; action: string }[];
      instruction_sha256?: string; response_schema_sha256?: string;
      /** Prompt provenance of newer servers: the Builder base rules (L0), the standards layer (L1) and the composed system text. */
      base_layer_sha256?: string; base_layer_version?: string;
      standards_sha256?: string | null; standards_version?: string | null;
      composed_system_sha256?: string;
      /** Task-linked runs: the approved task plan and the task block actually sent to the model. */
      task_plan_sha256?: string; task_block_sha256?: string;
      /** Story runs: the digest of the story packet sent to the model in place of the task block (REQ-20). */
      story_packet_sha256?: string;
      /** WS15 step B (A-8): the digest of the snapshot's stack record, for a stacked story run. */
      stack_sha256?: string;
      data_use?: ModelDataUse;
    };
    plan_sha256?: string;
    plan_approval?: { actor_id: string; at: string; plan_sha256: string; kind?: string; acknowledged_flags?: string[]; honesty_sha256?: string };
    planning_attempts?: CodingPlanningAttempt[];
    diff?: string;
    execution?: { started_at: string; finished_at?: string; commands: CodingResult[]; source_modified: boolean; toolchain_versions: Record<string, string> };
    review?: { decision: string; comment: string; actor_id: string; at: string };
    failure?: CodingFailure;
    cancellation?: { actor_id: string; at: string };
    integrity?: CodingIntegrity | null;
    /** Honesty checks (stored at proposal validation); absent on older servers. */
    honesty?: CodingHonesty | null;
    /** Completion from runner evidence (stored at execution finish, else computed on read); absent on older servers. */
    completion?: CodingCompletion | null;
    /** Story runs only (WS15 step A): the story and packet digest the run pinned at creation. */
    story_context?: CodingStoryContext | null;
    /**
     * Story runs only: the story's acceptance criteria the plan cites and those it does not.
     * Advisory: never a honesty flag and in no digest.
     */
    story_checks?: { cited?: string[]; uncited?: string[] } | null;
    events: CodingRunEvent[];
    independent_validation: { authority: string; status: string };
    canonical_evidence: { authority: string; status: string };
    pmc_closure: string;
  };
}
