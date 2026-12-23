// WS15 step A, frontend S-4.1 (architecture A-16): the spec service over stubbed fetch (request
// keys on creating writes, expected_revision on state changes, the 155 s model-draft deadline),
// the labels and their tones, the pure editing rules and the story board rules. No server, no
// model and no browser here; the panel's static renders are in src/specPanel.test.tsx.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, setApiBaseUrl } from './services/api';
import {
  DRAFTING_UNKNOWN,
  EVENTS_PAGE,
  MODEL_DRAFT_TIMEOUT_MS,
  TRACK_CHANGE_NOT_FOUND,
  conflictRevision,
  createDraft,
  createSpec,
  createTemplate,
  decide,
  editDraft,
  errorFields,
  errorRefs,
  getConfig,
  getSpecForTask,
  getTriage,
  getVersion,
  latestTrackChange,
  listEvents,
  listVersions,
  modelDraft,
  normalizeConfig,
  normalizeState,
  normalizeTriage,
  normalizeVersion,
  patchSpec,
  prefill,
  propose,
  readiness,
  specAnswerDefinite,
  stateMarkdown,
  triage,
} from './services/specs';
import {
  APPROVED_MODEL_ORIGIN,
  ORIGIN_LABELS,
  SELF_APPROVED_LABEL,
  STALENESS_NOT_REPORTED,
  STALE_LABEL,
  TRACK_LABELS,
  VERSION_STATUS_LABELS,
  approvalIncomplete,
  countsAsApproved,
  decisionOffered,
  incompleteApprovalLabel,
  originLabel,
  requiredRolesRule,
  requiredRolesText,
  stillNeedsText,
  storyStatus,
  trackLabel,
  verdictTone,
  versionChips,
  versionStatus,
  viewerRole,
} from './components/specs/labels';
import {
  addItem,
  canAdd,
  DOCUMENT_FIELDS,
  documentProblems,
  idsInUse,
  listKey,
  moveDown,
  moveUp,
  newItem,
  nextFreeId,
  nextStoryKey,
  normalizeDocument,
  parseRefs,
  plannedPathProblem,
  REASON_CONTROL_TEXT,
  REASON_LENGTH_TEXT,
  reasonProblem,
  removeItem,
  type ItemsField,
} from './components/specs/editing';
import {
  NO_WAVE_TITLE,
  boardWaves,
  dependencyNotAcceptedText,
  domId,
  startBlockers,
  storyRowText,
  storyRunPath,
  storyStatuses,
} from './components/specs/board';
import { READINESS_VERDICTS, STORY_STATUSES, VERSION_STATUSES, type StoryEntry, type StorySetView } from './types/specs';

const API = 'http://spec-api.test/api/v1';
const SHA = 'a'.repeat(64);
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
type Init = RequestInit & { headers: Headers };
const fetchStub = (...answers: (() => Response | Promise<Response>)[]) => {
  const queue = [...answers];
  return vi.fn((_url: string, _init?: RequestInit) => {
    const next = queue.length > 1 ? queue.shift()! : queue[0];
    return Promise.resolve().then(next);
  });
};
const sent = (fetcher: ReturnType<typeof fetchStub>, index = 0) => {
  const [url, init] = fetcher.mock.calls[index] as [string, Init];
  return {
    url,
    method: init.method ?? 'GET',
    key: init.headers.get('Idempotency-Key'),
    body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
  };
};
const offline = () => Promise.reject(new TypeError('offline'));

const versionJson = (overrides: Record<string, unknown> = {}) => ({
  id: 'ver-1',
  spec_id: 'spec-1',
  kind: 'requirements',
  epic_key: '',
  version: 1,
  status: 'draft',
  origin: 'template',
  provider: null,
  content_sha256: SHA,
  revision: 1,
  stale: false,
  stale_reasons: [],
  lint: { errors: 0, warnings: 1 },
  required_roles: ['editor'],
  approvals: [],
  author_ids: ['owner-1'],
  created_by: 'owner-1',
  created_at: '2026-12-23T09:00:00Z',
  updated_at: '2026-12-23T09:00:00Z',
  ...overrides,
});
const stateJson = (specId = 'spec-1', revision = 1) => ({
  schema_version: 'spec-state/1.0',
  as_of: '2026-12-23T09:00:00Z',
  task: { id: 'task-1', title: 'Calculator', plan_approved: true, plan_sha256: SHA },
  spec: { id: specId, task_id: 'task-1', track: 'light', status: 'active', revision, triage_id: 'tri-1', task_plan_sha256: SHA, plan_current: true },
  track: 'light',
  triage: { spec_decision: null, latest: null },
  artifacts: [],
  story_sets: [],
  next_actions: ['Draft the requirements.'],
  counts: { artifacts: 0, approved: 0, stale: 0, awaiting_approval: 0, drafts: 0, stories: 0, stories_by_status: {} },
  model_call_estimate: { full: 5, light: 2, epics: null, epics_assumed: true, basis: 'One model call per AI draft.' },
});
const requirementsDoc = () =>
  normalizeDocument('requirements', {
    summary: 'Calculator',
    requirements: [
      { id: 'REQ-1', pattern: 'ubiquitous', text: 'The calculator shall add.', priority: 'must' },
      { id: 'REQ-2', pattern: 'ubiquitous', text: 'The calculator shall subtract.', priority: 'must' },
      { id: 'REQ-3', pattern: 'ubiquitous', text: 'The calculator shall divide.', priority: 'should' },
    ],
  });

beforeEach(() => setApiBaseUrl(API));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setApiBaseUrl('');
});

