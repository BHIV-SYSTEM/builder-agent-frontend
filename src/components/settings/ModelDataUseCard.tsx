import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '../common/Button';
import { useAuth } from '../../context/AuthContext';
import { errorText } from '../../services/coding';
import { agentRuntimeApi } from '../../services/agentRuntime';
import type { DataUseView } from '../../types/agentRuntime';
import type { DataUseProvider } from '../../types/models';

/** Google's terms for Gemini requests, in Builder's words (the server sends the same notice). */
export const DATA_USE_NOTICE =
  'Builder sends model requests (coding plans, task guidance, drafts and review reports) to Google Gemini. On a paid key Google logs them for a limited time to detect misuse; on an unpaid key Google may use them to improve its products, and people may read them.';
/*
 * What the gate does, in words, from the server's own view (GET /agent/data-use). A newer server
 * reports `synthetic_data_classes`: its repository mark covers only the repository's files and the
 * runs written for it, and a run's task text and Niyantran text are left out (and recorded as left
 * out) unless the operator states they are synthetic. An older server, without that field, sent a
 * synthetic repository's run whole, the linked task's text included; its texts say so. Each run's
 * Plan tab lists exactly what its request carried and what was left out.
 */
export const NOT_ATTESTED_TEXT =
  'Not confirmed — Gemini receives only what the operator marked synthetic (below) and test-harness data; other real code, task text, documents and Niyantran text are not sent. A coding run on a synthetic repository leaves its linked task’s text and Niyantran text out unless they are marked synthetic too.';
export const NOT_ATTESTED_WHOLE_RUN_TEXT =
  'Not confirmed — Gemini receives only test-harness data and coding runs on repositories the operator marked synthetic. Such a run’s request goes whole and may include its linked task’s text and Niyantran text (each run’s Plan tab lists what it carried); other real code, task text, documents and Niyantran text are not sent.';
export const attestedText = (attestation: string) => `Paid tier confirmed: ${attestation}`;
export const NO_CONSENT_TEXT =
  'None. Builder sends Gemini no documents, Figma files or Niyantran text, except Niyantran text the operator stated is synthetic (below).';
export const NO_CONSENT_WHOLE_RUN_TEXT =
  'None. Builder refuses Gemini requests that carry documents, Figma files or Niyantran text, except a coding run on a repository marked synthetic (below).';
export const SYNTHETIC_MARK_TEXT =
  'The operator marks a repository synthetic when its content is test material: its files and the runs written for it may reach Gemini without the paid tier. The mark does not cover a linked task’s text or Niyantran text.';
export const SYNTHETIC_MARK_WHOLE_RUN_TEXT =
  'The operator marks a repository synthetic when its content is test material. Its coding runs reach Gemini without the paid tier, and the mark covers the whole run request: the files, the assignment and, for a task-linked run, the task’s approved plan (with Niyantran text when the task came from Niyantran). The mark describes the repository, not the task or what someone types into a run.';
export const SYNTHETIC_DATA_TEXT =
  'Only on a development or test server, and only as the operator states it (MODEL_SYNTHETIC_DATA_CLASSES); Builder never infers it. Text stated synthetic may reach Gemini without the paid tier.';
/*
 * WS16: a newer server sends `providers`, each gated provider's own data-use attestation. Claude and
 * OpenAI then get a row each after the Gemini tier, and the footer names every setting. Without
 * `providers` (an older server) every text stays as before.
 */
export const providerAttestedText = (attestation: string) => `Data use confirmed: ${attestation}`;
/**
 * Shown only with `providers`. D-1b: "(below)" points to the synthetic rows, which limit a mark to a
 * development or test server, as in the Gemini tier row's text.
 */
export const providerNotAttestedText = (short: string) =>
  `Not confirmed — ${short} receives only what the operator marked synthetic (below) and test-harness data; real code, task text, documents and Niyantran text are not sent.`;
export const PROVIDER_NO_ATTESTATION_TEXT =
  'The server reports confirmed data use but no attestation text; ask the operator to record it.';
