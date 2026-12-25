import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '../common/Button';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api';
import { errorText } from '../../services/coding';
import { agentRuntimeApi } from '../../services/agentRuntime';
import { codeClass } from '../coding/ui';
import {
  CONFIGURED_TEXT,
  IGNORED_ENVIRONMENT_TEXT,
  KEY_SOURCE_NOT_REPORTED_TEXT,
  MODEL_KEY_SOURCE_TEXTS,
  NOT_CONFIGURED_TEXT,
  NOT_VERIFIED_TEXT,
  SOURCE_TEXTS,
  liveCheckText,
} from '../models/modelText';
import type { GlobalModelRouting, ModelProvidersView as ProvidersViewData, ProviderCredential } from '../../types/models';

/*
 * The model keys the server has, by name and label (WS16, architecture A-20 with packet P6
 * Amendment B-3): GET /agent/model-providers, read for builder accounts. A configured key is a
 * setting, shown in ink: it means the key setting has a value on the server, never that the key
 * works. Only an operator-run live-check record reads "Live check passed", with its date. No key
 * value is ever sent, stored or shown; model and provider names are inert text.
 */
export const PROVIDERS_LOADING_TEXT = 'Loading the model providers…';
export const PROVIDERS_CANDIDATE_TEXT = 'Model providers are shown to builder accounts.';
/** D-W55: a server older than WS16 has no GET /agent/model-providers and answers 404; that is not an error. */
export const PROVIDERS_UNAVAILABLE_TEXT = 'This server does not report model providers.';
export const GLOBAL_OFF_TEXT = 'Off (AI_PROVIDER=none)';
export const GLOBAL_USE_TEXT =
  'Used for task guidance, Workspace proposals, spec drafts and end-of-day drafts. Coding runs use the profile chosen for each run.';
export const GLOBAL_KEY_MISSING_TEXT = 'The key for this provider and key label is not configured.';
/** Gemini needs a key and a model (GEMINI_MODEL has no default), so its text names both. */
export const GLOBAL_GEMINI_MISSING_TEXT = 'The Gemini key or model is not configured (GEMINI_API_KEY, GEMINI_MODEL).';
export const WORKSPACE_NOT_SET_TEXT = 'Workspace header: not set (needed only for a key scoped to the organization)';
export const PROVIDERS_FOOTER_TEXT =
  "The operator sets these in the backend .env; they cannot be changed here. Configured is not verified: only the operator's live check (scripts/check_live_ai.py) records a pass.";
export const conflictText = (name: string) => `Claude requests are refused while ${name} is set for the server process.`;
export const modelCheckedText = (model: string) => `Model checked: ${model}.`;

/** "Claude (Anthropic) · Plan credits · claude-opus-5-5 · effort medium", leaving out the parts that are null. */
export function globalRoutingText(routing: GlobalModelRouting): string {
  if (routing.provider === 'none') return GLOBAL_OFF_TEXT;
  const parts = [routing.provider_name, routing.key_label_name, routing.model, routing.effort !== null ? `effort ${routing.effort}` : null];
  return parts.filter((part): part is string => part !== null).join(' · ');
}

/** "Claude (Anthropic) — Plan credits"; a key without a label reads "Google Gemini — key". */
export const credentialLabel = (credential: ProviderCredential) =>
  `${credential.provider_name} — ${credential.key_label_name ?? 'key'}`;

export type ModelProvidersState =
  | { status: 'loading' }
  | { status: 'ready'; view: ProvidersViewData }
  | { status: 'unavailable' }
  | { status: 'error'; message: string };

/** The state after a failed load (D-W55): a 404 means the route does not exist on this server. */
export const providersFailure = (error: unknown): ModelProvidersState =>
  error instanceof ApiError && error.status === 404 ? { status: 'unavailable' } : { status: 'error', message: errorText(error) };

/** One read of GET /agent/model-providers as the card's next state (D-W80): ready, or providersFailure's. */
export const loadProvidersState = (): Promise<ModelProvidersState> =>
  agentRuntimeApi.modelProviders().then((view): ModelProvidersState => ({ status: 'ready', view }), providersFailure);

