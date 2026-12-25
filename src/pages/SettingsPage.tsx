import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Sun, Moon } from 'lucide-react';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { FIELD_CLASS, FIELD_HINT_CLASS, FIELD_LABEL_CLASS } from '../components/common/fieldStyles';
import { ConnectedAccountsCard } from '../components/niyantran/ConnectedAccounts';
import { DAILY_CARD_TITLE, DailyPreferencesCard } from '../components/daily/DailyPreferencesCard';
import { ModelDataUseCard } from '../components/settings/ModelDataUseCard';
import { ModelProvidersCard } from '../components/settings/ModelProvidersCard';
import { useHealth } from '../hooks/useHealth';
import { useTheme, type Theme } from '../context/ThemeContext';
import { ApiError, fetchReadiness, getApiBaseUrl, setApiBaseUrl } from '../services/api';
import { notificationsApi } from '../services/notifications';
import type { NotificationPreferences } from '../types/notifications';
import { getAiProviderStatus, getApprovalPolicyStatus, type StatusBadgeVariant } from '../utils/aiWorkflow';

const THEME_OPTIONS: { value: Theme; label: string; Icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
];

/** Light/dark choice for Settings; the same ThemeContext drives the top-bar toggle. */
export const ThemeSelector: React.FC<{ theme: Theme; onSelect: (theme: Theme) => void }> = ({
  theme,
  onSelect,
}) => (
  <fieldset>
    <legend className="mb-2 text-sm font-medium text-surface-300">Theme</legend>
    <div className="flex flex-wrap gap-2">
      {THEME_OPTIONS.map(({ value, label, Icon }) => {
        const selected = theme === value;
        return (
          <label
            key={value}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-md border px-3.5 py-2 text-sm transition-colors ${
              selected
                ? 'border-surface-400 bg-surface-800 font-semibold text-white'
                : 'border-surface-700 font-medium text-surface-300 hover:bg-surface-800 hover:text-white'
            }`}
          >
            <input
              type="radio"
              name="color-theme"
              value={value}
              checked={selected}
              onChange={() => onSelect(value)}
              className="h-4 w-4 accent-brand-500"
            />
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </label>
        );
      })}
    </div>
  </fieldset>
);

const EMAIL_MODE_NAMES: Record<string, string> = {
  off: 'Off',
  file: 'File (local outbox)',
  smtp: 'SMTP',
};

/** What the operator's email mode means for this account. */
export function emailModeText(mode: string): string {
  switch (mode) {
    case 'off':
      return 'The server sends no email right now. Your choice is kept and applies once the operator turns email on.';
    case 'file':
      return 'Email is written as files to a local outbox folder on the server, for development. Nothing is sent over the network.';
    case 'smtp':
      return 'Email is sent through the mail server the operator configured.';
    default:
      return `The server reported the email mode “${mode}”.`;
  }
}

export type PreferencesState =
  | { status: 'loading' }
  | { status: 'ready'; prefs: NotificationPreferences }
  | { status: 'error'; message: string };
export interface PreferencesMessage {
  kind: 'notice' | 'error';
  text: string;
}

/** The saved preferences: the server's answer where it gave one, otherwise the requested value. */
export function applySavedPreferences(
  previous: NotificationPreferences,
  saved: Partial<NotificationPreferences> | null | undefined,
  requested: boolean,
): NotificationPreferences {
  return {
    email_notifications:
      typeof saved?.email_notifications === 'boolean' ? saved.email_notifications : requested,
    email_mode: typeof saved?.email_mode === 'string' && saved.email_mode ? saved.email_mode : previous.email_mode,
  };
}

/** The Notifications card's content. No hooks, so each state can be rendered in tests. */
export function NotificationPreferencesView({
  state,
  saving,
  message,
  onToggle,
  onRetry,
}: {
  state: PreferencesState;
  saving: boolean;
  message: PreferencesMessage | null;
  onToggle: (emailNotifications: boolean) => void;
  onRetry: () => void;
}) {
  return (
    <div className="space-y-4" data-testid="notification-preferences">
      {state.status === 'loading' && (
        <p className="text-sm text-surface-400">Loading your notification settings…</p>
      )}
      {state.status === 'error' && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-rose-300">
            Notification settings could not load: {state.message}
          </p>
          <Button variant="outline" onClick={onRetry}>
            Retry
          </Button>
        </div>
      )}
      {state.status === 'ready' && (
        <>
          <div className="flex items-start gap-3">
            <input
              id="email-notifications"
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 accent-brand-500"
              checked={state.prefs.email_notifications}
              disabled={saving}
              aria-describedby="email-notifications-help"
              onChange={(event) => onToggle(event.target.checked)}
            />
            <div className="min-w-0 space-y-1">
              <label htmlFor="email-notifications" className="text-sm font-medium text-white">
                Email me about assignments and reviews
              </label>
              <p id="email-notifications-help" className="text-sm text-surface-400">
                In-app notifications always appear under the bell in the top bar.
              </p>
            </div>
          </div>
          <div className="space-y-1 rounded-lg border border-surface-800 bg-surface-950/60 p-3 text-sm">
            <p className="flex flex-wrap justify-between gap-2">
              <span className="text-surface-400">Email delivery on this server:</span>
              <span data-testid="email-mode" className="font-medium text-white">
                {EMAIL_MODE_NAMES[state.prefs.email_mode] ?? state.prefs.email_mode}
              </span>
            </p>
            <p className="text-surface-400">{emailModeText(state.prefs.email_mode)}</p>
            <p className="text-surface-400">
              The operator sets the delivery mode on the server (off, file or SMTP); it cannot be
              changed here.
            </p>
          </div>
        </>
      )}
      {message && (
        <p
          role={message.kind === 'error' ? 'alert' : 'status'}
          // A saved preference is a setting, not a verified outcome: ink, never success green.
          className={`text-sm ${message.kind === 'error' ? 'text-rose-300' : 'text-surface-100'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}

/** Settings card: the account's email choice and the server's email mode. */
export function NotificationPreferencesCard() {
  const [state, setState] = useState<PreferencesState>({ status: 'loading' });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<PreferencesMessage | null>(null);
  const live = useRef(true);
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const seq = ++sequence.current;
    setState((current) => (current.status === 'ready' ? current : { status: 'loading' }));
    try {
      const prefs = await notificationsApi.preferences();
      if (live.current && seq === sequence.current) setState({ status: 'ready', prefs });
    } catch (error) {
      if (live.current && seq === sequence.current)
        setState({ status: 'error', message: (error as Error).message });
    }
  }, []);
  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
      sequence.current += 1;
    };
  }, [load]);

  const toggle = async (next: boolean) => {
    if (state.status !== 'ready' || saving) return;
    const previous = state.prefs;
    sequence.current += 1; // A load still in flight must not overwrite this change.
    setSaving(true);
    setMessage(null);
    setState({ status: 'ready', prefs: { ...previous, email_notifications: next } });
    try {
      const saved = applySavedPreferences(previous, await notificationsApi.updatePreferences(next), next);
      if (!live.current) return;
      setState({ status: 'ready', prefs: saved });
      setMessage({
        kind: 'notice',
        text: saved.email_notifications
          ? 'Email about assignments and reviews is on.'
          : 'Email about assignments and reviews is off.',
      });
    } catch (error) {
      if (!live.current) return;
      setState({ status: 'ready', prefs: previous });
      setMessage({
        kind: 'error',
        text: `Your email choice could not be saved: ${(error as Error).message} The setting shows the last value the server confirmed.`,
      });
      void load();
    } finally {
      if (live.current) setSaving(false);
    }
  };

  return (
    <NotificationPreferencesView
      state={state}
      saving={saving}
      message={message}
      onToggle={(value) => void toggle(value)}
      onRetry={() => void load()}
    />
  );
}

