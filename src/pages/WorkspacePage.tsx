import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useInRouterContext, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Terminal,
  FolderTree,
  FileCode,
  Send,
  Eye,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  Plus,
  X,
  FileDiff,
  ShieldCheck,
  Cpu,
  Loader2,
  ArrowDown,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useProjects } from '../hooks/useProjects';
import { useHealth } from '../hooks/useHealth';
import { promptsApi, testingApi, historyApi, jobsApi } from '../services/api';
import {
  ProjectFile,
  ChatMessage,
  LogEntry,
  ActivityHistoryRecord,
  TestResultRecord,
  GenerationJobItem,
  ProposedChange,
} from '../types';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { PlacementButtons } from '../components/commands/CommandButton';
import { CommandHints } from '../components/commands/CommandInput';
import { openCommandPalette } from '../components/commands/paletteEvents';
import { planInput, submitInput } from '../components/commands/parse';
import { useCommandList } from '../components/commands/useCommandList';
import { useCommandRunner } from '../components/commands/useCommandRunner';
import { CodeMirrorEditor } from '../components/editor/CodeMirrorEditor';
import { ReviewEvidence } from '../components/editor/ReviewEvidence';
import { AI_TONE, APPROVAL_TONE } from '../components/layout/TopNav';
import { modelCallSummary } from '../components/models/modelText';
import {
  executeApprovalAction,
  executePromptSubmission,
  executeRejectionAction,
  findActivePendingJob,
  formatGenerationFailureNotice,
  getAiProviderStatus,
  getApprovalPolicyStatus,
  reconcileSelectedFile,
  parseProposedChanges,
} from '../utils/aiWorkflow';

/** "delete" -> "Delete": action words in sentence case, never shouted. */
const sentenceCase = (value: string) => (value ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : value);

/** Who wrote a conversation message, in plain words. */
const SENDER_LABEL: Record<string, string> = { system: 'System', user: 'You', agent: 'Builder agent' };

/** True when a scroll container is within `threshold` px of its end. */
export function isNearBottom(
  el: Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'>,
  threshold = 96,
) {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
}

/**
 * Scroll only `container` (never the page) until its end sentinel is in view. The sentinel
 * is the container's last child, so this is "scroll to the newest item" without moving
 * any outer scroll area.
 */
export function revealEnd(
  container: Pick<HTMLElement, 'scrollTop' | 'getBoundingClientRect'>,
  sentinel: Pick<HTMLElement, 'getBoundingClientRect'>,
) {
  const hidden = sentinel.getBoundingClientRect().bottom - container.getBoundingClientRect().bottom;
  if (hidden > 0) container.scrollTop += hidden;
}

/** Ctrl+Enter or Cmd+Enter submits; plain Enter adds a line. Never during IME composition. */
export function isSubmitShortcut(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  nativeEvent?: { isComposing?: boolean };
}) {
  return (
    e.key === 'Enter' &&
    (e.ctrlKey || e.metaKey) &&
    !e.shiftKey &&
    !e.altKey &&
    !e.nativeEvent?.isComposing
  );
}

/**
 * Keeps a scroll container on its newest item while the reader is near the end. When they
 * have scrolled up to read, new items do not move them; `unseen` reports that instead.
 */
function useFollowLatest(trigger: unknown, resetKey: unknown) {
  const containerRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [unseen, setUnseen] = useState(false);
  const reveal = useCallback(() => {
    if (containerRef.current && endRef.current) revealEnd(containerRef.current, endRef.current);
  }, []);
  const follow = useCallback(() => {
    following.current = true;
    setUnseen(false);
    reveal();
  }, [reveal]);
  useEffect(() => {
    following.current = true;
    setUnseen(false);
  }, [resetKey]);
  useEffect(() => {
    if (following.current) reveal();
    else setUnseen(true);
  }, [trigger, reveal]);
  // The container also changes size (window resize, the proposal card moving between columns,
  // the review details opening); a reader who is following stays on the newest item.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (following.current) reveal();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [reveal]);
  const onScroll = useCallback(() => {
    if (!containerRef.current) return;
    following.current = isNearBottom(containerRef.current);
    if (following.current) setUnseen(false);
  }, []);
  return { containerRef, endRef, onScroll, unseen, follow };
}

/** Applies `/workspace?project=<id>` (for example from a task's delivery project). */
function ProjectFromQuery({
  projectIds,
  ready,
  onSelect,
}: {
  projectIds: string[];
  ready: boolean;
  onSelect: (projectId: string) => void;
}) {
  const [params, setParams] = useSearchParams();
  const requested = params.get('project');
  const known = !!requested && projectIds.includes(requested);
  useEffect(() => {
    if (!requested || !known) return;
    onSelect(requested);
    // The selector owns the choice from here on; keep the address honest.
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('project');
        return next;
      },
      { replace: true },
    );
  }, [requested, known]);
  return requested && ready && !known ? (
    <p role="status" className="text-sm text-amber-300">
      The linked project is not among your projects, so the current project stays selected.
    </p>
  ) : null;
}

/** Tailwind's `lg` breakpoint, where the workspace becomes three columns. */
export const WIDE_LAYOUT_QUERY = '(min-width: 1024px)';

/** Tracks a media query; without `matchMedia` (server rendering, tests) it reports `fallback`. */
export function useMediaQuery(query: string, fallback = false) {
  const read = () =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : fallback;
  const [matches, setMatches] = useState(read);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener?.('change', update);
    return () => list.removeEventListener?.('change', update);
  }, [query]);
  return matches;
}

interface PendingProposalCardProps {
  job: GenerationJobItem;
  changes: ProposedChange[];
  selectedPath: string | null;
  approving: boolean;
  rejecting: boolean;
  onSelect: (change: ProposedChange) => void;
  onApprove: () => void;
  onReject: () => void;
  /**
   * `chat`: inside the conversation column (narrow screens).
   * `review`: on top of the proposed-source preview (wide screens), so the conversation
   * keeps the full height of its column.
   */
  placement?: 'chat' | 'review';
}

/**
 * Human approval gate for a pending proposal. The proposed files come first, as chips in
 * the header; the height is capped and only the explanation body scrolls, so the decision
 * buttons always stay reachable.
 */
