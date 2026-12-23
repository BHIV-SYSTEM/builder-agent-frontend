// The Decision Validator (Developer Tools), rebuilt from origin/fix/sumscript-validator-ui on the
// current design: the service call over a stubbed fetch, the pure rules (request body, client
// checks, the tolerant answer reader, failure words), static renders of the panel and the page,
// the sidebar entry, the page title and the lazy route (read from the source: App renders a hash
// router and lazy pages, which static rendering does not load). No server, no validator and no
// browser here; nothing here is a SUM-SCRIPT execution.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { ApiError, setApiBaseUrl } from './services/api';
import { SUMSCRIPT_TIMEOUT_MS, codingApi } from './services/coding';
import {
  BODY_MAX_BYTES,
  EMPTY_FORM,
  STAGE_RECORDS_NOTE,
  VALIDATED_LABEL,
  buildDecision,
  failureLead,
  readValidation,
  statusWords,
  submitBlocker,
  validationFailure,
  validationLabel,
  yesNo,
  type DecisionForm,
} from './components/editor/sumscript';
import { CONFIRM_TEXT, SUBMIT_LABEL, SYNTHETIC_NOTE, SumScriptValidator } from './components/editor/SumScriptValidator';
import { DecisionValidatorPage, PAGE_INTRO, STATUS_LOADING } from './pages/DecisionValidatorPage';
import { Sidebar } from './components/layout/Sidebar';
import { pageTitleFor } from './components/layout/AppShell';
import { chipTone } from './components/coding/ui';
import type { CodingCapabilities } from './types/coding';

const mockAuth = vi.fn();
vi.mock('./context/AuthContext', () => ({ useAuth: () => mockAuth() }));

const API = 'http://decision-validator.test/api/v1';
beforeEach(() => {
  mockAuth.mockReturnValue({ user: { id: 'builder-1', email: 'builder@example.com', role: 'builder' }, logout: vi.fn() });
  setApiBaseUrl(API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setApiBaseUrl('');
});

const decode = (html: string) =>
  html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (html: string) => decode(html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
const escapeRe = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const disabledButton = (label: string) => new RegExp(`<button[^>]*disabled=""[^>]*>${escapeRe(label)}</button>`);
/** Each input, select and textarea that is not inside a <label> (labels never nest here). */
function unlabelled(html: string): string[] {
  const offenders: string[] = [];
  for (const match of html.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
    const before = html.slice(0, match.index);
    if ((before.match(/<label\b/g) ?? []).length <= (before.match(/<\/label>/g) ?? []).length) offenders.push(match[0].slice(0, 90));
  }
  return offenders;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const source = (file: string) => readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), file), 'utf8').replace(/\r\n/g, '\n');

const capabilities = (overrides: Partial<CodingCapabilities> = {}) =>
  ({
    contract_version: 'coding-runtime/0.1-proposed',
    mode: 'manual_test',
    enabled: true,
    repositories: [],
    models: [],
    toolchains: [],
    integration_status: [],
    blockers: [],
    real_world_execution: false,
    sumscript_validator: {
      status: 'loopback_only_not_live_verified',
      workflow: 'compile_forward_enforce_validate',
      execute_route_called: false,
      live_verified: false,
    },
    ...overrides,
  }) as CodingCapabilities;

const FORM: DecisionForm = {
  decisionId: ' dec-1 ',
  traceId: 'trace-1',
  actors: '{"account_id": "synthetic-account"}',
  constraints: '[{"left": "amount", "operator": ">", "right": 0}]',
  context: '{"reference": "synthetic-test"}',
};
const CET = 'ab'.repeat(32);
const ANSWER = {
  status: 'validated',
  execution_id: 'exec-1',
  trace_id: 'trace-1',
  steps: [{ op: '<b>transfer</b>' }],
  constraints: [{ left: 'amount', operator: '>', right: 0 }],
  cet_hash: CET,
  forwarding: { cet_hash: CET },
  enforcement: { status: 'allow', cet_hash: CET, enforcement_token: 'token-1' },
  validation: { validated: true, cet_hash: CET },
  execution_invoked: false,
  canonical_evidence: false,
};
const NOW = new Date('2026-12-23T10:00:00.000Z');

