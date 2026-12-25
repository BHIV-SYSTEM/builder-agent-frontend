import React from 'react';
import { Command, Menu, Cpu, LogOut, ShieldAlert, ShieldCheck, ShieldQuestion, User as UserIcon } from 'lucide-react';
import { HealthData } from '../../types';
import { StatusIndicator } from '../common/StatusIndicator';
import { ThemeToggle } from '../common/ThemeToggle';
import { useAuth } from '../../context/AuthContext';
import { getAiProviderStatus, getApprovalPolicyStatus } from '../../utils/aiWorkflow';
import { initialsOf } from '../route/turn';
import { NotificationsBell } from './NotificationsBell';
import { COMMANDS_BUTTON_ID, openCommandPalette } from '../commands/paletteEvents';

interface TopNavProps {
  pageTitle: string;
  health: HealthData | null;
  healthLoading: boolean;
  healthError: string | null;
  onOpenMobileSidebar: () => void;
  /** The "Open menu" button, so the shell can return focus to it when the drawer closes. */
  menuButtonRef?: React.Ref<HTMLButtonElement>;
}

type AiState = ReturnType<typeof getAiProviderStatus>['state'];
type ApprovalState = ReturnType<typeof getApprovalPolicyStatus>['state'];

/**
 * Top-bar text colours. A configured provider or approval policy is a setting, not a verified
 * outcome, so it stays in ink, never success green; amber when someone must change a setting;
 * red only when the request to the API failed.
 */
export const AI_TONE: Record<AiState, string> = {
  loading: 'text-surface-400',
  unavailable: 'text-rose-300',
  none: 'text-amber-300',
  gemini: 'text-surface-100',
  configured: 'text-surface-100',
  anthropic: 'text-surface-100',
  openai: 'text-surface-100',
};
export const APPROVAL_TONE: Record<ApprovalState, string> = {
  loading: 'text-surface-400',
  unavailable: 'text-rose-300',
  required: 'text-surface-100',
  optional: 'text-amber-300',
};

const PILL = 'items-center gap-1.5 rounded-md border border-surface-800 bg-surface-900 px-2.5 py-1 text-sm';

export const TopNav: React.FC<TopNavProps> = ({
  pageTitle,
  health,
  healthLoading,
  healthError,
  onOpenMobileSidebar,
  menuButtonRef,
}) => {
  const { user, logout } = useAuth();
  const isConnected = !healthLoading && !healthError && health !== null;
  const aiStatus = getAiProviderStatus(health, healthLoading, healthError);
  const approvalStatus = getApprovalPolicyStatus(health, healthLoading, healthError);
  const ApprovalIcon =
    approvalStatus.state === 'required' ? ShieldCheck : approvalStatus.state === 'optional' ? ShieldAlert : ShieldQuestion;
  const apiTitle = isConnected
    ? `API v${health?.version}${health?.environment ? `, ${health.environment} environment` : ''}`
    : healthLoading
      ? 'Checking the API health endpoint'
      : healthError
        ? `The API did not answer: ${healthError}`
        : 'The API did not answer';

  return (
    // Opaque so scrolled content never shows through the sticky bar (most visible in light mode).
    <header className="h-14 border-b border-surface-800 bg-surface-950 px-4 lg:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
      {/* Menu (phones and tablets) and the page title: the page's only h1. */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          ref={menuButtonRef}
          type="button"
          onClick={onOpenMobileSidebar}
          className="lg:hidden p-1.5 rounded-md text-surface-300 hover:text-white hover:bg-surface-800"
          title="Open menu"
          aria-label="Open menu"
        >
          <Menu aria-hidden="true" className="w-5 h-5" />
        </button>
        <h1 className="text-base font-semibold text-white truncate">{pageTitle}</h1>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        {/* The API answered its health check (a fact, so ink, not green). */}
        <div className={`hidden sm:flex ${PILL}`} title={apiTitle}>
          <StatusIndicator
            status={isConnected ? 'online' : healthLoading ? 'idle' : 'offline'}
            label={isConnected ? 'API connected' : healthLoading ? 'Connecting…' : 'API Disconnected'}
            size="sm"
          />
        </div>

        {/* The configured AI provider: a setting, confirmed only by a successful request. */}
        <div className={`hidden sm:flex ${PILL}`} title={aiStatus.description}>
          <Cpu aria-hidden="true" className="w-3.5 h-3.5 text-surface-400" />
          <span className="text-surface-400">AI:</span>
          <span className={`font-medium ${AI_TONE[aiStatus.state]}`}>{aiStatus.badgeLabel}</span>
        </div>

        {/* The approval policy the server reports. */}
        <div className={`hidden md:flex ${PILL} ${APPROVAL_TONE[approvalStatus.state]}`} title="Human approval policy, as the API reports it">
          <ApprovalIcon aria-hidden="true" className="w-3.5 h-3.5" />
          <span>{approvalStatus.navLabel}</span>
        </div>

        {/* The command palette. Ctrl+K / Cmd+K also opens it, but the browser may keep that chord for
            its own address bar, so this button is the path that always works. Not inside a link. */}
        {user && (
          <button
            id={COMMANDS_BUTTON_ID}
            type="button"
            onClick={() => openCommandPalette()}
            aria-haspopup="dialog"
            aria-keyshortcuts="Control+K Meta+K"
            title="Commands (Ctrl+K or Cmd+K)"
            className="inline-flex items-center gap-1.5 rounded-md border border-surface-800 bg-surface-900 px-2.5 py-1 text-sm text-surface-200 transition-colors hover:bg-surface-800 hover:text-white"
          >
            <Command aria-hidden="true" className="h-4 w-4" />
            <span className="sr-only md:not-sr-only">Commands</span>
          </button>
        )}

        {/* Light / dark theme toggle (same setting as Settings -> Appearance) */}
        <ThemeToggle />

        {/* Notifications for the signed-in account (remounted per account) */}
        {user && <NotificationsBell key={user.id} />}

        {user ? (
          <div className="flex items-center gap-2.5 pl-2 border-l border-surface-800">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                title={user.email}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-surface-700 bg-surface-800 text-xs font-semibold text-white"
              >
                {initialsOf(user.full_name || user.email) ?? <UserIcon className="w-3.5 h-3.5" />}
              </span>
              <span className="sr-only xl:hidden">Signed in as {user.email}</span>
              <span className="hidden xl:inline truncate max-w-[180px] text-sm text-surface-300" title={user.email}>
                {user.email}
              </span>
            </div>
            <button
              type="button"
              onClick={logout}
              className="p-1.5 rounded-md text-surface-300 hover:text-white hover:bg-surface-800 transition-colors"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut aria-hidden="true" className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 pl-2 border-l border-surface-800">
            <span aria-hidden="true" className="w-7 h-7 rounded-full bg-surface-800 flex items-center justify-center text-surface-400">
              <UserIcon className="w-3.5 h-3.5" />
            </span>
          </div>
        )}
      </div>
    </header>
  );
};