export const PROVIDERS_DATA_USE_FOOTER =
  'The operator sets these on the server (GEMINI_PAID_TIER_ATTESTED, GEMINI_PAID_TIER_ATTESTATION, CLAUDE_DATA_USE_ATTESTED, CLAUDE_DATA_USE_ATTESTATION, OPENAI_DATA_USE_ATTESTED, OPENAI_DATA_USE_ATTESTATION, MODEL_EXTERNAL_DATA_CLASSES, MODEL_SYNTHETIC_DATA_CLASSES); they cannot be changed here. Groq, OpenRouter and UniGuru keep their own per-repository rule.';
/*
 * D-W74 (review F1-1, F2-2): with `providers`, the consent list (MODEL_EXTERNAL_DATA_CLASSES) and
 * the synthetic marks apply to every gated provider, so these texts name each provider's
 * confirmation, and Google's notice sits in the Gemini tier row. Without `providers` (an older
 * server) the card keeps its markup byte for byte.
 */
export const PROVIDERS_CONSENT_LABEL = 'Also allowed (MODEL_EXTERNAL_DATA_CLASSES)';
export const PROVIDERS_CONSENT_CAVEAT_TEXT =
  'These apply to each provider once its data use is confirmed (Gemini by its paid tier, Claude and OpenAI by their own confirmation).';
export const PROVIDERS_NO_CONSENT_TEXT =
  'None. Builder sends Gemini, Claude and OpenAI no documents, Figma files or Niyantran text, except Niyantran text the operator stated is synthetic (below).';
export const PROVIDERS_SCOPE_TEXT = 'Every Claude and OpenAI call that carries real content passes the same gate.';
/*
 * D-1b: a repository's synthetic mark counts only on a development or test server (a sandbox server
 * ignores it, and its view lists no synthetic repository), and a sandbox server refuses
 * MODEL_SYNTHETIC_DATA_CLASSES (D-1a). So on a newer server the mark's sentence and the Gemini tier's
 * run sentence name that limit. An older server, without `providers`, predates the sandbox environment
 * and keeps its words (D-W74).
 */
export const PROVIDERS_SYNTHETIC_MARK_TEXT =
  'The operator marks a repository synthetic when its content is test material: its files and the runs written for it may reach a gated provider (Gemini, Claude, OpenAI) without its confirmation, but only on a development or test server. The mark does not cover a linked task’s text or Niyantran text.';
export const PROVIDERS_NOT_ATTESTED_TEXT =
  'Not confirmed — Gemini receives only what the operator marked synthetic (below) and test-harness data; other real code, task text, documents and Niyantran text are not sent. On a development or test server, a coding run on a synthetic repository leaves its linked task’s text and Niyantran text out unless they are marked synthetic too.';
export const PROVIDERS_SYNTHETIC_DATA_TEXT =
  'Only on a development or test server, and only as the operator states it (MODEL_SYNTHETIC_DATA_CLASSES); Builder never infers it. Text stated synthetic may reach a gated provider (Gemini, Claude, OpenAI) without its confirmation.';
/** The provider word of the not-confirmed text; another provider is named by its entry's name. */
const PROVIDER_SHORT_NAMES: Record<string, string> = { anthropic: 'Claude', openai: 'OpenAI' };
/** A provider entry other than Gemini (whose row is the Gemini tier above), read defensively. */
const isOtherProvider = (entry: unknown): entry is DataUseProvider =>
  !!entry &&
  typeof entry === 'object' &&
  typeof (entry as DataUseProvider).provider === 'string' &&
  (entry as DataUseProvider).provider !== 'gemini';

