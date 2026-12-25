import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Archive,
  BadgeCheck,
  Bot,
  ChevronRight,
  CopyPlus,
  Download,
  FlaskConical,
  Info,
  Loader2,
  Lock,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { AccountSelect, type KnownAccount } from '../components/common/AccountSelect';
import { Badge } from '../components/common/Badge';
import { Button, type ButtonVariant } from '../components/common/Button';
import { FIELD_CLASS } from '../components/common/fieldStyles';
import { Digest } from '../components/coding/Digest';
import { profileOptionText } from '../components/models/modelText';
import { HolderMarker, MARKER_WORDS, initialsOf, serverTime, type StationState } from '../components/route';
import { useAuth } from '../context/AuthContext';
import { agentRuntimeApi } from '../services/agentRuntime';
import { codingApi } from '../services/coding';
import { personLabel, searchBuilders, usersApi } from '../services/users';
import type { DirectoryAccount } from '../types/users';
import {
  MAX_INSTRUCTION_CHARS,
  MAX_NOTE_CHARS,
  OPERATION_HELP,
  ROLE_LABELS,
  STUDIO_LABEL,
  accountLabel,
  studioAccountIds,
  type AccountNames,
  actionRequest,
  agentsApi,
  applyAgentResult,
  canEditAgent,
  downloadJson,
  isConflict,
  isForbidden,
  lineDiff,
  openDraftOf,
  precheckVersion,
  previousVersionOf,
  roleConflictLines,
  slugify,
  studioErrorText,
  validateAgentInput,
  versionActions,
  versionChanges,
  versionFormOf,
  type VersionForm,
} from '../services/agents';
import {
  AGENT_OPERATIONS,
  AGENT_ROLES,
  type AgentCheckOutcome,
  type AgentCreateInput,
  type AgentDetail,
  type AgentEvent,
  type AgentOperation,
  type AgentRole,
  type AgentSummary,
  type AgentUpdateInput,
  type AgentVersion,
  type AgentVersionAction,
  type AgentVersionStatus,
  type AgentVersionUpdateInput,
} from '../types/agents';
import type { BaseLayer } from '../types/agentRuntime';
import type { CodingCapabilities } from '../types/coding';

export type StudioTab = 'overview' | 'editor' | 'evidence' | 'diff' | 'events';
/** The Builder base rules as the page loaded them (GET /agent/base-layer). */
export type BaseLayerState = { status: 'loading' } | { status: 'ready'; layer: BaseLayer } | { status: 'error'; message: string };
type BadgeVariant = 'brand' | 'success' | 'warning' | 'error' | 'neutral' | 'cyan';

const TABS: [StudioTab, string][] = [
  ['overview', 'Overview'],
  ['editor', 'Version editor'],
  ['evidence', 'Test evidence'],
  ['diff', 'Diff'],
  ['events', 'Events'],
];
// Lifecycle states are records of a local stand-in, not verdicts: they stay neutral. Only a
// suspended version (the kill switch) reads as stopped.
const STATUS_VARIANT: Record<AgentVersionStatus, BadgeVariant> = {
  draft: 'neutral',
  tested: 'neutral',
  approved: 'neutral',
  active: 'neutral',
  suspended: 'error',
  retired: 'neutral',
};
// Deterministic server checks: a pass is a record, not a verified outcome (neutral); a failure
// stops the version (rose); a blocked check waits on a person to fix the draft (amber); a flagged
// check (the role-conflict scan) lists lines the approver must read (amber), without failing.
const OUTCOME_VARIANT: Record<AgentCheckOutcome, BadgeVariant> = {
  passed: 'neutral',
  failed: 'error',
  blocked: 'warning',
  flagged: 'warning',
};
const ACTIONS: Record<
  AgentVersionAction,
  {
    label: (version: AgentVersion) => string;
    busy: string;
    done: string;
    /** Needs a note: approve, suspend and retire. */
    note?: boolean;
    /** Label and placeholder of the note field shown once the user chooses the action. */
    noteLabel?: string;
    notePlaceholder?: string;
    /** The button that carries out the action (the confirm button for note actions). */
    variant: ButtonVariant;
    /** The button that opens the note field, when it differs (destructive actions are outlines). */
    chooserVariant?: ButtonVariant;
    icon: ReactNode;
  }
> = {
  test: {
    label: () => 'Run server checks',
    busy: 'Running server checks',
    done: 'Server checks recorded. See Test evidence for the result.',
    variant: 'primary',
    icon: <FlaskConical className="w-4 h-4" />,
  },
  approve: {
    label: () => 'Approve',
    busy: 'Approving version',
    done: 'Version approved.',
    note: true,
    noteLabel: 'Approval note (required)',
    notePlaceholder: 'What you reviewed: the instruction, its grants and the server checks',
    variant: 'primary',
    icon: <BadgeCheck className="w-4 h-4" />,
  },
  activate: {
    label: () => 'Activate',
    busy: 'Activating version',
    done: 'Version activated.',
    variant: 'primary',
    icon: <Power className="w-4 h-4" />,
  },
  suspend: {
    label: () => 'Suspend',
    busy: 'Suspending version',
    done: 'Version suspended.',
    note: true,
    noteLabel: 'Reason for suspending (required)',
    notePlaceholder: 'Why runs pinned to this version must stop',
    variant: 'danger',
    chooserVariant: 'danger-outline',
    icon: <PowerOff className="w-4 h-4" />,
  },
  retire: {
    label: () => 'Retire',
    busy: 'Retiring version',
    done: 'Version retired.',
    note: true,
    noteLabel: 'Reason for retiring (required)',
    notePlaceholder: 'Why this version will not be used again',
    variant: 'danger',
    chooserVariant: 'danger-outline',
    icon: <Archive className="w-4 h-4" />,
  },
  new_draft: {
    label: (version) => `New draft from v${version.version_no}`,
    busy: 'Creating draft',
    done: 'New draft created. Edit it in the version editor.',
    variant: 'secondary',
    icon: <CopyPlus className="w-4 h-4" />,
  },
};

// The shared field: a 3:1 edge and the global 2px focus outline (no focus:outline-none).
const inputClass = `${FIELD_CLASS} py-2`;
/** A read-only field reads as a record: the sheet colour and body ink instead of the field colours. */
const readOnlyInputClass = inputClass.replace('bg-surface-950', 'bg-surface-900').replace('text-white', 'text-surface-200');
const labelClass = 'flex flex-col gap-1.5 text-sm font-medium text-surface-200';
const time = (value: string | null | undefined) => (value ? new Date(value).toLocaleString() : '—');
/** "9 Dec 2026" in the viewer's locale (server times without an offset are UTC). */
const day = (value: string | null | undefined) =>
  serverTime(value)?.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) ?? '';
const statusText = (status: string) => status.replace(/_/g, ' ');
/** The per-agent honesty label, word for word ("Not registry approved"). */
const registryText = (status: string) =>
  status === 'not_registry_approved' ? 'Not registry approved' : statusText(status);
const defaultVersionId = (agent: AgentDetail) => openDraftOf(agent)?.id ?? agent.versions[0]?.id ?? null;

/**
 * One line, said once for the whole page: the registry label stays visible verbatim and its
 * explanation is a disclosure. A stand-in label, not a call to act, so it is graphite, not amber.
 */
export function StudioBanner() {
  return (
    <div
      role="note"
      aria-label="Registry status"
      className="rounded-lg border border-surface-700 bg-surface-900 px-4 py-2.5 text-surface-200"
    >
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 [&::-webkit-details-marker]:hidden">
          <ShieldAlert aria-hidden="true" className="w-5 h-5 shrink-0 text-surface-300" />
          <span className="min-w-0 font-semibold text-white">{STUDIO_LABEL}</span>
          <span className="inline-flex items-center gap-1 text-sm font-medium text-brand-300 underline decoration-dotted underline-offset-4">
            <ChevronRight aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-90" />
            What this means
          </span>
        </summary>
        <p className="mt-2 max-w-prose pl-8 text-sm">
          Agent definitions, approvals and exports on this page are local development records
          (registry status: not_registry_approved). Nothing here is submitted to BHIV Agent Builder
          or Registry. Server checks are deterministic; the live model check is recorded as not run.
        </p>
      </details>
    </div>
  );
}

export function StudioMessages({
  error,
  conflict,
  notice,
  busy,
  onReload,
}: {
  error: string;
  conflict: string;
  notice: string;
  busy: string;
  onReload: () => void;
}) {
  return (
    <>
      {conflict && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-700 bg-amber-950/30 p-4 text-amber-200"
        >
          <p className="min-w-0 break-words">{conflict}</p>
          <Button variant="outline" icon={<RefreshCw className="w-4 h-4" />} onClick={onReload}>
            Reload
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-lg border border-rose-800 bg-rose-950/30 p-4 text-rose-200 break-words">
          {error}
        </p>
      )}
      {/* Confirms your own action: a record, not a verified outcome, so it is not green. */}
      {notice && (
        <p role="status" className="rounded-lg border border-surface-700 bg-surface-900 p-4 text-surface-100">
          {notice}
        </p>
      )}
      {busy && (
        <p role="status" className="flex items-center gap-2 text-surface-200">
          <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 motion-safe:animate-spin" />
          {busy}…
        </p>
      )}
    </>
  );
}

function LifecycleBadges({ agent }: { agent: AgentSummary }) {
  const { active_version: active, latest_version: latest } = agent;
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5">
      {active && <Badge variant={STATUS_VARIANT.active}>v{active.version_no} active</Badge>}
      {latest && latest.id !== active?.id && (
        <Badge variant={STATUS_VARIANT[latest.status] ?? 'neutral'}>
          v{latest.version_no} {statusText(latest.status)}
        </Badge>
      )}
      {!active && !latest && <Badge>no versions</Badge>}
    </span>
  );
}

