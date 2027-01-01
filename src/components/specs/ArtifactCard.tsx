import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '../common/Button';
import { FIELD_HINT_CLASS } from '../common/fieldStyles';
import { Digest } from '../coding/Digest';
import { chipTone, statusChipClass, toneText } from '../coding/ui';
import { modelCallSummary } from '../models/modelText';
import { whenText } from '../tasks/format';
import type { ArtifactKind, VersionSummary, VersionView } from '../../types/specs';
import { domId } from './board';
import { ImpactPanel } from './ImpactPanel';
import {
  approvalIncomplete,
  approvalText,
  artifactTitle,
  awaitingDecisions,
  decisionOffered,
  originLabel,
  requiredRolesRule,
  requiredRolesText,
  staleReasonText,
  stillNeedsText,
  versionChips,
  viewerRole,
} from './labels';

/** One (kind, epic) of the spec: its latest and its approved version (either may be missing). */
export interface CardEntry {
  kind: ArtifactKind;
  epic_key: string;
  latest: VersionSummary | null;
  approved: VersionSummary | null;
  /** The brief on the full track: it never blocks the requirements. */
  optional?: boolean;
}

export interface CardActions {
  onTemplate: (entry: CardEntry) => void;
  onModelDraft: (entry: CardEntry) => void;
  onEdit: (version: VersionSummary) => void;
  onPropose: (version: VersionSummary) => void;
  onDecide: (version: VersionSummary, decision: 'approve' | 'reject') => void;
  /** The Markdown details opened: load the version view when it is not loaded yet. */
  onOpenMarkdown: (version: VersionSummary) => void;
}

/** Reasons a control is disabled, each shown once with an id the control points to. */
export interface CardBlocks {
  /** Any write of this spec (not a task editor, archived task, abandoned spec). */
  write: string | null;
  /** A decision (archived task, abandoned spec): a mentor decides without being a task editor. */
  decide: string | null;
  /** A new draft version (the write reasons, or the task plan is not approved). */
  draft: string | null;
  /** A template draft of this kind (stories need approved requirements). */
  template: string | null;
  /** A model draft: the server's reason while drafting is off, and the id of the note that shows it. */
  drafting: { text: string; id: string } | null;
}

export const NO_VERSION_TEXT = 'No version yet.';
export const OPTIONAL_BRIEF_TEXT = 'Optional: a brief can give the requirements their problem, users and objectives.';
const card = 'rounded-lg border border-surface-800 bg-surface-950 p-4';
const START_STATUSES = ['approved', 'rejected', 'superseded'];
const count = (value: number, word: string) => `${value} ${word}${value === 1 ? '' : 's'}`;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
      <dt className="text-surface-400">{label}</dt>
      <dd className="min-w-0 break-words text-surface-200">{children}</dd>
    </div>
  );
}

/**
 * After the recorded approvals: who a version still waits for while it waits (FE-2), what an
 * approved but incomplete version still needs (D-A11), and otherwise the rule, since a decided
 * version no longer needs anyone.
 */
export function approvalsTail(version: Pick<VersionSummary, 'status' | 'required_roles' | 'approval_complete' | 'missing_roles'>): string {
  if (awaitingDecisions(version.status)) return requiredRolesText(version.required_roles);
  if (approvalIncomplete(version))
    return `Still needs ${stillNeedsText(version.missing_roles ?? [])}, so it does not count as approved yet.`;
  return requiredRolesRule(version.required_roles);
}

/** Approve and Reject for one version, pinned to its digest (REQ-11). */
function DecisionButtons({
  version,
  reasonId,
  headingId,
  blocked,
  busy,
  onDecide,
}: {
  version: VersionSummary;
  reasonId: string;
  headingId: string;
  blocked: boolean;
  busy: boolean;
  onDecide: CardActions['onDecide'];
}) {
  const describedBy = blocked ? reasonId : headingId;
  return (
    <>
      <Button type="button" size="sm" disabled={blocked || busy} aria-describedby={describedBy} onClick={() => onDecide(version, 'approve')}>
        Approve version {version.version}
      </Button>
      <Button
        type="button"
        variant="danger-outline"
        size="sm"
        disabled={blocked || busy}
        aria-describedby={describedBy}
        onClick={() => onDecide(version, 'reject')}
      >
        Reject version {version.version}
      </Button>
    </>
  );
}