describe('the decision validator service (POST /coding/sumscript/compile-validate)', () => {
  it('posts the decision as JSON with no Idempotency-Key, since the route reads none', async () => {
    const fetcher = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(json(ANSWER)));
    vi.stubGlobal('fetch', fetcher);
    const built = buildDecision(FORM, NOW);
    if (!built.ok) throw new Error('expected a valid decision');
    expect(await codingApi.compileValidateSumScript(built.body)).toEqual(ANSWER);
    const [url, init] = fetcher.mock.calls[0] as [string, RequestInit & { headers: Headers }];
    expect(url).toBe(`${API}/coding/sumscript/compile-validate`);
    expect(init.method).toBe('POST');
    expect(init.headers.get('Idempotency-Key')).toBeNull();
    expect(init.headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(init.body))).toEqual({
      decision_id: 'dec-1',
      trace_id: 'trace-1',
      intent: 'TransferFunds',
      actors: { account_id: 'synthetic-account' },
      constraints: [{ left: 'amount', operator: '>', right: 0 }],
      context: { reference: 'synthetic-test' },
      timestamp: '2026-12-23T10:00:00.000Z',
    });
  });

  it('waits 160 s, the five sequential loopback stages, instead of the 15 s default', async () => {
    expect(SUMSCRIPT_TIMEOUT_MS).toBe(160000);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let signal: AbortSignal | undefined;
    const fetcher = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          signal = init.signal ?? undefined;
          signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    vi.stubGlobal('fetch', fetcher);
    const built = buildDecision(FORM, NOW);
    if (!built.ok) throw new Error('expected a valid decision');
    const outcome = codingApi.compileValidateSumScript(built.body).catch((error) => error);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());
    vi.advanceTimersByTime(15001);
    expect(signal?.aborted).toBe(false);
    vi.advanceTimersByTime(160000 - 15001);
    expect(signal?.aborted).toBe(true);
    expect(await outcome).toMatchObject({ status: 0, message: expect.stringContaining('timed out') });
  });
});