describe('spec service: creating writes carry an Idempotency-Key (S-4.1 AC-1)', () => {
  it('sends one on POST /specs, the person draft, the template draft and the model draft', async () => {
    const fetcher = fetchStub(
      () => json(stateJson('spec-keys'), 201),
      () => json(versionJson({ origin: 'person' }), 201),
      () => json(versionJson(), 201),
      () => json({ attempt: { id: 'att-1', status: 'succeeded', text: 'Stored.' }, artifact: versionJson({ origin: 'model' }) }, 201),
    );
    vi.stubGlobal('fetch', fetcher);
    const state = await createSpec({ task_id: 'task-keys', track: 'light', triage_id: 'tri-1' });
    expect(state.spec.id).toBe('spec-keys');
    const ref = { id: 'spec-keys', revision: 2 };
    await createDraft(ref, { kind: 'requirements', content: requirementsDoc() });
    await createTemplate(ref, { kind: 'stories' });
    const draft = await modelDraft(ref, { kind: 'requirements', focus: '  ' });
    expect(draft.attempt.status).toBe('succeeded');
    expect(draft.artifact?.origin).toBe('model');

    const requests = fetcher.mock.calls.map((_, index) => sent(fetcher, index));
    expect(requests.map(({ method, url }) => `${method} ${url}`)).toEqual([
      `POST ${API}/specs`,
      `POST ${API}/specs/spec-keys/artifacts`,
      `POST ${API}/specs/spec-keys/artifacts/template`,
      `POST ${API}/specs/spec-keys/drafts`,
    ]);
    for (const request of requests) expect(request.key).toMatch(/^[A-Za-z0-9_.:-]{8,80}$/);
    expect(new Set(requests.map((request) => request.key)).size).toBe(4);
    expect(requests[0].body).toEqual({ task_id: 'task-keys', track: 'light', triage_id: 'tri-1' });
    expect(requests[1].body).toMatchObject({ kind: 'requirements', epic_key: '', content: { schema_version: 'spec-requirements/1.0' } });
    expect(requests[2].body).toEqual({ kind: 'stories', epic_key: '' });
    // A blank focus note is not sent; no expected_revision on creating writes.
    expect(requests[3].body).toEqual({ kind: 'requirements', epic_key: '' });
  });

  it('keeps the key after a lost answer or a non-final 5xx and starts a new one after a definite answer', async () => {
    const fetcher = fetchStub(
      offline,
      () => json({ detail: 'Internal Server Error' }, 500),
      () => json(versionJson(), 200),
      () => json({ detail: 'A draft of this artifact already exists.', code: 'draft_exists' }, 409),
      () => json(versionJson(), 201),
    );
    vi.stubGlobal('fetch', fetcher);
    const ref = { id: 'spec-retry', revision: 3 };
    await expect(createTemplate(ref, { kind: 'requirements' })).rejects.toMatchObject({ status: 0 });
    await expect(createTemplate(ref, { kind: 'requirements' })).rejects.toMatchObject({ status: 500 });
    await createTemplate(ref, { kind: 'requirements' });
    await expect(createTemplate(ref, { kind: 'requirements' })).rejects.toMatchObject({ status: 409 });
    await createTemplate(ref, { kind: 'requirements' });
    const keys = fetcher.mock.calls.map((_, index) => sent(fetcher, index).key);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).toBe(keys[0]);
    // After the 200 the key is done; after the 409 too.
    expect(keys[3]).not.toBe(keys[2]);
    expect(keys[4]).not.toBe(keys[3]);
  });

  it('starts a new key once the spec revision changed, and keys another request apart', async () => {
    const fetcher = vi.fn(offline);
    vi.stubGlobal('fetch', fetcher);
    await createTemplate({ id: 'spec-identity', revision: 1 }, { kind: 'requirements' }).catch(() => null);
    await createTemplate({ id: 'spec-identity', revision: 1 }, { kind: 'requirements' }).catch(() => null);
    await createTemplate({ id: 'spec-identity', revision: 2 }, { kind: 'requirements' }).catch(() => null);
    await createTemplate({ id: 'spec-identity', revision: 1 }, { kind: 'stories' }).catch(() => null);
    const keys = fetcher.mock.calls.map((_, index) => sent(fetcher as never, index).key);
    expect(keys[1]).toBe(keys[0]);
    expect(new Set([keys[0], keys[2], keys[3]]).size).toBe(3);
  });

  it('keeps a model draft key while its attempt is still running, so asking again reads the stored result', async () => {
    const fetcher = fetchStub(
      () => json({ attempt: { id: 'att-run', status: 'running', text: 'The AI draft is running.' }, artifact: null }, 200),
      () => json({ attempt: { id: 'att-run', status: 'succeeded' }, artifact: versionJson({ origin: 'model' }) }, 200),
      () => json({ attempt: { id: 'att-2', status: 'failed', error_code: 'invalid_output' }, artifact: null }, 201),
    );
    vi.stubGlobal('fetch', fetcher);
    const ref = { id: 'spec-running', revision: 4 };
    expect((await modelDraft(ref, { kind: 'requirements' })).attempt.status).toBe('running');
    expect((await modelDraft(ref, { kind: 'requirements' })).attempt.status).toBe('succeeded');
    await modelDraft(ref, { kind: 'requirements' });
    const keys = fetcher.mock.calls.map((_, index) => sent(fetcher, index).key);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  it.each([
    { status: 409, code: 'revision_conflict', definite: true },
    { status: 429, code: 'spec_budget_exhausted', definite: true },
    { status: 503, code: 'feature_disabled', definite: true },
    { status: 503, code: 'spec_drafting_off', definite: true },
    { status: 503, code: 'paid_tier_required', definite: true },
    { status: 503, code: 'storage_unavailable', definite: false },
    { status: 500, code: '', definite: false },
  ])('treats a $status answer with code "$code" as definite: $definite', ({ status, code, definite }) => {
    const body = code ? { detail: 'Refused.', code } : { detail: 'Internal Server Error' };
    expect(specAnswerDefinite(new ApiError(status, body.detail, body))).toBe(definite);
  });

  it('reads the current revision and refs a refusal names, and nothing from other errors', () => {
    expect(conflictRevision(new ApiError(409, 'x', { code: 'revision_conflict', current_revision: 5 }))).toBe(5);
    expect(conflictRevision(new TypeError('offline'))).toBeNull();
    expect(errorRefs(new ApiError(409, 'x', { code: 'ears_errors', refs: ['REQ-2', 'S-1.1/AC-1', 3] }))).toEqual(['REQ-2', 'S-1.1/AC-1']);
    expect(errorFields(new ApiError(422, 'x', { code: 'spec_document_invalid', fields: [['content', 'stories', 1, 'key'], 'bad', [{}]] }))).toEqual([
      'stories.1.key',
    ]);
    expect(errorFields(new TypeError('offline'))).toEqual([]);
    expect(specAnswerDefinite(new TypeError('offline'))).toBe(false);
  });

  it('sends no Idempotency-Key to POST /triage (the route reads none) and records an override with its reason', async () => {
    const fetcher = fetchStub(() =>
      json({ id: 'tri-2', task_id: 'task-1', rule_track: 'direct', final_track: 'light', decided_by: 'user', options: ['direct', 'light', 'full'] }, 201),
    );
    vi.stubGlobal('fetch', fetcher);
    const decision = await triage('task-1', { track: 'light', reason: 'Two modules change.' });
    expect(decision).toMatchObject({ id: 'tri-2', final_track: 'light', decided_by: 'user' });
    const request = sent(fetcher);
    expect(`${request.method} ${request.url}`).toBe(`POST ${API}/specs/triage`);
    expect(request.key).toBeNull();
    expect(request.body).toEqual({ task_id: 'task-1', override: { track: 'light', reason: 'Two modules change.' } });
  });
});

describe('spec service: state changes send expected_revision (S-4.1 AC-1)', () => {
  it('sends the spec revision on PATCH /specs/{id} and the version revision on edit and propose', async () => {
    const fetcher = fetchStub(
      () => json(stateJson('spec-cas', 8)),
      () => json(versionJson({ revision: 4 })),
      () => json(versionJson({ status: 'proposed', revision: 5 })),
    );
    vi.stubGlobal('fetch', fetcher);
    await patchSpec({ id: 'spec-cas', revision: 7 }, { track: 'full', reason: 'Needs an architecture.' });
    const content = requirementsDoc();
    await editDraft('spec-cas', { id: 'ver-1', revision: 3 }, content);
    await propose('spec-cas', { id: 'ver-1', revision: 4 });
    const [patched, edited, proposed] = [0, 1, 2].map((index) => sent(fetcher, index));
    expect(`${patched.method} ${patched.url}`).toBe(`PATCH ${API}/specs/spec-cas`);
    expect(patched.body).toEqual({ expected_revision: 7, reason: 'Needs an architecture.', track: 'full' });
    expect(`${edited.method} ${edited.url}`).toBe(`PATCH ${API}/specs/spec-cas/artifacts/ver-1`);
    expect(edited.body).toEqual({ expected_revision: 3, content });
    expect(`${proposed.method} ${proposed.url}`).toBe(`POST ${API}/specs/spec-cas/artifacts/ver-1/propose`);
    expect(proposed.body).toEqual({ expected_revision: 4 });
    // State changes are not creating writes: no request key.
    expect([patched.key, edited.key, proposed.key]).toEqual([null, null, null]);
  });

  it('reactivates an abandoned spec with PATCH, the spec revision, the status and the reason only', async () => {
    const fetcher = fetchStub(() => json(stateJson('spec-back', 9)));
    vi.stubGlobal('fetch', fetcher);
    const state = await patchSpec({ id: 'spec-back', revision: 8 }, { status: 'active', reason: 'The work resumes this sprint.' });
    expect(state.spec.revision).toBe(9);
    const request = sent(fetcher);
    expect(`${request.method} ${request.url}`).toBe(`PATCH ${API}/specs/spec-back`);
    expect(request.body).toEqual({ expected_revision: 8, reason: 'The work resumes this sprint.', status: 'active' });
    expect(request.key).toBeNull();
  });

  it('pins a decision by the version sha256 and sends nothing else the server would refuse', async () => {
    const fetcher = fetchStub(() => json(versionJson({ status: 'approved', revision: 6 })));
    vi.stubGlobal('fetch', fetcher);
    await decide('spec-cas', { id: 'ver-1', content_sha256: SHA }, 'approve', '   ');
    await decide('spec-cas', { id: 'ver-1', content_sha256: SHA }, 'reject', ' Out of scope. ');
    expect(sent(fetcher, 0).body).toEqual({ sha256: SHA, decision: 'approve' });
    expect(sent(fetcher, 1).body).toEqual({ sha256: SHA, decision: 'reject', note: 'Out of scope.' });
    expect(sent(fetcher, 0).url).toBe(`${API}/specs/spec-cas/artifacts/ver-1/decision`);
  });
});

describe('spec service: the 155 s model-draft deadline (S-4.1 AC-1)', () => {
  it('gives a model draft 155 s instead of the 15 s default', async () => {
    expect(MODEL_DRAFT_TIMEOUT_MS).toBe(155000);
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
    const outcome = modelDraft({ id: 'spec-slow', revision: 1 }, { kind: 'requirements' }).catch((error) => error);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());
    vi.advanceTimersByTime(15001);
    expect(signal?.aborted).toBe(false);
    vi.advanceTimersByTime(155000 - 15001);
    expect(signal?.aborted).toBe(true);
    expect(await outcome).toMatchObject({ status: 0, message: expect.stringContaining('timed out') });
  });

  it('keeps the 15 s default for a template draft', async () => {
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
    const outcome = createTemplate({ id: 'spec-quick', revision: 1 }, { kind: 'requirements' }).catch((error) => error);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());
    vi.advanceTimersByTime(15001);
    expect(signal?.aborted).toBe(true);
    expect(await outcome).toMatchObject({ status: 0 });
  });
});