/** One gated provider's own data-use row (newer servers). */
function ProviderDataUseRow({ entry }: { entry: DataUseProvider }) {
  const name = typeof entry.name === 'string' && entry.name ? entry.name : entry.provider;
  const short = Object.prototype.hasOwnProperty.call(PROVIDER_SHORT_NAMES, entry.provider) ? PROVIDER_SHORT_NAMES[entry.provider] : name;
  const attestation =
    entry.attested === true && typeof entry.attestation === 'string' && entry.attestation.trim() ? entry.attestation.trim() : null;
  return (
    <Row label={`${name} data use`}>
      <p data-testid={`data-use-${entry.provider}`} className="break-words text-white">
        {attestation ? providerAttestedText(attestation) : providerNotAttestedText(short)}
      </p>
      {entry.attested === true && !attestation && <p className="text-amber-300">{PROVIDER_NO_ATTESTATION_TEXT}</p>}
    </Row>
  );
}

const CLASS_NAMES: Record<string, string> = {
  documents: 'documents',
  figma: 'Figma files',
  niyantran_text: 'Niyantran text',
  task_text: 'task text',
};
const SCOPE_TEXT: Record<string, string> = {
  all_gemini_calls: 'Every Gemini call that carries real content: coding plans, task guidance, Builder Workspace source proposals, spec drafts and review reports.',
};

export type DataUseState =
  | { status: 'loading' }
  | { status: 'ready'; view: DataUseView }
  | { status: 'error'; message: string };

/** One label/value pair, laid out like the other "Set on the server" cards. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-2.5 sm:grid-cols-[13rem_1fr] sm:gap-4">
      <dt className="text-sm font-medium text-surface-400">{label}</dt>
      <dd className="min-w-0 space-y-1 text-sm text-surface-100">{children}</dd>
    </div>
  );
}

/**
 * The provider data-use gate as the operator set it. A confirmed paid tier is a setting, shown in
 * ink (never green); without it the gate sends Gemini only synthetic material. No hooks, so each
 * state can be rendered in tests.
 */