/**
 * One artifact of the spec (architecture A-16): its kind, version, status chip, origin and digest,
 * the lint counts, the Builder Markdown view in a <details> (inert text in a <pre>), and the next
 * action: Start from template or Draft with AI (a new version), Edit draft and Send for approval
 * (a draft), or Approve and Reject (a proposed version, for its required approvers, and an approved
 * but incomplete version for a holder of a role it still needs, D-A11). The digest shown is the one
 * an approval pins (REQ-11). Nothing here is green: an approved spec version is a person's decision
 * about a plan, not verified work.
 *
 * WS15 step B (A-19, P9 Amendment B-10): with `showImpact` (a server that reports the step B
 * policy), the approved or superseded version offers its impact report: the latest version when it
 * is approved or superseded, else the approved version apart from it; at most one per card. Each
 * panel is keyed by its version's id (D-B103), so a new version mounts a fresh panel and never
 * shows the report another version loaded.
 */
export function ArtifactCard({
  entry,
  view,
  viewError,
  viewerId,
  canEdit,
  isMentor,
  blocks,
  busy,
  actions,
  showImpact = false,
}: {
  entry: CardEntry;
  /** The latest version's view (content, Markdown, findings), once loaded. */
  view?: VersionView;
  viewError?: string;
  viewerId: string;
  canEdit: boolean;
  isMentor: boolean;
  blocks: CardBlocks;
  busy: boolean;
  actions: CardActions;
  /** WS15 step B: offer the impact report of the approved or superseded version. */
  showImpact?: boolean;
}) {
  const title = artifactTitle(entry.kind, entry.epic_key);
  const headingId = domId('spec-card', entry.kind, entry.epic_key);
  const reasonId = `${headingId}-reason`;
  const latest = entry.latest;
  // WS16: only a Claude or OpenAI model version carries a model-call record.
  const draftedWith = latest ? modelCallSummary(latest.model_call) : null;
  const approved = entry.approved;
  const startNew = !latest || START_STATUSES.includes(latest.status);
  const decided = latest?.approvals.find((item) => item.user_id === viewerId) ?? null;
  const who = { canEdit, isMentor };
  const approver = !!latest && decisionOffered(latest, viewerId, viewerRole(latest, who));
  // The approved version when a newer one is the latest; it may still need a role (D-A11).
  const approvedApart = approved && latest && approved.id !== latest.id ? approved : null;
  const approvedApprover = !!approvedApart && decisionOffered(approvedApart, viewerId, viewerRole(approvedApart, who));
  // WS15 step B (B-10): the one version whose impact report the card offers.
  const latestImpact = showImpact && !!latest && (latest.status === 'approved' || latest.status === 'superseded');
  const apartImpact = showImpact && !latestImpact && !!approvedApart;
  const newReason = blocks.draft ?? blocks.template;
  const shownReason =
    canEdit && startNew
      ? newReason
      : canEdit && latest?.status === 'draft'
        ? blocks.write
        : approver || approvedApprover
          ? blocks.decide
          : null;
  // While the Markdown is open, a new revision (after an edit) or a cleared error loads its view again.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open && latest && !view && !viewError) actions.onOpenMarkdown(latest);
  }, [open, latest?.id, latest?.revision, !!view, !!viewError]);
  return (
    <article aria-labelledby={headingId} className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h4 id={headingId} tabIndex={-1} className="text-base font-semibold text-white">
          {title}
        </h4>
        {latest ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-surface-300">Version {latest.version}</span>
            {versionChips(latest).map((chip) => (
              <span key={chip.label} className={`${statusChipClass} ${chipTone[chip.tone]}`}>
                {chip.label}
              </span>
            ))}
            <span className="text-surface-300">{originLabel(latest)}</span>
          </div>
        ) : (
          <span className="text-sm text-surface-300">{NO_VERSION_TEXT}</span>
        )}
      </div>
      {draftedWith && <p className="mt-1 break-words text-sm text-surface-300">{`Drafted with ${draftedWith}`}</p>}
      {entry.optional && !latest && <p className="mt-1 max-w-prose text-sm text-surface-300">{OPTIONAL_BRIEF_TEXT}</p>}
      {latestImpact && latest ? <ImpactPanel key={latest.id} specId={latest.spec_id} artifactId={latest.id} describedBy={headingId} /> : null}

      {latest && (
        <dl className="mt-3 grid gap-1.5 text-sm">
          <Fact label="Digest">
            <Digest value={latest.content_sha256} label={`${title} version ${latest.version} digest`} />
          </Fact>
          <Fact label="Validation">
            Schema valid (Builder stores only valid documents). EARS lint: {count(latest.lint.errors, 'error')},{' '}
            {count(latest.lint.warnings, 'warning')}.
          </Fact>
          <Fact label="Approvals">
            {latest.approvals.length
              ? latest.approvals.map((item) => `${approvalText(item)}${item.at ? ` (${whenText(item.at)})` : ''}`).join(' ')
              : 'None recorded.'}{' '}
            {approvalsTail(latest)}
          </Fact>
          {latest.stale && (
            <Fact label="Changed since">
              {latest.stale_reasons.length ? latest.stale_reasons.map(staleReasonText).join(', ') : 'an earlier step'}. Make a new
              version from the current records.
            </Fact>
          )}
        </dl>
      )}
      {approvedApart &&
        (approvalIncomplete(approvedApart) ? (
          <p className={`mt-2 max-w-prose text-sm ${toneText.warning}`}>
            Version {approvedApart.version} is approved but still needs {stillNeedsText(approvedApart.missing_roles ?? [])}, so no
            version of this artifact counts as approved yet.
          </p>
        ) : (
          <p className="mt-2 max-w-prose text-sm text-surface-300">
            Version {approvedApart.version} stays the approved version until a newer one is approved.
          </p>
        ))}
      {apartImpact && approvedApart ? (
        <ImpactPanel key={approvedApart.id} specId={approvedApart.spec_id} artifactId={approvedApart.id} describedBy={headingId} />
      ) : null}
      {approvedApprover && approvedApart && (
        <div className="mt-2 flex flex-wrap gap-2">
          <DecisionButtons
            version={approvedApart}
            reasonId={reasonId}
            headingId={headingId}
            blocked={!!blocks.decide}
            busy={busy}
            onDecide={actions.onDecide}
          />
        </div>
      )}

      {latest && (
        <details className="mt-3 text-sm" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary className="cursor-pointer font-medium text-brand-300">Markdown of version {latest.version}</summary>
          {view && view.markdown !== undefined ? (
            <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md border border-surface-800 bg-surface-900 p-3 text-[13px] text-surface-100">
              {view.markdown}
            </pre>
          ) : viewError ? (
            <p role="alert" className="mt-2 text-rose-300">
              {viewError}
            </p>
          ) : (
            <p role="status" className="mt-2 text-surface-300">
              Loading the Markdown view…
            </p>
          )}
        </details>
      )}
      {view?.lint.findings && view.lint.findings.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer font-medium text-brand-300">EARS lint findings ({view.lint.findings.length})</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-surface-300">
            {view.lint.findings.map((finding, index) => (
              <li key={`${finding.ref}-${finding.code}-${index}`} className="break-words">
                {finding.ref}: {finding.message} ({finding.severity})
              </li>
            ))}
          </ul>
          {view.lint.blocking_refs && view.lint.blocking_refs.length > 0 && (
            <p className="mt-1 text-amber-300">Blocks sending for approval: {view.lint.blocking_refs.join(', ')}.</p>
          )}
        </details>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {canEdit && startNew && (
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!!newReason || busy}
              aria-describedby={newReason ? reasonId : undefined}
              onClick={() => actions.onTemplate(entry)}
            >
              Start from template
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!!blocks.draft || !!blocks.drafting || busy}
              aria-describedby={blocks.draft ? reasonId : blocks.drafting ? blocks.drafting.id : undefined}
              onClick={() => actions.onModelDraft(entry)}
            >
              Draft with AI
            </Button>
          </>
        )}
        {canEdit && latest?.status === 'draft' && (
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!!blocks.write || busy}
              aria-describedby={blocks.write ? reasonId : undefined}
              onClick={() => actions.onEdit(latest)}
            >
              Edit draft
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!!blocks.write || busy}
              aria-describedby={blocks.write ? reasonId : undefined}
              onClick={() => actions.onPropose(latest)}
            >
              Send for approval
            </Button>
          </>
        )}
        {approver && latest && (
          <DecisionButtons
            version={latest}
            reasonId={reasonId}
            headingId={headingId}
            blocked={!!blocks.decide}
            busy={busy}
            onDecide={actions.onDecide}
          />
        )}
      </div>
      {latest?.status === 'proposed' && decided && (
        <p className="mt-2 text-sm text-surface-300">
          You {decided.decision === 'reject' ? 'rejected' : 'approved'} this version. {requiredRolesText(latest.required_roles)}
        </p>
      )}
      {latest?.status === 'proposed' && !approver && !decided && (
        <p className="mt-2 text-sm text-surface-300">Waiting for its approvers. {requiredRolesText(latest.required_roles)}</p>
      )}
      {latest && approvalIncomplete(latest) && !approver && (
        <p className="mt-2 text-sm text-surface-300">
          {decided ? 'You approved this version. ' : ''}Waiting for {stillNeedsText(latest.missing_roles ?? [])}.
        </p>
      )}
      {latest?.status === 'rejected' && (
        <p className="mt-2 text-sm text-surface-300">A rejection is final. Draft a new version to continue.</p>
      )}
      {shownReason && (canEdit || approver || approvedApprover) && (
        <p id={reasonId} className={`mt-2 ${FIELD_HINT_CLASS}`}>
          {shownReason}
        </p>
      )}
    </article>
  );
}