describe('spec service: reads and tolerant readers', () => {
  it('reads the config, triage, spec, versions, readiness, prefill and the Markdown state at their routes', async () => {
    const fetcher = fetchStub(
      () => json({ enabled: true, drafting: { available: false, reason: { code: 'spec_drafting_off', text: 'Model drafting is off on this server. Use a template draft.' }, budget_remaining: 0 }, packet: { soft: 6000, hard: 12000 }, rules_version: '2026-12-22.1' }),
      () => json({ latest: null, history: [] }),
      () => json({ spec: null }),
      () => json({ versions: [versionJson(), { id: 'broken' }] }),
      () => json(versionJson({ markdown: '# Requirements\n', content: { summary: 'x' } })),
      () => json({ verdict: 'PASS', findings: [], waves: { by_story: { 'S-1.1': 1 }, order: [['S-1.1']], external: [], cycle: [] } }),
      () => json({ task_id: 'task-1', story_key: 'S-1.1', goal: 'Story S-1.1', write_paths: ['calculator.py'], blockers: [{ code: 'spec_stale', text: 'The spec is stale.' }] }),
      () => new Response('# Spec state\n', { status: 200, headers: { 'Content-Type': 'text/markdown' } }),
    );
    vi.stubGlobal('fetch', fetcher);
    const config = await getConfig();
    expect(config.drafting).toEqual({ available: false, reason: { code: 'spec_drafting_off', text: 'Model drafting is off on this server. Use a template draft.' }, budget_remaining: 0 });
    expect(config.packet).toEqual({ soft: 6000, hard: 12000 });
    expect(await getTriage('task-1')).toEqual({ latest: null, history: [] });
    expect(await getSpecForTask('task-1')).toBeNull();
    expect((await listVersions('spec-1', { kind: 'requirements', epic_key: '' })).map((item) => item.id)).toEqual(['ver-1']);
    const view = await getVersion('spec-1', 'ver-1');
    expect(view.markdown).toBe('# Requirements\n');
    expect((await readiness('spec-1', 'E-1')).verdict).toBe('PASS');
    expect((await prefill('spec-1', 'S-1.1')).blockers).toEqual([{ code: 'spec_stale', text: 'The spec is stale.' }]);
    expect(await stateMarkdown('spec-1')).toBe('# Spec state\n');
    const urls = fetcher.mock.calls.map(([url]) => url);
    expect(urls).toEqual([
      `${API}/specs/config`,
      `${API}/specs/triage?task_id=task-1`,
      `${API}/specs?task_id=task-1`,
      `${API}/specs/spec-1/artifacts?kind=requirements&epic_key=`,
      `${API}/specs/spec-1/artifacts/ver-1`,
      `${API}/specs/spec-1/readiness?epic_key=E-1`,
      `${API}/specs/spec-1/stories/S-1.1/prefill`,
      `${API}/specs/spec-1/state?format=markdown`,
    ]);
    expect((fetcher.mock.calls[7][1] as Init).headers.get('Accept')).toBe('text/markdown');
  });

  it('never reads a missing value as available, approved or fresh: a missing stale flag is null (not reported), never false', () => {
    expect(normalizeConfig({})).toEqual({
      enabled: false,
      drafting: { available: false, reason: { code: 'not_reported', text: DRAFTING_UNKNOWN }, budget_remaining: null },
      packet: { soft: null, hard: null },
      rules_version: null,
    });
    // A reason wins over a stray "available".
    expect(normalizeConfig({ drafting: { available: true, reason: { code: 'x', text: 'Off.' } } }).drafting.available).toBe(false);
    expect(normalizeConfig({ drafting: { available: true, reason: null } }).drafting).toMatchObject({ available: true, reason: null });
    const version = normalizeVersion({ id: 'v', kind: 'stories' });
    expect(version).toMatchObject({
      status: 'unknown',
      stale: null,
      approvals: [],
      required_roles: [],
      approval_complete: null,
      missing_roles: [],
      approval_label: null,
      lint: { errors: 0, warnings: 0 },
    });
    // Only a boolean is the server's staleness; anything else is not reported.
    expect(normalizeVersion({ id: 'v', kind: 'stories', stale: 'yes' })?.stale).toBeNull();
    expect(normalizeVersion({ id: 'v', kind: 'stories', stale: false })?.stale).toBe(false);
    expect(normalizeVersion({ id: 'v', kind: 'stories', stale: true })?.stale).toBe(true);
    expect(normalizeVersion({ id: 'v', kind: 'poem' })).toBeNull();
    expect(normalizeState({ spec: {} })).toBeNull();
    const state = normalizeState({ spec: { id: 'spec-1', track: 'full' }, artifacts: [{ kind: 'requirements', latest: { id: 'x' } }] });
    expect(state).toMatchObject({
      track: 'full',
      artifacts: [],
      story_sets: [],
      next_actions: [],
      task: { plan_approved: false },
      triage: { conflicts_with_spec: false },
    });
  });

  it('reads the D-A11 approval fields, the D-A12 label and the B14 triage flag as the server sent them', () => {
    const incomplete = normalizeVersion(
      versionJson({ status: 'approved', required_roles: ['editor', 'mentor'], approval_complete: false, missing_roles: ['mentor', 7] }),
    );
    expect(incomplete).toMatchObject({ approval_complete: false, missing_roles: ['mentor'], approval_label: null });
    const sole = normalizeVersion(
      versionJson({
        status: 'approved',
        approval_complete: true,
        approval_label: 'Approved by the mentor, who is also the only task editor (not independent review)',
      }),
    );
    expect(sole?.approval_label).toBe('Approved by the mentor, who is also the only task editor (not independent review)');
    expect(normalizeVersion(versionJson({ approval_label: '  ' }))?.approval_label).toBeNull();
    const state = normalizeState({ ...stateJson(), triage: { spec_decision: null, latest: null, conflicts_with_spec: true } });
    expect(state?.triage.conflicts_with_spec).toBe(true);
    expect(normalizeState({ ...stateJson(), triage: { conflicts_with_spec: 'yes' } })?.triage.conflicts_with_spec).toBe(false);
  });

  it('reads one page of spec events and finds the newest track change across pages (FE-3)', async () => {
    const page = (from: number, size: number, changes: Record<number, string> = {}) =>
      Array.from({ length: size }, (_, index) => {
        const seq = from + index;
        return changes[seq]
          ? { seq, action: 'track_changed', actor_id: `user-${seq}`, data: { from: 'light', to: 'full', reason: changes[seq] }, created_at: '2026-12-23T10:00:00Z' }
          : { seq, action: 'artifact_edited', actor_id: 'owner-1', data: { artifact_id: 'a' }, created_at: null };
      });
    const fetcher = fetchStub(
      () => json({ events: page(1, EVENTS_PAGE, { 5: 'Needs an architecture.' }) }),
      () => json({ events: [...page(201, 3, { 202: 'Back to the full track.' }), { seq: 'x' }] }),
    );
    vi.stubGlobal('fetch', fetcher);
    expect(await latestTrackChange('spec-1')).toEqual({
      actor_id: 'user-202',
      from: 'light',
      to: 'full',
      reason: 'Back to the full track.',
      at: '2026-12-23T10:00:00Z',
    });
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      `${API}/specs/spec-1/events?after_seq=0&limit=200`,
      `${API}/specs/spec-1/events?after_seq=200&limit=200`,
    ]);
    expect(fetcher.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true);

    vi.stubGlobal('fetch', fetchStub(() => json({ events: page(1, 4) })));
    expect(await latestTrackChange('spec-2')).toBeNull();
    expect((await listEvents('spec-2')).map((event) => event.action)).toEqual(Array(4).fill('artifact_edited'));
    // Pages that do not advance (or never end) are not read forever, and nothing is guessed.
    vi.stubGlobal('fetch', fetchStub(() => json({ events: page(1, EVENTS_PAGE) })));
    await expect(latestTrackChange('spec-3')).rejects.toThrow(TRACK_CHANGE_NOT_FOUND);
  });

  it('keeps the rule track first in the options and never calls a decision a person made without saying so', () => {
    const decision = normalizeTriage({ id: 't', rule_track: 'full', final_track: 'full', options: ['light'], question: 'yes' });
    expect(decision?.options).toEqual(['full', 'direct', 'light']);
    expect(decision?.question).toBe(false);
    expect(decision?.decided_by).toBe('rules');
    expect(normalizeTriage({ rule_track: 'full' })).toBeNull();
  });
});