export function AgentList({
  agents,
  error,
  forbidden,
  selectedId,
  onSelect,
  onCreate,
  onRetry,
}: {
  agents: AgentSummary[] | null;
  error: string;
  forbidden: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onRetry: () => void;
}) {
  return (
    <aside
      aria-label="Agents"
      className="ide-panel flex min-w-0 flex-col lg:max-h-[calc(100vh-6.5rem)]"
    >
      <div className="ide-panel-header">
        <h2 className="text-sm font-semibold tabular-nums text-surface-100">{`Agents${agents ? ` (${agents.length})` : ''}`}</h2>
        <Button
          size="sm"
          icon={<Plus className="w-4 h-4" />}
          onClick={onCreate}
          disabled={forbidden}
          title={forbidden ? 'Only builder accounts can create agent definitions.' : undefined}
        >
          New agent
        </Button>
      </div>
      <div className="max-h-80 overflow-y-auto p-2 lg:max-h-none lg:flex-1">
        {agents === null && !error && (
          <p role="status" className="p-3 text-sm text-surface-400">
            Loading agents…
          </p>
        )}
        {agents === null && error && (
          <div role="alert" className="space-y-3 p-3 text-sm">
            <p className="font-medium text-white">
              {forbidden ? 'You do not have permission to view agent definitions.' : 'Agents could not load.'}
            </p>
            <p className="break-words text-surface-300">{error}</p>
            {!forbidden && (
              <Button variant="outline" onClick={onRetry}>
                Retry
              </Button>
            )}
          </div>
        )}
        {agents && error && (
          <p role="alert" className="m-1 rounded-lg border border-rose-800 p-3 text-sm text-rose-200 break-words">
            The list could not refresh: {error}. Use Refresh to try again.
          </p>
        )}
        {agents && agents.length === 0 && (
          <div className="p-4 text-sm">
            <p className="font-semibold text-white">No agents yet</p>
            <p className="mt-1 text-surface-300">
              Create a development agent definition with New agent to start its version history.
            </p>
          </div>
        )}
        {agents && agents.length > 0 && (
          <ul className="space-y-1">
            {agents.map((agent) => {
              const selected = agent.id === selectedId;
              // The selected agent is a location: ink weight, a sheet fill and an ink bar.
              return (
                <li key={agent.id}>
                  <button
                    type="button"
                    aria-current={selected ? 'true' : undefined}
                    onClick={() => onSelect(agent.id)}
                    className={`relative block w-full rounded-md py-2.5 pl-3.5 pr-3 text-left transition-colors ${
                      selected
                        ? 'bg-surface-800/70 text-white before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-current'
                        : 'hover:bg-surface-800/40'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Bot aria-hidden="true" className="w-4 h-4 shrink-0 text-surface-400" />
                      <span className={`truncate text-white ${selected ? 'font-semibold' : 'font-medium'}`}>{agent.name}</span>
                    </span>
                    <span className="mt-0.5 flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm text-surface-300">
                      <span className="truncate font-mono text-[13px]">{agent.slug}</span>
                      <span>{ROLE_LABELS[agent.role] ?? statusText(agent.role)}</span>
                    </span>
                    <LifecycleBadges agent={agent} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}

/** The supervisor picker's "none" choice: without a supervisor the creator activates versions. */
export const NO_SUPERVISOR = 'None (the creator activates)';

/** Why an account cannot be named supervisor here (inactive accounts are never offered). */
export function supervisorUnavailable(account: KnownAccount, userId?: string | null): string | null {
  if (account.role && account.role !== 'builder') return 'not a builder';
  if (userId && account.id === userId) return 'you';
  return null;
}

const supervisorFieldProps = {
  valueKey: 'id' as const,
  load: searchBuilders,
  noneLabel: NO_SUPERVISOR,
  className: 'space-y-1.5',
  labelClassName: 'block text-sm font-medium text-surface-300',
  inputClassName: inputClass,
};

export function CreateAgentForm({
  busy,
  userId,
  onCreate,
  onCancel,
}: {
  busy: boolean;
  /** The creator: not offered as their own supervisor. */
  userId?: string;
  onCreate: (input: AgentCreateInput) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [role, setRole] = useState<AgentRole>('software_engineering');
  const [description, setDescription] = useState('');
  const [supervisor, setSupervisor] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const problems = validateAgentInput({ slug, name, description });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (problems.length) return;
    const input: AgentCreateInput = { slug, name: name.trim(), role };
    if (description.trim()) input.description = description.trim();
    if (supervisor.trim()) input.supervisor_id = supervisor.trim();
    await onCreate(input);
  }

  return (
    <form aria-label="Create agent" onSubmit={submit} className="ide-panel min-w-0">
      <div className="ide-panel-header">
        <span>New agent definition</span>
      </div>
      <div className="space-y-4 p-4 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>
            Name
            <input
              required
              maxLength={120}
              className={inputClass}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugEdited) setSlug(slugify(e.target.value));
              }}
              placeholder="Python maintenance agent"
            />
          </label>
          <label className={labelClass}>
            Slug
            <input
              required
              maxLength={63}
              spellCheck={false}
              className={inputClass + ' font-mono'}
              value={slug}
              onChange={(e) => {
                setSlugEdited(true);
                setSlug(e.target.value.toLowerCase());
              }}
              placeholder="python-maintenance"
            />
          </label>
        </div>
        <label className={labelClass}>
          Role
          <select className={inputClass} value={role} onChange={(e) => setRole(e.target.value as AgentRole)}>
            {AGENT_ROLES.map((item) => (
              <option key={item} value={item}>
                {ROLE_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Description (optional)
          <textarea
            rows={3}
            maxLength={2000}
            className={inputClass}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <AccountSelect
          {...supervisorFieldProps}
          id="agent-supervisor-new"
          label="Supervisor (optional)"
          value={supervisor}
          onChange={(value) => setSupervisor(value)}
          disabledReason={(account) => supervisorUnavailable(account, userId)}
        />
        <p className="text-sm text-surface-400">
          The supervisor activates approved versions; without one, you (the creator) activate them.
          Approval must always come from someone other than the version&apos;s author.
        </p>
        <p className="text-sm text-surface-400">
          Version 1 starts as a draft with the runtime&apos;s default coding instruction. Edit it, run the
          server checks, then ask a different person to approve it.
        </p>
        {submitted && problems.length > 0 && (
          <ul role="alert" className="list-disc space-y-1 pl-5 text-sm text-rose-300">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy} icon={<Plus className="w-4 h-4" />}>
            Create agent
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </form>
  );
}

export const NOTE_PANEL_ID = 'studio-version-note';

/** One station of a version's lifecycle route (Draft, Server checks, Approval, Activation). */
export interface LifecycleStation {
  key: 'draft' | 'checks' | 'approval' | 'activation';
  n: number;
  name: string;
  state: StationState;
  /** Who recorded the step and when, or who may take it. */
  line: string;
  /** The step the version is waiting on (the turn tab). */
  current: boolean;
  /** Initials for a waiting station's marker (from a recorded name only). */
  initials: string | null;
}

/** A name without an appended "<email>", for initials. */
const plainName = (value: string | null | undefined) => (value ?? '').replace(/\s*<[^<>]*>\s*$/, '').trim() || null;
const DESTRUCTIVE: AgentVersionAction[] = ['suspend', 'retire'];

/**
 * A version's lifecycle as the task route draws it, read only from the version's recorded fields
 * (created_by, test_evidence, approved_by/at, activated_by/at) and the actions the viewer is
 * offered. A station is stamped only by a record; approval always needs someone other than the
 * author, and activation is the supervisor's (the creator's when there is none). Registry approval
 * is outside Builder and never stamped here.
 */
export function versionLifecycle(
  agent: Pick<AgentDetail, 'supervisor_id' | 'created_by'>,
  version: AgentVersion,
  userId: string,
  available: AgentVersionAction[],
  nameOf?: AccountNames,
): { stations: LifecycleStation[]; off: { tone: 'error' | 'neutral'; text: string } | null } {
  const label = (id: string | null | undefined) => accountLabel(id, userId, nameOf);
  const initials = (id: string | null | undefined) => (id ? initialsOf(plainName(id === userId ? null : nameOf?.(id))) : null);
  const evidence = version.test_evidence;
  const passed = evidence?.result === 'passed';
  const status = version.status;
  const offRoute = status === 'suspended' || status === 'retired';
  const stations: LifecycleStation[] = [
    { key: 'draft', n: 1, name: 'Draft', state: 'stamped', line: `authored by ${label(version.created_by)}`, current: false, initials: null },
  ];

  // 2 Server checks: run by the creator or the supervisor.
  const checker = agent.supervisor_id && agent.supervisor_id !== agent.created_by ? null : agent.created_by;
  if (evidence && passed)
    stations.push({ key: 'checks', n: 2, name: 'Server checks', state: 'stamped', line: `passed on ${day(evidence.checked_at)}`, current: false, initials: null });
  else if (evidence && !offRoute)
    stations.push({
      key: 'checks', n: 2, name: 'Server checks', state: 'correction', current: true,
      line: `${evidence.result} on ${day(evidence.checked_at)}; fix the draft and run them again`,
      initials: available.includes('test') ? null : initials(checker),
    });
  else if (!evidence && (status === 'draft' || status === 'tested'))
    stations.push({
      key: 'checks', n: 2, name: 'Server checks', current: true,
      state: available.includes('test') ? 'your-turn' : 'their-turn',
      line: 'not run yet; the creator or supervisor runs them',
      initials: available.includes('test') ? null : initials(checker),
    });
  else
    stations.push({ key: 'checks', n: 2, name: 'Server checks', state: 'open', line: evidence ? `${evidence.result}` : 'not run', current: false, initials: null });

  // 3 Approval: by someone other than the version's authors (separation of duties).
  if (version.approved_by)
    stations.push({
      key: 'approval', n: 3, name: 'Approval', state: 'stamped', current: false, initials: null,
      line: `approved by ${label(version.approved_by)}${version.approved_at ? ` on ${day(version.approved_at)}` : ''}`,
    });
  else if (status === 'tested' && passed)
    stations.push({
      key: 'approval', n: 3, name: 'Approval', current: true, initials: null,
      state: available.includes('approve') ? 'your-turn' : 'their-turn',
      line: 'by someone other than the author',
    });
  else stations.push({ key: 'approval', n: 3, name: 'Approval', state: 'open', line: 'by someone other than the author', current: false, initials: null });

  // 4 Activation: by the supervisor, or by the creator when no supervisor is assigned.
  const activator = agent.supervisor_id || agent.created_by;
  const who = agent.supervisor_id ? `the supervisor, ${label(agent.supervisor_id)}` : `the creator, ${label(agent.created_by)} (no supervisor)`;
  if (version.activated_by)
    stations.push({
      key: 'activation', n: 4, name: 'Activation', current: false, initials: null,
      state: status === 'suspended' ? 'correction' : 'stamped',
      line: `activated by ${label(version.activated_by)}${version.activated_at ? ` on ${day(version.activated_at)}` : ''}`,
    });
  else if (status === 'approved')
    stations.push({
      key: 'activation', n: 4, name: 'Activation', current: true,
      state: available.includes('activate') ? 'your-turn' : 'their-turn',
      line: `by ${who}`,
      initials: available.includes('activate') ? null : initials(activator),
    });
  else
    stations.push({
      key: 'activation', n: 4, name: 'Activation', state: 'open', current: false, initials: null,
      line: agent.supervisor_id ? 'by the supervisor' : 'by the creator (no supervisor)',
    });

  const off =
    status === 'suspended'
      ? { tone: 'error' as const, text: `Suspended. Runs pinned to v${version.version_no} stop at their next owner step.` }
      : status === 'retired'
        ? { tone: 'neutral' as const, text: `Retired. A retired version is final; start a new draft to continue.` }
        : null;
  return { stations, off };
}

/** The lifecycle route of one version: the Studio's use of the task route's markers. */
function VersionLifecycle({
  version,
  stations,
  viewerInitials,
}: {
  version: AgentVersion;
  stations: LifecycleStation[];
  viewerInitials: string | null;
}) {
  const reached = stations.reduce((last, item, index) => (item.current || item.state === 'stamped' ? index : last), -1);
  return (
    <ol aria-label={`Lifecycle of version ${version.version_no}`} className="grid grid-cols-2 gap-x-4 gap-y-3 xl:grid-cols-4">
      {stations.map((station, index) => (
        <li key={station.key} aria-current={station.current ? 'step' : undefined} className="min-w-0">
          <div className="flex items-center gap-2">
            <HolderMarker
              state={station.state}
              size="sm"
              initials={station.state === 'your-turn' ? viewerInitials : station.initials}
            />
            {index < stations.length - 1 && (
              <span
                aria-hidden="true"
                className={`hidden h-0 flex-1 border-t-2 xl:block ${index < reached ? 'border-solid border-surface-500' : 'border-dashed border-surface-700'}`}
              />
            )}
          </div>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-white">
            <span className="font-normal tabular-nums text-surface-400">{station.n}</span>
            {station.name}
            {station.current ? (
              <span
                className={`rounded px-1.5 py-0.5 text-xs font-bold ${
                  station.state === 'your-turn' ? 'bg-brand-500 text-on-accent' : 'border border-surface-600 text-surface-200'
                }`}
              >
                {station.state === 'your-turn' ? 'Your turn' : station.state === 'correction' ? 'Sent back' : 'Waiting'}
              </span>
            ) : (
              <span className="sr-only">, {MARKER_WORDS[station.state]}</span>
            )}
          </p>
          <p className="mt-0.5 text-sm text-surface-300 [overflow-wrap:anywhere]">{station.line}</p>
        </li>
      ))}
    </ol>
  );
}

/**
 * Lifecycle actions for the selected version, under its lifecycle route. Approve, Suspend and
 * Retire need a note. With `onChooseNote` (the page), choosing one of them opens its note field
 * and a confirm button, so the field takes no space until it is needed. Without it (a static
 * rendering), the note field is always shown and those buttons run once a note is written.
 * Suspend and Retire sit apart at the end of the row: destructive, and never the next step.
 * This component has no hooks: the choice lives in the page, so it can reset per view.
 */
export function VersionActionBar({
  agent,
  version,
  events,
  userId,
  busy,
  editorDirty,
  note,
  onNote,
  onAction,
  noteAction = null,
  onChooseNote,
  nameOf,
}: {
  agent: AgentDetail;
  version: AgentVersion;
  /** Loaded agent events; draft editors found here cannot approve. */
  events?: AgentEvent[] | null;
  userId: string;
  busy: string;
  editorDirty: boolean;
  note: string;
  onNote: (value: string) => void;
  onAction: (action: AgentVersionAction) => void;
  /** The note-requiring action the user chose (two-step mode). */
  noteAction?: AgentVersionAction | null;
  onChooseNote?: (action: AgentVersionAction | null) => void;
  /** "Name <email>" of accounts the page looked up; others keep their short ID. */
  nameOf?: AccountNames;
}) {
  const { available, notes } = versionActions(agent, version, userId, events, nameOf);
  const needsNote = available.some((action) => ACTIONS[action].note);
  const noteReady = note.trim().length > 0 && note.length <= MAX_NOTE_CHARS;
  const twoStep = !!onChooseNote;
  const chosen =
    twoStep && noteAction && ACTIONS[noteAction].note && available.includes(noteAction) ? noteAction : null;
  const replacing =
    available.includes('activate') && agent.active_version && agent.active_version.id !== version.id
      ? agent.active_version
      : null;
  const { stations, off } = versionLifecycle(agent, version, userId, available, nameOf);
  const viewerInitials = initialsOf(plainName(nameOf?.(userId)));
  const blockedId = `studio-lifecycle-blocked-${version.version_no}`;
  const killSwitchId = `studio-kill-switch-${version.version_no}`;
  const describedBy = (action: AgentVersionAction) =>
    [editorDirty ? blockedId : '', action === 'suspend' ? killSwitchId : ''].filter(Boolean).join(' ') || undefined;
  const actionButton = (action: AgentVersionAction) =>
    twoStep && ACTIONS[action].note ? (
      <Button
        key={action}
        variant={ACTIONS[action].chooserVariant ?? ACTIONS[action].variant}
        icon={ACTIONS[action].icon}
        aria-expanded={chosen === action}
        aria-controls={chosen === action ? NOTE_PANEL_ID : undefined}
        aria-describedby={describedBy(action)}
        className={chosen === action ? 'ring-2 ring-surface-400 ring-offset-2 ring-offset-surface-900' : ''}
        disabled={!!busy || editorDirty}
        onClick={() => onChooseNote?.(chosen === action ? null : action)}
      >
        {ACTIONS[action].label(version)}
      </Button>
    ) : (
      <Button
        key={action}
        variant={ACTIONS[action].chooserVariant ?? ACTIONS[action].variant}
        icon={ACTIONS[action].icon}
        aria-describedby={describedBy(action)}
        disabled={!!busy || editorDirty || (!!ACTIONS[action].note && !noteReady)}
        onClick={() => onAction(action)}
      >
        {ACTIONS[action].label(version)}
      </Button>
    );
  const primary = available.filter((action) => !DESTRUCTIVE.includes(action));
  const destructive = available.filter((action) => DESTRUCTIVE.includes(action));
  return (
    <section aria-label={`Actions for version ${version.version_no}`} className="space-y-3 border-b border-surface-800 p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold text-white">Version {version.version_no}</span>
          <Badge variant={STATUS_VARIANT[version.status] ?? 'neutral'}>{statusText(version.status)}</Badge>
          <span className="tabular-nums text-surface-400">revision {version.revision}</span>
        </p>
        {/* Registry approval happens outside Builder: a dashed marker that is never stamped here. */}
        <p className="flex items-center gap-2 text-surface-300">
          <HolderMarker state="outside" size="dot" />
          <span>
            Registry approval: outside Builder
            {agent.registry_status === 'not_registry_approved' ? ', never requested from here' : `, recorded as ${statusText(agent.registry_status)}`}
          </span>
        </p>
      </div>
      <VersionLifecycle version={version} stations={stations} viewerInitials={viewerInitials} />
      {off && (
        <p className={`text-sm ${off.tone === 'error' ? 'text-rose-300' : 'text-surface-300'}`}>{off.text}</p>
      )}
      {available.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {primary.map(actionButton)}
          {destructive.length > 0 && <div className="flex flex-wrap gap-2 sm:ml-auto">{destructive.map(actionButton)}</div>}
        </div>
      ) : (
        <p className="text-sm text-surface-300">No lifecycle actions are available to you for this version.</p>
      )}
      {chosen && (
        <div
          id={NOTE_PANEL_ID}
          role="group"
          aria-label={`${ACTIONS[chosen].label(version)} v${version.version_no}`}
          className="space-y-3 rounded-lg border border-surface-700 bg-surface-950/40 p-3"
        >
          <label className={labelClass}>
            {ACTIONS[chosen].noteLabel}
            <textarea
              autoFocus
              rows={2}
              maxLength={MAX_NOTE_CHARS}
              className={inputClass}
              value={note}
              onChange={(e) => onNote(e.target.value)}
              placeholder={ACTIONS[chosen].notePlaceholder}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              variant={ACTIONS[chosen].variant}
              icon={ACTIONS[chosen].icon}
              aria-describedby={noteReady ? undefined : `${NOTE_PANEL_ID}-hint`}
              disabled={!!busy || editorDirty || !noteReady}
              onClick={() => onAction(chosen)}
            >
              {`${ACTIONS[chosen].label(version)} v${version.version_no}`}
            </Button>
            <Button variant="ghost" disabled={!!busy} onClick={() => onChooseNote?.(null)}>
              Cancel
            </Button>
          </div>
          {!noteReady && (
            <p id={`${NOTE_PANEL_ID}-hint`} className="text-sm text-surface-300">
              Write the note first; it is recorded with your decision.
            </p>
          )}
        </div>
      )}
      {!twoStep && needsNote && (
        <label className={labelClass}>
          Note or reason (required to approve, suspend or retire)
          <textarea
            rows={2}
            maxLength={MAX_NOTE_CHARS}
            className={inputClass}
            value={note}
            onChange={(e) => onNote(e.target.value)}
            placeholder="What you reviewed, or why this version is being suspended or retired"
          />
        </label>
      )}
      {editorDirty && (
        <p id={blockedId} className="text-sm text-amber-300">
          Save or discard your draft edits before changing this version&apos;s lifecycle.
        </p>
      )}
      {replacing && (
        <p className="text-sm text-surface-300">
          Activating v{version.version_no} replaces the active v{replacing.version_no}, which becomes
          suspended.
        </p>
      )}
      {available.includes('suspend') && (
        <p id={killSwitchId} className="text-sm text-surface-300">Suspend is the kill switch for runs pinned to this version.</p>
      )}
      {notes.map((text) => (
        <p key={text} className="flex gap-2 text-sm text-surface-200">
          <Info aria-hidden="true" className="w-4 h-4 shrink-0 mt-0.5 text-surface-400" />
          <span>{text}</span>
        </p>
      ))}
    </section>
  );
}

/** Why the current supervisor can no longer act, as the server decides it, or null. */
export function supervisorAccountNote(account: Pick<DirectoryAccount, 'active' | 'role'> | null | undefined): string | null {
  if (!account) return null;
  const why = account.active === false ? 'inactive' : account.role !== 'builder' ? 'no longer a builder account' : null;
  return why
    ? `The current supervisor's account is ${why}. The creator may replace them with another active builder.`
    : null;
}

function AgentDetailsForm({
  agent,
  busy,
  userId,
  onSave,
}: {
  agent: AgentDetail;
  busy: boolean;
  userId?: string;
  onSave: (changes: AgentUpdateInput) => Promise<boolean>;
}) {
  const [name, setName] = useState(agent.name);
  const [role, setRole] = useState<AgentRole>(agent.role);
  const [description, setDescription] = useState(agent.description ?? '');
  const [supervisor, setSupervisor] = useState(agent.supervisor_id ?? '');
  // The current supervisor by name (and whether they can still act); IDs stay the payload.
  const [current, setCurrent] = useState<DirectoryAccount[]>([]);
  useEffect(() => {
    if (!agent.supervisor_id) return;
    let active = true;
    usersApi
      .lookup([agent.supervisor_id])
      .then((accounts) => {
        if (active) setCurrent(Array.isArray(accounts) ? accounts : []);
      })
      .catch(() => {
        // Without the name the field shows the short account ID.
      });
    return () => {
      active = false;
    };
  }, [agent.supervisor_id]);
  const supervisorNote = supervisorAccountNote(current.find((account) => account.id === agent.supervisor_id));
  const changes: AgentUpdateInput = {};
  if (name.trim() !== agent.name) changes.name = name.trim();
  if (role !== agent.role) changes.role = role;
  if (description.trim() !== (agent.description ?? '')) changes.description = description.trim();
  if (supervisor.trim() !== (agent.supervisor_id ?? '')) changes.supervisor_id = supervisor.trim() || null;
  const invalid = !name.trim() || name.trim().length > 120 || description.length > 2000;
  const changed = Object.keys(changes).length > 0;
  return (
    <form
      aria-label="Edit agent details"
      className="space-y-4 rounded-lg border border-surface-800 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!invalid && changed) void onSave(changes);
      }}
    >
      <h3 className="text-base font-semibold text-white">Edit details</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}>
          Name
          <input required maxLength={120} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className={labelClass}>
          Role
          <select className={inputClass} value={role} onChange={(e) => setRole(e.target.value as AgentRole)}>
            {AGENT_ROLES.map((item) => (
              <option key={item} value={item}>
                {ROLE_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={labelClass}>
        Description
        <textarea
          rows={3}
          maxLength={2000}
          className={inputClass}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <AccountSelect
        {...supervisorFieldProps}
        id={`agent-supervisor-${agent.id}`}
        label="Supervisor"
        value={supervisor}
        onChange={(value) => setSupervisor(value)}
        known={current}
        disabledReason={(account) => supervisorUnavailable(account, userId)}
        hint={supervisorNote}
      />
      <Button
        type="submit"
        variant="secondary"
        disabled={busy || invalid || !changed}
        aria-describedby={busy || invalid || !changed ? `agent-details-reason-${agent.id}` : undefined}
      >
        Save details
      </Button>
      {(busy || invalid || !changed) && (
        <p id={`agent-details-reason-${agent.id}`} className="text-sm text-surface-400">
          {busy
            ? 'Wait for the current request to finish.'
            : invalid
              ? 'Give the agent a name of 120 characters or fewer, and a description of 2,000 or fewer.'
              : 'Change a detail above to save it.'}
        </p>
      )}
    </form>
  );
}

export function AgentOverview({
  agent,
  userId,
  busy,
  onSaveDetails,
  onSelectVersion,
  nameOf,
}: {
  agent: AgentDetail;
  userId: string;
  busy: boolean;
  onSaveDetails: (changes: AgentUpdateInput) => Promise<boolean>;
  onSelectVersion: (id: string) => void;
  /** "Name <email>" of accounts the page looked up; others keep their short ID. */
  nameOf?: AccountNames;
}) {
  const active = agent.active_version;
  // What helps the next decision: who activates, who created it, the viewer's account ID (others
  // need it to name them supervisor) and when it changed. Slug and role are in the header; the
  // registry status is said once, in the page banner.
  const facts: [string, string, string?][] = [
    [
      'Supervisor',
      agent.supervisor_id
        ? accountLabel(agent.supervisor_id, userId, nameOf)
        : 'None; the creator activates approved versions',
    ],
    ['Created by', accountLabel(agent.created_by, userId, nameOf)],
    // "You" above refers to this account; others need its full ID to name you as supervisor.
    ['Your account ID', userId || 'unknown', 'font-mono text-[13px]'],
    ['Agent revision', String(agent.revision), 'tabular-nums'],
    ['Created', time(agent.created_at)],
    ['Updated', time(agent.updated_at)],
  ];
  return (
    <div className="space-y-6">
      <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
        {facts.map(([label, value, extra]) => (
          <div key={label} className="min-w-0">
            <dt className="text-surface-400">{label}</dt>
            <dd className={`mt-0.5 break-words text-white${extra ? ` ${extra}` : ''}`}>{value}</dd>
          </div>
        ))}
        {agent.description && (
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-surface-400">Description</dt>
            <dd className="mt-0.5 max-w-prose whitespace-pre-wrap break-words text-white">{agent.description}</dd>
          </div>
        )}
      </dl>
      <section aria-label="Active version" className="space-y-2">
        <h3 className="text-base font-semibold text-white">Active version</h3>
        {active ? (
          <dl className="grid gap-x-6 gap-y-3 rounded-lg border border-surface-800 p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-surface-400">Version</dt>
              <dd className="text-white">v{active.version_no}</dd>
            </div>
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-surface-400">Instruction SHA-256</dt>
              <dd className="mt-0.5">
                <Digest value={active.instruction_sha256} label="active instruction digest" />
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-surface-400">Model profiles</dt>
              <dd className="break-words font-mono text-white">{active.model_profile_ids.join(', ') || '—'}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-surface-400">Repositories</dt>
              <dd className="break-words font-mono text-white">{active.repository_ids.join(', ') || '—'}</dd>
            </div>
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-surface-400">Operations</dt>
              <dd className="text-white">{active.operations.join(', ') || '—'}</dd>
            </div>
          </dl>
        ) : (
          <p className="rounded-lg border border-dashed border-surface-700 p-4 text-sm text-surface-300">
            No active version. Coding runs cannot pin this agent until a version is approved and
            activated.
          </p>
        )}
      </section>
      <section aria-label="Version history" className="space-y-2">
        <h3 className="text-base font-semibold text-white">Versions</h3>
        <div className="overflow-x-auto rounded-lg border border-surface-800">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="border-b border-surface-800 text-surface-400">
              <tr>
                <th className="px-3 py-2 font-medium">Version</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Author</th>
                <th className="px-3 py-2 font-medium">Approved</th>
                <th className="px-3 py-2 font-medium">Activated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-800">
              {agent.versions.map((version) => (
                <tr key={version.id}>
                  <td className="px-3 py-2 align-top">
                    <button
                      type="button"
                      className="rounded-sm font-medium text-brand-300 underline-offset-2 hover:underline"
                      onClick={() => onSelectVersion(version.id)}
                    >
                      v{version.version_no}
                    </button>
                  </td>
                  <td className="px-3 py-2 align-top">
                    <Badge variant={STATUS_VARIANT[version.status] ?? 'neutral'}>{statusText(version.status)}</Badge>
                  </td>
                  <td className="px-3 py-2 align-top text-surface-200">{accountLabel(version.created_by, userId, nameOf)}</td>
                  <td className="px-3 py-2 align-top text-surface-200">
                    {version.approved_by ? (
                      <>
                        <span className="block break-words">{accountLabel(version.approved_by, userId, nameOf)}</span>
                        <span className="block tabular-nums text-surface-400">{time(version.approved_at)}</span>
                      </>
                    ) : (
                      <span className="text-surface-400">Not yet</span>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top text-surface-200">
                    {version.activated_by ? (
                      <>
                        <span className="block break-words">{accountLabel(version.activated_by, userId, nameOf)}</span>
                        <span className="block tabular-nums text-surface-400">{time(version.activated_at)}</span>
                      </>
                    ) : (
                      <span className="text-surface-400">Not yet</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {canEditAgent(agent, userId) ? (
        <AgentDetailsForm
          key={`${agent.id}:${agent.revision}`}
          agent={agent}
          busy={busy}
          userId={userId}
          onSave={onSaveDetails}
        />
      ) : (
        <p className="text-sm text-surface-300">Only the agent&apos;s creator or supervisor can edit these details.</p>
      )}
    </div>
  );
}

function ChoiceList({
  legend,
  empty,
  options,
  selected,
  editable,
  onToggle,
}: {
  legend: string;
  empty: string;
  options: { id: string; label: ReactNode; warning?: string }[];
  selected: string[];
  editable: boolean;
  onToggle: (id: string, on: boolean) => void;
}) {
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="mb-1 text-sm font-semibold text-white">{legend}</legend>
      {options.length === 0 && <p className="text-sm text-surface-400">{empty}</p>}
      {options.map((option) => (
        <label key={option.id} className="flex items-start gap-3 text-sm text-surface-200">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-brand-600"
            checked={selected.includes(option.id)}
            disabled={!editable}
            onChange={(e) => onToggle(option.id, e.target.checked)}
          />
          <span className="min-w-0 break-words">
            {option.label}
            {option.warning && <span className="block text-amber-300">{option.warning}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * "Keep my edits over the latest": the fields the user changed since `base` (the version
 * their edits started from) replace those fields of `latest`; every other field takes the
 * latest saved value, so a concurrent change to a field the user did not touch survives.
 */
export function rebaseVersionEdits(base: VersionForm, edited: VersionForm, latest: VersionForm): VersionForm {
  return { ...latest, ...versionChanges(base, edited) };
}

/**
 * The Builder base rules (L0), read-only. Code puts them first, byte for byte, in every model call
 * a version makes; the version's instruction (L2) comes after the standards checklist (L1) and
 * cannot change, weaken or remove them. Their wording changes only through a reviewed code change
 * with a new version string. Whether a model follows them is not guaranteed.
 */
export function BuilderBaseRules({ state }: { state: BaseLayerState }) {
  const layer = state.status === 'ready' ? state.layer : null;
  return (
    <section
      aria-labelledby="builder-base-rules-title"
      data-testid="builder-base-rules"
      className="space-y-2 rounded-lg border border-surface-700 bg-surface-900 p-3 text-sm"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="builder-base-rules-title" className="flex items-center gap-2 text-sm font-semibold text-white">
          <Lock aria-hidden="true" className="h-4 w-4 shrink-0 text-surface-400" />
          Builder base rules (cannot be changed here)
        </h3>
        {layer && (
          <span className="tabular-nums text-surface-300">
            <span className="font-mono text-[13px]">{layer.version}</span>, {layer.chars.toLocaleString('en-US')} of{' '}
            {layer.max_chars.toLocaleString('en-US')} characters
          </span>
        )}
      </div>
      {state.status === 'loading' && (
        <p role="status" className="text-surface-400">
          Loading the Builder base rules…
        </p>
      )}
      {state.status === 'error' && (
        <p className="break-words text-rose-200">
          The base rules could not load ({state.message}). They still come first in every model call; this page
          cannot show them right now. Use Refresh to try again.
        </p>
      )}
      {layer && (
        <>
          <p className="flex flex-wrap items-baseline gap-x-2 text-surface-300">
            <span>SHA-256</span>
            <Digest value={layer.sha256} label="Builder base rules digest" />
          </p>
          <pre
            aria-label="Builder base rules text"
            tabIndex={0}
            className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border border-surface-800 bg-surface-950 p-3 font-mono text-[13px] leading-relaxed text-surface-200"
          >
            {layer.text}
          </pre>
          <p className="max-w-prose text-surface-300">
            Every model call puts these rules first, then the standards checklist (
            {layer.standards.version
              ? `${layer.standards.version}, ${layer.standards.item_count} item${layer.standards.item_count === 1 ? '' : 's'}`
              : 'none on this server'}
            ), then this version&apos;s instruction, which cannot change, weaken or remove them. Whether a model
            follows them is not guaranteed: runner evidence and people decide what is done.
          </p>
        </>
      )}
    </section>
  );
}

export function VersionEditor({
  version,
  capabilities,
  capabilityError,
  busy,
  onSave,
  onDirtyChange,
  baseLayer,
}: {
  version: AgentVersion;
  capabilities: CodingCapabilities | null;
  capabilityError: string;
  busy: boolean;
  onSave: (version: AgentVersion, changes: AgentVersionUpdateInput, expectedRevision: number) => Promise<boolean>;
  onDirtyChange?: (dirty: boolean) => void;
  /** The Builder base rules, shown read-only above the instruction (the page loads them once). */
  baseLayer?: BaseLayerState;
}) {
  const editable = version.status === 'draft';
  const [saved, setSaved] = useState<VersionForm>(() => versionFormOf(version));
  const [form, setForm] = useState<VersionForm>(() => versionFormOf(version));
  const [baseRevision, setBaseRevision] = useState(version.revision);
  const justSaved = useRef(false);
  const changes = versionChanges(saved, form);
  const dirty = editable && Object.keys(changes).length > 0;
  const stale = version.revision !== baseRevision;

  const acceptLatest = useCallback(() => {
    const latest = versionFormOf(version);
    justSaved.current = false;
    setSaved(latest);
    setForm(latest);
    setBaseRevision(version.revision);
  }, [version]);

  // A newer saved version replaces the form unless it would discard unsaved edits;
  // then the edits stay, the save is rejected by revision, and a warning offers to discard.
  useEffect(() => {
    if (version.revision === baseRevision) return;
    const unchangedByOthers = Object.keys(versionChanges(versionFormOf(version), form)).length === 0;
    if (justSaved.current || !dirty || unchangedByOthers) acceptLatest();
  }, [version, baseRevision, dirty, form, acceptLatest]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(
    () => () => {
      onDirtyChange?.(false);
    },
    [onDirtyChange],
  );

  const models = capabilities?.models ?? [];
  const repositories = capabilities?.repositories ?? [];
  const modelIds = new Set(models.map((model) => model.id));
  const repositoryIds = new Set(repositories.map((repository) => repository.id));
  const unknown = (ids: string[], known: Set<string>) => [...new Set(ids)].filter((id) => !known.has(id));
  const modelOptions = [
    ...models.map((model) => ({
      id: model.id,
      // WS16: Claude and OpenAI by provider, key label and model (profileOptionText); every other
      // provider keeps its label of before. The mono id stays each label's first .font-mono element.
      label:
        model.provider === 'anthropic' || model.provider === 'openai' ? (
          <>
            {profileOptionText(model)}{' '}
            <span className="font-mono text-surface-400">({model.id})</span>
          </>
        ) : (
          <>
            {model.provider} / {model.model}, version {model.version}{' '}
            <span className="font-mono text-surface-400">({model.id})</span>
          </>
        ),
      warning: [
        model.configured ? '' : 'Credentials are not configured on this server.',
        // Reported for UniGuru profiles; false until the owner provides native-inference evidence.
        (model as { native_inference_verified?: boolean | null }).native_inference_verified === false
          ? 'Native inference is not verified.'
          : '',
      ]
        .filter(Boolean)
        .join(' ') || undefined,
    })),
    ...unknown([...saved.model_profile_ids, ...form.model_profile_ids], modelIds).map((id) => ({
      id,
      label: <span className="font-mono">{id}</span>,
      warning: 'Not in the runtime manifest visible to you.',
    })),
  ];
  const repositoryOptions = [
    ...repositories.map((repository) => ({
      id: repository.id,
      label: (
        <>
          {repository.name} <span className="font-mono text-surface-400">({repository.id})</span>
        </>
      ),
    })),
    ...unknown([...saved.repository_ids, ...form.repository_ids], repositoryIds).map((id) => ({
      id,
      label: <span className="font-mono">{id}</span>,
      warning: 'Not in the runtime manifest visible to you.',
    })),
  ];
  const toggle = (key: 'model_profile_ids' | 'repository_ids') => (id: string, on: boolean) =>
    setForm((current) => ({
      ...current,
      [key]: on ? [...current[key].filter((item) => item !== id), id] : current[key].filter((item) => item !== id),
    }));
  const toggleOperation = (operation: AgentOperation, on: boolean) =>
    setForm((current) => ({
      ...current,
      operations: AGENT_OPERATIONS.filter((item) =>
        item === operation ? on : current.operations.includes(item),
      ),
    }));
  const issues = editable ? precheckVersion(form) : [];
  // A note, never a blocker: the server's role-conflict scan flags the same lines for the approver.
  const conflicts = editable ? roleConflictLines(form.instruction_text) : [];

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!dirty || stale) return;
    justSaved.current = true;
    const ok = await onSave(version, changes, baseRevision);
    if (!ok) justSaved.current = false;
  }

  return (
    <form aria-label={`Version ${version.version_no} editor`} onSubmit={save} className="space-y-5">
      {!editable && (
        <p className="flex gap-2 rounded-lg border border-surface-700 bg-surface-900 p-3 text-sm text-surface-300">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            v{version.version_no} is {statusText(version.status)}. Content is read-only once a version leaves
            draft; create a new draft to change it.
          </span>
        </p>
      )}
      {stale && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-700 bg-amber-950/30 p-3 text-sm text-amber-200">
          <span>
            This draft changed elsewhere (revision {baseRevision} → {version.revision}). Your edits are kept,
            but saving them would overwrite that change, so Save is disabled.
          </span>
          <span className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={acceptLatest}>
              Discard my edits and load the latest
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                // Only the fields you edited replace the latest saved values on save; fields
                // changed elsewhere that you did not touch keep their latest values.
                const latest = versionFormOf(version);
                setForm(rebaseVersionEdits(saved, form, latest));
                setSaved(latest);
                setBaseRevision(version.revision);
              }}
            >
              Keep my edits over the latest
            </Button>
          </span>
        </div>
      )}
      {baseLayer && <BuilderBaseRules state={baseLayer} />}
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label htmlFor={`instruction-${version.id}`} className="text-sm font-semibold text-white">
            Instruction
          </label>
          <span className="text-sm tabular-nums text-surface-300">
            {form.instruction_text.length.toLocaleString('en-US')} of{' '}
            {MAX_INSTRUCTION_CHARS.toLocaleString('en-US')} characters
          </span>
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-surface-300">
          <span>Saved SHA-256</span>
          <Digest value={version.instruction_sha256} label="saved instruction digest" />
        </p>
        <textarea
          id={`instruction-${version.id}`}
          aria-label="Instruction text"
          rows={18}
          spellCheck={false}
          readOnly={!editable}
          maxLength={MAX_INSTRUCTION_CHARS}
          className={(editable ? inputClass : readOnlyInputClass) + ' min-h-[16rem] resize-y font-mono leading-relaxed'}
          value={form.instruction_text}
          onChange={(e) => setForm((current) => ({ ...current, instruction_text: e.target.value }))}
        />
      </div>
      {!capabilities && !capabilityError && (
        <p role="status" className="text-sm text-surface-400">
          Loading runtime model profiles and repositories…
        </p>
      )}
      {capabilityError && (
        <p className="rounded-lg border border-rose-800 p-3 text-sm text-rose-200">
          Runtime capabilities could not load ({capabilityError}). Saved selections are listed; other
          model profiles and repositories cannot be offered until they load. Use Refresh to try again.
        </p>
      )}
      <div className="grid gap-5 xl:grid-cols-3">
        <ChoiceList
          legend="Model profiles"
          empty="No model profiles are available from the server's runtime manifest."
          options={modelOptions}
          selected={form.model_profile_ids}
          editable={editable}
          onToggle={toggle('model_profile_ids')}
        />
        <ChoiceList
          legend="Repositories"
          empty="No repositories in the runtime manifest are visible to your account."
          options={repositoryOptions}
          selected={form.repository_ids}
          editable={editable}
          onToggle={toggle('repository_ids')}
        />
        <fieldset className="min-w-0 space-y-2">
          <legend className="mb-1 text-sm font-semibold text-white">Operations</legend>
          {AGENT_OPERATIONS.map((operation) => (
            <label key={operation} className="flex items-start gap-3 text-sm text-surface-200">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 shrink-0 accent-brand-600"
                checked={form.operations.includes(operation)}
                disabled={!editable || (operation === 'read' && form.operations.includes('read'))}
                onChange={(e) => toggleOperation(operation, e.target.checked)}
              />
              <span>
                <span className="font-mono text-white">{operation}</span>
                <span className="block text-surface-400">{OPERATION_HELP[operation]}</span>
              </span>
            </label>
          ))}
          <p className="text-sm text-surface-400">
            A run receives only operations that both this version and the runtime manifest grant.
          </p>
        </fieldset>
      </div>
      {editable && (
        <div className="space-y-2 rounded-lg border border-surface-800 p-3 text-sm">
          <p className="font-semibold text-white">Local pre-check (the server&apos;s checks are authoritative)</p>
          {issues.length ? (
            <ul className="list-disc space-y-1 pl-5 text-amber-300">
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          ) : (
            <p className="text-surface-300">No local problems found. Save, then run the server checks.</p>
          )}
          {conflicts.length > 0 && (
            <div data-testid="role-conflict-note" className="space-y-1">
              <p className="text-amber-300">
                Possible role conflicts: these lines may ask the model to relax the Builder base rules. This is a
                note for the approver, not a problem to fix; the base rules still come first.
              </p>
              <ul className="list-disc space-y-1 pl-5 font-mono text-[13px] text-amber-200">
                {conflicts.map((line, index) => (
                  <li key={`${index}:${line}`} className="break-words">
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={busy || !dirty || stale}>
            Save draft
          </Button>
          <Button type="button" variant="outline" disabled={busy || !dirty} onClick={() => setForm(saved)}>
            Discard edits
          </Button>
          <span className="text-sm text-surface-400" role="status">
            {dirty ? 'Unsaved edits' : 'All edits saved'}
          </span>
        </div>
      )}
    </form>
  );
}

export function TestEvidencePanel({ version }: { version: AgentVersion }) {
  const evidence = version.test_evidence;
  if (!evidence)
    return (
      <p className="text-sm text-surface-300">
        No server checks are recorded for v{version.version_no}.
        {version.status === 'draft' ? ' Run the server checks from the action bar after saving the draft.' : ''}
      </p>
    );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-base font-semibold text-white">Server checks for v{version.version_no}</h3>
        <Badge variant={OUTCOME_VARIANT[evidence.result] ?? 'neutral'}>result: {evidence.result}</Badge>
      </div>
      <dl className="grid gap-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-surface-400">Checked at</dt>
          <dd className="text-white">{time(evidence.checked_at)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-surface-400">Evidence schema</dt>
          <dd className="break-all font-mono text-white">{evidence.schema_version}</dd>
        </div>
        <div>
          <dt className="text-surface-400">Live model check</dt>
          <dd className="text-white">
            {evidence.live_model_check === 'not_run'
              ? 'Not run (no model was called)'
              : statusText(evidence.live_model_check)}
          </dd>
        </div>
      </dl>
      <ul aria-label="Checks" className="divide-y divide-surface-800 rounded-lg border border-surface-800">
        {(evidence.checks ?? []).map((check) => (
          <li key={check.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start">
            <Badge variant={OUTCOME_VARIANT[check.outcome] ?? 'neutral'} className="self-start">
              {check.outcome}
            </Badge>
            <div className="min-w-0">
              <p className="break-all font-mono text-sm text-white">{check.id}</p>
              <p className="break-words text-sm text-surface-300">{check.detail}</p>
            </div>
          </li>
        ))}
      </ul>
      {(evidence.checks ?? []).some((check) => check.outcome === 'flagged') && (
        <p className="max-w-prose text-sm text-amber-300">
          A flagged check lists instruction lines the approver should read before approving. It does not change
          the result.
        </p>
      )}
      {evidence.result !== 'passed' && version.status === 'draft' && (
        <p className="text-sm text-rose-300">
          v{version.version_no} stays a draft until every check passes. Fix the draft and run the checks
          again.
        </p>
      )}
      <p className="max-w-prose text-sm text-surface-300">
        Deterministic server checks only. They do not measure model quality and are not BHIV Registry
        validation.
      </p>
    </div>
  );
}

function grantChanges(before: string[], after: string[]) {
  const added = after.filter((item) => !before.includes(item));
  const removed = before.filter((item) => !after.includes(item));
  return added.length || removed.length
    ? [...added.map((item) => `+${item}`), ...removed.map((item) => `−${item}`)].join(', ')
    : 'unchanged';
}

const DIFF_ROW = {
  same: 'text-surface-300',
  add: 'bg-emerald-500/10 text-emerald-300',
  remove: 'bg-rose-500/10 text-rose-300',
} as const;
const DIFF_SIGN = { same: ' ', add: '+', remove: '−' } as const;
const DIFF_LABEL = { same: 'Unchanged line', add: 'Added line', remove: 'Removed line' } as const;

export function InstructionDiff({
  previous,
  version,
}: {
  previous: AgentVersion | null;
  version: AgentVersion;
}) {
  const before = previous?.instruction_text;
  const after = version.instruction_text;
  const diff = useMemo(() => (before === undefined ? null : lineDiff(before, after)), [before, after]);
  if (!previous || !diff)
    return (
      <p className="text-sm text-surface-300">
        v{version.version_no} is the first version, so there is no previous instruction to compare.
      </p>
    );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-white">
          Instruction changes: v{previous.version_no} → v{version.version_no}
        </h3>
        <p className="text-sm">
          <span className="text-emerald-300">+{diff.added} added</span>{' '}
          <span className="text-rose-300">−{diff.removed} removed</span>
        </p>
      </div>
      {diff.added + diff.removed === 0 && (
        <p className="text-sm text-surface-300">The instruction text is identical.</p>
      )}
      {diff.approximate && (
        <p className="text-sm text-surface-300">
          The changed region is large, so it is shown as replaced rather than matched line by line.
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border border-surface-800 bg-surface-950">
        <table aria-label="Instruction line diff" className="w-full border-collapse font-mono text-sm">
          <tbody>
            {diff.lines.map((line, index) => (
              <tr key={index} className={DIFF_ROW[line.kind]}>
                <td className="w-12 select-none px-2 text-right align-top text-surface-400">{line.before ?? ''}</td>
                <td className="w-12 select-none px-2 text-right align-top text-surface-400">{line.after ?? ''}</td>
                <td className="w-6 select-none text-center align-top">
                  <span aria-hidden="true">{DIFF_SIGN[line.kind]}</span>
                  <span className="sr-only">{DIFF_LABEL[line.kind]}</span>
                </td>
                <td className="whitespace-pre-wrap break-words pr-3 align-top">{line.text || ' '}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="grid gap-3 text-sm sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-surface-400">Model profiles</dt>
          <dd className="break-words font-mono text-white">
            {grantChanges(previous.model_profile_ids, version.model_profile_ids)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-surface-400">Repositories</dt>
          <dd className="break-words font-mono text-white">
            {grantChanges(previous.repository_ids, version.repository_ids)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-surface-400">Operations</dt>
          <dd className="break-words font-mono text-white">{grantChanges(previous.operations, version.operations)}</dd>
        </div>
      </dl>
    </div>
  );
}

export function EventList({
  events,
  error,
  versions,
  userId,
  nameOf,
}: {
  events: AgentEvent[] | null;
  error: string;
  versions: AgentVersion[];
  userId: string;
  /** "Name <email>" of accounts the page looked up; others keep their short ID. */
  nameOf?: AccountNames;
}) {
  if (!events && error)
    return (
      <p role="alert" className="text-sm text-rose-300">
        Events could not load: {error}
      </p>
    );
  if (!events)
    return (
      <p role="status" className="text-sm text-surface-400">
        Loading events…
      </p>
    );
  const numbers = new Map(versions.map((version) => [version.id, version.version_no]));
  return (
    <div className="space-y-3">
      {error && <p className="text-sm text-amber-300">Events could not refresh: {error}</p>}
      {events.length === 0 ? (
        <p className="text-sm text-surface-300">No events recorded yet.</p>
      ) : (
        <ol aria-label="Agent events, newest first" className="space-y-2">
          {events.map((event) => (
            <li key={event.id} className="rounded-lg border border-surface-800 bg-surface-900/40 p-3">
              <details>
                {/* "version tested (v2) by you, 09/12/2026, 09:00:00": one sentence, no middle dots. */}
                <summary className="cursor-pointer text-sm text-surface-300">
                  <span className="font-medium text-white">{statusText(event.action)}</span>
                  {event.version_id && ` (v${numbers.get(event.version_id) ?? '?'})`} by{' '}
                  {event.actor_id === userId ? 'you' : accountLabel(event.actor_id, userId, nameOf)}, {time(event.created_at)}
                </summary>
                <pre className="ide-terminal mt-3 max-h-80 overflow-auto">
                  {JSON.stringify(event.data ?? {}, null, 2)}
                </pre>
              </details>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function AgentWorkspace({
  agent,
  version,
  events,
  eventsError,
  userId,
  tab,
  onTab,
  onSelectVersion,
  busy,
  note,
  onNote,
  onAction,
  noteAction,
  onChooseNote,
  editorDirty,
  onEditorDirty,
  onSaveVersion,
  onSaveDetails,
  onReload,
  onExport,
  capabilities,
  capabilityError,
  nameOf,
  baseLayer,
}: {
  agent: AgentDetail;
  version: AgentVersion | null;
  events: AgentEvent[] | null;
  eventsError: string;
  userId: string;
  /** "Name <email>" of accounts the page looked up; others keep their short ID. */
  nameOf?: AccountNames;
  tab: StudioTab;
  onTab: (tab: StudioTab) => void;
  onSelectVersion: (id: string) => void;
  busy: string;
  note: string;
  onNote: (value: string) => void;
  onAction: (action: AgentVersionAction) => void;
  noteAction?: AgentVersionAction | null;
  onChooseNote?: (action: AgentVersionAction | null) => void;
  editorDirty: boolean;
  onEditorDirty?: (dirty: boolean) => void;
  onSaveVersion: (version: AgentVersion, changes: AgentVersionUpdateInput, expectedRevision: number) => Promise<boolean>;
  onSaveDetails: (changes: AgentUpdateInput) => Promise<boolean>;
  onReload: () => void;
  onExport: () => void;
  capabilities: CodingCapabilities | null;
  capabilityError: string;
  /** The Builder base rules, shown read-only in the version editor. */
  baseLayer?: BaseLayerState;
}) {
  return (
    <section aria-label="Agent detail" className="ide-panel min-w-0">
      <div className="space-y-3 border-b border-surface-800 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <h2 className="break-words text-xl font-semibold text-white">{agent.name}</h2>
            {/* Facts side by side, not a middle-dot string. Each agent keeps its own registry label (a
                neutral stand-in label, not a call to act); the page banner explains it. */}
            <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-surface-300">
              <span className="font-mono text-[13px]">{agent.slug}</span>
              <span>{ROLE_LABELS[agent.role] ?? statusText(agent.role)}</span>
              <Badge variant="neutral">{registryText(agent.registry_status)}</Badge>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" icon={<RefreshCw className="w-4 h-4" />} onClick={onReload} disabled={!!busy}>
              Reload
            </Button>
            <Button variant="secondary" icon={<Download className="w-4 h-4" />} onClick={onExport}>
              Export JSON
            </Button>
          </div>
        </div>
        {/* With one version the lifecycle below already names it; other versions are a click away. */}
        {agent.versions.length > 1 && (
          <div role="group" aria-label="Versions" className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-surface-400">Versions</span>
            {agent.versions.map((item) => {
              const selected = item.id === version?.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectVersion(item.id)}
                  className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-sm ${
                    selected
                      ? 'border-surface-400 bg-surface-800 font-semibold text-white'
                      : 'border-surface-700 text-surface-200 hover:bg-surface-800/60'
                  }`}
                >
                  v{item.version_no}
                  <Badge variant={STATUS_VARIANT[item.status] ?? 'neutral'}>{statusText(item.status)}</Badge>
                </button>
              );
            })}
          </div>
        )}
      </div>
      {version ? (
        <VersionActionBar
          agent={agent}
          version={version}
          events={events}
          userId={userId}
          busy={busy}
          editorDirty={editorDirty}
          note={note}
          onNote={onNote}
          onAction={onAction}
          noteAction={noteAction}
          onChooseNote={onChooseNote}
          nameOf={nameOf}
        />
      ) : (
        <p className="border-b border-surface-800 p-4 text-sm text-surface-300">This agent has no versions.</p>
      )}
      {/* The same tabs as the task page and the Coding workbench: the selected tab is a location,
          marked with ink weight and an ink bar; arrow keys, Home and End move between tabs. */}
      <div role="tablist" aria-label="Agent sections" className="flex flex-wrap gap-x-1 border-b border-surface-800 px-2 pt-1">
        {TABS.map(([key, label], index) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`studio-tab-${key}`}
            aria-selected={tab === key}
            aria-controls={`studio-panel-${key}`}
            tabIndex={tab === key ? 0 : -1}
            onClick={() => onTab(key)}
            onKeyDown={(event) => {
              const next =
                event.key === 'ArrowRight' ? TABS[(index + 1) % TABS.length][0]
                : event.key === 'ArrowLeft' ? TABS[(index - 1 + TABS.length) % TABS.length][0]
                : event.key === 'Home' ? TABS[0][0]
                : event.key === 'End' ? TABS[TABS.length - 1][0]
                : null;
              if (!next) return;
              event.preventDefault();
              onTab(next);
              document.getElementById(`studio-tab-${next}`)?.focus();
            }}
            className={`-mb-px border-b-2 px-3 py-2.5 text-sm transition-colors ${
              tab === key
                ? 'border-current font-semibold text-white'
                : 'border-transparent font-medium text-surface-300 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {/* The editor stays mounted while other tabs are open, so unsaved edits survive tab switches. */}
      <div
        id="studio-panel-editor"
        role="tabpanel"
        aria-labelledby="studio-tab-editor"
        hidden={tab !== 'editor'}
        tabIndex={0}
        className="p-4 sm:p-5"
      >
        {version ? (
          <VersionEditor
            key={version.id}
            version={version}
            capabilities={capabilities}
            capabilityError={capabilityError}
            busy={!!busy}
            onSave={onSaveVersion}
            onDirtyChange={onEditorDirty}
            baseLayer={baseLayer}
          />
        ) : (
          <p className="text-sm text-surface-300">No version selected.</p>
        )}
      </div>
      {tab !== 'editor' && (
        <div id={`studio-panel-${tab}`} role="tabpanel" aria-labelledby={`studio-tab-${tab}`} tabIndex={0} className="p-4 sm:p-5">
          {tab === 'overview' && (
            <AgentOverview
              agent={agent}
              userId={userId}
              busy={!!busy}
              onSaveDetails={onSaveDetails}
              onSelectVersion={onSelectVersion}
              nameOf={nameOf}
            />
          )}
          {tab === 'evidence' &&
            (version ? <TestEvidencePanel version={version} /> : <p className="text-sm text-surface-300">No version selected.</p>)}
          {tab === 'diff' &&
            (version ? (
              <InstructionDiff previous={previousVersionOf(agent, version)} version={version} />
            ) : (
              <p className="text-sm text-surface-300">No version selected.</p>
            ))}
          {tab === 'events' && (
            <EventList events={events} error={eventsError} versions={agent.versions} userId={userId} nameOf={nameOf} />
          )}
        </div>
      )}
    </section>
  );
}

function PanelMessage({ children }: { children: ReactNode }) {
  return <section className="ide-panel space-y-3 p-6 text-sm text-surface-300 sm:p-8">{children}</section>;
}

/**
 * How a Studio request ended: `stale` means the user moved to another agent (or left the
 * page) before it finished, so it must not change what is now on screen.
 */
export type StudioActionOutcome = 'done' | 'failed' | 'stale';

/** Busy key while a new agent is being created (agent ids are UUIDs, so it cannot collide). */
export const CREATE_BUSY_KEY = ':create';

/** Short message for an action that finished after the user moved to another agent. */
export const staleActionText = (agentName: string, text: string) => `For “${agentName}”: ${text}`;

/**
 * What a finished lifecycle action changes in the view: clearing its note, and the tab to
 * show. Only a `done` outcome changes anything. Within the same agent, the note and the
 * Test evidence tab follow the version the action ran on, so they change only if that
 * version is still selected; a new draft is always opened in the editor.
 */
export function actionFollowUp(
  action: AgentVersionAction,
  outcome: StudioActionOutcome,
  sameVersionSelected: boolean,
): { clearNote: boolean; tab: StudioTab | null } {
  if (outcome !== 'done') return { clearNote: false, tab: null };
  if (action === 'new_draft') return { clearNote: false, tab: 'editor' };
  if (!sameVersionSelected) return { clearNote: false, tab: null };
  return { clearNote: !!ACTIONS[action].note, tab: action === 'test' ? 'evidence' : null };
}

export function BuilderStudioPage() {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('agent');
  const [agents, setAgents] = useState<AgentSummary[] | null>(null);
  const [listError, setListError] = useState('');
  const [listForbidden, setListForbidden] = useState(false);
  const [capabilities, setCapabilities] = useState<CodingCapabilities | null>(null);
  const [capabilityError, setCapabilityError] = useState('');
  // The Builder base rules (a code constant on the server): loaded once, again by Refresh after a failure.
  const [baseLayer, setBaseLayer] = useState<BaseLayerState>({ status: 'loading' });
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<AgentDetail | null>(null);
  const [detailError, setDetailError] = useState('');
  const [events, setEvents] = useState<AgentEvent[] | null>(null);
  const [eventsError, setEventsError] = useState('');
  const [versionId, setVersionId] = useState<string | null>(null);
  const [tab, setTab] = useState<StudioTab>('overview');
  // Busy labels per agent id (or CREATE_BUSY_KEY): an action keeps running when the user
  // switches agents, but only the agent it runs on shows it and has its buttons disabled.
  const [busyByKey, setBusyByKey] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState('');
  const [notice, setNotice] = useState('');
  const [note, setNote] = useState('');
  // The note-requiring action (approve, suspend, retire) whose note field is open.
  const [noteAction, setNoteAction] = useState<AgentVersionAction | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const mounted = useRef(true);
  const epoch = useRef(0);
  const listSeq = useRef(0);
  const detailSeq = useRef(0);
  const operation = useRef(0);
  const busyTokens = useRef<Record<string, number>>({});
  const selectedVersion = useRef<string | null>(null);
  // The agent the current view shows (set when the selection changes).
  const shownAgent = useRef<string | null>(null);
  const seeded = useRef<AgentDetail | null>(null);
  const messages = useRef<HTMLDivElement>(null);
  const viewKey = creating ? CREATE_BUSY_KEY : (selectedId ?? '');
  const busy = busyByKey[viewKey] ?? '';

  useEffect(() => {
    selectedVersion.current = versionId;
  }, [versionId]);

  const beginBusy = (key: string, label: string) => {
    const token = ++operation.current;
    busyTokens.current[key] = token;
    setBusyByKey((current) => ({ ...current, [key]: label }));
    return token;
  };
  const endBusy = (key: string, token: number) => {
    if (busyTokens.current[key] !== token) return;
    delete busyTokens.current[key];
    setBusyByKey((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const loadList = useCallback(async () => {
    const seq = ++listSeq.current;
    try {
      const items = await agentsApi.list();
      if (!mounted.current || seq !== listSeq.current) return;
      setAgents(items);
      setListError('');
      setListForbidden(false);
    } catch (failure) {
      if (!mounted.current || seq !== listSeq.current) return;
      setListError(studioErrorText(failure, false));
      setListForbidden(isForbidden(failure));
    }
  }, []);

  const loadCapabilities = useCallback(async () => {
    try {
      const next = await codingApi.capabilities();
      if (!mounted.current) return;
      setCapabilities(next);
      setCapabilityError('');
    } catch (failure) {
      if (mounted.current) setCapabilityError(studioErrorText(failure, false));
    }
  }, []);

  const loadBaseLayer = useCallback(async () => {
    setBaseLayer((current) => (current.status === 'ready' ? current : { status: 'loading' }));
    try {
      const layer = await agentRuntimeApi.baseLayer();
      if (mounted.current) setBaseLayer({ status: 'ready', layer });
    } catch (failure) {
      if (mounted.current) setBaseLayer({ status: 'error', message: studioErrorText(failure, false) });
    }
  }, []);

  /** Loads the agent and its events. Resolves false only when the agent itself failed to load. */
  const loadDetail = useCallback(async (id: string, prefer?: 'draft') => {
    const seq = ++detailSeq.current;
    const [agentResult, eventResult] = await Promise.allSettled([agentsApi.get(id), agentsApi.events(id)]);
    if (!mounted.current) return false;
    if (seq !== detailSeq.current) return true; // A newer load for this view applies instead.
    if (eventResult.status === 'fulfilled') {
      setEvents(eventResult.value);
      setEventsError('');
    } else setEventsError(studioErrorText(eventResult.reason, false));
    if (agentResult.status === 'rejected') {
      setDetailError(studioErrorText(agentResult.reason, false));
      return false;
    }
    const next = agentResult.value;
    setDetail(next);
    setDetailError('');
    setVersionId((current) =>
      prefer !== 'draft' && current && next.versions.some((item) => item.id === current)
        ? current
        : defaultVersionId(next),
    );
    return true;
  }, []);

  useEffect(() => {
    mounted.current = true;
    setAgents(null);
    setListError('');
    setListForbidden(false);
    setCapabilities(null);
    setCapabilityError('');
    void loadList();
    void loadCapabilities();
    void loadBaseLayer();
    return () => {
      mounted.current = false;
      epoch.current += 1;
      listSeq.current += 1;
      detailSeq.current += 1;
    };
  }, [userId, loadList, loadCapabilities, loadBaseLayer]);

  useEffect(() => {
    epoch.current += 1;
    detailSeq.current += 1;
    shownAgent.current = selectedId;
    const seed = seeded.current && seeded.current.id === selectedId ? seeded.current : null;
    seeded.current = null;
    setDetail(seed);
    setEvents(null);
    setDetailError('');
    setEventsError('');
    setVersionId(seed ? defaultVersionId(seed) : null);
    setTab(seed ? 'editor' : 'overview');
    setNote('');
    setNoteAction(null);
    if (!seed) {
      setError('');
      setConflict('');
      setNotice('');
    }
    if (selectedId) {
      setCreating(false);
      void loadDetail(selectedId);
    }
  }, [selectedId, userId, loadDetail]);

  // Problems are shown above the workspace; bring them into view. Success notices do not
  // move the page, so editing is not interrupted (the editor shows its own save status).
  useEffect(() => {
    if (error || conflict) messages.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error, conflict]);

  useEffect(() => {
    if (!editorDirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [editorDirty]);

  const confirmDiscard = () => !editorDirty || window.confirm('Discard your unsaved draft edits?');

  async function act(
    label: string,
    request: () => Promise<unknown>,
    done: string,
    prefer?: 'draft',
  ): Promise<StudioActionOutcome> {
    if (!detail) return 'failed';
    const agentId = detail.id;
    const agentName = detail.name;
    const current = epoch.current;
    const token = beginBusy(agentId, label);
    setError('');
    setConflict('');
    setNotice('');
    try {
      const result = await request();
      if (!mounted.current) return 'stale';
      if (current !== epoch.current) {
        // The user moved to another agent meanwhile: report it briefly and refresh the list,
        // but leave the view now on screen (its tab, note and messages) as it is. If that
        // view shows this same agent again, only its data is refreshed.
        setNotice(staleActionText(agentName, done));
        void loadList();
        if (shownAgent.current === agentId) void loadDetail(agentId);
        return 'stale';
      }
      setDetail((previous) => (previous && previous.id === agentId ? applyAgentResult(previous, result) : previous));
      if (prefer === 'draft') {
        const draft = openDraftOf(applyAgentResult(detail, result));
        if (draft) setVersionId(draft.id);
      }
      setNotice(done);
      void loadList();
      const refreshed = await loadDetail(agentId, prefer);
      if (mounted.current && current === epoch.current && !refreshed)
        setNotice(`${done} The view could not refresh; reload before your next change.`);
      return 'done';
    } catch (failure) {
      if (!mounted.current) return 'failed';
      if (current !== epoch.current) {
        setError(staleActionText(agentName, studioErrorText(failure)));
        void loadList();
        if (shownAgent.current === agentId) void loadDetail(agentId);
        return 'stale';
      }
      if (isConflict(failure)) setConflict(studioErrorText(failure));
      else setError(studioErrorText(failure));
      return 'failed';
    } finally {
      if (mounted.current) endBusy(agentId, token);
    }
  }

  function runAction(action: AgentVersionAction) {
    const version = detail?.versions.find((item) => item.id === versionId);
    if (!detail || !version) return;
    if (
      action === 'retire' &&
      !window.confirm(`Retire v${version.version_no}? A retired version can never be tested, approved or activated again.`)
    )
      return;
    const meta = ACTIONS[action];
    const ranOn = version.id;
    void act(meta.busy, actionRequest(action, version, note), meta.done, action === 'new_draft' ? 'draft' : undefined).then(
      (outcome) => {
        if (!mounted.current) return;
        const followUp = actionFollowUp(action, outcome, selectedVersion.current === ranOn);
        if (followUp.clearNote) {
          setNote('');
          setNoteAction(null);
        }
        if (followUp.tab) setTab(followUp.tab);
      },
    );
  }

  function chooseNoteAction(action: AgentVersionAction | null) {
    // Each action gets its own note; closing the field discards what was typed.
    setNoteAction(action);
    setNote('');
  }

  async function createAgent(input: AgentCreateInput) {
    const token = beginBusy(CREATE_BUSY_KEY, 'Creating agent');
    setError('');
    setConflict('');
    setNotice('');
    try {
      const created = await agentsApi.create(input);
      if (!mounted.current) return true;
      void loadList();
      if (typeof created?.id !== 'string') {
        setCreating(false);
        setNotice('Agent created. Select it in the list to continue.');
        return true;
      }
      seeded.current = Array.isArray(created.versions) ? created : null;
      setNotice(`Agent ${created.slug} created with draft v1. Edit and test it before asking for approval.`);
      setParams({ agent: created.id });
      return true;
    } catch (failure) {
      if (mounted.current) setError(studioErrorText(failure, false));
      return false;
    } finally {
      if (mounted.current) endBusy(CREATE_BUSY_KEY, token);
    }
  }

  async function exportAgent() {
    if (!detail) return;
    const agent = detail;
    setError('');
    try {
      const packet = await agentsApi.exportPacket(agent.id);
      downloadJson(packet, `agent-${agent.slug}.json`);
      if (mounted.current)
        setNotice('Export downloaded. It is a proposed format and was not submitted to any BHIV registry.');
    } catch (failure) {
      if (mounted.current) setError(studioErrorText(failure, false));
    }
  }

  function reloadAll() {
    setConflict('');
    setError('');
    void loadList();
    void loadCapabilities();
    if (baseLayer.status === 'error') void loadBaseLayer();
    if (selectedId) void loadDetail(selectedId);
  }

  function selectAgent(id: string) {
    if (id === selectedId && !creating) return;
    if (!confirmDiscard()) return;
    setCreating(false);
    setParams({ agent: id });
  }

  function startCreate() {
    if (!confirmDiscard()) return;
    setCreating(true);
    setError('');
    setConflict('');
    setNotice('');
    if (selectedId) setParams({});
  }

  function selectVersion(id: string) {
    if (id === versionId || !confirmDiscard()) return;
    setVersionId(id);
    setNote('');
    setNoteAction(null);
  }

  // Names of the accounts the agent's views mention (creator, supervisor, version authors and
  // approvers, event actors): one bounded lookup for the IDs not known yet. A failed lookup
  // keeps the short account IDs.
  const [studioAccounts, setStudioAccounts] = useState<DirectoryAccount[]>([]);
  const knownAccounts = useMemo(() => new Set(studioAccounts.map((account) => account.id)), [studioAccounts]);
  const missingAccounts = studioAccountIds(detail, events, userId)
    .filter((id) => !knownAccounts.has(id))
    .join(',');
  useEffect(() => {
    if (!missingAccounts) return;
    let active = true;
    usersApi
      .lookup(missingAccounts.split(','))
      .then((accounts) => {
        if (!active || !mounted.current || !Array.isArray(accounts)) return;
        const found = accounts.filter((account) => account?.id && account.email);
        if (found.length)
          setStudioAccounts((current) => [
            ...current.filter((account) => !found.some((item) => item.id === account.id)),
            ...found,
          ]);
      })
      .catch(() => {
        // Names are a convenience: the views keep short account IDs.
      });
    return () => {
      active = false;
    };
  }, [missingAccounts]);
  const nameOf = useMemo<AccountNames>(() => {
    const names = new Map(studioAccounts.map((account) => [account.id, personLabel(account)]));
    return (id) => names.get(id) ?? null;
  }, [studioAccounts]);

  const version = detail?.versions.find((item) => item.id === versionId) ?? null;

  let main: ReactNode;
  if (creating)
    main = (
      <CreateAgentForm
        busy={!!busy}
        userId={userId}
        onCreate={createAgent}
        onCancel={() => setCreating(false)}
      />
    );
  else if (!selectedId)
    main = (
      <PanelMessage>
        <p className="text-base font-semibold text-white">Select an agent, or create a new one.</p>
        <p className="max-w-prose">Each agent keeps a version history. Every version takes the same four steps:</p>
        <ol className="max-w-prose list-decimal space-y-1 pl-6 marker:text-surface-400">
          <li>Draft: the creator writes the instruction and its grants.</li>
          <li>Server checks: deterministic checks run by the creator or supervisor.</li>
          <li>Approval: by someone other than the version&apos;s author.</li>
          <li>Activation: by the supervisor, or by the creator when no supervisor is assigned.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button icon={<Plus className="w-4 h-4" />} onClick={startCreate} disabled={listForbidden}>
            New agent
          </Button>
        </div>
        <p className="break-all text-surface-300">Your account ID: {userId || 'unknown'}</p>
      </PanelMessage>
    );
  else if (!detail && detailError)
    main = (
      <PanelMessage>
        <p role="alert" className="break-words text-rose-300">
          This agent could not load: {detailError}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void loadDetail(selectedId)}>
            Retry
          </Button>
          <Button variant="ghost" onClick={() => setParams({})}>
            Back to agents
          </Button>
        </div>
      </PanelMessage>
    );
  else if (!detail)
    main = (
      <PanelMessage>
        <p role="status">Loading agent…</p>
      </PanelMessage>
    );
  else
    main = (
      <>
        {detailError && (
          <p role="alert" className="rounded-lg border border-amber-700 p-3 text-sm text-amber-200 break-words">
            The agent could not refresh: {detailError}
          </p>
        )}
        <AgentWorkspace
          agent={detail}
          version={version}
          events={events}
          eventsError={eventsError}
          userId={userId}
          tab={tab}
          onTab={setTab}
          onSelectVersion={selectVersion}
          busy={busy}
          note={note}
          onNote={setNote}
          onAction={runAction}
          noteAction={noteAction}
          onChooseNote={chooseNoteAction}
          editorDirty={editorDirty}
          onEditorDirty={setEditorDirty}
          onSaveVersion={(item, changes, expectedRevision) =>
            act(
              'Saving draft',
              () => agentsApi.updateVersion(item, changes, expectedRevision),
              'Draft saved. Run the server checks when it is ready.',
            ).then((outcome) => outcome !== 'failed')
          }
          onSaveDetails={(changes) =>
            act('Saving agent details', () => agentsApi.update(detail, changes), 'Agent details saved.').then(
              (outcome) => outcome !== 'failed',
            )
          }
          onReload={reloadAll}
          onExport={() => void exportAgent()}
          capabilities={capabilities}
          capabilityError={capabilityError}
          nameOf={nameOf}
          baseLayer={baseLayer}
        />
      </>
    );

  return (
    <div className="max-w-7xl space-y-5 text-sm text-surface-200">
      {/* The top bar's h1 names the page; this line says what it is for. */}
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 max-w-prose text-base text-surface-200">
          Define coding agents and move each version through a reviewed lifecycle.
        </p>
        <Button variant="outline" icon={<RefreshCw className="w-4 h-4" />} onClick={reloadAll} disabled={!!busy}>
          Refresh
        </Button>
      </header>
      <StudioBanner />
      <div className="grid items-start gap-5 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <AgentList
          agents={agents}
          error={listError}
          forbidden={listForbidden}
          selectedId={creating ? null : selectedId}
          onSelect={selectAgent}
          onCreate={startCreate}
          onRetry={() => void loadList()}
        />
        <div className="min-w-0 space-y-4">
          <div ref={messages} className="space-y-3 empty:hidden">
            <StudioMessages error={error} conflict={conflict} notice={notice} busy={busy} onReload={reloadAll} />
          </div>
          {main}
        </div>
      </div>
    </div>
  );
}