describe('the decision validator rules', () => {
  it('builds the strict body: trimmed ids, the TransferFunds intent and the moment of sending', () => {
    const built = buildDecision(FORM, NOW);
    expect(built.ok).toBe(true);
    if (built.ok) expect(Object.keys(built.body)).toEqual(['decision_id', 'trace_id', 'intent', 'actors', 'constraints', 'context', 'timestamp']);
  });

  it('lists every problem the server would refuse, naming fields and items but never their values', () => {
    expect(buildDecision(EMPTY_FORM, NOW)).toEqual({
      ok: false,
      problems: ['Decision ID is empty.', 'Trace ID is empty.', 'Actors is empty.', 'Constraints is empty.', 'Context is empty.'],
    });
    const broken = buildDecision(
      {
        decisionId: 'x'.repeat(201),
        traceId: 'trace',
        actors: '{"secret-value": ',
        constraints: '[{"left": "", "operator": "=>", "right": 1}, {"left": "a", "operator": "=="}, 5]',
        context: '[]',
      },
      NOW,
    );
    expect(broken).toEqual({
      ok: false,
      problems: [
        'Decision ID is longer than 200 characters.',
        'Actors: not valid JSON.',
        'Constraint 1: "left" must be text of 1 to 200 characters.',
        'Constraint 1: "operator" must be one of ==, !=, >, <, >=, <=.',
        'Constraint 2: give exactly "left", "operator" and "right".',
        'Constraint 3: give exactly "left", "operator" and "right".',
        'Context must be a JSON object with at least one key.',
      ],
    });
    expect(JSON.stringify(broken)).not.toContain('secret-value');
    expect(buildDecision({ ...FORM, constraints: '[]' }, NOW)).toMatchObject({ problems: ['Constraints must be a JSON array of 1 to 100 items.'] });
    expect(buildDecision({ ...FORM, actors: '{}' }, NOW)).toMatchObject({ problems: ['Actors must be a JSON object with at least one key.'] });
    expect(buildDecision({ ...FORM, constraints: '[{"left":"a","operator":"==","right":1,"extra":2}]' }, NOW)).toMatchObject({
      problems: ['Constraint 1: give exactly "left", "operator" and "right".'],
    });
  });

  it('refuses a body over the 48,000-byte limit of coding requests before sending it', () => {
    expect(BODY_MAX_BYTES).toBe(48000);
    // Within each field's character limit, but three UTF-8 bytes per character: about 54,000 bytes.
    const big = (key: string) => JSON.stringify({ [key]: '€'.repeat(7000) });
    const constraints = `[{"left":"amount","operator":">","right":"${'€'.repeat(4000)}"}]`;
    expect(buildDecision({ ...FORM, actors: big('a'), context: big('c'), constraints }, NOW)).toEqual({
      ok: false,
      problems: ['The request is over the 48,000-byte limit of coding requests. Shorten the decision.'],
    });
    // The same decision with one-byte characters fits.
    expect(buildDecision({ ...FORM, actors: JSON.stringify({ a: 'e'.repeat(7000) }) }, NOW).ok).toBe(true);
  });

  it('reads the answer tolerantly and calls only a "validated" status validated, never an execution', () => {
    const view = readValidation(ANSWER);
    expect(view).toMatchObject({ validated: true, executionId: 'exec-1', traceId: 'trace-1', cetHash: CET, executionInvoked: false, canonicalEvidence: false });
    expect(validationLabel(view)).toBe(VALIDATED_LABEL);
    expect(VALIDATED_LABEL).toBe('Validated by the local validator (this is not SumScript execution)');
    const odd = readValidation({ status: 'pending', cet_hash: 'not-a-hash', execution_invoked: 'no' });
    expect(odd).toMatchObject({ validated: false, cetHash: null, executionInvoked: null, canonicalEvidence: null, executionId: null });
    expect(validationLabel(odd)).toBe('The validator answered with status "pending"; nothing was validated.');
    expect(validationLabel(readValidation(null))).toBe('The validator answered with status "not reported"; nothing was validated.');
    expect([yesNo(false), yesNo(true), yesNo(null), yesNo(undefined)]).toEqual(['no', 'yes', 'not reported', 'not reported']);
    expect(statusWords('loopback_only_not_live_verified')).toBe('Loopback only not live verified');
    expect(statusWords(undefined)).toBe('Not reported');
  });

  it('words failures in the server words, and warns about local stage records only when the stages may have run', () => {
    const schema = validationFailure(
      new ApiError(422, 'Coding request failed schema validation.', { code: 'invalid_request', fields: [['body', 'constraints', 0, 'operator'], 'x'] }),
    );
    expect(schema).toEqual({
      text: 'Coding request failed schema validation. (invalid_request) Fields: constraints.0.operator.',
      uncertain: false,
      answered: true,
    });
    const gate = validationFailure(
      new ApiError(503, 'Coding Runtime is disabled; only non-production development is supported.', { code: 'runtime_disabled' }),
    );
    expect(gate.uncertain).toBe(false);
    const validator = validationFailure(new ApiError(503, 'Validator request failed or returned invalid JSON', { detail: 'Validator request failed or returned invalid JSON' }));
    expect(validator).toEqual({ text: 'Validator request failed or returned invalid JSON', uncertain: true, answered: true });
    expect(failureLead(validator)).toBe('The decision was not validated: Validator request failed or returned invalid JSON');
    const lost = validationFailure(new ApiError(0, 'Request timed out. Its outcome may still be pending; reload or retry the same instruction to check it.'));
    expect(lost.uncertain).toBe(true);
    expect(failureLead(lost)).toMatch(/^No readable answer arrived, so the outcome is not confirmed: Request timed out\./);
    expect(validationFailure(new ApiError(403, 'The operator kill switch has suspended new coding work.', { code: 'revoked' })).uncertain).toBe(false);
  });

  it('says why the submit button is disabled, in order', () => {
    const base = { capabilities: capabilities(), confirmed: true, form: FORM, problems: [] };
    expect(submitBlocker(base)).toBeNull();
    expect(submitBlocker({ ...base, capabilities: capabilities({ enabled: false }) })).toBe(
      'The server reports the Coding Runtime gate is off, so this validator route refuses requests.',
    );
    expect(submitBlocker({ ...base, form: EMPTY_FORM, problems: ['x'] })).toBe('Fill in the decision first.');
    expect(submitBlocker({ ...base, problems: ['x'] })).toBe('Fix the problems listed above first.');
    expect(submitBlocker({ ...base, confirmed: false })).toBe('Confirm that this is synthetic development data first.');
  });
});