describe('labels (S-4.1 AC-2)', () => {
  it('gives the success tone only to the accepted story status', () => {
    for (const status of STORY_STATUSES) expect(storyStatus(status).tone === 'success').toBe(status === 'accepted');
    expect(storyStatus('accepted')).toEqual({ label: 'Accepted', tone: 'success' });
    expect(storyStatus('mystery_state')).toEqual({ label: 'Mystery state', tone: 'neutral' });
    // Nothing else in the Spec tab is green: no version status, chip or readiness verdict.
    for (const status of VERSION_STATUSES) {
      const approvals = [{ user_id: 'u', role: 'editor', decision: 'approve', sha256: SHA, self_authored: false, note: null, at: null }];
      for (const chip of versionChips({ status, approvals, stale: true })) expect(chip.tone).not.toBe('success');
    }
    for (const verdict of [...READINESS_VERDICTS, 'unknown']) expect(verdictTone(verdict)).not.toBe('success');
  });

  it('uses the A-16 words for tracks, statuses and origins', () => {
    expect(TRACK_LABELS).toEqual({
      direct: 'Direct — one agent, no spec',
      light: 'Light spec — one short spec and a few focused runs',
      full: 'Full spec — requirements, architecture and stories',
    });
    expect(trackLabel('sideways')).toBe('Sideways');
    expect(Object.values(VERSION_STATUS_LABELS)).toEqual(['Draft', 'Waiting for approval', 'Approved', 'Rejected', 'Superseded']);
    expect(STALE_LABEL).toBe('Stale — an earlier step changed');
    const approve = (selfAuthored: boolean, role = 'editor') => ({ user_id: role, role, decision: 'approve', sha256: SHA, self_authored: selfAuthored, note: null, at: null });
    expect(versionStatus({ status: 'approved', approvals: [approve(true)] })).toEqual({ label: SELF_APPROVED_LABEL, tone: 'warning' });
    expect(SELF_APPROVED_LABEL).toBe('Approved by its author (not independent review)');
    // A mentor who did not write it reviewed it independently.
    expect(versionStatus({ status: 'approved', approvals: [approve(true), approve(false, 'mentor')] }).label).toBe('Approved');
    expect(versionStatus({ status: 'proposed', approvals: [] })).toEqual({ label: 'Waiting for approval', tone: 'warning' });
    expect(versionChips({ status: 'draft', approvals: [], stale: true }).map((chip) => chip.label)).toEqual(['Draft', STALE_LABEL]);
    expect(ORIGIN_LABELS).toEqual({
      template: 'Template',
      model: 'AI draft — not approved',
      double: 'AI draft (offline test double)',
      person: 'Written by a person',
    });
    expect(originLabel({ origin: 'model', provider: 'gemini', status: 'draft' })).toBe('AI draft — not approved');
    expect(originLabel({ origin: 'model', provider: 'offline-test-double', status: 'approved' })).toBe('AI draft (offline test double)');
    expect(originLabel({ origin: 'model', provider: 'gemini', status: 'approved' })).toBe(APPROVED_MODEL_ORIGIN);
    expect(originLabel({ origin: 'template', provider: null, status: 'draft' })).toBe('Template');
    expect(originLabel({ origin: 'person', provider: null, status: 'draft' })).toBe('Written by a person');
  });

  it('labels a changed story amber and never accepted (D-A13), and a missing stale flag as not reported (FE-6)', () => {
    expect(storyStatus('changed_since_accepted')).toEqual({ label: 'Changed since accepted — run it again', tone: 'warning' });
    expect(STORY_STATUSES).toContain('changed_since_accepted');
    expect(versionChips({ status: 'approved', approvals: [], stale: null })).toEqual([
      { label: 'Approved', tone: 'neutral' },
      { label: STALENESS_NOT_REPORTED, tone: 'neutral' },
    ]);
    expect(STALENESS_NOT_REPORTED).toBe('Staleness not reported');
    expect(versionChips({ status: 'approved', approvals: [], stale: false }).map((chip) => chip.label)).toEqual(['Approved']);
  });

  it('labels an approved but incomplete version amber with what it still needs, and the server label of D-A12', () => {
    const editorOnly = { status: 'approved', approvals: [], required_roles: ['editor', 'mentor'], approval_complete: false, missing_roles: ['mentor'] };
    expect(versionStatus(editorOnly)).toEqual({ label: "Approved by a task editor — still needs the mentor's approval", tone: 'warning' });
    // Covered roles are the server's (required minus missing), never read from the recorded role names.
    expect(incompleteApprovalLabel({ required_roles: ['editor', 'mentor'], missing_roles: ['editor'] })).toBe(
      "Approved by the mentor — still needs a task editor's approval",
    );
    expect(incompleteApprovalLabel({ required_roles: ['editor', 'mentor'], missing_roles: ['editor', 'mentor'] })).toBe(
      "Approved — still needs a task editor's and the mentor's approval",
    );
    expect(stillNeedsText(['mentor', 'editor'])).toBe("a task editor's and the mentor's approval");
    // false means incomplete only on an approved version: the server sends false for every other status.
    expect(approvalIncomplete({ status: 'proposed', approval_complete: false })).toBe(false);
    expect(approvalIncomplete(editorOnly)).toBe(true);
    expect(countsAsApproved(editorOnly)).toBe(false);
    expect(countsAsApproved({ status: 'approved', approval_complete: true })).toBe(true);
    // A server that does not report completeness: its stored status stands.
    expect(countsAsApproved({ status: 'approved', approval_complete: null })).toBe(true);
    expect(countsAsApproved({ status: 'approved' })).toBe(true);
    const sole = 'Approved by the mentor, who is also the only task editor (not independent review)';
    expect(versionStatus({ status: 'approved', approvals: [], approval_complete: true, approval_label: sole })).toEqual({ label: sole, tone: 'warning' });
    for (const status of [editorOnly, { status: 'approved', approvals: [], approval_label: sole }]) expect(versionStatus(status).tone).not.toBe('success');
  });

  it('says who a version needs only while it waits, and words the rule for a decided version (FE-2)', () => {
    expect(requiredRolesText(['editor', 'mentor'])).toBe('Needs approval by a task editor and the task mentor.');
    expect(requiredRolesRule(['editor', 'mentor'])).toBe('Required approvers: a task editor and the task mentor.');
    expect(requiredRolesRule(['editor'])).toBe('Required approvers: a task editor.');
  });

  it('offers a decision as the server would accept it: the mentor role first (D-A12), a missing role only (D-A11), never twice', () => {
    const approve = (user: string, role: string) => ({ user_id: user, role, decision: 'approve', sha256: SHA, self_authored: false, note: null, at: null });
    const both = { required_roles: ['editor', 'mentor'] };
    expect(viewerRole(both, { canEdit: true, isMentor: true })).toBe('mentor');
    expect(viewerRole({ required_roles: ['editor'] }, { canEdit: true, isMentor: true })).toBe('editor');
    expect(viewerRole({ required_roles: ['editor'] }, { canEdit: false, isMentor: true })).toBeNull();
    expect(decisionOffered({ status: 'proposed', approvals: [] }, 'u', 'editor')).toBe(true);
    expect(decisionOffered({ status: 'proposed', approvals: [approve('u', 'editor')] }, 'u', 'editor')).toBe(false);
    expect(decisionOffered({ status: 'proposed', approvals: [] }, 'u', null)).toBe(false);
    const incomplete = { status: 'approved', approvals: [approve('owner', 'editor')], approval_complete: false, missing_roles: ['mentor'], ...both };
    expect(decisionOffered(incomplete, 'mentor', 'mentor')).toBe(true);
    expect(decisionOffered(incomplete, 'other-editor', 'editor')).toBe(false);
    expect(decisionOffered(incomplete, 'owner', 'mentor')).toBe(false);
    expect(decisionOffered({ ...incomplete, approval_complete: true }, 'mentor', 'mentor')).toBe(false);
    for (const status of ['draft', 'rejected', 'superseded']) expect(decisionOffered({ status, approvals: [] }, 'u', 'editor')).toBe(false);
  });
});