export function PendingProposalCard({
  job,
  changes,
  selectedPath,
  approving,
  rejecting,
  onSelect,
  onApprove,
  onReject,
  placement = 'chat',
}: PendingProposalCardProps) {
  return (
    <section
      aria-label="Pending proposal review"
      data-testid="pending-proposal"
      data-placement={placement}
      className={`flex min-h-[9.5rem] shrink flex-col overflow-hidden rounded-lg border border-amber-500/40 bg-amber-950/20 text-sm ${
        placement === 'review' ? 'm-2 mb-0 max-h-[70%]' : 'mx-3 mt-3 max-h-[45%]'
      }`}
    >
      <div className="shrink-0 space-y-2 border-b border-amber-500/20 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <FileDiff aria-hidden="true" className="w-4 h-4 text-amber-300" />
          {/* The card's heading: its Current source / Proposed source parts are h3s. */}
          <h2 className="font-semibold text-white">AI Proposed Code Changes</h2>
          {/* Amber: a named person (you) must decide. */}
          <Badge variant="warning">Waiting for your review</Badge>
        </div>
        {/* Files first: a long list scrolls inside this row instead of pushing the card. */}
        <div
          data-testid="pending-proposal-files"
          className="flex max-h-[4.75rem] flex-wrap items-center gap-1.5 overflow-y-auto"
        >
          <span className="text-surface-400">Proposed Files ({changes.length}):</span>
          {changes.map((change, idx) => (
            <button
              type="button"
              key={idx}
              title={change.path}
              aria-pressed={selectedPath === change.path}
              onClick={() => onSelect(change)}
              className={`inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md border px-2 py-0.5 text-left transition-colors ${
                selectedPath === change.path
                  ? 'bg-surface-800 font-semibold text-white border-surface-500'
                  : 'bg-surface-950/40 text-surface-200 hover:bg-surface-900 border-surface-700'
              }`}
            >
              <span className="truncate font-mono text-[13px]">{change.path}</span>
              {/* The action in words; only a deletion is marked, since it removes source. */}
              <Badge size="sm" variant={change.action === 'delete' ? 'error' : 'neutral'}>
                {sentenceCase(change.action)}
              </Badge>
            </button>
          ))}
        </div>
      </div>
      {/* Padding lives on the inner wrapper so the scroll body itself can shrink to zero. */}
      <div data-testid="pending-proposal-body" className="min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-2 px-3.5 py-2.5">
          {/* WS16: a Claude or OpenAI proposal names its provider, key label and model. */}
          <p className="text-surface-300 break-words">
            Model: {modelCallSummary(job.model_call) ?? (job.model || job.ai_provider || 'not recorded')}
          </p>
          {job.explanation && (
            <p className="text-surface-300 bg-surface-950/60 p-2.5 rounded border border-surface-800 leading-relaxed whitespace-pre-wrap break-words">
              {job.explanation}
            </p>
          )}
        </div>
      </div>
      <div
        data-testid="pending-proposal-actions"
        className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-amber-500/20 px-3.5 py-2.5"
      >
        {/* Text-only buttons keep both decisions on one row in a ~400px-wide column. */}
        <Button variant="outline" loading={rejecting} disabled={approving} onClick={onReject}>
          Reject Proposal
        </Button>
        <Button
          variant="primary"
          loading={approving}
          disabled={
            rejecting ||
            job.base_revision == null ||
            !job.proposal_sha256 ||
            !job.validation_json
          }
          onClick={onApprove}
        >
          Approve & Apply Changes
        </Button>
      </div>
    </section>
  );
}

/** Hands the router's navigate to a page that is also rendered outside a router (static tests). */
function NavigateBridge({ target }: { target: React.MutableRefObject<((to: string, options?: { state?: unknown }) => void) | null> }) {
  const navigate = useNavigate();
  target.current = navigate;
  return null;
}