describe('the decision validator panel (static renders)', () => {
  const panel = (props: Parameters<typeof SumScriptValidator>[0]) => renderToStaticMarkup(<SumScriptValidator {...props} />).replace(/<!-- -->/g, '');

  it('labels every field, states the synthetic-data rule and keeps an empty form from being sent', () => {
    const html = panel({ capabilities: capabilities() });
    expect(unlabelled(html)).toEqual([]);
    expect(html).not.toMatch(/<textarea[^>]*\saria-label=/);
    expect((html.match(/<(input|textarea)\b/g) ?? []).length).toBe(6);
    for (const label of ['Decision ID', 'Trace ID', 'Actors (JSON object)', 'Constraints (JSON array)', 'Context (JSON object)']) expect(html).toContain(`>${label}<`);
    expect(text(html)).toContain(SYNTHETIC_NOTE);
    expect(text(html)).toContain(CONFIRM_TEXT);
    expect(text(html)).toContain('Intent: TransferFunds , the only intent the validator supports.');
    expect(html).toMatch(
      new RegExp(`<button[^>]*disabled=""[^>]*type="submit"[^>]*aria-describedby="decision-validator-blocker"[^>]*>${SUBMIT_LABEL}</button>`),
    );
    expect(text(html)).toContain('Fill in the decision first.');
    // An untouched form lists no problems yet.
    expect(html).not.toContain('Fix these before submitting');
  });

  it('keeps the button disabled with its reason while the gate is off, the data is unconfirmed or the decision is invalid', () => {
    expect(text(panel({ capabilities: capabilities({ enabled: false }), initial: { form: FORM, confirmed: true } }))).toContain(
      'The server reports the Coding Runtime gate is off',
    );
    const unconfirmed = panel({ capabilities: capabilities(), initial: { form: FORM } });
    expect(unconfirmed).toMatch(disabledButton(SUBMIT_LABEL));
    expect(text(unconfirmed)).toContain('Confirm that this is synthetic development data first.');
    const invalid = panel({ capabilities: capabilities(), initial: { form: { ...FORM, context: 'nope' }, confirmed: true } });
    expect(invalid).toMatch(/<div id="decision-validator-problems" role="note"/);
    expect(text(invalid)).toContain('Fix these before submitting: Context: not valid JSON.');
    const ready = panel({ capabilities: capabilities(), initial: { form: FORM, confirmed: true } });
    expect(ready).not.toMatch(disabledButton(SUBMIT_LABEL));
    expect(ready).toMatch(/<input type="checkbox"[^>]*checked=""/);
  });

  it('shows "validated" as the local validator\'s confirmation in a neutral chip, never green, with live verification stated plainly', () => {
    const html = panel({ capabilities: capabilities(), initial: { form: FORM, confirmed: true, result: ANSWER } });
    expect(html).toContain(`<span class="inline-flex max-w-full items-center rounded border px-2 py-0.5 text-sm font-semibold ${chipTone.neutral}">${VALIDATED_LABEL}</span>`);
    expect(html).not.toMatch(/emerald|green-/);
    const words = text(html);
    expect(words).toContain('SUM-SCRIPT execution invoked no');
    expect(words).toContain('Canonical evidence no');
    expect(words).toContain('Live verified no');
    expect(words).toContain('Execution ID exec-1');
    expect(html).toContain(`data-digest="${CET}"`);
    expect(html).toMatch(/<h3 id="decision-validator-result" tabindex="-1"[^>]*>Result<\/h3>/);
    // The validator's stage data is inert text inside a <pre>.
    expect(html).not.toContain('<b>transfer</b>');
    expect(html).toMatch(/<pre class="[^"]*whitespace-pre-wrap[^"]*">[^<]*&lt;b&gt;transfer&lt;\/b&gt;/);
    // A server that does not say whether it is live verified is "not reported", never "yes".
    const unknown = panel({ capabilities: capabilities({ sumscript_validator: undefined }), initial: { result: ANSWER } });
    expect(text(unknown)).toContain('Live verified not reported');
  });

  it('shows a failure in the server words, with the local-records warning only for an open outcome', () => {
    const open = panel({
      capabilities: capabilities(),
      initial: { failure: { text: 'Validator request failed or returned invalid JSON', uncertain: true, answered: true } },
    });
    expect(open).toMatch(/<div role="alert"/);
    expect(text(open)).toContain('The decision was not validated: Validator request failed or returned invalid JSON');
    expect(text(open)).toContain(STAGE_RECORDS_NOTE);
    const definite = panel({
      capabilities: capabilities(),
      initial: { failure: { text: 'Coding request failed schema validation. (invalid_request)', uncertain: false, answered: true } },
    });
    expect(text(definite)).not.toContain(STAGE_RECORDS_NOTE);
    for (const html of [open, definite]) expect(html).not.toMatch(/emerald|green-/);
  });
});

