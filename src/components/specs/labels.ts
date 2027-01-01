import {
  DRAFT_DOUBLE_PROVIDER,
  type ApprovalView,
  type ArtifactKind,
  type ReadinessVerdict,
  type StoryStatus,
  type Track,
  type TriageView,
  type VersionStatus,
  type VersionSummary,
} from '../../types/specs';

/**
 * The words and tones of the Spec tab (architecture A-16). Colour is earned, as everywhere in
 * Builder (src/components/coding/ui.ts): the success tone belongs only to an accepted story, which
 * the server reports only for a run verified from real container evidence and accepted by its
 * distinct reviewer (REQ-24). An approved spec version, a readiness PASS, a template, an AI draft
 * and the offline double are never green. Amber means a named person must act or the work is not
 * independently reviewed; rose means something stopped.
 */

export type Tone = 'neutral' | 'success' | 'warning' | 'error';
export interface LabelTone {
  label: string;
  tone: Tone;
}

const own = <T extends object>(map: T, key: string): key is Extract<keyof T, string> =>
  Object.prototype.hasOwnProperty.call(map, key);

/** "Data change" from "data_change"; codes a newer server sends are shown readable, never hidden. */
export function humanCode(code: string | null | undefined): string {
  const text = String(code ?? '').split('_').join(' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Unknown';
}

// ------------------------------------------------------------------ tracks and kinds

export const TRACK_LABELS: Record<Track, string> = {
  direct: 'Direct — one agent, no spec',
  light: 'Light spec — one short spec and a few focused runs',
  full: 'Full spec — requirements, architecture and stories',
};
export const trackLabel = (track: string) => (own(TRACK_LABELS, track) ? TRACK_LABELS[track] : humanCode(track));

export const KIND_LABELS: Record<ArtifactKind, string> = {
  brief: 'Brief',
  requirements: 'Requirements',
  architecture: 'Architecture',
  stories: 'Stories',
};
/** "Requirements", or "Stories for E-2" for an epic's stories. */
export const artifactTitle = (kind: string, epicKey = '') =>
  `${own(KIND_LABELS, kind) ? KIND_LABELS[kind] : humanCode(kind)}${epicKey ? ` for ${epicKey}` : ''}`;

/** Who chose the track: the rules, or a task editor's override with a reason (REQ-3). */
export const decidedByText = (decision: Pick<TriageView, 'decided_by'>) =>
  decision.decided_by === 'user' ? 'Chosen by a person' : 'Chosen by the rules';

// ------------------------------------------------------------------ versions

export const VERSION_STATUS_LABELS: Record<VersionStatus, string> = {
  draft: 'Draft',
  proposed: 'Waiting for approval',
  approved: 'Approved',
  rejected: 'Rejected',
  superseded: 'Superseded',
};
export const SELF_APPROVED_LABEL = 'Approved by its author (not independent review)';
export const STALE_LABEL = 'Stale — an earlier step changed';
/** The server sent no staleness flag (an older server): never shown as current (FE-6). */
export const STALENESS_NOT_REPORTED = 'Staleness not reported';

const VERSION_TONES: Record<VersionStatus, Tone> = {
  draft: 'neutral',
  // A named approver must act.
  proposed: 'warning',
  // A person's approval of a plan is not verified work: never green.
  approved: 'neutral',
  rejected: 'error',
  superseded: 'neutral',
};

/**
 * Approved only by people who wrote it (each approval records `self_authored`, REQ-11): it is not
 * an independent review. A version with an approval by anyone else is not this.
 */
export function approvedByAuthorOnly(version: Pick<VersionSummary, 'status' | 'approvals'>): boolean {
  if (version.status !== 'approved') return false;
  const approvals = version.approvals.filter((item) => item.decision === 'approve');
  return approvals.length > 0 && approvals.every((item) => item.self_authored);
}

type ApprovalFacts = Pick<VersionSummary, 'status' | 'approvals'> &
  Partial<Pick<VersionSummary, 'required_roles' | 'approval_complete' | 'missing_roles' | 'approval_label'>>;

/**
 * D-A11: stored as approved, but its approvals do not cover the roles required now (for example the
 * mentor after a switch to the full track). It counts as not approved. Only `approved` with
 * `approval_complete: false` is this: the server sends false for every version not approved.
 */
export const approvalIncomplete = (version: Pick<ApprovalFacts, 'status' | 'approval_complete'>) =>
  version.status === 'approved' && version.approval_complete === false;

/** An approved version that counts as approved (a server that does not report completeness: its status). */
export const countsAsApproved = (version: Pick<ApprovalFacts, 'status' | 'approval_complete'>) =>
  version.status === 'approved' && version.approval_complete !== false;

const ROLE_ORDER = ['editor', 'mentor'];
/** Who holds a role, and whose approval a role needs (the server's next-step words). */
const ROLE_WHO: Record<string, string> = { editor: 'a task editor', mentor: 'the mentor' };
const ROLE_APPROVAL: Record<string, string> = { editor: "a task editor's", mentor: "the mentor's" };
const ordered = (roles: readonly string[]) => [
  ...ROLE_ORDER.filter((role) => roles.includes(role)),
  ...roles.filter((role) => !ROLE_ORDER.includes(role)),
];
const joinWords = (words: string[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

/** "the mentor's approval", "a task editor's and the mentor's approval" (D-A11's missing roles). */
export function stillNeedsText(roles: readonly string[]): string {
  const words = ordered(roles).map((role) => ROLE_APPROVAL[role] ?? `the ${humanCode(role).toLowerCase()}'s`);
  return `${words.length ? joinWords(words) : 'another'} approval`;
}

/**
 * The chip of an approved but incomplete version: the roles its approvals cover now (required minus
 * missing, as the server computes them), then what it still needs. For example "Approved by a task
 * editor — still needs the mentor's approval".
 */
export function incompleteApprovalLabel(version: Pick<ApprovalFacts, 'required_roles' | 'missing_roles'>): string {
  const missing = version.missing_roles ?? [];
  const covered = ordered((version.required_roles ?? []).filter((role) => !missing.includes(role)));
  const by = covered.map((role) => ROLE_WHO[role] ?? `the ${humanCode(role).toLowerCase()}`);
  return `${by.length ? `Approved by ${joinWords(by)}` : 'Approved'} — still needs ${stillNeedsText(missing)}`;
}

/**
 * A version's status chip. Approved but incomplete (D-A11) is amber and says what it still needs;
 * the server's own approval label (D-A12: the mentor who is also the only task editor) and an
 * approval only by the version's authors are amber too, because neither is an independent review.
 */
export function versionStatus(version: ApprovalFacts): LabelTone {
  if (approvalIncomplete(version)) return { label: incompleteApprovalLabel(version), tone: 'warning' };
  if (version.status === 'approved' && version.approval_label) return { label: version.approval_label, tone: 'warning' };
  if (approvedByAuthorOnly(version)) return { label: SELF_APPROVED_LABEL, tone: 'warning' };
  const status = version.status;
  if (own(VERSION_STATUS_LABELS, status)) return { label: VERSION_STATUS_LABELS[status], tone: VERSION_TONES[status] };
  return { label: humanCode(status), tone: 'neutral' };
}

/**
 * Every chip of a version: its status, then "Stale" when an upstream digest or the task plan
 * changed, or "Staleness not reported" when the server sent no flag.
 */
export function versionChips(version: ApprovalFacts & Pick<VersionSummary, 'stale'>): LabelTone[] {
  const chips = [versionStatus(version)];
  if (version.stale === true) chips.push({ label: STALE_LABEL, tone: 'warning' });
  else if (version.stale === null) chips.push({ label: STALENESS_NOT_REPORTED, tone: 'neutral' });
  return chips;
}

/**
 * The role a viewer decides a version under, as the server's approver_role works it out: the task
 * mentor decides as the mentor when the version needs one (D-A12: the mentor role takes
 * precedence), else a task editor as the editor. Null for anyone else. The server checks again.
 */
export function viewerRole(
  version: Pick<VersionSummary, 'required_roles'>,
  { canEdit, isMentor }: { canEdit: boolean; isMentor: boolean },
): 'editor' | 'mentor' | null {
  if (isMentor && version.required_roles.includes('mentor')) return 'mentor';
  return canEdit ? 'editor' : null;
}

/**
 * Whether to offer Approve and Reject: a proposed version to a required approver, or an approved
 * but incomplete one (D-A11) to a holder of a missing role, and never twice to the same person
 * (409 already_decided).
 */
export function decisionOffered(version: ApprovalFacts, viewerId: string, role: string | null): boolean {
  if (!role || version.approvals.some((item) => item.user_id === viewerId)) return false;
  if (version.status === 'proposed') return true;
  return approvalIncomplete(version) && (version.missing_roles ?? []).includes(role);
}

/** What changed under a stale version: "the task plan", "the approved requirements". */
export function staleReasonText(reason: string): string {
  if (reason === 'task_plan') return 'the task plan';
  const [kind, epic] = reason.split('@');
  const name = own(KIND_LABELS, kind) ? KIND_LABELS[kind].toLowerCase() : humanCode(kind).toLowerCase();
  return `the approved ${name}${epic ? ` for ${epic}` : ''}`;
}

export const ORIGIN_LABELS = {
  template: 'Template',
  model: 'AI draft — not approved',
  double: 'AI draft (offline test double)',
  person: 'Written by a person',
} as const;
/**
 * A model draft a person approved later: the status chip names the approval, so its origin only
 * says that an AI drafted it ("not approved" would contradict the chip).
 */
export const APPROVED_MODEL_ORIGIN = 'AI draft';

/** Where a version's content came from; model output is never shown as an approval (INV-2). */
export function originLabel(version: Pick<VersionSummary, 'origin' | 'provider' | 'status'>): string {
  if (version.origin === 'template') return ORIGIN_LABELS.template;
  if (version.origin === 'person') return ORIGIN_LABELS.person;
  if (version.origin === 'model') {
    if (version.provider === DRAFT_DOUBLE_PROVIDER) return ORIGIN_LABELS.double;
    return version.status === 'approved' || version.status === 'superseded' ? APPROVED_MODEL_ORIGIN : ORIGIN_LABELS.model;
  }
  return humanCode(version.origin);
}

/**
 * The approvers a version needs (REQ-12): always a task editor, and the mentor where required.
 * Only for a version still waiting for decisions (a draft or a proposed version, FE-2).
 */
export function requiredRolesText(roles: string[]): string {
  const mentor = roles.includes('mentor');
  return mentor ? 'Needs approval by a task editor and the task mentor.' : 'Needs approval by a task editor.';
}

/** The same rule for a decided version, which no longer waits for anyone (FE-2). */
export function requiredRolesRule(roles: string[]): string {
  return roles.includes('mentor') ? 'Required approvers: a task editor and the task mentor.' : 'Required approvers: a task editor.';
}

/** Versions that still wait for their approvers' decisions (FE-2: "Needs approval by …" only for these). */
export const awaitingDecisions = (status: string) => status === 'draft' || status === 'proposed';

/** One recorded decision, in words; an approval by the version's author says so. */
export function approvalText(item: Pick<ApprovalView, 'role' | 'decision' | 'self_authored'>): string {
  const who = item.role === 'mentor' ? 'The task mentor' : 'A task editor';
  const what = item.decision === 'reject' ? 'rejected' : 'approved';
  return `${who} ${what} it${item.self_authored ? ' as its author' : ''}.`;
}

// ------------------------------------------------------------------ stories and readiness

export const STORY_STATUS_LABELS: Record<StoryStatus, string> = {
  not_ready: 'Not ready',
  ready: 'Ready to start',
  planning: 'Planning',
  awaiting_approval: 'Plan waiting for approval',
  running: 'Running',
  in_review: 'In review',
  needs_work: 'Needs work',
  blocked: 'Blocked',
  accepted: 'Accepted',
  changed_since_accepted: 'Changed since accepted — run it again',
  dropped: 'Dropped',
  // WS15 step B (A-18): none of these is accepted work.
  needs_refresh: 'Needs a new run — its intent changed',
  reverify: 'Re-verify — run it again',
  intent_gap: 'Intent gap reported — change the story',
  accepted_kept: 'Kept by a person — not re-verified',
  accepted_on_double: 'Accepted on the test double — not real execution',
};

const STORY_TONES: Record<StoryStatus, Tone> = {
  not_ready: 'neutral',
  ready: 'neutral',
  planning: 'neutral',
  awaiting_approval: 'warning',
  running: 'neutral',
  in_review: 'warning',
  needs_work: 'warning',
  blocked: 'error',
  // The only green in the Spec tab: verified from real container evidence, accepted by a distinct
  // reviewer, for the story's current approved content (D-A13).
  accepted: 'success',
  // D-A13: the accepted run implemented older approved content; a person must run it again.
  changed_since_accepted: 'warning',
  dropped: 'neutral',
  // WS15 step B (REQ-28): never the success tone. A person must act, or the acceptance is not
  // re-verified or rests on the offline test double (no container ran).
  needs_refresh: 'warning',
  reverify: 'warning',
  intent_gap: 'warning',
  accepted_kept: 'warning',
  accepted_on_double: 'warning',
};

/** A story's status chip; only `accepted` takes the success tone. */
export function storyStatus(status: string): LabelTone {
  if (own(STORY_STATUS_LABELS, status)) return { label: STORY_STATUS_LABELS[status], tone: STORY_TONES[status] };
  return { label: humanCode(status), tone: 'neutral' };
}

export const VERDICT_TEXT: Record<ReadinessVerdict, string> = {
  PASS: 'Every readiness check passes.',
  CONCERNS: 'The stories may start; read the concerns first.',
  FAIL: 'Not ready: resolve the FAIL findings first.',
};

/** A readiness verdict's tone: PASS is a check of the plan, not verified work, so it stays neutral. */
export function verdictTone(verdict: string): Tone {
  if (verdict === 'FAIL') return 'error';
  if (verdict === 'CONCERNS') return 'warning';
  return 'neutral';
}
export const verdictText = (verdict: string) =>
  own(VERDICT_TEXT, verdict) ? VERDICT_TEXT[verdict] : 'The server sent a readiness verdict this page does not know.';