export const WorkspacePage: React.FC = () => {
  const {
    activeProject,
    projects,
    setActiveProjectId,
    currentFiles,
    filesLoading,
    filesError,
    loading: projectsLoading,
    error: projectsError,
    addFile,
    deleteFile,
    fetchProjectFiles,
  } = useProjects();
  const inRouter = useInRouterContext();
  // Slash commands at the very start of the instruction (WS3): never sent to the model.
  const navigateRef = useRef<((to: string, options?: { state?: unknown }) => void) | null>(null);
  const commandContext = activeProject ? { kind: 'project' as const, id: activeProject.id } : null;
  const commandList = useCommandList(commandContext);
  const commandRunner = useCommandRunner({
    actorId: activeProject?.user_id ?? 'me',
    navigate: (to, options) => {
      if (navigateRef.current) navigateRef.current(to, options);
      else if (typeof window !== 'undefined') window.location.hash = `#${to}`;
    },
  });
  const { health, loading: healthLoading, error: healthError } = useHealth();
  const aiStatus = getAiProviderStatus(health, healthLoading, healthError);
  const approvalStatus = getApprovalPolicyStatus(health, healthLoading, healthError);
  const viewScope = useRef({ projectId: activeProject?.id });
  if (viewScope.current.projectId !== activeProject?.id)
    viewScope.current = { projectId: activeProject?.id };

  // File explorer selection state
  const [selectedFile, setSelectedFile] = useState<ProjectFile | null>(null);

  // Synchronize selectedFile whenever currentFiles changes (updates content, handles deletions/creations)
  useEffect(() => {
    setSelectedFile((prev) => {
      const next = reconcileSelectedFile(currentFiles, prev);
      if (
        prev &&
        next &&
        prev.id === next.id &&
        prev.content === next.content &&
        prev.updated_at === next.updated_at &&
        prev.language === next.language
      ) {
        return prev;
      }
      return next;
    });
  }, [currentFiles]);

  // Prompt chat state
  const [promptInput, setPromptInput] = useState('');
  const [isSubmittingPrompt, setIsSubmittingPrompt] = useState(false);
  const [isLoadingPrompts, setIsLoadingPrompts] = useState(false);
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorRetryHint, setErrorRetryHint] = useState<string | null>(null);

  // Active Pending AI Generation Job & Proposed Changes
  const [pendingJob, setPendingJob] = useState<GenerationJobItem | null>(null);
  const [reviewJob, setReviewJob] = useState<GenerationJobItem | null>(null);
  const [trackingJobId, setTrackingJobId] = useState<string | null>(null);
  const [proposedChanges, setProposedChanges] = useState<ProposedChange[]>([]);
  const [selectedProposedFile, setSelectedProposedFile] = useState<ProposedChange | null>(null);
  const [isApproving, setIsApproving] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'msg-1',
      sender: 'system',
      content:
        'Workspace initialized. Enter natural language instructions to guide the builder agent.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  // Reset and load existing prompts for active project from backend
  useEffect(() => {
    let cancelled = false;

    setSelectedFile(null);
    setPendingJob(null);
    setReviewJob(null);
    setTrackingJobId(null);
    setIsSubmittingPrompt(false);
    setIsApproving(false);
    setIsRejecting(false);
    setPromptInput('');
    setLogs([]);
    setProposedChanges([]);
    setSelectedProposedFile(null);
    setErrorMessage(null);
    setErrorRetryHint(null);

    if (!activeProject) {
      setIsLoadingPrompts(false);
      setChatMessages([
        {
          id: 'msg-empty',
          sender: 'system',
          content: 'No active project selected. Select or create a project to begin.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
      return;
    }

    const defaultMsgs: ChatMessage[] = [
      {
        id: `msg-init-${activeProject.id}`,
        sender: 'system',
        content: `Project '${activeProject.name}' loaded. Generated source is reviewed here without execution.`,
        timestamp: new Date(activeProject.created_at || Date.now()).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
      },
    ];
    setChatMessages(defaultMsgs);
    setIsLoadingPrompts(true);

    promptsApi
      .list(activeProject.id)
      .then(async (existingPrompts) => {
        if (cancelled) return;
        if (existingPrompts && existingPrompts.length > 0) {
          setTrackingJobId(
            existingPrompts.find((p) => p.status === 'running')?.generation_job_id || null,
          );
          const msgs: ChatMessage[] = [...defaultMsgs];

          // Scan across prompts (newest first) for any active pending_review generation job
          try {
            const pendingResolution = await findActivePendingJob(
              existingPrompts,
              jobsApi.getGenerationJob,
            );
            if (cancelled) return;
            if (pendingResolution) {
              setReviewJob(pendingResolution.job);
              setPendingJob(pendingResolution.job);
              setProposedChanges(pendingResolution.changes);
              setSelectedProposedFile(pendingResolution.changes[0] || null);
            } else if (existingPrompts[0]?.generation_job_id) {
              const latestJob = await jobsApi.getGenerationJob(
                existingPrompts[0].generation_job_id,
              );
              if (cancelled) return;
              if (latestJob.proposal_sha256) setReviewJob(latestJob);
            }
          } catch (jobErr: any) {
            if (!cancelled) {
              setErrorMessage(jobErr.message || 'Failed to load pending generation job');
            }
          }

          existingPrompts
            .slice()
            .reverse()
            .forEach((p) => {
              msgs.push({
                id: `prompt-${p.id}`,
                sender: 'user',
                content: p.text,
                timestamp: new Date(p.created_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              });

              if (p.response) {
                const isFailed = p.status === 'failed';
                const isBlocked = p.status === 'blocked_no_provider';
                const notice = isFailed
                  ? formatGenerationFailureNotice(p.response, { status: 'failed' })
                  : isBlocked
                    ? formatGenerationFailureNotice(p.response, { status: 'blocked_no_provider' })
                    : null;
                msgs.push({
                  id: `resp-${p.id}`,
                  sender: 'agent',
                  content: p.response,
                  timestamp: new Date(p.created_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                  status: isFailed || isBlocked ? 'error' : 'delivered',
                  metadata: notice
                    ? {
                        failureHint: notice.retryHint,
                        failureStatus: isBlocked ? 'blocked_no_provider' : 'failed',
                      }
                    : undefined,
                });
              }
            });

          setChatMessages(msgs);
        }
      })
      .catch((err: any) => {
        if (cancelled) return;
        const msg = err.message || 'Failed to load prompts for project';
        setErrorMessage(msg);
        setLogs((prev) => [
          ...prev,
          {
            id: `log-${Date.now()}`,
            timestamp: new Date().toLocaleTimeString(),
            level: 'error',
            source: 'system',
            message: msg,
          },
        ]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingPrompts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeProject?.id]);

  // Bottom panel tab state
  const [bottomTab, setBottomTab] = useState<'logs' | 'tests' | 'audit'>('logs');
  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: 'log-1',
      timestamp: new Date().toLocaleTimeString(),
      level: 'info',
      source: 'system',
      message: 'Workspace opened. Backend availability is checked separately.',
    },
  ]);

  // Backend test results and audit history
  const [testResults, setTestResults] = useState<TestResultRecord[]>([]);
  const [auditHistory, setAuditHistory] = useState<ActivityHistoryRecord[]>([]);

  // Collapsible output panel. It starts collapsed (a reset project has no logs yet), so the
  // conversation gets the room; the tab counts stay visible and any tab opens it.
  const [outputOpen, setOutputOpen] = useState(false);
  // Wide screens show the pending proposal above its source preview instead of in the chat.
  const wide = useMediaQuery(WIDE_LAYOUT_QUERY);
  const chatFollow = useFollowLatest(chatMessages, activeProject?.id);
  const logFollow = useFollowLatest(
    `${logs.length}:${logs[logs.length - 1]?.id}:${bottomTab}:${outputOpen}`,
    activeProject?.id,
  );

  useEffect(() => {
    let cancelled = false;
    setTestResults([]);
    setAuditHistory([]);

    if (!activeProject) {
      setIsLoadingMetadata(false);
      return;
    }

    setIsLoadingMetadata(true);
    Promise.allSettled([testingApi.getResults(activeProject.id), historyApi.list(activeProject.id)])
      .then(([testsRes, historyRes]) => {
        if (cancelled) return;
        if (testsRes.status === 'fulfilled') {
          setTestResults(testsRes.value);
        } else {
          const msg = testsRes.reason?.message || 'Failed to load test results';
          setErrorMessage((prev) => prev || msg);
        }
        if (historyRes.status === 'fulfilled') {
          setAuditHistory(historyRes.value);
        } else {
          const msg = historyRes.reason?.message || 'Failed to load audit history';
          setErrorMessage((prev) => prev || msg);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingMetadata(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeProject?.id]);

  // Reconnect to a recorded generation after a refresh or a lost POST response.
  useEffect(() => {
    if (!trackingJobId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const job = await jobsApi.getGenerationJob(trackingJobId);
        if (cancelled) return;
        if (job.status !== 'running' && job.status !== 'queued') {
          setTrackingJobId(null);
          const changes = parseProposedChanges(job.proposed_changes_json);
          if (job.status === 'pending_review' && changes.length) {
            setPendingJob(job);
            setReviewJob(job);
            setProposedChanges(changes);
            setSelectedProposedFile(changes[0]);
          } else if (job.status === 'failed')
            setErrorMessage(job.error_message || 'Generation failed. Source was preserved.');
          return;
        }
      } catch {
        if (cancelled) return;
        setErrorMessage(
          'Unable to check the running job. Reconnecting; source status is not yet confirmed.',
        );
      }
      if (!cancelled) timer = setTimeout(poll, 2500);
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trackingJobId, activeProject?.id]);

  // Handle prompt submission (Submit button or Ctrl/Cmd+Enter)
  const handleSendPrompt = (e: React.FormEvent) => {
    e.preventDefault();
    void sendPrompt();
  };
  /**
   * A message that starts with "/" (the RAW text, before any trim) is a command: it is never sent to
   * the model. Unknown commands are refused here; known ones go to the command API, whose answer
   * decides; /help opens the palette. " /x" (leading space) and any other text post as before.
   */
  const sendPrompt = async () => {
    if (isSubmittingPrompt || trackingJobId || !promptInput.trim() || !activeProject) return;
    const commands = commandList.status === 'ready' ? commandList.list.commands : null;
    commandRunner.setMessage(null);
    if (planInput(promptInput, commands).kind !== 'text') {
      if (commandRunner.busy) return;
      const clear = await submitInput(promptInput, commands, {
        run: (name, prompt) => commandRunner.run(name, prompt, commandContext ?? { kind: 'global', id: null }),
        refuse: (text) => commandRunner.setMessage({ kind: 'error', text }),
        help: (query) => openCommandPalette({ query, help: true }),
      });
      if (clear) setPromptInput('');
      return;
    }
    const operationScope = viewScope.current;
    // The sender expects to see their instruction and the reply.
    chatFollow.follow();

    const userText = promptInput.trim();
    const msgNonce = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setPromptInput('');
    setIsSubmittingPrompt(true);
    setErrorMessage(null);
    setErrorRetryHint(null);

    const userMsg: ChatMessage = {
      id: `usr-${msgNonce}`,
      sender: 'user',
      content: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setChatMessages((prev) => [...prev, userMsg]);

    setLogs((prev) => [
      ...prev,
      {
        id: `log-start-${msgNonce}`,
        timestamp: new Date().toLocaleTimeString(),
        level: 'info',
        source: 'agent',
        message: `Dispatching prompt to AI backend for project: ${activeProject.name}...`,
      },
    ]);

    try {
      const outcome = await executePromptSubmission({
        projectId: activeProject.id,
        promptText: userText,
        aiProviderLabel: health?.ai_provider || 'none',
        submitPrompt: promptsApi.submit,
        fetchGenerationJob: jobsApi.getGenerationJob,
      });
      if (viewScope.current !== operationScope) return;
      if (outcome.job?.status === 'running') setTrackingJobId(outcome.job.id);
      if (outcome.job?.proposal_sha256) setReviewJob(outcome.job);

      if (outcome.pendingProposal) {
        setPendingJob(outcome.pendingProposal.job);
        setProposedChanges(outcome.pendingProposal.changes);
        setSelectedProposedFile(outcome.pendingProposal.changes[0] || null);
      } else if (outcome.job && pendingJob?.id === outcome.job.id) {
        setPendingJob(null);
        setProposedChanges([]);
        setSelectedProposedFile(null);
      }

      if (outcome.preservePromptInput) {
        setPromptInput((prev) => prev || userText);
      }

      if (outcome.failureStatus === 'failed' && outcome.failureNotice) {
        setErrorMessage(outcome.failureNotice.message);
        setErrorRetryHint(outcome.failureNotice.retryHint);
      }

      const agentResponseMsg: ChatMessage = {
        id: `ai-${outcome.promptRes.id}`,
        sender: 'agent',
        content: outcome.agentMessageContent,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        status: outcome.agentMessageStatus,
        metadata: outcome.failureNotice
          ? {
              failureStatus: outcome.failureStatus,
              ...(outcome.failureStatus === 'blocked_no_provider'
                ? { failureHint: outcome.failureNotice.retryHint }
                : {}),
            }
          : undefined,
      };
      setChatMessages((prev) =>
        prev.some((m) => m.id === agentResponseMsg.id) ? prev : [...prev, agentResponseMsg],
      );

      setLogs((prev) => [
        ...prev,
        {
          id: `log-res-${msgNonce}`,
          timestamp: new Date().toLocaleTimeString(),
          level: outcome.logLevel,
          source: 'agent',
          message: outcome.logMessage,
        },
      ]);

      // Refresh audit history
      historyApi
        .list(activeProject.id)
        .then((data) => {
          if (viewScope.current === operationScope) setAuditHistory(data);
        })
        .catch(() => {});
    } catch (err: any) {
      if (viewScope.current !== operationScope) return;
      const failure = formatGenerationFailureNotice(err?.message || 'Prompt submission failed', {
        httpStatus: err?.status,
      });
      setErrorMessage(failure.message);
      setErrorRetryHint(failure.retryHint);
      setPromptInput((prev) => prev || userText);

      setLogs((prev) => [
        ...prev,
        {
          id: `log-err-${msgNonce}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'error',
          source: 'system',
          message: `Prompt submission failed: ${failure.message}`,
        },
      ]);
    } finally {
      if (viewScope.current === operationScope) setIsSubmittingPrompt(false);
    }
  };

  // Handle Human Approval of AI Changes
  const handleApproveChanges = async () => {
    if (!pendingJob || !activeProject || isApproving || isRejecting) return;

    const jobToApprove = pendingJob;
    const operationScope = viewScope.current;
    const changesToApprove = [...proposedChanges];

    setIsApproving(true);
    setErrorMessage(null);
    setErrorRetryHint(null);
    try {
      const outcome = await executeApprovalAction({
        job: jobToApprove,
        proposedChanges: changesToApprove,
        projectId: activeProject.id,
        previousSelectedFile: selectedFile,
        approveJob: jobsApi.approveGenerationJob,
        fetchFiles: fetchProjectFiles,
      });
      if (viewScope.current !== operationScope) return;
      setReviewJob(outcome.updatedJob);
      if (outcome.refreshWarning) setErrorMessage(outcome.refreshWarning);

      setPendingJob(null);
      setProposedChanges([]);
      setSelectedProposedFile(null);
      setSelectedFile(outcome.nextSelectedFile);

      setChatMessages((prev) => [
        ...prev,
        {
          id: `approved-${outcome.updatedJob.id}`,
          sender: 'system',
          content: outcome.confirmationText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'delivered',
          metadata: { filesModified: outcome.approvedPaths },
        },
      ]);

      setLogs((prev) => [
        ...prev,
        {
          id: `log-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'success',
          source: 'agent',
          message: `Human approval confirmed. AI changes from job #${outcome.updatedJob.id.slice(0, 8)} applied to project files.`,
        },
      ]);

      // Refresh audit history
      historyApi
        .list(activeProject.id)
        .then((data) => {
          if (viewScope.current === operationScope) setAuditHistory(data);
        })
        .catch(() => {});
    } catch (err: any) {
      if (viewScope.current !== operationScope) return;
      const msg = err.message || 'Failed to approve changes';
      setErrorMessage(msg);
      if (err?.status === 409)
        setErrorRetryHint(
          'Reload the workspace. If source changed, reject this proposal and generate a new one.',
        );
      if (err?.status === 400 && /already been (approved|rejected)/i.test(msg)) {
        setPendingJob(null);
        setProposedChanges([]);
        setSelectedProposedFile(null);
      }
      setLogs((prev) => [
        ...prev,
        {
          id: `log-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'error',
          source: 'system',
          message: msg,
        },
      ]);
    } finally {
      if (viewScope.current === operationScope) setIsApproving(false);
    }
  };

  // Handle Human Rejection of AI Changes
  const handleRejectChanges = async () => {
    if (!pendingJob || !activeProject || isApproving || isRejecting) return;

    const jobToReject = pendingJob;
    const operationScope = viewScope.current;
    setIsRejecting(true);
    setErrorMessage(null);
    setErrorRetryHint(null);
    try {
      const { updatedJob, confirmationText } = await executeRejectionAction({
        job: jobToReject,
        rejectJob: jobsApi.rejectGenerationJob,
      });
      if (viewScope.current !== operationScope) return;
      setReviewJob(updatedJob);
      setPendingJob(null);
      setProposedChanges([]);
      setSelectedProposedFile(null);

      setChatMessages((prev) => [
        ...prev,
        {
          id: `rejected-${updatedJob.id}`,
          sender: 'system',
          content: confirmationText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'delivered',
        },
      ]);

      setLogs((prev) => [
        ...prev,
        {
          id: `log-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'warn',
          source: 'agent',
          message: `Human rejection confirmed. Proposal #${updatedJob.id.slice(0, 8)} discarded (original files preserved).`,
        },
      ]);

      // Refresh audit history
      historyApi
        .list(activeProject.id)
        .then((data) => {
          if (viewScope.current === operationScope) setAuditHistory(data);
        })
        .catch(() => {});
    } catch (err: any) {
      if (viewScope.current !== operationScope) return;
      const msg = err.message || 'Failed to reject changes';
      setErrorMessage(msg);
      if (err?.status === 400 && /already been (approved|rejected)/i.test(msg)) {
        setPendingJob(null);
        setProposedChanges([]);
        setSelectedProposedFile(null);
      }
      setLogs((prev) => [
        ...prev,
        {
          id: `log-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'error',
          source: 'system',
          message: msg,
        },
      ]);
    } finally {
      if (viewScope.current === operationScope) setIsRejecting(false);
    }
  };

  // Quick file creation
  const handleCreateFile = async () => {
    if (!activeProject) return;
    const operationScope = viewScope.current;
    const fileName = window.prompt('Enter file name (e.g., main.py, app.ts):');
    if (!fileName || !fileName.trim()) return;

    const trimmed = fileName.trim().replace(/\\/g, '/');
    const filePath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    const fileNameOnly = filePath.split('/').pop() || trimmed;
    const ext = fileNameOnly.split('.').pop() || '';
    const langMap: Record<string, string> = {
      py: 'python',
      ts: 'typescript',
      js: 'javascript',
      json: 'json',
      md: 'markdown',
      html: 'html',
      css: 'css',
    };

    try {
      const created = await addFile(activeProject.id, {
        name: fileNameOnly,
        path: filePath,
        content: '',
        language: langMap[ext] || 'plaintext',
        is_folder: false,
      });
      if (viewScope.current !== operationScope) return;
      setSelectedProposedFile(null);
      setSelectedFile(created);
      setErrorMessage(null);
      setLogs((prev) => [
        ...prev,
        {
          id: `log-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'info',
          source: 'agent',
          message: `Created file '${created.path}' in project.`,
        },
      ]);
    } catch (err: any) {
      if (viewScope.current !== operationScope) return;
      setErrorMessage(err.message || 'Failed to create file');
    }
  };

  const handleDeleteFile = async (fileId: string, filePath: string) => {
    if (!activeProject) return;
    const operationScope = viewScope.current;
    if (!window.confirm(`Delete file '${filePath}'?`)) return;

    try {
      await deleteFile(activeProject.id, fileId);
      if (viewScope.current !== operationScope) return;
      if (selectedFile?.id === fileId) {
        setSelectedFile(null);
      }
      setErrorMessage(null);
      setLogs((prev) => [
        ...prev,
        {
          id: `log-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'info',
          source: 'agent',
          message: `Deleted file '${filePath}'.`,
        },
      ]);
    } catch (err: any) {
      if (viewScope.current !== operationScope) return;
      setErrorMessage(err.message || 'Failed to delete file');
    }
  };

  const pendingCard =
    pendingJob && proposedChanges.length > 0 ? (
      <PendingProposalCard
        job={pendingJob}
        changes={proposedChanges}
        selectedPath={selectedProposedFile?.path ?? null}
        approving={isApproving}
        rejecting={isRejecting}
        onSelect={setSelectedProposedFile}
        onApprove={handleApproveChanges}
        onReject={handleRejectChanges}
        placement={wide ? 'review' : 'chat'}
      />
    ) : null;

  // Why Submit waits (said to screen readers next to the button).
  const submitWait = !activeProject
    ? 'Select or create a project first.'
    : isSubmittingPrompt || trackingJobId
      ? 'Wait for the current proposal to finish.'
      : !promptInput.trim()
        ? 'Write an instruction to submit.'
        : null;

  // lg: exactly the viewport below the 3.5rem top bar and the 1.5rem main padding (top and
  // bottom). The minimum (32rem) is below the 616px a 1280x720 screen leaves, so the page
  // itself only scrolls on screens shorter than about 616px.
  return (
    <div className="min-h-[calc(100vh-5.5rem)] lg:h-[calc(100vh-6.5rem)] lg:min-h-[32rem] flex flex-col gap-3">
      {/* Workspace Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-surface-900 border border-surface-800 rounded-lg text-sm shrink-0">
        <div className="flex flex-wrap items-center gap-3 min-w-0 max-w-full">
          <span className="text-surface-300">Project</span>
          {projects.length > 0 ? (
            <select
              aria-label="Active project"
              value={activeProject?.id || ''}
              onChange={(e) => setActiveProjectId(e.target.value)}
              className="min-w-0 max-w-full rounded-md border border-surface-600 bg-surface-950 px-2.5 py-1 text-sm text-white"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.language})
                </option>
              ))}
            </select>
          ) : (
            <span className="text-amber-300">No active project. Create one in Projects.</span>
          )}
          {activeProject && <Badge>{activeProject.framework}</Badge>}
          {inRouter && (
            <ProjectFromQuery
              projectIds={projects.map((p) => p.id)}
              ready={!projectsLoading}
              onSelect={setActiveProjectId}
            />
          )}
          {inRouter && <NavigateBridge target={navigateRef} />}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Modes (WS5) from the command registry: disabled with their reason until packs ship. */}
          <PlacementButtons placement="workspace.toolbar" context={commandContext} label="Agent modes" />
          {/* Settings as the API reports them, in the top bar's tones: a configured setting is
              not a verified outcome, so it is never green; amber when it is off, rose when the
              request failed. */}
          <span
            className={`hidden sm:inline-flex items-center gap-1.5 rounded-md border border-surface-800 bg-surface-950 px-2 py-0.5 text-sm ${AI_TONE[aiStatus.state]}`}
          >
            {aiStatus.state === 'none' || aiStatus.state === 'unavailable' ? (
              <AlertTriangle aria-hidden="true" className="w-3.5 h-3.5" />
            ) : (
              <Cpu aria-hidden="true" className="w-3.5 h-3.5" />
            )}
            AI Provider: {aiStatus.badgeLabel}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border border-surface-800 bg-surface-950 px-2 py-0.5 text-sm ${APPROVAL_TONE[approvalStatus.state]}`}
          >
            <ShieldCheck aria-hidden="true" className="w-3.5 h-3.5" /> Human Gate: {approvalStatus.badgeLabel}
          </span>
        </div>
      </div>

      {reviewJob && <ReviewEvidence key={reviewJob.id} job={reviewJob} />}
      {trackingJobId && (
        <p role="status" className="flex items-center gap-2 text-sm text-surface-200 shrink-0">
          <Loader2 aria-hidden="true" className="w-4 h-4 shrink-0 motion-safe:animate-spin" />
          Generation is still running. Its recorded status is being checked; source has not been
          changed.
        </p>
      )}
      {/* Main 3-Column Work Area: one row that fills the remaining height on large screens */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 lg:grid-rows-1 gap-3 min-h-0">
        {/* Left Column: File Explorer (3 cols) */}
        <div className="lg:col-span-3 max-h-72 lg:max-h-none min-h-0 rounded-lg border border-surface-800 bg-surface-900 flex flex-col overflow-hidden">
          <div className="shrink-0 px-3 py-2 border-b border-surface-800 flex items-center justify-between text-sm">
            <span className="font-semibold text-surface-100 flex items-center gap-1.5">
              <FolderTree aria-hidden="true" className="w-4 h-4 text-surface-400" /> Files
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCreateFile}
                disabled={!activeProject}
                className="p-1 rounded text-surface-300 hover:text-white hover:bg-surface-800 transition-colors disabled:text-surface-500 disabled:hover:bg-transparent"
                title={activeProject ? 'Create file' : 'Create file (select a project first)'}
                aria-label="Create file"
              >
                <Plus aria-hidden="true" className="w-4 h-4" />
              </button>
              <span className="text-sm tabular-nums text-surface-300">
                {currentFiles.length} {currentFiles.length === 1 ? 'file' : 'files'}
              </span>
            </div>
          </div>
          <div className="flex-1 min-h-0 p-2 overflow-y-auto space-y-0.5">
            {filesLoading ? (
              <div className="p-4 flex items-center justify-center gap-2 text-sm text-surface-300">
                <Loader2 aria-hidden="true" className="w-4 h-4 motion-safe:animate-spin" />
                <span>Loading files…</span>
              </div>
            ) : filesError ? (
              <p className="text-sm text-rose-300 p-2 break-words">{filesError}</p>
            ) : currentFiles.length > 0 ? (
              currentFiles.map((f) => {
                const isSelected = selectedFile?.id === f.id && !selectedProposedFile;
                // The file name is a real button (keyboard and screen readers reach it); the
                // delete button sits beside it, never inside it.
                return (
                  <div
                    key={f.id}
                    className={`group flex items-center justify-between px-2 py-1 text-sm font-mono rounded transition-colors ${
                      isSelected
                        ? 'bg-surface-800 font-semibold text-white border border-surface-600'
                        : 'text-surface-300 hover:text-white hover:bg-surface-800/40 border border-transparent'
                    }`}
                  >
                    <button
                      type="button"
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => {
                        setSelectedFile(f);
                        setSelectedProposedFile(null);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm text-left"
                    >
                      <FileCode
                        aria-hidden="true"
                        className={`w-4 h-4 shrink-0 ${isSelected ? 'text-surface-200' : 'text-surface-400'}`}
                      />
                      <span className="truncate">{f.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteFile(f.id, f.path);
                      }}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-surface-300 hover:text-rose-300 transition-opacity"
                      title="Delete file"
                      aria-label={`Delete ${f.path}`}
                    >
                      <Trash2 aria-hidden="true" className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            ) : (
              <p className="text-sm text-surface-300 p-2">
                No files yet. Use Create file above, or ask the agent to propose some.
              </p>
            )}
          </div>
        </div>

        {/* Center Column: AI Prompt & Chat Area (5 cols). Only the message list scrolls;
            the column itself scrolls only as a fallback on very short screens. */}
        <div
          data-testid="workspace-chat-column"
          className="lg:col-span-5 h-[70vh] min-h-[26rem] lg:h-auto lg:min-h-0 rounded-lg border border-surface-800 bg-surface-900 flex flex-col overflow-y-auto"
        >
          <div className="shrink-0 px-3 py-2 border-b border-surface-800 flex items-center justify-between gap-2 text-sm">
            <span className="font-semibold text-surface-100 flex items-center gap-1.5">
              <Terminal aria-hidden="true" className="w-4 h-4 text-surface-400" /> Agent Conversation
            </span>
            {(isSubmittingPrompt || isLoadingPrompts) && (
              <span className="flex items-center gap-1.5 text-sm text-surface-300">
                <Loader2 aria-hidden="true" className="w-3.5 h-3.5 motion-safe:animate-spin" />
                {isSubmittingPrompt ? 'Generating…' : 'Loading…'}
              </span>
            )}
          </div>

          {/* Error Banner */}
          {(errorMessage || projectsError) && (
            <div
              role="alert"
              className="shrink-0 max-h-32 overflow-y-auto p-2.5 mx-3 mt-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm flex items-start gap-2"
            >
              <AlertTriangle aria-hidden="true" className="w-4 h-4 shrink-0 text-rose-300 mt-0.5" />
              <div className="flex-1 min-w-0 space-y-1 break-words">
                <p>{errorMessage || projectsError}</p>
                {errorMessage && errorRetryHint && (
                  <p className="text-rose-200/80">{errorRetryHint}</p>
                )}
              </div>
              {errorMessage && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    setErrorRetryHint(null);
                  }}
                  className="text-surface-400 hover:text-white"
                  aria-label="Dismiss error"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {/* Pending Changes Review Card (Phase 6 Human Approval Gate), narrow screens */}
          {!wide && pendingCard}

          {/* Messages list: the scroll container. It follows the newest message only while
              the reader is near the end; the sentinel is always its last child. */}
          <div
            ref={chatFollow.containerRef}
            onScroll={chatFollow.onScroll}
            role="log"
            aria-label="Agent conversation messages"
            data-testid="workspace-messages"
            className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 space-y-3 text-sm"
          >
            {chatMessages.map((msg) => (
              <div
                key={msg.id}
                className={`p-3 rounded-lg border ${
                  msg.sender === 'user'
                    ? 'bg-surface-800/60 border-surface-700 text-surface-100 ml-4'
                    : msg.sender === 'system'
                      ? 'bg-surface-950/60 border-surface-800 text-surface-300'
                      : 'bg-surface-950 border-surface-800 text-surface-200 mr-4'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-sm text-surface-400 mb-1">
                  <span className="font-semibold text-surface-200">
                    {SENDER_LABEL[msg.sender] ?? sentenceCase(msg.sender)}
                  </span>
                  <span className="tabular-nums">{msg.timestamp}</span>
                </div>
                <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.content}</p>
                {msg.status === 'error' && (
                  <div className="mt-2 space-y-1">
                    <div
                      className={`flex items-center gap-1 ${
                        msg.metadata?.failureStatus === 'failed'
                          ? 'text-rose-300'
                          : 'text-amber-300'
                      }`}
                    >
                      <AlertTriangle aria-hidden="true" className="w-4 h-4 shrink-0" />
                      <span className="font-medium">
                        {msg.metadata?.failureStatus === 'failed'
                          ? 'Generation Failed'
                          : 'Blocked'}
                      </span>
                    </div>
                    {msg.metadata?.failureHint && (
                      <p className="text-surface-300 leading-relaxed">
                        {msg.metadata.failureHint}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}
            {chatFollow.unseen && (
              <button
                type="button"
                onClick={chatFollow.follow}
                className="sticky bottom-2 mx-auto flex w-fit items-center gap-1.5 rounded-full border border-brand-500/40 bg-brand-600 px-3 py-1.5 text-sm font-medium text-on-accent shadow-overlay"
              >
                <ArrowDown aria-hidden="true" className="w-4 h-4" /> Jump to latest
              </button>
            )}
            <div
              ref={chatFollow.endRef}
              data-testid="workspace-messages-end"
              aria-hidden="true"
              className="h-0"
            />
          </div>

          {/* Prompt input form */}
          <form
            onSubmit={handleSendPrompt}
            data-testid="workspace-prompt-form"
            className="shrink-0 p-2 border-t border-surface-800"
          >
            {/* A command's answer (or its refusal) stays next to the box; nothing reached the model. */}
            {commandRunner.message && (
              <div
                role={commandRunner.message.kind === 'error' ? 'alert' : 'status'}
                data-testid="workspace-command-result"
                className={`mb-2 space-y-1 rounded-md border px-3 py-2 text-sm ${
                  commandRunner.message.kind === 'error'
                    ? 'border-rose-800 bg-rose-950/30 text-rose-200'
                    : 'border-surface-700 bg-surface-950 text-surface-100'
                }`}
              >
                <p>{commandRunner.message.text}</p>
                {commandRunner.message.link && (
                  <a href={`#${commandRunner.message.link.to}`} className="font-medium text-brand-300 hover:underline">
                    {commandRunner.message.link.label}
                  </a>
                )}
              </div>
            )}
            <div className="mb-2 empty:hidden">
              <CommandHints
                commands={commandList.status === 'ready' ? commandList.list.commands : null}
                raw={promptInput}
                onComplete={setPromptInput}
              />
            </div>
            <div className="flex items-stretch gap-2">
              <textarea
                aria-label="Build instruction"
                aria-describedby="build-instruction-hint"
                rows={2}
                maxLength={4000}
                placeholder={
                  isSubmittingPrompt
                    ? 'AI generation in progress…'
                    : activeProject
                      ? 'Instruct agent: "Add an endpoint /users with Pydantic model"...'
                      : 'Select or create a project first...'
                }
                disabled={!activeProject || isSubmittingPrompt || !!trackingJobId}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (!isSubmitShortcut(e)) return;
                  e.preventDefault();
                  void sendPrompt();
                }}
                className="flex-1 min-w-0 min-h-[3.75rem] max-h-40 resize-y rounded-md border border-surface-600 bg-surface-950 px-3 py-2 text-sm leading-relaxed text-white placeholder:text-surface-400 disabled:cursor-not-allowed disabled:border-surface-700 disabled:bg-surface-900 disabled:text-surface-300"
              />
              <div className="flex shrink-0 flex-col items-end justify-between gap-1">
                <Button
                  type="submit"
                  variant="primary"
                  loading={isSubmittingPrompt}
                  disabled={
                    !activeProject || !promptInput.trim() || isSubmittingPrompt || !!trackingJobId
                  }
                  aria-describedby={submitWait ? 'build-instruction-wait' : undefined}
                  icon={<Send className="w-4 h-4" />}
                >
                  Submit
                </Button>
                {/* Why Submit waits, for screen readers; sighted users see the empty box or its placeholder. */}
                {submitWait && (
                  <span id="build-instruction-wait" className="sr-only">
                    {submitWait}
                  </span>
                )}
                <p
                  id="build-instruction-hint"
                  className="text-sm text-surface-400 whitespace-nowrap"
                  title="Ctrl+Enter (⌘+Enter on Mac) submits. Enter adds a new line."
                >
                  Ctrl+Enter
                  <span className="sr-only"> (⌘+Enter on Mac) submits. Enter adds a new line.</span>
                </p>
              </div>
            </div>
          </form>
        </div>

        {/* Right Column: Code & Diff Preview Panel (4 cols). On wide screens a pending
            proposal's approval card sits on top of it, next to the source it would change. */}
        <div
          data-testid="workspace-preview-column"
          className="lg:col-span-4 h-[60vh] min-h-[20rem] lg:h-auto lg:min-h-0 rounded-lg border border-surface-800 bg-surface-900 flex flex-col overflow-hidden"
        >
          {wide && pendingCard}
          <div className="shrink-0 px-3 py-2 border-b border-surface-800 flex items-center justify-between gap-2 text-sm">
            <span className="min-w-0 font-semibold text-surface-100 flex items-center gap-1.5">
              {selectedProposedFile ? (
                <>
                  <FileDiff aria-hidden="true" className="w-4 h-4 text-amber-300 shrink-0" />
                  <span className="truncate text-amber-300">
                    Proposed: <span className="font-mono text-[13px]">{selectedProposedFile.path}</span>
                  </span>
                </>
              ) : selectedFile ? (
                <>
                  <Eye aria-hidden="true" className="w-4 h-4 text-surface-400 shrink-0" />
                  <span className="truncate font-mono text-[13px]">{selectedFile.name}</span>
                </>
              ) : (
                'Code preview'
              )}
            </span>
            <span className="shrink-0 text-sm text-surface-300">
              {selectedProposedFile
                ? `${sentenceCase(selectedProposedFile.action)} (${selectedProposedFile.language})`
                : selectedFile?.language || 'raw'}
            </span>
          </div>
          <div className="flex-1 min-h-0 p-2 overflow-hidden bg-surface-950">
            {selectedProposedFile ? (
              <div className="h-full overflow-y-auto space-y-3 text-sm">
                <section aria-label="Current source">
                  <h3 className="text-surface-300 mb-1">Current source</h3>
                  <pre className="whitespace-pre-wrap break-words rounded border border-surface-800 p-2 text-surface-300">
                    {currentFiles.find((f) => f.path === selectedProposedFile.path)?.content ??
                      '(File does not exist)'}
                  </pre>
                </section>
                <section aria-label="Proposed source">
                  <h3 className="text-amber-300 mb-1">
                    {selectedProposedFile.action === 'delete'
                      ? 'Proposed deletion'
                      : 'Proposed source'}
                  </h3>
                  <pre className="whitespace-pre-wrap break-words rounded border border-amber-500/30 p-2 text-surface-200">
                    {selectedProposedFile.action === 'delete'
                      ? 'This file will be deleted only after approval.'
                      : selectedProposedFile.content}
                  </pre>
                </section>
              </div>
            ) : selectedFile ? (
              <CodeMirrorEditor
                value={selectedFile.content}
                language={selectedFile.language}
                readOnly={true}
              />
            ) : (
              <div className="h-full flex items-center justify-center p-4 text-center text-sm text-surface-300">
                Choose a file to read it here, or ask the agent for a change to review.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Logs & Output Panel (collapsible) */}
      <section
        aria-label="Workspace output"
        data-testid="workspace-output"
        className={`shrink-0 rounded-lg border border-surface-800 bg-surface-900 flex flex-col overflow-hidden ${
          outputOpen ? 'h-48' : ''
        }`}
      >
        {/* Tab Header */}
        <div className="shrink-0 px-3 py-1.5 border-b border-surface-800 flex flex-wrap items-center justify-between gap-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={bottomTab === 'logs'}
              onClick={() => {
                setBottomTab('logs');
                setOutputOpen(true);
              }}
              className={`px-2.5 py-1 rounded text-sm transition-colors ${
                bottomTab === 'logs'
                  ? 'bg-surface-800 text-white font-semibold'
                  : 'text-surface-300 hover:text-white'
              }`}
            >
              Workspace Logs ({logs.length})
            </button>
            <button
              type="button"
              aria-pressed={bottomTab === 'tests'}
              onClick={() => {
                setBottomTab('tests');
                setOutputOpen(true);
              }}
              className={`px-2.5 py-1 rounded text-sm transition-colors ${
                bottomTab === 'tests'
                  ? 'bg-surface-800 text-white font-semibold'
                  : 'text-surface-300 hover:text-white'
              }`}
            >
              Test Results ({testResults.length})
            </button>
            <button
              type="button"
              aria-pressed={bottomTab === 'audit'}
              onClick={() => {
                setBottomTab('audit');
                setOutputOpen(true);
              }}
              className={`px-2.5 py-1 rounded text-sm transition-colors ${
                bottomTab === 'audit'
                  ? 'bg-surface-800 text-white font-semibold'
                  : 'text-surface-300 hover:text-white'
              }`}
            >
              Audit History ({auditHistory.length})
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setLogs([])}
              className="p-1 rounded text-surface-300 hover:text-rose-300 transition-colors"
              title="Clear logs"
              aria-label="Clear logs"
            >
              <Trash2 aria-hidden="true" className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-expanded={outputOpen}
              aria-controls="workspace-output-body"
              onClick={() => setOutputOpen((open) => !open)}
              className="flex items-center gap-1 px-2 py-1 rounded text-surface-300 hover:text-white hover:bg-surface-800 transition-colors"
            >
              {outputOpen ? (
                <ChevronDown aria-hidden="true" className="w-4 h-4" />
              ) : (
                <ChevronUp aria-hidden="true" className="w-4 h-4" />
              )}
              {outputOpen ? 'Hide output' : 'Show output'}
            </button>
          </div>
        </div>

        {/* Tab Body */}
        <div
          id="workspace-output-body"
          hidden={!outputOpen}
          ref={logFollow.containerRef}
          onScroll={logFollow.onScroll}
          className={`flex-1 min-h-0 px-2.5 pt-2.5 font-mono text-sm overflow-y-auto space-y-1 bg-surface-950 ${
            bottomTab === 'logs' ? '' : 'pb-2.5'
          }`}
        >
          {bottomTab === 'logs' &&
            (logs.length === 0 ? (
              <p className="text-surface-300">No logs yet. Submitting an instruction records its steps here.</p>
            ) : (
              logs.map((log) => (
                <div key={log.id} className="flex items-start gap-2 leading-relaxed">
                  <span className="text-surface-400 shrink-0 tabular-nums">[{log.timestamp}]</span>
                  {/* Levels in words, not caps; your own saved change is a record, not a green verdict. */}
                  <span
                    className={`font-semibold shrink-0 px-1 rounded ${
                      log.level === 'warn'
                        ? 'bg-amber-500/15 text-amber-300'
                        : log.level === 'error'
                          ? 'bg-rose-500/15 text-rose-300'
                          : 'bg-surface-800 text-surface-200'
                    }`}
                  >
                    {log.level}
                  </span>
                  <span className="min-w-0 break-words text-surface-300">{log.message}</span>
                </div>
              ))
            ))}
          {/* End sentinel and bottom spacing of the log list (followed like the chat). */}
          {bottomTab === 'logs' && (
            <div ref={logFollow.endRef} aria-hidden="true" className="h-1.5" />
          )}

          {bottomTab === 'tests' && (
            <div className="space-y-1">
              {isLoadingMetadata ? (
                <p className="text-surface-300 flex items-center gap-1.5">
                  <Loader2 aria-hidden="true" className="w-4 h-4 motion-safe:animate-spin" /> Loading test results…
                </p>
              ) : testResults.length === 0 ? (
                <p className="text-surface-300">
                  No test runs recorded for this project. Builder Workspace never runs code; fixed
                  tests run in Coding Runtime.
                </p>
              ) : (
                testResults.map((r) => (
                  // Recorded counts in words: a failure is marked, a pass is not shown as verified.
                  <div
                    key={r.id}
                    className={`flex items-center gap-2 ${r.failed_count > 0 ? 'text-rose-300' : 'text-surface-200'}`}
                  >
                    <CheckCircle2 aria-hidden="true" className="w-4 h-4 shrink-0" />
                    <span>
                      {r.test_suite} [Passed: {r.passed_count}, Failed: {r.failed_count}] (
                      {r.duration_seconds.toFixed(2)}s)
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {bottomTab === 'audit' && (
            <div className="text-surface-400 space-y-1">
              {isLoadingMetadata ? (
                <p className="text-surface-300 flex items-center gap-1.5">
                  <Loader2 aria-hidden="true" className="w-4 h-4 motion-safe:animate-spin" /> Loading audit history…
                </p>
              ) : auditHistory.length === 0 ? (
                <p className="text-surface-300">No activity recorded for this project yet.</p>
              ) : (
                auditHistory.map((h) => (
                  <div key={h.id} className="flex items-start gap-2 leading-relaxed">
                    <span className="text-surface-400 shrink-0 tabular-nums">
                      [{new Date(h.created_at).toLocaleTimeString()}]
                    </span>
                    <span className="text-surface-100 font-semibold shrink-0">
                      {sentenceCase(h.action_type.replace(/_/g, ' '))}:
                    </span>
                    <span className="min-w-0 break-words text-surface-300">{h.description}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