/** One label/value pair, laid out like the other "Set on the server" cards. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-4">
      <dt className="text-sm font-medium text-surface-400">{label}</dt>
      <dd className="min-w-0 space-y-1 text-sm text-surface-100">{children}</dd>
    </div>
  );
}

function CredentialRow({ credential }: { credential: ProviderCredential }) {
  const check = credential.live_check;
  return (
    <Row label={credentialLabel(credential)}>
      {credential.configured ? <p className="text-surface-100">{CONFIGURED_TEXT}</p> : <p className="text-surface-300">{NOT_CONFIGURED_TEXT}</p>}
      <p className="break-words">
        <span className={codeClass}>{credential.key_setting}</span>
      </p>
      <p>{SOURCE_TEXTS[credential.source]}</p>
      {credential.ignored_environment && <p className="text-surface-400">{IGNORED_ENVIRONMENT_TEXT}</p>}
      {credential.workspace_setting !== null && (
        <p className="break-words">
          {credential.workspace_set ? (
            <>
              Workspace header: set (<span className={codeClass}>{credential.workspace_setting}</span>)
            </>
          ) : (
            WORKSPACE_NOT_SET_TEXT
          )}
        </p>
      )}
      <p>{liveCheckText(check)}</p>
      {/* D-W54: only under the same rule as the pass text, so the two lines never disagree. */}
      {liveCheckText(check) !== NOT_VERIFIED_TEXT && check.status === 'passed' && typeof check.requested_model === 'string' && (
        <p className="break-words">{modelCheckedText(check.requested_model)}</p>
      )}
      {credential.environment_conflicts.map((name, index) => (
        <p key={`${index}-${name}`} className="break-words text-amber-300">
          {conflictText(name)}
        </p>
      ))}
    </Row>
  );
}

/**
 * The model-providers view in each state. No hooks, so every state can be rendered in tests. The
 * view's own `note` is not shown: the fixed footer says the same.
 */
export function ModelProvidersView({ state, onRetry }: { state: ModelProvidersState; onRetry: () => void }) {
  if (state.status === 'loading') return <p className="text-sm text-surface-400">{PROVIDERS_LOADING_TEXT}</p>;
  if (state.status === 'unavailable') return <p className="text-sm text-surface-300">{PROVIDERS_UNAVAILABLE_TEXT}</p>;
  if (state.status === 'error')
    return (
      <div className="space-y-2">
        <p role="alert" className="break-words text-sm text-rose-300">
          The model providers could not load: {state.message}
        </p>
        <Button variant="outline" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  const { global: routing, credentials, model_key_source: mode } = state.view;
  const off = routing.provider === 'none';
  return (
    <div className="space-y-3" data-testid="model-providers">
      <dl className="divide-y divide-surface-800 border-t border-surface-800">
        <Row label="Global AI calls">
          <p className="break-words">{globalRoutingText(routing)}</p>
          <p className="text-surface-400">{GLOBAL_USE_TEXT}</p>
          {!off && !routing.configured && (
            <p className="text-amber-300">{routing.provider === 'gemini' ? GLOBAL_GEMINI_MISSING_TEXT : GLOBAL_KEY_MISSING_TEXT}</p>
          )}
        </Row>
        <Row label="Key source">
          <p>{mode ? MODEL_KEY_SOURCE_TEXTS[mode] : KEY_SOURCE_NOT_REPORTED_TEXT}</p>
        </Row>
        {credentials.map((credential, index) => (
          <CredentialRow key={`${index}-${credential.key_setting}`} credential={credential} />
        ))}
      </dl>
      <p className="text-sm text-surface-400">{PROVIDERS_FOOTER_TEXT}</p>
    </div>
  );
}

/** Settings card body: loads GET /agent/model-providers for builder accounts. */
export function ModelProvidersCard() {
  const { user } = useAuth();
  const candidate = user?.role === 'candidate';
  const [state, setState] = useState<ModelProvidersState>({ status: 'loading' });
  const live = useRef(true);
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const seq = ++sequence.current;
    setState({ status: 'loading' });
    const next = await loadProvidersState();
    if (live.current && seq === sequence.current) setState(next);
  }, []);
  useEffect(() => {
    live.current = true;
    if (!candidate) void load();
    return () => {
      live.current = false;
      sequence.current += 1;
    };
  }, [load, candidate]);
  if (candidate) return <p className="text-sm text-surface-300">{PROVIDERS_CANDIDATE_TEXT}</p>;
  return <ModelProvidersView state={state} onRetry={() => void load()} />;
}