/**
 * A configured setting is not a verified outcome: it reads in ink, never success green. Amber
 * means a setting is off and someone must act; rose that the request failed.
 */
const SETTING_TONE: Record<StatusBadgeVariant, string> = {
  success: 'text-white',
  cyan: 'text-white',
  brand: 'text-white',
  neutral: 'text-surface-300',
  warning: 'text-amber-300',
  error: 'text-rose-300',
};

/** One label/value pair in a settings sheet. */
function Setting({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-4">
      <dt className="text-sm font-medium text-surface-400">{label}</dt>
      <dd className="min-w-0 space-y-1 text-sm text-surface-100">{children}</dd>
    </div>
  );
}

export const SettingsPage: React.FC = () => {
  const { theme, setTheme } = useTheme();
  const { health, loading: healthLoading, error: healthError, refetch } = useHealth();
  const [apiUrl, setApiUrl] = useState(getApiBaseUrl());
  const [testingConnection, setTestingConnection] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [databaseState, setDatabaseState] = useState('Checking the database…');
  const readinessRequest = useRef(0);
  const checkDatabase = useCallback(async () => {
    const request = ++readinessRequest.current;
    setDatabaseState('Checking the database…');
    let message: string;
    try {
      const data = await fetchReadiness();
      message =
        data.database && data.status === 'ready' ? 'Database ready' : 'Database unavailable';
    } catch (error) {
      message =
        error instanceof ApiError && error.data?.code === 'database_upgrade_required'
          ? 'Database upgrade required. Contact the service administrator.'
          : 'Database unavailable. Retry after the service recovers.';
    }
    if (request === readinessRequest.current) setDatabaseState(message);
    return message === 'Database ready';
  }, []);
  useEffect(() => {
    void checkDatabase();
    return () => {
      readinessRequest.current += 1;
    };
  }, [checkDatabase]);
  const aiStatus = getAiProviderStatus(health, healthLoading, healthError);
  const approvalStatus = getApprovalPolicyStatus(health, healthLoading, healthError);

  const handleSaveApiUrl = async () => {
    const trimmed = apiUrl.trim();
    if (!trimmed) {
      setTestResult({ ok: false, message: 'Enter the API base URL, for example http://localhost:8000/api/v1.' });
      return;
    }

    setApiBaseUrl(trimmed);
    setTestingConnection(true);
    setTestResult(null);

    const [result, databaseReady] = await Promise.all([refetch(), checkDatabase()]);
    setTestingConnection(false);

    if (result.ok && result.data && databaseReady) {
      setTestResult({
        ok: true,
        message: `Connected successfully to ${result.data.environment} v${result.data.version}.`,
      });
    } else {
      setTestResult({
        ok: false,
        message: result.error || 'The API is reachable, but the database is not ready.',
      });
    }
  };

  return (
    <div className="max-w-4xl space-y-10">
      <p className="max-w-prose text-base text-surface-300">
        Check the connection to the Builder API, see what the operator set on the server, and choose how Builder
        looks and notifies you.
      </p>

      <section aria-labelledby="settings-connection" className="space-y-4">
        <h2 id="settings-connection" className="text-xl font-semibold text-white">
          Connection
        </h2>
        <Card title="API connection" subtitle="Where this browser sends its requests. Saved in this browser only.">
          <div className="space-y-4">
            <div>
              <label htmlFor="api-base-url" className={FIELD_LABEL_CLASS}>
                API base URL
              </label>
              <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  id="api-base-url"
                  type="text"
                  inputMode="url"
                  spellCheck={false}
                  value={apiUrl}
                  onChange={(e) => setApiUrl(e.target.value)}
                  placeholder="http://localhost:8000/api/v1"
                  aria-describedby="api-base-url-help"
                  className={`${FIELD_CLASS} min-w-0 py-2 font-mono sm:flex-1`}
                />
                <Button variant="primary" loading={testingConnection} onClick={handleSaveApiUrl}>
                  {testingConnection ? 'Testing…' : 'Save & Test'}
                </Button>
              </div>
              <p id="api-base-url-help" className={`mt-1.5 ${FIELD_HINT_CLASS}`}>
                The Builder API address ending in /api/v1. Save & Test checks the API and its database.
              </p>
              {testResult && (
                <p
                  role={testResult.ok ? 'status' : 'alert'}
                  className={`mt-2 flex items-start gap-1.5 text-sm ${testResult.ok ? 'text-white' : 'text-rose-300'}`}
                >
                  {testResult.ok && <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />}
                  <span className="min-w-0 break-words">{testResult.message}</span>
                </p>
              )}
            </div>

            <dl className="divide-y divide-surface-800 border-t border-surface-800">
              <Setting label="API">
                <p className={health ? 'text-white' : healthLoading ? 'text-surface-300' : 'text-rose-300'}>
                  {health ? `Connected (reports ${health.status})` : healthLoading ? 'Checking…' : 'Not reachable'}
                </p>
                {healthError && <p className="break-words text-rose-300">{healthError}</p>}
              </Setting>
              <Setting label="Database">
                <p role="status" aria-live="polite" data-testid="database-readiness" className="text-surface-200">
                  {databaseState}
                </p>
              </Setting>
              <Setting label="Python version">
                <p>{health?.python_version || 'Unknown'}</p>
              </Setting>
              <Setting label="Environment">
                <p>{health?.environment || 'development'}</p>
              </Setting>
            </dl>
          </div>
        </Card>
      </section>

      <section aria-labelledby="settings-server" className="space-y-4">
        <div className="space-y-1">
          <h2 id="settings-server" className="text-xl font-semibold text-white">
            Set on the server
          </h2>
          <p className="max-w-prose text-sm text-surface-400">
            The operator sets these in the backend environment. They are shown here and cannot be changed here.
          </p>
        </div>
        <Card title="AI provider" subtitle="The model service the server is set up to call for drafts and proposals.">
          <dl className="divide-y divide-surface-800">
            <Setting label="Configured provider">
              <p className={SETTING_TONE[aiStatus.badgeVariant]}>{aiStatus.badgeLabel}</p>
            </Setting>
            <Setting label="Status">
              <p className={SETTING_TONE[aiStatus.badgeVariant]}>{aiStatus.gateLabel}</p>
              <p className="max-w-prose text-surface-400">{aiStatus.description}</p>
            </Setting>
          </dl>
        </Card>
        {/* WS16: the model keys by name and label (configured, never verified), their source and live checks. */}
        <Card title="Model providers" subtitle="Which model keys the server has, by name and label. Keys are never shown.">
          <ModelProvidersCard />
        </Card>
        {/* The provider data-use gate: what may reach each gated model provider without its confirmation. */}
        <Card title="Model data use" subtitle="What the operator allows Builder to send to each model provider.">
          <ModelDataUseCard />
        </Card>
        <Card title="Builder Workspace approval" subtitle="Proposals here are approved as text and never run.">
          <dl className="divide-y divide-surface-800">
            <Setting label="Human approval">
              <p className={SETTING_TONE[approvalStatus.badgeVariant]}>{approvalStatus.settingsValue}</p>
            </Setting>
            <Setting label="Code execution">
              <p>None. Approving a proposal saves its source; nothing is run or deployed.</p>
            </Setting>
            <Setting label="Container limits">
              <p className="max-w-prose">
                Not used here, because nothing runs. Coding Runtime runs fixed tests in an isolated container when the
                operator has enabled it. Its Available capabilities panel shows whether it is enabled and what each
                repository allows.
              </p>
              <p>
                <a href="#/coding" className="font-medium text-brand-300 hover:underline">
                  Open Coding Runtime
                </a>
              </p>
            </Setting>
          </dl>
        </Card>
      </section>

      <section aria-labelledby="settings-you" className="space-y-4">
        <h2 id="settings-you" className="text-xl font-semibold text-white">
          Your preferences
        </h2>
        {/* Appearance: the same setting as the sun/moon button in the top bar */}
        <Card
          title="Appearance"
          subtitle="Light or dark colour theme. The sun/moon button in the top bar switches the same setting."
        >
          <div className="space-y-3">
            <ThemeSelector theme={theme} onSelect={setTheme} />
            <p className="text-sm text-surface-400">
              Saved in this browser only. Until you choose, the theme follows your system setting.
            </p>
          </div>
        </Card>

        {/* Notifications: the account's own email choice; the delivery mode is the operator's */}
        <Card
          title="Notifications"
          subtitle="Assignments and reviews that need you. Your email choice is saved to your account."
        >
          <NotificationPreferencesCard />
        </Card>

        {/* Connected accounts: the local Niyantran test account (server-side link, no token here) */}
        <Card
          title="Connected accounts"
          subtitle="Link a local Niyantran test account to import tasks and submit reviewed work."
        >
          <ConnectedAccountsCard />
        </Card>

        {/* The work-day clock, the end-of-day reminder and the optional fill helper (WS4). */}
        <Card
          title={DAILY_CARD_TITLE}
          subtitle="Your work-day clock and end-of-day reminder. Builder never starts or ends your Niyantran attendance day."
        >
          <DailyPreferencesCard />
        </Card>
      </section>
    </div>
  );
};
