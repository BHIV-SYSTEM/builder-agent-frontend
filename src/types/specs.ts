/**
 * Spec-driven planning (WS15 step A; architecture A-3, A-11 and A-12; backend app/specs/ and
 * app/api/routes/specs.py at /api/v1/specs). Builder accounts only: a candidate gets 403, an
 * unreachable task or spec 404, and with the spec tools off every route answers 503
 * feature_disabled. The server decides every rule; the browser shows its records and texts.
 *
 * Fields that a server may leave out are optional or nullable; the service's readers
 * (services/specs.ts) turn a missing value into "not available", never into "yes".
 */
import type { ModelCallRecord } from './models';

/** The three triage tracks. Direct is the default and has no spec (REQ-4). */
export const TRACKS = ['direct', 'light', 'full'] as const;
export type Track = (typeof TRACKS)[number];
/** A spec set is light or full. */
export type SpecTrack = Exclude<Track, 'direct'>;
export const SPEC_TRACKS: readonly SpecTrack[] = ['light', 'full'];

export const ARTIFACT_KINDS = ['brief', 'requirements', 'architecture', 'stories'] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

/** Every status of an artifact version (backend ARTIFACT_STATUSES). */
export const VERSION_STATUSES = ['draft', 'proposed', 'approved', 'rejected', 'superseded'] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];

/** Where a version's content came from (backend ARTIFACT_ORIGINS). */
export const ARTIFACT_ORIGINS = ['template', 'model', 'person'] as const;
export type ArtifactOrigin = (typeof ARTIFACT_ORIGINS)[number];

/** `origin_detail.provider` of a model draft made by the backend's labelled offline double. */
export const DRAFT_DOUBLE_PROVIDER = 'offline-test-double';

/**
 * Story statuses of the state view: the run-based ones (backend RUN_STORY_STATUS), `ready` and
 * `not_ready` before a run, and `dropped`. Only `accepted` means a run verified from real container
 * evidence and accepted by its distinct reviewer (REQ-24), and only for the story's current approved
 * content (D-A13). `changed_since_accepted`: the only accepted run implemented older approved
 * content of the story, so it must run again; it is not accepted.
 */
export const STORY_STATUSES = [
  'not_ready',
  'ready',
  'planning',
  'awaiting_approval',
  'running',
  'in_review',
  'needs_work',
  'blocked',
  'accepted',
  'changed_since_accepted',
  'dropped',
] as const;
export type StoryStatus = (typeof STORY_STATUSES)[number];

export const READINESS_VERDICTS = ['PASS', 'CONCERNS', 'FAIL'] as const;
export type ReadinessVerdict = (typeof READINESS_VERDICTS)[number];

// ------------------------------------------------------------------ A-3 documents

