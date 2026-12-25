import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import {
  executeApprovalAction,
  executePromptSubmission,
  executeRejectionAction,
  filterActivityHistory,
  findActivePendingJob,
  formatGenerationFailureNotice,
  getAiProviderStatus,
  getApprovalPolicyStatus,
  reconcileSelectedFile,
} from './utils/aiWorkflow';
import { ApiError, formatHttpErrorMessage } from './services/api';
import {
  ActivityHistoryRecord,
  GenerationJobItem,
  HealthData,
  Project,
  ProjectFile,
  PromptItem,
} from './types';
import { DashboardPage } from './pages/DashboardPage';
import { SettingsPage } from './pages/SettingsPage';
import { HistoryPage } from './pages/HistoryPage';
import { WorkspacePage } from './pages/WorkspacePage';
import { TopNav } from './components/layout/TopNav';
import { CREDITS_TEXT } from './components/models/modelText';

const mockUseHealth = vi.fn();
const mockUseProjects = vi.fn();
const mockUseAuth = vi.fn();

vi.mock('./hooks/useHealth', () => ({
  useHealth: () => mockUseHealth(),
}));

vi.mock('./hooks/useProjects', () => ({
  useProjects: () => mockUseProjects(),
}));

vi.mock('./context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

const baseHealth: HealthData = {
  status: 'healthy',
  version: '0.1.0',
  environment: 'development',
  python_version: '3.12.10',
  database_url_configured: true,
  ai_provider: 'none',
  require_human_approval: true,
};

describe('Phase 2 Step 2.3 — AI Workflow, Telemetry & Error Handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue({
      user: {
        id: 'u1',
        email: 'dev@bhiv.io',
        full_name: 'Dev User',
        is_active: true,
        created_at: '2026-11-27T00:00:00Z',
      },
      logout: vi.fn(),
    });
    mockUseProjects.mockReturnValue({
      projects: [],
      activeProject: null,
      activeProjectId: null,
      currentFiles: [],
      loading: false,
      error: null,
      filesLoading: false,
      filesError: null,
      setActiveProjectId: vi.fn(),
    });
  });

  describe('Workspace File Synchronization', () => {
    it('updates selectedFile content when approved changes modify the open file', () => {
      const oldFile: ProjectFile = {
        id: 'f1',
        project_id: 'p1',
        name: 'app.py',
        path: '/app.py',
        content: 'print("old")\n',
        language: 'python',
        is_folder: false,
        size_bytes: 13,
        created_at: '2026-11-27T00:00:00Z',
        updated_at: '2026-11-27T00:00:00Z',
      };
      const updatedFile: ProjectFile = {
        ...oldFile,
        content: 'print("updated by AI")\n',
        size_bytes: 23,
        updated_at: '2026-11-27T00:05:00Z',
      };

      const reconciled = reconcileSelectedFile([updatedFile], oldFile, ['/app.py']);
      expect(reconciled).not.toBeNull();
      expect(reconciled?.content).toBe('print("updated by AI")\n');
      expect(reconciled?.updated_at).toBe('2026-11-27T00:05:00Z');
    });

    it('falls back cleanly when selectedFile is deleted or new file is created', () => {
      const deletedFile: ProjectFile = {
        id: 'f-del',
        project_id: 'p1',
        name: 'old.py',
        path: '/old.py',
        content: '',
        language: 'python',
        is_folder: false,
        size_bytes: 0,
        created_at: '2026-11-27T00:00:00Z',
        updated_at: '2026-11-27T00:00:00Z',
      };
      const newFile: ProjectFile = {
        id: 'f-new',
        project_id: 'p1',
        name: 'new.py',
        path: '/new.py',
        content: 'x = 1\n',
        language: 'python',
        is_folder: false,
        size_bytes: 6,
        created_at: '2026-11-27T00:01:00Z',
        updated_at: '2026-11-27T00:01:00Z',
      };

      const afterDelete = reconcileSelectedFile([newFile], deletedFile, ['/new.py']);
      expect(afterDelete?.id).toBe('f-new');
      expect(reconcileSelectedFile([], deletedFile)).toBeNull();
    });
  });

  describe('Pending Job Discovery Across Prompts', () => {
    it('finds active pending_review job even when existingPrompts[0] failed or was blocked', async () => {
      const prompts: PromptItem[] = [
        {
          id: 'pr-latest-failed',
          project_id: 'p1',
          user_id: 'u1',
          text: 'Latest prompt that failed',
          status: 'failed',
          response: 'Rate limit exceeded',
          generation_job_id: 'job-failed',
          created_at: '2026-11-27T00:02:00Z',
        },
        {
          id: 'pr-older-pending',
          project_id: 'p1',
          user_id: 'u1',
          text: 'Earlier prompt awaiting approval',
          status: 'pending_review',
          response: 'Added /src/health.py',
          generation_job_id: 'job-pending-2',
          created_at: '2026-11-27T00:01:00Z',
        },
      ];

      const pendingJob: GenerationJobItem = {
        id: 'job-pending-2',
        project_id: 'p1',
        prompt_id: 'pr-older-pending',
        status: 'pending_review',
        ai_provider: 'gemini',
        model: 'gemini-2.5-flash',
        explanation: 'Added /src/health.py',
        proposed_changes_json: JSON.stringify([
          {
            path: '/src/health.py',
            content: 'def ok(): return True\n',
            language: 'python',
            action: 'create',
          },
        ]),
        created_at: '2026-11-27T00:01:00Z',
      };

      const fetchJob = vi.fn(async (jobId: string) => {
        if (jobId === 'job-pending-2') return pendingJob;
        throw new Error(`Unexpected fetch for ${jobId}`);
      });

      const resolved = await findActivePendingJob(prompts, fetchJob);
      expect(resolved).not.toBeNull();
      expect(resolved?.job.id).toBe('job-pending-2');
      expect(resolved?.changes).toHaveLength(1);
      expect(resolved?.changes[0].path).toBe('/src/health.py');
      expect(fetchJob).toHaveBeenCalledTimes(1);
    });

    it('skips pending_review jobs with empty proposed_changes_json', async () => {
      const prompts: PromptItem[] = [
        {
          id: 'pr-empty',
          project_id: 'p1',
          user_id: 'u1',
          text: 'Empty proposal',
          status: 'pending_review',
          generation_job_id: 'job-empty',
          created_at: '2026-11-27T00:01:00Z',
        },
      ];
      const fetchJob = vi.fn(async (): Promise<GenerationJobItem> => ({
        id: 'job-empty',
        project_id: 'p1',
        status: 'pending_review',
        ai_provider: 'gemini',
        proposed_changes_json: '[]',
        created_at: '2026-11-27T00:01:00Z',
      }));

      const resolved = await findActivePendingJob(prompts, fetchJob);
      expect(resolved).toBeNull();
    });
  });

  describe('Live AI Provider & Human Approval Telemetry Rendering', () => {
    it('distinguishes none, gemini, unavailable, and loading states cleanly', () => {
      expect(getAiProviderStatus(null, true, null).state).toBe('loading');
      expect(getAiProviderStatus(null, false, 'Network down').state).toBe('unavailable');
      expect(getAiProviderStatus({ ...baseHealth, ai_provider: 'none' }, false, null).state).toBe(
        'none',
      );

      const gemini = getAiProviderStatus({ ...baseHealth, ai_provider: 'gemini' }, false, null);
      expect(gemini.state).toBe('gemini');
      expect(gemini.badgeLabel).toBe('Gemini');
      expect(gemini.gateLabel).not.toContain('No Provider Configured');

      const approvalOff = getApprovalPolicyStatus(
        { ...baseHealth, require_human_approval: false },
        false,
        null,
      );
      expect(approvalOff.state).toBe('optional');
      expect(approvalOff.settingsValue).toBe('Disabled (False)');
    });

    it('renders Gemini active status on DashboardPage, SettingsPage, and TopNav without hardcoded none text', () => {
      mockUseHealth.mockReturnValue({
        health: { ...baseHealth, ai_provider: 'gemini', require_human_approval: true },
        loading: false,
        error: null,
        refetch: vi.fn(),
      });

      const dashboardHtml = renderToStaticMarkup(
        <StaticRouter location="/">
          <DashboardPage />
        </StaticRouter>,
      );
      expect(dashboardHtml).toContain('Gemini');
      expect(dashboardHtml).toContain('Gemini Configured (Approval Gated)');
      expect(dashboardHtml).not.toContain('No Provider Configured');

      const settingsHtml = renderToStaticMarkup(<SettingsPage />);
      expect(settingsHtml).toContain('Gemini');
      expect(settingsHtml).toContain('Enforced (True)');

      const topNavHtml = renderToStaticMarkup(
        <TopNav
          pageTitle="Dashboard"
          health={{ ...baseHealth, ai_provider: 'gemini', require_human_approval: false }}
          healthLoading={false}
          healthError={null}
          onOpenMobileSidebar={vi.fn()}
        />,
      );
      expect(topNavHtml).toContain('Gemini');
      expect(topNavHtml).toContain('Approval: Config Off');
    });

    it('renders Unavailable status instead of false online/none state when backend is unreachable', () => {
      mockUseHealth.mockReturnValue({
        health: null,
        loading: false,
        error: 'Network failure',
        refetch: vi.fn(),
      });

      const dashboardHtml = renderToStaticMarkup(
        <StaticRouter location="/">
          <DashboardPage />
        </StaticRouter>,
      );
      expect(dashboardHtml).toContain('Unavailable');
      expect(dashboardHtml).toContain('Backend Unavailable');
      expect(dashboardHtml).not.toContain('No Provider Configured');
    });
  });

  describe('History Filters & Error Formatting', () => {
    it('supports ai_proposal_generated, ai_proposal_approved, and ai_proposal_rejected filters', () => {
      const items: ActivityHistoryRecord[] = [
        {
          id: 'h1',
          project_id: 'p1',
          user_id: 'u1',
          action_type: 'project_created',
          description: 'Created',
          created_at: '2026-11-27T00:00:00Z',
        },
        {
          id: 'h2',
          project_id: 'p1',
          user_id: 'u1',
          action_type: 'ai_proposal_generated',
          description: 'Generated',
          created_at: '2026-11-27T00:01:00Z',
        },
        {
          id: 'h3',
          project_id: 'p1',
          user_id: 'u1',
          action_type: 'ai_proposal_approved',
          description: 'Approved',
          created_at: '2026-11-27T00:02:00Z',
        },
        {
          id: 'h4',
          project_id: 'p1',
          user_id: 'u1',
          action_type: 'ai_proposal_rejected',
          description: 'Rejected',
          created_at: '2026-11-27T00:03:00Z',
        },
      ];

      expect(filterActivityHistory(items, 'all')).toHaveLength(4);
      expect(filterActivityHistory(items, 'ai_proposal_generated').map((i) => i.id)).toEqual([
        'h2',
      ]);
      expect(filterActivityHistory(items, 'ai_proposal_approved').map((i) => i.id)).toEqual(['h3']);
      expect(filterActivityHistory(items, 'ai_proposal_rejected').map((i) => i.id)).toEqual(['h4']);

      mockUseHealth.mockReturnValue({ health: baseHealth, loading: false, error: null });
      const historyHtml = renderToStaticMarkup(<HistoryPage />);
      expect(historyHtml).toContain('value="ai_proposal_generated"');
      expect(historyHtml).toContain('value="ai_proposal_approved"');
      expect(historyHtml).toContain('value="ai_proposal_rejected"');
    });

    it('formats 400, 403, 409, 422, and 429 HTTP errors clearly without masking detail', () => {
      expect(formatHttpErrorMessage(400, 'Bad Request', { detail: 'Job already approved' })).toBe(
        'Job already approved',
      );
      expect(formatHttpErrorMessage(403, 'Forbidden', null)).toContain('Access forbidden');
      expect(formatHttpErrorMessage(409, 'Conflict', { detail: 'Job already running' })).toBe(
        'Job already running',
      );
      expect(
        formatHttpErrorMessage(422, 'Unprocessable Content', {
          detail: [{ loc: ['body', 'text'], msg: 'Prompt text cannot be empty' }],
        }),
      ).toBe('text: Prompt text cannot be empty');
      expect(formatHttpErrorMessage(429, 'Too Many Requests', null)).toContain(
        'Rate limit exceeded',
      );
    });
  });

  describe('Approval & Rejection Confirmation Flow (No False Success)', () => {
    it('returns confirmation and refreshed selectedFile only when approval succeeds', async () => {
      const job: GenerationJobItem = {
        id: 'job-approve-1234',
        project_id: 'p1',
        status: 'pending_review',
        ai_provider: 'gemini',
        created_at: '2026-11-27T00:00:00Z',
      };
      const oldFile: ProjectFile = {
        id: 'f1',
        project_id: 'p1',
        name: 'main.py',
        path: '/main.py',
        content: 'v1\n',
        language: 'python',
        is_folder: false,
        size_bytes: 3,
        created_at: '2026-11-27T00:00:00Z',
        updated_at: '2026-11-27T00:00:00Z',
      };
      const updatedFile: ProjectFile = {
        ...oldFile,
        content: 'v2\n',
        updated_at: '2026-11-27T00:05:00Z',
      };

      const outcome = await executeApprovalAction({
        job,
        proposedChanges: [
          { path: '/main.py', content: 'v2\n', language: 'python', action: 'update' },
        ],
        projectId: 'p1',
        previousSelectedFile: oldFile,
        approveJob: async () => ({
          ...job,
          status: 'approved',
          applied_at: '2026-11-27T00:05:00Z',
        }),
        fetchFiles: async () => [updatedFile],
      });

      expect(outcome.updatedJob.status).toBe('approved');
      expect(outcome.nextSelectedFile?.content).toBe('v2\n');
      expect(outcome.confirmationText).toContain('Approved and applied 1 proposed change(s)');
      expect(outcome.confirmationText).toContain('#job-appr');
    });

    it('rejects cleanly with confirmation and never emits false success when backend fails', async () => {
      const job: GenerationJobItem = {
        id: 'job-reject-9999',
        project_id: 'p1',
        status: 'pending_review',
        ai_provider: 'gemini',
        created_at: '2026-11-27T00:00:00Z',
      };

      const rejected = await executeRejectionAction({
        job,
        rejectJob: async () => ({ ...job, status: 'rejected' }),
      });
      expect(rejected.updatedJob.status).toBe('rejected');
      expect(rejected.confirmationText).toContain('Rejected AI proposal #job-reje');

      const fetchFilesSpy = vi.fn();
      await expect(
        executeApprovalAction({
          job,
          proposedChanges: [{ path: '/src', content: 'bad', language: 'python', action: 'update' }],
          projectId: 'p1',
          previousSelectedFile: null,
          approveJob: async () => {
            throw new ApiError(409, "Cannot modify or delete '/src': target path is a folder.");
          },
          fetchFiles: fetchFilesSpy,
        }),
      ).rejects.toThrow("Cannot modify or delete '/src': target path is a folder.");
      expect(fetchFilesSpy).not.toHaveBeenCalled();
    });
  });

  describe('Phase 5 Step 2 — Frontend Generation Failure UX', () => {
    it('builds actionable failure messages and retry hints only when appropriate', () => {
      const rateLimited = formatGenerationFailureNotice(
        'AI provider rate limit exceeded. Please wait before retrying.',
        { status: 'failed' },
      );
      expect(rateLimited.canRetry).toBe(true);
      expect(rateLimited.retryHint).toContain('click Submit manually to retry');

      const timedOut = formatGenerationFailureNotice('AI provider request timed out after 45s.', {
        status: 'failed',
      });
      expect(timedOut.canRetry).toBe(true);
      expect(timedOut.retryHint).toContain('smaller steps');

      const malformed = formatGenerationFailureNotice(
        'Failed to parse structured JSON from Gemini response (output appears truncated or incomplete).',
        { status: 'failed' },
      );
      expect(malformed.canRetry).toBe(true);
      expect(malformed.retryHint).toContain('Rephrase your instruction');

      const authFailed = formatGenerationFailureNotice(
        'AI provider authentication failed. Check backend API key configuration.',
        { status: 'failed' },
      );
      expect(authFailed.canRetry).toBe(false);
      expect(authFailed.retryHint).toContain('Verify backend API key credentials');

      const blocked = formatGenerationFailureNotice(
        "AI provider is 'none'. Generation blocked until a provider is configured in backend environment.",
        { status: 'blocked_no_provider' },
      );
      expect(blocked.canRetry).toBe(false);
      expect(blocked.retryHint).toContain('AI_PROVIDER=gemini');
    });

    it('gives the WS16 answers an operator hint that fits every provider (D-W75)', async () => {
      // The credits text: an operator action, never a retry (Builder does not switch keys).
      const credits = formatGenerationFailureNotice(CREDITS_TEXT, { status: 'failed' });
      expect(credits).toEqual({
        message: "This profile's credits are used up; choose another profile.",
        retryHint: 'The operator can add credits, or change AI_PROVIDER or AI_CLAUDE_KEY_LABEL in the backend .env. Builder does not switch keys.',
        canRetry: false,
      });
      // Only the exact text: another message that mentions credits keeps the default hint.
      expect(formatGenerationFailureNotice(`${CREDITS_TEXT} Extra.`, { status: 'failed' }).canRetry).toBe(true);

      // The configuration text names no provider; the hint names none either.
      const configuration = formatGenerationFailureNotice('AI provider configuration is invalid or the configured model is unavailable.', { status: 'failed' });
      expect(configuration.retryHint).toBe(
        "Check AI_PROVIDER and that provider's model and key settings in the backend .env (Settings → Model providers lists them), then restart the backend.",
      );
      expect(configuration.canRetry).toBe(false);
      expect(configuration.retryHint).not.toContain('GEMINI');
      // The same text answered as a 503 (a refused model setting) gets the same hint.
      expect(formatGenerationFailureNotice('AI provider configuration is invalid or the configured model is unavailable.', { httpStatus: 503 }).retryHint).toBe(configuration.retryHint);

      // No provider: the three providers are named.
      const blocked = formatGenerationFailureNotice("AI provider is 'none'. Generation blocked until a provider is configured in backend environment.", { status: 'blocked_no_provider' });
      expect(blocked.retryHint).toBe(
        "Set AI_PROVIDER=gemini, anthropic or openai and that provider's model and key settings in the backend .env (Settings → Model providers lists them), then restart the backend.",
      );

      // A data-use refusal (503, "Nothing was sent."): the operator confirms data use; nothing to retry.
      const HINT = 'Ask the operator to confirm data use for this provider; nothing was sent.';
      for (const text of [
        'The operator has not confirmed Claude data use (CLAUDE_DATA_USE_ATTESTED), so Builder does not send real code, task text, documents or Niyantran text to Claude. Nothing was sent.',
        'The operator has not confirmed OpenAI data use (OPENAI_DATA_USE_ATTESTED), so Builder does not send real code, task text, documents or Niyantran text to OpenAI. Nothing was sent.',
        'The operator has not confirmed a paid Gemini key, so Builder does not send real code, task text, documents or Niyantran text to Gemini. Nothing was sent.',
      ]) {
        const refused = formatGenerationFailureNotice(text, { httpStatus: 503 });
        expect(refused).toEqual({ message: text, retryHint: HINT, canRetry: false });
        expect(refused.retryHint).not.toContain('connectivity');
      }
      // A 403 data-use refusal is not a key or ownership problem either.
      expect(formatGenerationFailureNotice('The synthetic test harness is allowed only in the test environment. Nothing was sent.', { httpStatus: 403 }).retryHint).toBe(HINT);
      // A key that is not configured keeps the configuration hint, and another 503 the connectivity hint.
      expect(formatGenerationFailureNotice("This profile's key is not configured on the server (CLAUDE_PLAN_CREDITS_API_KEY). Nothing was sent.", { httpStatus: 503 }).retryHint).toBe(configuration.retryHint);
      expect(formatGenerationFailureNotice('Service unavailable', { httpStatus: 503 }).retryHint).toBe('Check backend connectivity and click Submit manually to retry.');

      // A failed job with the credits text, through the submission flow: the prompt stays, no retry hint to resubmit.
      const outcome = await executePromptSubmission({
        projectId: 'p1',
        promptText: 'Add /billing endpoint with tests',
        aiProviderLabel: 'anthropic',
        submitPrompt: async () => ({
          id: 'pr-credits-1', project_id: 'p1', user_id: 'u1', text: 'Add /billing endpoint with tests', status: 'failed',
          response: CREDITS_TEXT, generation_job_id: 'job-credits-1', created_at: '2026-12-25T00:00:00Z',
        }),
        fetchGenerationJob: async () => ({
          id: 'job-credits-1', project_id: 'p1', prompt_id: 'pr-credits-1', status: 'failed', ai_provider: 'anthropic',
          model: 'claude-opus-5-5', error_message: CREDITS_TEXT, created_at: '2026-12-25T00:00:00Z', completed_at: '2026-12-25T00:00:05Z',
        }),
      });
      expect(outcome.failureNotice).toEqual(credits);
    });

    it('preserves user prompt, shows actionable failure notice, and never auto-resubmits or emits success when job fails', async () => {
      const submitSpy = vi.fn(async (): Promise<PromptItem> => ({
        id: 'pr-fail-1',
        project_id: 'p1',
        user_id: 'u1',
        text: 'Add /billing endpoint with tests',
        status: 'failed',
        response: 'Failed to parse structured JSON from Gemini response.',
        generation_job_id: 'job-fail-1',
        created_at: '2026-11-27T00:00:00Z',
      }));
      const fetchJobSpy = vi.fn(async (): Promise<GenerationJobItem> => ({
        id: 'job-fail-1',
        project_id: 'p1',
        prompt_id: 'pr-fail-1',
        status: 'failed',
        ai_provider: 'gemini',
        model: 'gemini-2.5-flash',
        error_message: 'AI provider request timed out after 45s.',
        created_at: '2026-11-27T00:00:00Z',
        completed_at: '2026-11-27T00:00:45Z',
      }));

      const outcome = await executePromptSubmission({
        projectId: 'p1',
        promptText: 'Add /billing endpoint with tests',
        aiProviderLabel: 'gemini',
        submitPrompt: submitSpy,
        fetchGenerationJob: fetchJobSpy,
      });

      expect(submitSpy).toHaveBeenCalledTimes(1);
      expect(fetchJobSpy).toHaveBeenCalledTimes(1);
      expect(outcome.pendingProposal).toBeNull();
      expect(outcome.agentMessageStatus).toBe('error');
      expect(outcome.failureStatus).toBe('failed');
      expect(outcome.preservePromptInput).toBe(true);
      expect(outcome.logLevel).toBe('error');
      expect(outcome.failureNotice?.message).toBe('AI provider request timed out after 45s.');
      expect(outcome.failureNotice?.retryHint).toContain('click Submit manually to retry');
      expect(outcome.agentMessageContent).not.toContain('Approved');
      expect(outcome.agentMessageContent).not.toContain('completed');
    });

    it('clears prompt input and loads pending review proposal without failure notices on success', async () => {
      const submitSpy = vi.fn(async (): Promise<PromptItem> => ({
        id: 'pr-ok-1',
        project_id: 'p1',
        user_id: 'u1',
        text: 'Add /health route',
        status: 'pending_review',
        response: 'Created /health.py',
        generation_job_id: 'job-ok-1',
        created_at: '2026-11-27T00:00:00Z',
      }));
      const fetchJobSpy = vi.fn(async (): Promise<GenerationJobItem> => ({
        id: 'job-ok-1',
        project_id: 'p1',
        prompt_id: 'pr-ok-1',
        status: 'pending_review',
        ai_provider: 'gemini',
        model: 'gemini-2.5-flash',
        explanation: 'Created /health.py',
        proposed_changes_json: JSON.stringify([
          { path: '/health.py', content: 'ok = True\n', language: 'python', action: 'create' },
        ]),
        created_at: '2026-11-27T00:00:00Z',
      }));

      const outcome = await executePromptSubmission({
        projectId: 'p1',
        promptText: 'Add /health route',
        aiProviderLabel: 'gemini',
        submitPrompt: submitSpy,
        fetchGenerationJob: fetchJobSpy,
      });

      expect(submitSpy).toHaveBeenCalledTimes(1);
      expect(fetchJobSpy).toHaveBeenCalledTimes(1);
      expect(outcome.preservePromptInput).toBe(false);
      expect(outcome.failureNotice).toBeNull();
      expect(outcome.agentMessageStatus).toBe('delivered');
      expect(outcome.pendingProposal?.changes).toHaveLength(1);
      expect(outcome.logLevel).toBe('info');
    });

    it('renders WorkspacePage prompt workflow cleanly with active Gemini telemetry', () => {
      const project: Project = {
        id: 'p1',
        user_id: 'u1',
        name: 'demo-app',
        language: 'python',
        framework: 'fastapi',
        status: 'active',
        created_at: '2026-11-27T00:00:00Z',
        updated_at: '2026-11-27T00:00:00Z',
      };
      mockUseHealth.mockReturnValue({
        health: { ...baseHealth, ai_provider: 'gemini', require_human_approval: true },
        loading: false,
        error: null,
        refetch: vi.fn(),
      });
      mockUseProjects.mockReturnValue({
        projects: [project],
        activeProject: project,
        activeProjectId: project.id,
        currentFiles: [],
        loading: false,
        error: null,
        filesLoading: false,
        filesError: null,
        setActiveProjectId: vi.fn(),
        addFile: vi.fn(),
        deleteFile: vi.fn(),
        fetchProjectFiles: vi.fn(),
      });

      const html = renderToStaticMarkup(<WorkspacePage />);
      expect(html).toContain('Agent Conversation');
      expect(html).toContain('AI Provider: Gemini');
      expect(html).toContain('Human Gate: Required');
      expect(html).toContain('Submit');
    });
  });
});
