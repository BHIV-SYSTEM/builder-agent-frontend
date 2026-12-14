export interface SumScriptConstraint {
  left: string;
  operator: '==' | '!=' | '>' | '<' | '>=' | '<=';
  right: unknown;
}

export interface SumScriptDecision {
  decision_id: string;
  trace_id: string;
  intent: 'TransferFunds';
  actors: Record<string, unknown>;
  constraints: SumScriptConstraint[];
  context: Record<string, unknown>;
  timestamp: string;
}

export interface SumScriptValidationResult {
  status: 'validated';
  execution_id: string;
  trace_id: string;
  steps: unknown[];
  constraints: unknown[];
  cet_hash: string;
  forwarding: Record<string, unknown>;
  enforcement: Record<string, unknown>;
  validation: Record<string, unknown>;
  execution_invoked: false;
  canonical_evidence: false;
}

export interface CodingCommand {
  id: string;
  language: string;
  kind: 'syntax' | 'test';
  argv: string[];
  timeout_seconds: number;
}
export interface CodingRepository {
  id: string;
  name: string;
  commit: string;
  read_paths: string[];
  write_paths: string[];
  reviewer_ids: string[];
  can_create: boolean;
  allow_external_context: boolean;
  commands: CodingCommand[];
}
export interface CodingCapabilities {
  contract_version: string;
  mode: 'manual_test';
  enabled: boolean;
  repositories: CodingRepository[];
  models: { id: string; provider: string; model: string; version: string; configured: boolean }[];
  agent?: { id: string; version: string; supervisor: string; registry_status: string };
  toolchains: { language: string; status: string; authority_ref: string | null }[];
  sumscript_validator?: {
    status: string;
    workflow: string;
    execute_route_called: false;
    live_verified: boolean;
  };
  integration_status: { component: string; status: string; live_verified: boolean }[];
  blockers: { code: string; message: string }[];
  real_world_execution: false;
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
}
export interface CodingResult {
  id: string;
  kind: 'version' | 'syntax' | 'test';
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
}
export interface CodingRunSummary {
  id: string;
  revision: number;
  owner_id: string;
  reviewer_id: string;
  status: string;
  created_at: string;
  updated_at: string;
  task_ref: string;
  repository_id: string;
  goal: string;
  failure?: { code: string; message: string };
}
export interface CodingRun extends Omit<CodingRunSummary, 'task_ref' | 'repository_id' | 'goal' | 'failure'> {
  details: {
    assignment: CodingAssignment;
    attempt_number: number;
    policy_sha256: string;
    agent: NonNullable<CodingCapabilities['agent']>;
    model: CodingCapabilities['models'][number];
    resolved_model?: string | null;
    model_attempts: number;
    tokens_used: number | null;
    cost: number | null;
    snapshot: { commit: string; sha256: string; files: Record<string, string>; detected_languages?: Record<string, string>; unclassified_paths?: string[] };
    commands: CodingCommand[];
    plan?: { summary: string; steps: string[]; risks: string[]; changes: { path: string; content: string; action: string }[] };
    plan_sha256?: string;
    plan_approval?: { actor_id: string; at: string; plan_sha256: string };
    diff?: string;
    execution?: { started_at: string; finished_at?: string; commands: CodingResult[]; source_modified: boolean; toolchain_versions: Record<string, string> };
    review?: { decision: string; comment: string; actor_id: string; at: string };
    failure?: { code: string; message: string };
    events: { revision: number; event: string; at: string; status: string }[];
    independent_validation: { authority: string; status: string };
    canonical_evidence: { authority: string; status: string };
    pmc_closure: string;
  };
}

export interface CodingEvidenceReport {
  schema_version: string;
  canonical: boolean;
  destination: string;
  review_target_sha256: string;
  sha256: string;
  run: { id: string; revision: number; status: string };
}