describe('editing (S-4.1 AC-3)', () => {
  it('adds, removes and reorders items without changing the original list', () => {
    const items: readonly string[] = ['a', 'b', 'c'];
    expect(addItem(items, 'd')).toEqual(['a', 'b', 'c', 'd']);
    expect(addItem(items, 'd', 3)).toEqual(['a', 'b', 'c']);
    expect(removeItem(items, 1)).toEqual(['a', 'c']);
    expect(removeItem(items, 5)).toEqual(['a', 'b', 'c']);
    expect(moveUp(items, 2)).toEqual(['a', 'c', 'b']);
    expect(moveUp(items, 0)).toEqual(['a', 'b', 'c']);
    expect(moveDown(items, 0)).toEqual(['b', 'a', 'c']);
    expect(moveDown(items, 2)).toEqual(['a', 'b', 'c']);
    expect(items).toEqual(['a', 'b', 'c']);
    expect(canAdd(['x'], 1)).toBe(false);
    expect(canAdd([], 1)).toBe(true);
  });

  it('gives the next free id one above every id in use or reserved, so removed ids are never reused', () => {
    expect(nextFreeId('requirement', [])).toBe('REQ-1');
    expect(nextFreeId('requirement', ['REQ-1', 'REQ-2', 'REQ-3'])).toBe('REQ-4');
    // REQ-3 was removed in this edit: it stays reserved, so the new item is REQ-4, not REQ-3.
    expect(nextFreeId('requirement', ['REQ-1', 'REQ-2'], ['REQ-1', 'REQ-2', 'REQ-3'])).toBe('REQ-4');
    // A gap (REQ-2 removed) is not filled while a higher number is free.
    expect(nextFreeId('requirement', ['REQ-1', 'REQ-3'], ['REQ-2'])).toBe('REQ-4');
    // Other forms and malformed ids are not this list's numbers.
    expect(nextFreeId('requirement', ['INV-7', 'REQ-07', 'REQ-1000', 'REQ-x'])).toBe('REQ-1');
    // Only when the top of the range is taken: the lowest number never used here.
    expect(nextFreeId('acceptance', ['AC-9'])).toBe('AC-1');
    expect(nextFreeId('acceptance', ['AC-9', 'AC-1'], ['AC-2'])).toBe('AC-3');
    expect(nextFreeId('acceptance', ['AC-1', 'AC-2', 'AC-3', 'AC-4', 'AC-5', 'AC-6', 'AC-7', 'AC-8', 'AC-9'])).toBeNull();
    expect(nextStoryKey('E-2', ['S-2.1', 'S-2.2', 'S-1.9'])).toBe('S-2.3');
    expect(nextStoryKey('', ['S-1.1'], ['S-1.4'])).toBe('S-1.5');
  });

  it('keeps every id of the version reserved while editing, per list, with acceptance criteria per story', () => {
    const doc = normalizeDocument(
      'stories',
      {
        stories: [
          { key: 'S-1.1', title: 'Add', acceptance: [{ id: 'AC-1' }, { id: 'AC-2' }] },
          { key: 'S-1.2', title: 'Subtract', acceptance: [{ id: 'AC-1' }] },
        ],
        dropped: [{ key: 'S-1.3', reason: 'Merged into S-1.1.' }],
      },
      '',
    );
    const reserved = idsInUse('stories', doc);
    expect(reserved).toEqual({
      stories: ['S-1.1', 'S-1.2', 'S-1.3'],
      'stories/S-1.1/acceptance': ['AC-1', 'AC-2'],
      'stories/S-1.2/acceptance': ['AC-1'],
    });
    const storiesField = DOCUMENT_FIELDS.stories[0] as ItemsField;
    const acceptanceField = storiesField.fields.find((field) => field.key === 'acceptance') as ItemsField;
    // AC-2 of S-1.1 removed in this edit: the next criterion is AC-3.
    const edited = { ...doc, stories: [{ ...doc.stories[0], acceptance: [doc.stories[0].acceptance[0]] }, doc.stories[1]] };
    expect(newItem('stories', edited, ['stories', 0, 'acceptance'], acceptanceField, reserved)).toMatchObject({ id: 'AC-3', text: '', pattern: 'ubiquitous', verification: 'test' });
    expect(newItem('stories', edited, ['stories', 1, 'acceptance'], acceptanceField, reserved)).toMatchObject({ id: 'AC-2' });
    // The dropped key S-1.3 is never a new story's key.
    expect(newItem('stories', edited, ['stories'], storiesField, reserved)).toMatchObject({ key: 'S-1.4', size: 'M', risk: 'medium', planned_files: [] });
    expect(listKey(edited, ['stories', 1, 'acceptance'])).toBe('stories/S-1.2/acceptance');
  });

  it('fills every field of a kind and leaves unknown fields out', () => {
    const doc = normalizeDocument('architecture', { overview: 'Plan', components: [{ id: 'C-1', name: 'API', invented: true }], extra: 1 });
    expect(doc).toEqual({
      schema_version: 'spec-architecture/1.0',
      overview: 'Plan',
      external_systems: [],
      components: [{ id: 'C-1', name: 'API', responsibility: '', paths: [] }],
      data_changes: [],
      interfaces: [],
      decisions: [],
      risks: [],
    });
    expect(normalizeDocument('stories', {}, 'E-3')).toEqual({ schema_version: 'spec-stories/1.0', epic_key: 'E-3', stories: [], dropped: [] });
  });

  it('mirrors the schema caps in client checks that name fields by id, never by their text', () => {
    expect(documentProblems('requirements', requirementsDoc())).toEqual([]);
    const empty = normalizeDocument('requirements', { summary: ' ', requirements: [{ id: 'REQ-1', text: '' }] });
    expect(documentProblems('requirements', empty)).toEqual(['Summary is empty.', 'Requirement REQ-1: Requirement is empty.']);
    expect(documentProblems('requirements', normalizeDocument('requirements', { summary: 'x' }))).toEqual(['Requirements: at least 1 requirement.']);
    const stories = normalizeDocument(
      'stories',
      {
        stories: [
          {
            key: 'S-1.1',
            title: 'Add',
            statement: 'Add numbers.',
            traces: ['REQ-1', 'REQ-1', 'oops'],
            planned_files: [
              { path: 'calculator.py', change: 'modify', why: 'Add' },
              { path: 'Calculator.py', change: 'modify', why: 'Again' },
              { path: '../secrets/.env', change: 'create', why: 'No' },
            ],
          },
        ],
        dropped: [{ key: 'S-1.1', reason: 'Dup' }],
      },
      '',
    );
    expect(documentProblems('stories', stories)).toEqual([
      'Story S-1.1: Traces: Requirement ids such as REQ-1, separated by commas or spaces.',
      'Story S-1.1: Traces names an id twice.',
      'Story S-1.1, planned file 3: Path: Hidden, parent (..) and option-like path parts are not allowed.',
      'Story S-1.1: Planned files: a path is planned twice.',
      'Dropped story 1: Why it was dropped needs at least 5 characters.',
      'Dropped stories: a key is repeated or is also a kept story.',
    ]);
    const decision = normalizeDocument('architecture', {
      overview: 'x',
      decisions: [{ id: 'D-1', title: 't', context: 'c', options: ['only one'], decision: 'd', consequences: 'q' }],
    });
    expect(documentProblems('architecture', decision)).toEqual(['Decision D-1: Options considered: at least 2 options.']);
    const big = normalizeDocument('brief', { problem: 'p', users: Array.from({ length: 10 }, () => 'u'.repeat(200)), constraints: Array.from({ length: 20 }, () => 'c'.repeat(300)) });
    expect(documentProblems('brief', big)).toEqual(['The brief document is over its 8 KB cap.']);
  });

  it('mirrors the coding runtime write-path rule for planned files', () => {
    expect(plannedPathProblem('src/calculator.py')).toBeNull();
    expect(plannedPathProblem('/etc/passwd')).not.toBeNull();
    expect(plannedPathProblem('src/.hidden/a.py')).not.toBeNull();
    expect(plannedPathProblem('node_modules/x.js')).toBe('Reserved or sensitive names are not allowed.');
    expect(plannedPathProblem('data/app.sqlite3')).toBe('Credential and database files are not allowed.');
    expect(plannedPathProblem('a b.py')).not.toBeNull();
    expect(parseRefs(' REQ-1, REQ-2  REQ-3,')).toEqual(['REQ-1', 'REQ-2', 'REQ-3']);
  });

  it('asks a reason of 5 to 1000 characters without control characters', () => {
    expect(reasonProblem('abc ')).toBe(REASON_LENGTH_TEXT);
    expect(reasonProblem('Needs an architecture.')).toBeNull();
    expect(reasonProblem('x'.repeat(1001))).toBe(REASON_LENGTH_TEXT);
    expect(reasonProblem('Line one\n\tline two')).toBeNull();
    expect(reasonProblem('Bell \u0007 here')).toBe(REASON_CONTROL_TEXT);
  });
});