describe('the Decision Validator page, its sidebar entry, title and route', () => {
  const page = (initial?: Parameters<typeof DecisionValidatorPage>[0]['initial']) =>
    renderToStaticMarkup(<DecisionValidatorPage initial={initial} />).replace(/<!-- -->/g, '');

  it('states the server status plainly, then shows the panel', () => {
    const html = page({ capabilities: capabilities({ blockers: [{ code: 'revoked', message: 'The operator kill switch has suspended new coding work.' }] }) });
    const words = text(html);
    expect(words).toContain(PAGE_INTRO);
    expect(words).toContain('Coding Runtime gate on (server setting)');
    expect(words).toContain('Decision validator Loopback only not live verified');
    expect(words).toContain('Live verified no');
    expect(words).toContain('Validator execute route called no');
    expect(words).toContain('The server reports: The operator kill switch has suspended new coding work.');
    expect(html).toMatch(/<h2 id="decision-validator-status"[^>]*>Server status<\/h2>/);
    expect(html).toContain(SUBMIT_LABEL);
    expect(html).not.toMatch(/<h1[ >]/);
    expect(text(page({ capabilities: capabilities({ enabled: false }) }))).toContain('Coding Runtime gate off (server setting): the validator route refuses requests');
    const loading = page();
    expect(text(loading)).toContain(STATUS_LOADING);
    expect(loading).not.toContain(SUBMIT_LABEL);
  });

  it('lists the page under Tools and records for builder accounts only, after the pinned links, and titles it', () => {
    const links = () =>
      [
        ...renderToStaticMarkup(
          <StaticRouter location="/developer-tools/decision-validator">
            <Sidebar collapsed={false} onToggleCollapse={vi.fn()} mobileOpen={false} onCloseMobile={vi.fn()} />
          </StaticRouter>,
        ).matchAll(/<a [^>]*href="([^"]+)"[^>]*>.*?<span class="truncate">([^<]+)<\/span><\/a>/g),
      ].map(([, href, name]) => `${name} ${href}`);
    const builder = links();
    expect(builder.slice(0, 8)).toEqual([
      'Task Workspace /tasks',
      'Projects /projects',
      'Builder Workspace /workspace',
      'Coding Runtime /coding',
      'Builder Studio /studio',
      'Dashboard /',
      'Today /today',
      'Code Editor /editor',
    ]);
    expect(builder).toContain('Decision Validator /developer-tools/decision-validator');
    expect(builder.indexOf('Decision Validator /developer-tools/decision-validator')).toBe(builder.indexOf('History /history') + 1);
    mockAuth.mockReturnValue({ user: { id: 'cand-1', role: 'candidate' }, logout: vi.fn() });
    expect(links()).toEqual(['Task Workspace /tasks', 'Settings /settings']);
    expect(pageTitleFor('/developer-tools/decision-validator')).toBe('Decision Validator');
  });

  it('adds a lazy route in the builder area and keeps /coding (and its ?task= and ?story=) as it was', () => {
    const app = source('App.tsx');
    expect(app).toContain("import('./pages/DecisionValidatorPage').then((m) => ({ default: m.DecisionValidatorPage }))");
    const builderArea = app.slice(app.indexOf('<Route element={<BuilderArea />}>'), app.indexOf('</Route>', app.indexOf('<Route element={<BuilderArea />}>')));
    expect(builderArea).toContain('<Route path="/developer-tools/decision-validator" element={<DecisionValidatorPage />} />');
    expect(builderArea).toContain('<Route path="/coding" element={<CodingPage />} />');
    expect(app).not.toContain('/coding/workspace');
    expect(app).not.toContain('/coding/:section');
  });

  it('uses the shared tones only: no raw status colours and no dark: variants in the rebuilt files', () => {
    for (const file of ['components/editor/SumScriptValidator.tsx', 'components/editor/sumscript.ts', 'pages/DecisionValidatorPage.tsx']) {
      const code = source(file);
      expect(code).not.toMatch(/(?<![\w-])(?:bg|text|border)-(?:rose|amber|indigo|emerald|green|red)-\d/);
      expect(code).not.toMatch(/(?<![\w-])dark:/);
    }
  });
});