export const EARS_PATTERNS = ['ubiquitous', 'event', 'state', 'optional', 'unwanted', 'complex'] as const;
export type EarsPattern = (typeof EARS_PATTERNS)[number];
export const PRIORITIES = ['must', 'should', 'could'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const METHODS = ['test', 'review', 'demo'] as const;
export type Method = (typeof METHODS)[number];
export const LEVELS = ['low', 'medium', 'high'] as const;
export type Level = (typeof LEVELS)[number];
export const INVARIANT_KINDS = ['always', 'never'] as const;
export const DECISION_STATUSES = ['proposed', 'accepted'] as const;
export const INTERFACE_KINDS = ['http', 'event', 'cli', 'module'] as const;
export const FILE_CHANGES = ['create', 'modify'] as const;
export const STORY_SIZES = ['S', 'M', 'L'] as const;

export const SCHEMA_VERSIONS = {
  brief: 'spec-brief/1.0',
  requirements: 'spec-requirements/1.0',
  architecture: 'spec-architecture/1.0',
  stories: 'spec-stories/1.0',
} as const;

export interface Objective { id: string; text: string; target: string }
export interface SpecQuestion { id: string; text: string; blocking: boolean; answer: string }
export interface Requirement { id: string; pattern: EarsPattern; text: string; priority: Priority }
export interface Invariant { id: string; kind: (typeof INVARIANT_KINDS)[number]; text: string }
export interface SpecCheck { id: string; text: string; method: Method }
export interface EpicRef { key: string; title: string; goal: string; traces: string[] }
export interface ExternalSystem { name: string; purpose: string }
export interface ArchComponent { id: string; name: string; responsibility: string; paths: string[] }
export interface DataChange { entity: string; change: string }
export interface ArchInterface { name: string; kind: (typeof INTERFACE_KINDS)[number]; change: string }
export interface ArchDecision {
  id: string;
  title: string;
  context: string;
  options: string[];
  decision: string;
  consequences: string;
  status: (typeof DECISION_STATUSES)[number];
}
export interface ArchRisk { id: string; text: string; likelihood: Level; impact: Level; mitigation: string }
export interface AcceptanceCriterion { id: string; pattern: EarsPattern; text: string; verification: Method; test_hint: string }
export interface PlannedFile { path: string; change: (typeof FILE_CHANGES)[number]; why: string }
export interface Story {
  key: string;
  title: string;
  statement: string;
  traces: string[];
  enabling_reason: string;
  arch_refs: string[];
  acceptance: AcceptanceCriterion[];
  planned_files: PlannedFile[];
  depends_on: string[];
  size: (typeof STORY_SIZES)[number];
  risk: Level;
  notes: string;
}
export interface DroppedStory { key: string; reason: string }

export interface BriefDoc {
  schema_version: typeof SCHEMA_VERSIONS.brief;
  problem: string;
  users: string[];
  objectives: Objective[];
  constraints: string[];
  out_of_scope: string[];
  questions: SpecQuestion[];
}
export interface RequirementsDoc {
  schema_version: typeof SCHEMA_VERSIONS.requirements;
  summary: string;
  requirements: Requirement[];
  invariants: Invariant[];
  checks: SpecCheck[];
  out_of_scope: string[];
  questions: SpecQuestion[];
  epics: EpicRef[];
}
export interface ArchitectureDoc {
  schema_version: typeof SCHEMA_VERSIONS.architecture;
  overview: string;
  external_systems: ExternalSystem[];
  components: ArchComponent[];
  data_changes: DataChange[];
  interfaces: ArchInterface[];
  decisions: ArchDecision[];
  risks: ArchRisk[];
}
export interface StoriesDoc {
  schema_version: typeof SCHEMA_VERSIONS.stories;
  /** '' for a light spec's stories, else the epic they belong to. */
  epic_key: string;
  stories: Story[];
  dropped: DroppedStory[];
}
export interface SpecDocuments {
  brief: BriefDoc;
  requirements: RequirementsDoc;
  architecture: ArchitectureDoc;
  stories: StoriesDoc;
}
export type SpecDocument = SpecDocuments[ArtifactKind];

// ------------------------------------------------------------------ triage and config

/** One rule that fired: its id, weight, how often it counted and the phrases it matched. */
export interface TriageSignal { id: string; weight: number; count: number; matched: string[] }

/** The model calls of AI-drafting a track (REQ-32), with the server's own basis text. */
export interface ModelCallEstimate {
  full: number | null;
  light: number | null;
  /** The epics of the approved requirements, or null while they are assumed. */
  epics: number | null;
  epics_assumed: boolean;
  basis: string;
}

/** POST and GET /specs/triage: the rules' result and the final choice (REQ-1 to REQ-3). */
export interface TriageView {
  id: string;
  task_id: string;
  input_sha256: string;
  rules_version: string;
  score: number | null;
  margin: number | null;
  rule_track: Track;
  signals: TriageSignal[];
  /** The margin is within the rules' ask margin: a person chooses (REQ-2). */
  question: boolean;
  /** The three tracks, the rule track first. */
  options: Track[];
  final_track: Track;
  decided_by: 'rules' | 'user' | string;
  override_reason: string | null;
  created_by: string;
  created_at: string | null;
  model_call_estimate?: ModelCallEstimate | null;
}

export interface TriageHistory {
  latest: TriageView | null;
  history: TriageView[];
}

/** A task editor's choice of another track; the reason is 5 to 1000 characters (REQ-3). */
export interface TriageOverride { track: Track; reason: string }

/** Why a capability is off, in the server's exact words. */
export interface SpecReason { code: string; text: string }

/** GET /specs/config. */
export interface SpecConfig {
  enabled: boolean;
  drafting: {
    available: boolean;
    reason: SpecReason | null;
    budget_remaining: number | null;
  };
  packet: { soft: number | null; hard: number | null };
  rules_version: string | null;
}

// ------------------------------------------------------------------ versions and the state view

export interface ApprovalView {
  user_id: string;
  role: 'editor' | 'mentor' | string;
  decision: 'approve' | 'reject' | string;
  sha256: string;
  /** The approver authored the version: it is not an independent review. */
  self_authored: boolean;
  note: string | null;
  at: string | null;
}

/** One EARS lint finding; the message is Builder's fixed text. */
export interface LintFinding { ref: string; code: string; severity: 'error' | 'warning' | string; message: string }

export interface LintCounts {
  errors: number;
  warnings: number;
  /** Only on a full version view. */
  findings?: LintFinding[];
  /** Refs whose errors block proposing (409 ears_errors). Only on a full version view. */
  blocking_refs?: string[];
}

/** A version without its content (the versions list, the state view). */
export interface VersionSummary {
  id: string;
  spec_id: string;
  kind: ArtifactKind;
  epic_key: string;
  version: number;
  status: VersionStatus | string;
  origin: ArtifactOrigin | string;
  /** For a model draft: `offline-test-double` for the labelled double. */
  provider: string | null;
  content_sha256: string;
  /** The version's own compare-and-set revision (edit and propose send it). */
  revision: number;
  /** The server's staleness flag; null when the server did not report one (never read as fresh). */
  stale: boolean | null;
  /** `task_plan`, or the upstream kinds whose approved digest changed. */
  stale_reasons: string[];
  lint: LintCounts;
  /** The approvers the version needs under the spec's track and the task's mentor NOW (D-A11). */
  required_roles: string[];
  /**
   * D-A11: true only for an approved version whose approvals cover the roles required now. The
   * server sends false for every version that is not approved, so only `status: 'approved'` with
   * false means "approved but incomplete" (it counts as not approved). Null: not reported.
   */
  approval_complete?: boolean | null;
  /** The required roles no approval covers yet (empty for a rejected or superseded version). */
  missing_roles?: string[];
  /**
   * The server's fixed label for how an approval counts, for example D-A12's "Approved by the
   * mentor, who is also the only task editor (not independent review)". Null when it sends none.
   */
  approval_label?: string | null;
  approvals: ApprovalView[];
  author_ids: string[];
  created_by: string;
  created_at: string | null;
  updated_at: string | null;
  /**
   * WS16: the model-call/1 record of a Claude or OpenAI model draft. The reader keeps it only when it
   * is a record, so Gemini, double and older versions have no such key.
   */
  model_call?: ModelCallRecord | null;
}

/** GET /specs/{id}/artifacts/{aid} (and the answer of each version write). */
export interface VersionView extends VersionSummary {
  schema_version?: string;
  content?: SpecDocument | null;
  origin_detail?: Record<string, unknown>;
  based_on?: Record<string, unknown>;
  /** Builder's Markdown view; only GET .../artifacts/{aid} sends it. Inert text. */
  markdown?: string;
}

/** The latest and the approved version of one (kind, epic) in the state view. */
export interface ArtifactEntry {
  kind: ArtifactKind;
  epic_key: string;
  latest: VersionSummary;
  approved: VersionSummary | null;
}

export interface ReadinessFinding { code: string; severity: 'FAIL' | 'CONCERNS' | string; message: string; refs: string[] }

export interface Waves {
  by_story: Record<string, number>;
  /** Story keys by wave, wave 1 first. */
  order: string[][];
  /** Dependencies outside this set (other epics), satisfied for the waves. */
  external: string[];
  /** Stories on a dependency cycle (they get no wave). */
  cycle: string[];
}

/** GET /specs/{id}/readiness: one story set's verdict (REQ-15). */
export interface Readiness {
  verdict: ReadinessVerdict | string;
  findings: ReadinessFinding[];
  waves: Waves;
}

export interface StoryEntry {
  key: string;
  title: string;
  status: StoryStatus | string;
  run_id: string | null;
  run_status: string | null;
  wave: number | null;
  depends_on: string[];
  size: string;
  risk: string;
  /** The packet estimate, or null before the requirements are approved. */
  packet_tokens: number | null;
}

export interface DroppedEntry { key: string; reason: string; status: 'dropped' | string }

export interface StorySetView {
  epic_key: string;
  stories_artifact_id: string;
  stories_version: number;
  stories_status: VersionStatus | string;
  stale: boolean;
  readiness: { verdict: ReadinessVerdict | string; findings: ReadinessFinding[] };
  waves: Waves;
  stories: StoryEntry[];
  dropped: DroppedEntry[];
}

export interface SpecSummary {
  id: string;
  task_id: string;
  track: SpecTrack;
  status: 'active' | 'abandoned' | string;
  /** The spec's compare-and-set revision (PATCH sends it). Never the task revision (INV-4). */
  revision: number;
  triage_id: string | null;
  task_plan_sha256: string;
  created_by: string;
  created_at: string | null;
  updated_at: string | null;
  /** The spec was made from the task's current plan. */
  plan_current?: boolean;
}

export interface SpecCounts {
  artifacts: number;
  approved: number;
  stale: number;
  awaiting_approval: number;
  drafts: number;
  stories: number;
  stories_by_status: Record<string, number>;
}

/** The state view (spec-state/1.0) the panel shows (A-11). */
export interface SpecState {
  schema_version: string;
  as_of: string | null;
  task: { id: string; title: string; plan_approved: boolean; plan_sha256: string };
  spec: SpecSummary;
  track: SpecTrack;
  triage: {
    spec_decision: TriageView | null;
    latest: TriageView | null;
    /**
     * A triage decision newer than the spec's own chose another track than the spec's (B14). It
     * is only reported: nothing changes until a task editor acts. False when not reported.
     */
    conflicts_with_spec?: boolean;
  };
  artifacts: ArtifactEntry[];
  story_sets: StorySetView[];
  /** Builder's fixed next-step texts, in the order the work goes. */
  next_actions: string[];
  counts?: SpecCounts | null;
  model_call_estimate?: ModelCallEstimate | null;
}

// ------------------------------------------------------------------ requests and answers

export interface SpecCreateRequest {
  task_id: string;
  track: SpecTrack;
  /** The id of the triage decision on screen (409 triage_track_mismatch when it chose another track). */
  triage_id: string | null;
}

/** PATCH /specs/{id}: light <-> full, active <-> abandoned, with a reason of 5 to 1000 characters. */
export interface SpecChange {
  track?: SpecTrack;
  status?: 'active' | 'abandoned';
  reason: string;
}

/** What a write needs of a spec or a version: its id and its compare-and-set revision. */
export interface RevisionRef { id: string; revision: number }

/**
 * One spec event (GET /specs/{id}/events, oldest first). `data` holds the server's keys for the
 * action, for example `track_changed`: `{from, to, reason}`; keys the server keeps hidden never arrive.
 */
export interface SpecEvent {
  seq: number;
  action: string;
  actor_id: string;
  data: Record<string, unknown>;
  created_at: string | null;
}

/** The newest `track_changed` event of a spec, read for the Track card (FE-3). */
export interface TrackChange {
  actor_id: string;
  from: string;
  to: string;
  /** The person's reason, 5 to 1000 characters (inert text). */
  reason: string;
  at: string | null;
}

export interface DraftAttempt {
  id: string;
  spec_id: string;
  kind: string;
  epic_key: string;
  status: 'running' | 'finishing' | 'succeeded' | 'failed' | 'stale' | string;
  error_code: string | null;
  /** Builder's fixed text for the outcome; never model text. */
  text: string | null;
  provider: string | null;
  model: string | null;
  base_revision: number | null;
  input_sha256: string | null;
  artifact_id: string | null;
  tokens_used: number | null;
  duration_ms: number | null;
  created_by: string;
  created_at: string | null;
  finished_at: string | null;
  /**
   * WS16: the model-call/1 record of a Claude or OpenAI attempt. The server sends null for Gemini and
   * the doubles; the reader keeps the key only for a record.
   */
  model_call?: ModelCallRecord | null;
}

/** POST /specs/{id}/drafts: the attempt and, when one was stored, the new draft version. */
export interface ModelDraftResult {
  attempt: DraftAttempt;
  artifact: VersionView | null;
}

/** GET /specs/{id}/stories/{key}/packet. */
export interface StoryPacket {
  packet: Record<string, unknown>;
  sha256: string;
  tokens: number | null;
  soft: number | null;
  hard: number | null;
  over_soft: boolean;
  over_hard: boolean;
}

/** Why a story run cannot start, in the server's words. */
export interface PrefillBlocker { code: string; text: string }

/** GET /specs/{id}/stories/{key}/prefill: the coding intake fields for one story. */
export interface StoryPrefill {
  task_id: string;
  story_key: string;
  goal: string;
  acceptance_criteria: string;
  non_goals: string;
  write_paths: string[];
  packet_sha256: string;
  tokens: number | null;
  blockers: PrefillBlocker[];
}