describe('story board rules', () => {
  const story = (key: string, overrides: Partial<StoryEntry> = {}): StoryEntry => ({
    key,
    title: `Story ${key}`,
    status: 'ready',
    run_id: null,
    run_status: null,
    wave: null,
    depends_on: [],
    size: 'M',
    risk: 'medium',
    packet_tokens: 900,
    ...overrides,
  });
  const set = (overrides: Partial<StorySetView> = {}): StorySetView => ({
    epic_key: '',
    stories_artifact_id: 'ver-s',
    stories_version: 1,
    stories_status: 'approved',
    stale: false,
    readiness: { verdict: 'PASS', findings: [] },
    waves: { by_story: { 'S-1.1': 1, 'S-1.2': 2, 'S-1.3': 1 }, order: [['S-1.1', 'S-1.3'], ['S-1.2']], external: [], cycle: ['S-1.4'] },
    stories: [story('S-1.1'), story('S-1.2', { depends_on: ['S-1.1'] }), story('S-1.3'), story('S-1.4', { depends_on: ['S-1.4'] })],
    dropped: [],
    ...overrides,
  });

  it('groups stories by wave in readiness order, with stories on a cycle last', () => {
    const waves = boardWaves(set());
    expect(waves.map((wave) => [wave.title, wave.stories.map((item) => item.key)])).toEqual([
      ['Wave 1', ['S-1.1', 'S-1.3']],
      ['Wave 2', ['S-1.2']],
      [NO_WAVE_TITLE, ['S-1.4']],
    ]);
    // Without readiness waves the stories' own wave numbers are used.
    const loose = boardWaves({ stories: [story('S-1.2', { wave: 2 }), story('S-1.1', { wave: 1 })], waves: { by_story: {}, order: [], external: [], cycle: [] } });
    expect(loose.map((wave) => wave.title)).toEqual(['Wave 1', 'Wave 2']);
  });

  it('writes the row text and the story run link', () => {
    expect(storyRowText(story('S-1.2', { depends_on: ['S-1.1'] }))).toBe('Size M · risk medium · packet about 900 tokens · after S-1.1');
    expect(storyRowText(story('S-1.1', { packet_tokens: null, size: '' }))).toBe('Size not set · risk medium · packet not built yet');
    expect(storyRunPath('task 1', 'S-1.2')).toBe('/coding?task=task%201&story=S-1.2');
    expect(domId('spec-story', 'S-1.2', 'blockers')).toBe('spec-story-S-1-2-blockers');
  });

  it('disables a story run with the prefill rules, in the server order and words', () => {
    const base = { spec: { status: 'active' }, hardCap: 1000, canEdit: true, archived: false };
    const current = set();
    const statuses = storyStatuses([current]);
    expect(startBlockers({ ...base, set: current, story: current.stories[0], statuses })).toEqual([]);
    // D-A16's code and the server's prefill text.
    expect(startBlockers({ ...base, set: current, story: current.stories[1], statuses })).toEqual([
      { code: 'dependency_not_accepted', text: 'Story S-1.1 has no accepted run of its current content with real evidence on this repository yet.' },
    ]);
    expect(dependencyNotAcceptedText('S-2.1')).toBe('Story S-2.1 has no accepted run of its current content with real evidence on this repository yet.');
    // D-A13: a dependency accepted only for its earlier content does not count; an accepted one does.
    for (const [status, blocked] of [['changed_since_accepted', true], ['accepted', false]] as const) {
      const codes = startBlockers({ ...base, set: current, story: current.stories[1], statuses: { ...statuses, 'S-1.1': status } }).map((item) => item.code);
      expect(codes).toEqual(blocked ? ['dependency_not_accepted'] : []);
    }
    const failing = set({ readiness: { verdict: 'FAIL', findings: [] }, stale: true });
    expect(
      startBlockers({ ...base, spec: { status: 'abandoned' }, set: failing, story: story('S-1.1', { packet_tokens: 1500 }), statuses, canEdit: false, archived: true }).map(
        (item) => item.code,
      ),
    ).toEqual(['not_task_editor', 'task_archived', 'spec_abandoned', 'readiness_fail', 'spec_stale', 'packet_over_hard_cap']);
    expect(startBlockers({ ...base, set: set({ stories_status: 'proposed' }), story: current.stories[0], statuses })).toEqual([
      { code: 'stories_not_approved', text: 'Approve the stories before building a story packet.' },
    ]);
    expect(startBlockers({ ...base, set: current, story: story('S-1.1', { packet_tokens: null }), statuses })[0].code).toBe('upstream_not_approved');
    expect(startBlockers({ ...base, set: current, story: story('S-1.1', { packet_tokens: 1500 }), statuses })[0].text).toBe(
      'The story packet is about 1500 tokens, over the hard cap of 1000.',
    );
  });
});