export function ModelDataUseView({ state, onRetry }: { state: DataUseState; onRetry: () => void }) {
  if (state.status === 'loading') return <p className="text-sm text-surface-400">Loading the model data-use settings…</p>;
  if (state.status === 'error')
    return (
      <div className="space-y-2">
        <p role="alert" className="break-words text-sm text-rose-300">
          The model data-use settings could not load: {state.message}
        </p>
        <Button variant="outline" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  const view = state.view;
  const attestation = view.paid_tier_attested && view.attestation?.trim() ? view.attestation.trim() : null;
  const named = (list: string[] | undefined) => (list ?? []).map((name) => CLASS_NAMES[name] ?? name.replace(/_/g, ' '));
  const consented = named(view.external_data_classes);
  const synthetic = view.synthetic_repositories;
  // A newer server reports the classes stated synthetic; an older one sent a synthetic run whole.
  const statedSynthetic = Array.isArray(view.synthetic_data_classes) ? named(view.synthetic_data_classes) : null;
  const newer = statedSynthetic !== null;
  // WS16: a server that sends `providers` lists each gated provider's own attestation.
  const providers = Array.isArray(view.providers) ? view.providers : null;
  // Google's terms for Gemini requests: the card's lead on an older server, the Gemini tier row's text
  // on a newer one (D-W74), where the card covers every gated provider.
  const notice = view.notice?.trim() || DATA_USE_NOTICE;
  // D-W74: a consented class reaches each gated provider only once that provider's data use is confirmed.
  const unconfirmed = providers !== null && providers.some((entry) => !entry || entry.attested !== true);
  return (
    <div className="space-y-3" data-testid="model-data-use">
      {!providers && <p className="max-w-prose text-sm text-surface-200">{notice}</p>}
      <dl className="divide-y divide-surface-800 border-t border-surface-800">
        <Row label="Gemini tier">
          <p data-testid="data-use-attestation" className="break-words text-white">
            {attestation
              ? attestedText(attestation)
              : newer
                ? providers
                  ? PROVIDERS_NOT_ATTESTED_TEXT
                  : NOT_ATTESTED_TEXT
                : NOT_ATTESTED_WHOLE_RUN_TEXT}
          </p>
          {view.paid_tier_attested && !attestation && (
            <p className="text-amber-300">The server reports a paid tier but no attestation text; ask the operator to record it.</p>
          )}
          {providers && (
            <p data-testid="data-use-gemini-notice" className="max-w-prose text-surface-300">
              {notice}
            </p>
          )}
        </Row>
        {providers?.filter(isOtherProvider).map((entry, index) => (
          <ProviderDataUseRow key={`${index}-${entry.provider}`} entry={entry} />
        ))}
        <Row label="Checked before">
          <p>{SCOPE_TEXT[view.gate_scope] ?? view.gate_scope.replace(/_/g, ' ')}</p>
          {providers && <p>{PROVIDERS_SCOPE_TEXT}</p>}
        </Row>
        <Row label={providers ? PROVIDERS_CONSENT_LABEL : 'Also allowed to Gemini'}>
          <p>
            {consented.length
              ? consented.join(', ')
              : newer
                ? providers
                  ? PROVIDERS_NO_CONSENT_TEXT
                  : NO_CONSENT_TEXT
                : NO_CONSENT_WHOLE_RUN_TEXT}
          </p>
          {providers
            ? consented.length > 0 && unconfirmed && <p className="text-surface-400">{PROVIDERS_CONSENT_CAVEAT_TEXT}</p>
            : consented.length > 0 &&
              !view.paid_tier_attested && <p className="text-surface-400">These apply only once the paid tier is confirmed.</p>}
        </Row>
        <Row label="Synthetic repositories">
          <p className="break-words">
            {synthetic === null
              ? 'Not known: the coding manifest could not be loaded.'
              : synthetic.length
                ? <span className="font-mono text-[13px]">{synthetic.join(', ')}</span>
                : 'None marked synthetic that you can see.'}
          </p>
          <p className="text-surface-400">
            {newer ? (providers ? PROVIDERS_SYNTHETIC_MARK_TEXT : SYNTHETIC_MARK_TEXT) : SYNTHETIC_MARK_WHOLE_RUN_TEXT}
          </p>
        </Row>
        {statedSynthetic && (
          <Row label="Data stated synthetic">
            <p data-testid="data-use-synthetic-data">{statedSynthetic.length ? statedSynthetic.join(', ') : 'None.'}</p>
            <p className="text-surface-400">{providers ? PROVIDERS_SYNTHETIC_DATA_TEXT : SYNTHETIC_DATA_TEXT}</p>
          </Row>
        )}
      </dl>
      {providers ? (
        <p className="text-sm text-surface-400">{PROVIDERS_DATA_USE_FOOTER}</p>
      ) : (
        <p className="text-sm text-surface-400">
          The operator sets these on the server (GEMINI_PAID_TIER_ATTESTED, GEMINI_PAID_TIER_ATTESTATION,
          MODEL_EXTERNAL_DATA_CLASSES{newer ? ', MODEL_SYNTHETIC_DATA_CLASSES' : ''}); they cannot be changed here. Other providers keep
          their own per-repository rule.
        </p>
      )}
    </div>
  );
}

/** Settings card body: loads GET /agent/data-use for builder accounts. */
export function ModelDataUseCard() {
  const { user } = useAuth();
  const candidate = user?.role === 'candidate';
  const [state, setState] = useState<DataUseState>({ status: 'loading' });
  const live = useRef(true);
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const seq = ++sequence.current;
    setState({ status: 'loading' });
    try {
      const view = await agentRuntimeApi.dataUse();
      if (live.current && seq === sequence.current) setState({ status: 'ready', view });
    } catch (error) {
      if (live.current && seq === sequence.current) setState({ status: 'error', message: errorText(error) });
    }
  }, []);
  useEffect(() => {
    live.current = true;
    if (!candidate) void load();
    return () => {
      live.current = false;
      sequence.current += 1;
    };
  }, [load, candidate]);
  if (candidate) return <p className="text-sm text-surface-300">Model data use is shown to builder accounts.</p>;
  return <ModelDataUseView state={state} onRetry={() => void load()} />;
}
