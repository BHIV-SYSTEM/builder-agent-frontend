import { stableJson } from '../../services/coding';
import {
  DECISION_STATUSES,
  EARS_PATTERNS,
  FILE_CHANGES,
  INTERFACE_KINDS,
  INVARIANT_KINDS,
  LEVELS,
  METHODS,
  PRIORITIES,
  SCHEMA_VERSIONS,
  STORY_SIZES,
  type ArtifactKind,
  type SpecDocuments,
} from '../../types/specs';

/**
 * Pure editing rules for spec documents (architecture A-3 and A-16): item lists (add, remove,
 * move up, move down; no dragging anywhere), the next free id of each list, the fields of each
 * document kind, and client checks that mirror the server's caps so a person sees a problem
 * before saving. The server validates every document again and decides; these checks only help.
 */

// ------------------------------------------------------------------ item lists

/** The list with `item` added at the end; unchanged at the cap. */
export function addItem<T>(items: readonly T[], item: T, cap = Number.POSITIVE_INFINITY): T[] {
  return items.length >= cap ? [...items] : [...items, item];
}

/** The list without the item at `index`; unchanged for an index outside it. */
export function removeItem<T>(items: readonly T[], index: number): T[] {
  return index >= 0 && index < items.length ? [...items.slice(0, index), ...items.slice(index + 1)] : [...items];
}

function swap<T>(items: readonly T[], a: number, b: number): T[] {
  const next = [...items];
  if (a < 0 || b < 0 || a >= next.length || b >= next.length) return next;
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}

/** The item at `index` one place earlier; unchanged for the first item. */
export const moveUp = <T>(items: readonly T[], index: number): T[] => swap(items, index, index - 1);
/** The item at `index` one place later; unchanged for the last item. */
export const moveDown = <T>(items: readonly T[], index: number): T[] => swap(items, index, index + 1);

export const canAdd = (items: readonly unknown[], cap: number) => items.length < cap;
export const canRemove = (items: readonly unknown[], min: number) => items.length > min;

// ------------------------------------------------------------------ ids

export type IdKind =
  | 'requirement'
  | 'invariant'
  | 'check'
  | 'question'
  | 'objective'
  | 'component'
  | 'decision'
  | 'risk'
  | 'epic'
  | 'acceptance'
  | 'story';

/** The id forms of A-3 (no leading zeros): REQ-1 to REQ-999, AC-1 to AC-9, the others 1 to 99. */
export const ID_FORMS: Record<Exclude<IdKind, 'story'>, { prefix: string; max: number }> = {
  requirement: { prefix: 'REQ-', max: 999 },
  invariant: { prefix: 'INV-', max: 99 },
  check: { prefix: 'CHK-', max: 99 },
  question: { prefix: 'Q-', max: 99 },
  objective: { prefix: 'OBJ-', max: 99 },
  component: { prefix: 'C-', max: 99 },
  decision: { prefix: 'D-', max: 99 },
  risk: { prefix: 'R-', max: 99 },
  epic: { prefix: 'E-', max: 99 },
  acceptance: { prefix: 'AC-', max: 9 },
};

export const STORY_KEY = /^S-[1-9][0-9]?\.[1-9][0-9]?$/;
const REQUIREMENT_ID = /^REQ-[1-9][0-9]{0,2}$/;
const ARCH_REF = /^(?:C|D)-[1-9][0-9]?$/;

function idNumber(prefix: string, max: number, id: string): number | null {
  if (!id.startsWith(prefix)) return null;
  const rest = id.slice(prefix.length);
  if (!/^[1-9][0-9]*$/.test(rest)) return null;
  const value = Number(rest);
  return value <= max ? value : null;
}

/**
 * The next free number of an id form: one above the highest number in use or reserved. An id a
 * removed item had, or that the version held when editing began, is reserved and never handed to
 * a new item, because another version, a story's traces or a run's cited criteria may name it.
 * Only when the top of the range is taken does it fall back to the lowest number never used here;
 * null when every number is.
 */
export function nextFreeNumber(prefix: string, max: number, used: Iterable<string>): number | null {
  const numbers = new Set<number>();
  for (const id of used) {
    const value = idNumber(prefix, max, id);
    if (value !== null) numbers.add(value);
  }
  let top = 0;
  for (const value of numbers) top = Math.max(top, value);
  if (top < max) return top + 1;
  for (let value = 1; value <= max; value += 1) if (!numbers.has(value)) return value;
  return null;
}

/** The next free id of a list ("REQ-4"), or null when the form has no free number left. */
export function nextFreeId(kind: Exclude<IdKind, 'story'>, ids: Iterable<string>, reserved: Iterable<string> = []): string | null {
  const { prefix, max } = ID_FORMS[kind];
  const value = nextFreeNumber(prefix, max, [...ids, ...reserved]);
  return value === null ? null : `${prefix}${value}`;
}

/** The next story key of a set: S-<epic number>.<n>, and S-1.<n> for a light spec's stories. */
export function nextStoryKey(epicKey: string, keys: Iterable<string>, reserved: Iterable<string> = []): string | null {
  const epic = /^E-([1-9][0-9]?)$/.exec(epicKey)?.[1] ?? '1';
  const prefix = `S-${epic}.`;
  const value = nextFreeNumber(prefix, 99, [...keys, ...reserved]);
  return value === null ? null : `${prefix}${value}`;
}

// ------------------------------------------------------------------ fields of each kind

export type TextRule = 'path' | 'storyKey';
export interface TextField { type: 'text'; key: string; label: string; min: number; max: number; long?: boolean; rule?: TextRule; hint?: string }
export interface ChoiceField { type: 'choice'; key: string; label: string; options: readonly string[]; initial: string }
export interface FlagField { type: 'flag'; key: string; label: string }
export interface RefsField { type: 'refs'; key: string; label: string; max: number; pattern: RegExp; hint: string }
export interface TextsField { type: 'texts'; key: string; label: string; item: string; min: number; max: number; itemMax: number }
export interface ItemsField {
  type: 'items';
  key: string;
  label: string;
  /** One item, in words ("requirement"), for buttons and messages. */
  item: string;
  min: number;
  max: number;
  /** The id each item carries, handed out by nextFreeId (never typed). */
  id?: { key: 'id' | 'key'; kind: IdKind };
  fields: FieldSpec[];
}
export type FieldSpec = TextField | ChoiceField | FlagField | RefsField | TextsField | ItemsField;

const text = (key: string, label: string, min: number, max: number, extra: Partial<TextField> = {}): TextField => ({
  type: 'text',
  key,
  label,
  min,
  max,
  ...extra,
});
const choice = (key: string, label: string, options: readonly string[], initial = options[0]): ChoiceField => ({
  type: 'choice',
  key,
  label,
  options,
  initial,
});
const texts = (key: string, label: string, item: string, max: number, itemMax: number, min = 0): TextsField => ({
  type: 'texts',
  key,
  label,
  item,
  min,
  max,
  itemMax,
});
const REQ_REFS_HINT = 'Requirement ids such as REQ-1, separated by commas or spaces.';

const QUESTION_FIELDS: FieldSpec[] = [
  text('text', 'Question', 1, 300, { long: true }),
  { type: 'flag', key: 'blocking', label: 'Blocks the stories until it is answered' },
  text('answer', 'Answer (empty while open)', 0, 600, { long: true }),
];
const questions = (max: number): ItemsField => ({
  type: 'items',
  key: 'questions',
  label: 'Questions',
  item: 'question',
  min: 0,
  max,
  id: { key: 'id', kind: 'question' },
  fields: QUESTION_FIELDS,
});

/** The fields of each document kind, in document order, with the caps of the strict schemas (A-3). */
export const DOCUMENT_FIELDS: Record<ArtifactKind, FieldSpec[]> = {
  brief: [
    text('problem', 'Problem', 1, 2000, { long: true }),
    texts('users', 'Users', 'user', 10, 200),
    {
      type: 'items',
      key: 'objectives',
      label: 'Objectives',
      item: 'objective',
      min: 0,
      max: 12,
      id: { key: 'id', kind: 'objective' },
      fields: [
        text('text', 'Objective', 1, 300, { long: true }),
        text('target', 'Measurable target (or UNKNOWN)', 1, 200),
      ],
    },
    texts('constraints', 'Constraints', 'constraint', 20, 300),
    texts('out_of_scope', 'Out of scope', 'out-of-scope item', 20, 300),
    questions(20),
  ],
  requirements: [
    text('summary', 'Summary', 1, 1000, { long: true }),
    {
      type: 'items',
      key: 'requirements',
      label: 'Requirements',
      item: 'requirement',
      min: 1,
      max: 60,
      id: { key: 'id', kind: 'requirement' },
      fields: [
        choice('pattern', 'EARS pattern', EARS_PATTERNS),
        text('text', 'Requirement', 1, 300, { long: true, hint: 'One "shall", in the EARS form chosen.' }),
        choice('priority', 'Priority', PRIORITIES),
      ],
    },
    {
      type: 'items',
      key: 'invariants',
      label: 'Invariants',
      item: 'invariant',
      min: 0,
      max: 30,
      id: { key: 'id', kind: 'invariant' },
      fields: [choice('kind', 'Kind', INVARIANT_KINDS), text('text', 'Invariant', 1, 300, { long: true })],
    },
    {
      type: 'items',
      key: 'checks',
      label: 'Checks',
      item: 'check',
      min: 0,
      max: 30,
      id: { key: 'id', kind: 'check' },
      fields: [text('text', 'Check', 1, 300, { long: true }), choice('method', 'Method', METHODS)],
    },
    texts('out_of_scope', 'Out of scope', 'out-of-scope item', 20, 300),
    questions(20),
    {
      type: 'items',
      key: 'epics',
      label: 'Epics',
      item: 'epic',
      min: 0,
      max: 12,
      id: { key: 'key', kind: 'epic' },
      fields: [
        text('title', 'Title', 1, 120),
        text('goal', 'Goal', 1, 600, { long: true }),
        { type: 'refs', key: 'traces', label: 'Traces', max: 60, pattern: REQUIREMENT_ID, hint: REQ_REFS_HINT },
      ],
    },
  ],
  architecture: [
    text('overview', 'Overview', 1, 3000, { long: true }),
    {
      type: 'items',
      key: 'external_systems',
      label: 'External systems',
      item: 'external system',
      min: 0,
      max: 20,
      fields: [text('name', 'Name', 1, 80), text('purpose', 'Purpose', 1, 300, { long: true })],
    },
    {
      type: 'items',
      key: 'components',
      label: 'Components',
      item: 'component',
      min: 0,
      max: 40,
      id: { key: 'id', kind: 'component' },
      fields: [
        text('name', 'Name', 1, 80),
        text('responsibility', 'Responsibility', 1, 500, { long: true }),
        texts('paths', 'Paths (globs)', 'path', 10, 240),
      ],
    },
    {
      type: 'items',
      key: 'data_changes',
      label: 'Data changes',
      item: 'data change',
      min: 0,
      max: 30,
      fields: [text('entity', 'Entity', 1, 80), text('change', 'Change', 1, 300, { long: true })],
    },
    {
      type: 'items',
      key: 'interfaces',
      label: 'Interfaces',
      item: 'interface',
      min: 0,
      max: 40,
      fields: [
        text('name', 'Name', 1, 120),
        choice('kind', 'Kind', INTERFACE_KINDS, 'module'),
        text('change', 'Change', 1, 300, { long: true }),
      ],
    },
    {
      type: 'items',
      key: 'decisions',
      label: 'Decisions',
      item: 'decision',
      min: 0,
      max: 20,
      id: { key: 'id', kind: 'decision' },
      fields: [
        text('title', 'Title', 1, 120),
        text('context', 'Context', 1, 1000, { long: true }),
        texts('options', 'Options considered', 'option', 5, 200, 2),
        text('decision', 'Decision', 1, 500, { long: true }),
        text('consequences', 'Consequences', 1, 1000, { long: true }),
        choice('status', 'Status', DECISION_STATUSES),
      ],
    },
    {
      type: 'items',
      key: 'risks',
      label: 'Risks',
      item: 'risk',
      min: 0,
      max: 20,
      id: { key: 'id', kind: 'risk' },
      fields: [
        text('text', 'Risk', 1, 300, { long: true }),
        choice('likelihood', 'Likelihood', LEVELS, 'medium'),
        choice('impact', 'Impact', LEVELS, 'medium'),
        text('mitigation', 'Mitigation', 1, 300, { long: true }),
      ],
    },
  ],
  stories: [
    {
      type: 'items',
      key: 'stories',
      label: 'Stories',
      item: 'story',
      min: 1,
      max: 20,
      id: { key: 'key', kind: 'story' },
      fields: [
        text('title', 'Title', 1, 120),
        text('statement', 'Statement', 1, 600, { long: true }),
        { type: 'refs', key: 'traces', label: 'Traces', max: 20, pattern: REQUIREMENT_ID, hint: REQ_REFS_HINT },
        text('enabling_reason', 'Enabling reason (when it traces no requirement)', 0, 300, { long: true }),
        {
          type: 'refs',
          key: 'arch_refs',
          label: 'Architecture refs',
          max: 10,
          pattern: ARCH_REF,
          hint: 'Component or decision ids such as C-1 or D-2.',
        },
        {
          type: 'items',
          key: 'acceptance',
          label: 'Acceptance criteria',
          item: 'acceptance criterion',
          min: 0,
          max: 8,
          id: { key: 'id', kind: 'acceptance' },
          fields: [
            choice('pattern', 'EARS pattern', EARS_PATTERNS),
            text('text', 'Criterion', 1, 300, { long: true }),
            choice('verification', 'Verification', METHODS),
            text('test_hint', 'Test hint (optional)', 0, 200),
          ],
        },
        {
          type: 'items',
          key: 'planned_files',
          label: 'Planned files',
          item: 'planned file',
          min: 0,
          max: 10,
          fields: [
            text('path', 'Path', 1, 180, { rule: 'path', hint: 'A relative path in the repository, such as src/app.py.' }),
            choice('change', 'Change', FILE_CHANGES, 'modify'),
            text('why', 'Why', 1, 200),
          ],
        },
        {
          type: 'refs',
          key: 'depends_on',
          label: 'Depends on',
          max: 10,
          pattern: STORY_KEY,
          hint: 'Story keys such as S-1.1, separated by commas or spaces.',
        },
        choice('size', 'Size', STORY_SIZES, 'M'),
        choice('risk', 'Risk', LEVELS, 'medium'),
        text('notes', 'Notes (optional)', 0, 1000, { long: true }),
      ],
    },
    {
      type: 'items',
      key: 'dropped',
      label: 'Dropped stories',
      item: 'dropped story',
      min: 0,
      max: 40,
      fields: [
        text('key', 'Story key', 1, 8, { rule: 'storyKey', hint: 'The key of the story that was dropped, such as S-1.3.' }),
        text('reason', 'Why it was dropped', 5, 300, { long: true }),
      ],
    },
  ],
};

/** The canonical-JSON cap of each kind, in bytes (A-3). */
export const DOCUMENT_CAPS: Record<ArtifactKind, number> = {
  brief: 8 * 1024,
  requirements: 32 * 1024,
  architecture: 48 * 1024,
  stories: 48 * 1024,
};

// ------------------------------------------------------------------ documents

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/** A new item of a list: empty texts, each choice's first option, no flags and no refs. */
export function blankFields(fields: FieldSpec[]): Json {
  const item: Json = {};
  for (const field of fields) {
    if (field.type === 'text') item[field.key] = '';
    else if (field.type === 'choice') item[field.key] = field.initial;
    else if (field.type === 'flag') item[field.key] = false;
    else if (field.type === 'refs') item[field.key] = [];
    else if (field.type === 'texts') item[field.key] = Array.from({ length: field.min }, () => '');
    else item[field.key] = [];
  }
  return item;
}

function fill(fields: FieldSpec[], raw: unknown): Json {
  const value = record(raw) ?? {};
  const out: Json = {};
  for (const field of fields) {
    const current = value[field.key];
    if (field.type === 'text') out[field.key] = typeof current === 'string' ? current : '';
    else if (field.type === 'choice')
      out[field.key] = typeof current === 'string' && field.options.includes(current) ? current : field.initial;
    else if (field.type === 'flag') out[field.key] = current === true;
    else if (field.type === 'refs') out[field.key] = strings(current);
    else if (field.type === 'texts') out[field.key] = strings(current);
    else
      out[field.key] = (Array.isArray(current) ? current : []).map((item) => {
        const filled = fill(field.fields, item);
        if (field.id) {
          const id = record(item)?.[field.id.key];
          filled[field.id.key] = typeof id === 'string' ? id : '';
        }
        return filled;
      });
  }
  return out;
}

/**
 * A document with every field of its kind present (strings default to '', lists to []), unknown
 * fields left out (the server refuses them), so the editor never meets a missing field. A stories
 * document keeps the version's epic key.
 */
export function normalizeDocument<K extends ArtifactKind>(kind: K, raw: unknown, epicKey = ''): SpecDocuments[K] {
  const doc: Json = { schema_version: SCHEMA_VERSIONS[kind], ...(kind === 'stories' ? { epic_key: epicKey } : {}) };
  Object.assign(doc, fill(DOCUMENT_FIELDS[kind], raw));
  return doc as unknown as SpecDocuments[K];
}

export type Path = (string | number)[];

/** The value at a path, or undefined. */
export function getIn(value: unknown, path: Path): unknown {
  let current: unknown = value;
  for (const part of path) {
    if (Array.isArray(current) && typeof part === 'number') current = current[part];
    else if (record(current) && typeof part === 'string') current = (current as Json)[part];
    else return undefined;
  }
  return current;
}

/** A copy of `value` with `next` at `path` (every object and list on the way is copied). */
export function setIn<T>(value: T, path: Path, next: unknown): T {
  if (!path.length) return next as T;
  const [head, ...rest] = path;
  if (Array.isArray(value) && typeof head === 'number') {
    const copy = [...value];
    copy[head] = setIn(copy[head], rest, next);
    return copy as unknown as T;
  }
  const object = record(value) ?? {};
  return { ...object, [head]: setIn(object[String(head)], rest, next) } as unknown as T;
}

/** The ids of an items list at `path` (by its id key), in order. */
function listIds(doc: unknown, path: Path, idKey: string): string[] {
  const items = getIn(doc, path);
  return Array.isArray(items) ? items.map((item) => record(item)?.[idKey]).filter((id): id is string => typeof id === 'string') : [];
}

/**
 * A list's identity across reorders: its path with each list position replaced by that item's id
 * ("stories/S-1.2/acceptance"), so the acceptance criteria of one story keep their own reserved ids.
 */
export function listKey(doc: unknown, path: Path): string {
  const parts: string[] = [];
  for (let index = 0; index < path.length; index += 1) {
    const part = path[index];
    if (typeof part === 'number') {
      const item = record(getIn(doc, path.slice(0, index + 1)));
      const id = item?.key ?? item?.id;
      parts.push(typeof id === 'string' && id ? id : String(part));
    } else parts.push(part);
  }
  return parts.join('/');
}

/** Every id each list held when editing began, by listKey: they stay reserved for this edit. */
export function idsInUse(kind: ArtifactKind, doc: unknown): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  const walk = (fields: FieldSpec[], path: Path) => {
    for (const field of fields) {
      if (field.type !== 'items') continue;
      const listPath = [...path, field.key];
      const items = getIn(doc, listPath);
      if (!Array.isArray(items)) continue;
      if (field.id) found[listKey(doc, listPath)] = listIds(doc, listPath, field.id.key);
      items.forEach((_, index) => walk(field.fields, [...listPath, index]));
    }
  };
  walk(DOCUMENT_FIELDS[kind], []);
  if (kind === 'stories') {
    // A dropped story's key is never a new story's key (the schema refuses a key in both lists).
    found.stories = [...(found.stories ?? []), ...listIds(doc, ['dropped'], 'key')];
  }
  return found;
}

/**
 * The next item of the items list at `path`: blank fields and, for a list with ids, the next
 * free id (never one in `reserved`). Null at the list's cap or when no id is left.
 */
export function newItem(
  kind: ArtifactKind,
  doc: unknown,
  path: Path,
  field: ItemsField,
  reserved: Record<string, string[]> = {},
): Json | null {
  const items = getIn(doc, path);
  const list = Array.isArray(items) ? items : [];
  if (!canAdd(list, field.max)) return null;
  const item = blankFields(field.fields);
  if (!field.id) return item;
  const taken = [...listIds(doc, path, field.id.key), ...(reserved[listKey(doc, path)] ?? [])];
  let id: string | null;
  if (field.id.kind === 'story') {
    const epic = kind === 'stories' ? String(getIn(doc, ['epic_key']) ?? '') : '';
    id = nextStoryKey(epic, [...taken, ...listIds(doc, ['dropped'], 'key')]);
  } else id = nextFreeId(field.id.kind, taken);
  if (id === null) return null;
  item[field.id.key] = id;
  return item;
}

// ------------------------------------------------------------------ client checks

const PATH_CHARS = /^[A-Za-z0-9_./-]+$/;
const RESERVED_PARTS = new Set(['con', 'prn', 'aux', 'nul', 'credentials', 'secrets', 'node_modules', 'venv']);
const SECRET_ENDINGS = ['.pem', '.key', '.p12', '.pfx', '.db', '.sqlite', '.sqlite3', '.env'];

/**
 * Why a planned file path would be refused, mirroring the coding runtime's write-path rule
 * (backend app/coding/contracts.py relative_path), or null. A planned file becomes a run's write
 * path unchanged.
 */
export function plannedPathProblem(path: string): string | null {
  const value = path.trim();
  if (!value || value.length > 180 || !PATH_CHARS.test(value))
    return 'Use a relative path of up to 180 letters, digits and the characters _ . / -.';
  const parts = value.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..' || part.startsWith('.') || part.startsWith('-') || part.endsWith('.')))
    return 'Hidden, parent (..) and option-like path parts are not allowed.';
  if (parts.some((part) => RESERVED_PARTS.has(part.toLowerCase().split('.')[0]) || /^(?:com|lpt)[0-9]$/i.test(part.split('.')[0])))
    return 'Reserved or sensitive names are not allowed.';
  if (SECRET_ENDINGS.some((ending) => value.toLowerCase().endsWith(ending))) return 'Credential and database files are not allowed.';
  return null;
}

/** The UTF-8 bytes of a document's canonical JSON (sorted keys, no spaces), as the server counts them. */
export const canonicalBytes = (doc: unknown) => new TextEncoder().encode(stableJson(doc)).length;

const chars = (value: string) => [...value].length;
const PLURALS: Record<string, string> = {
  'acceptance criterion': 'acceptance criteria',
  story: 'stories',
  'dropped story': 'dropped stories',
};
const plural = (count: number, word: string) => `${count} ${count === 1 ? word : (PLURALS[word] ?? `${word}s`)}`;

/**
 * Every problem the server would refuse in a document, in plain sentences that name the field
 * and item by its id or position (never by its text). Empty when the client sees no problem; the
 * server still checks everything, and its EARS lint runs only there.
 */
export function documentProblems(kind: ArtifactKind, doc: unknown): string[] {
  const problems: string[] = [];
  const walk = (fields: FieldSpec[], value: unknown, where: string) => {
    const item = record(value) ?? {};
    const at = (label: string) => (where ? `${where}: ${label}` : label);
    for (const field of fields) {
      const current = item[field.key];
      if (field.type === 'text') {
        const textValue = typeof current === 'string' ? current.trim() : '';
        if (chars(textValue) < field.min)
          problems.push(field.min > 1 ? `${at(field.label)} needs at least ${field.min} characters.` : `${at(field.label)} is empty.`);
        else if (chars(textValue) > field.max) problems.push(`${at(field.label)} is over ${field.max} characters.`);
        else if (field.rule === 'path') {
          const problem = plannedPathProblem(textValue);
          if (problem) problems.push(`${at(field.label)}: ${problem}`);
        } else if (field.rule === 'storyKey' && !STORY_KEY.test(textValue))
          problems.push(`${at(field.label)} is not a story key such as S-1.3.`);
      } else if (field.type === 'choice') {
        if (typeof current !== 'string' || !field.options.includes(current)) problems.push(`${at(field.label)}: choose one of the options.`);
      } else if (field.type === 'refs') {
        const refs = strings(current);
        if (refs.length > field.max) problems.push(`${at(field.label)}: at most ${field.max}.`);
        if (refs.some((ref) => !field.pattern.test(ref))) problems.push(`${at(field.label)}: ${field.hint}`);
        if (new Set(refs).size !== refs.length) problems.push(`${at(field.label)} names an id twice.`);
      } else if (field.type === 'texts') {
        const values = strings(current);
        if (values.length < field.min) problems.push(`${at(field.label)}: at least ${plural(field.min, field.item)}.`);
        if (values.length > field.max) problems.push(`${at(field.label)}: at most ${plural(field.max, field.item)}.`);
        values.forEach((entry, index) => {
          const length = chars(entry.trim());
          if (length < 1) problems.push(`${at(field.label)}: ${field.item} ${index + 1} is empty.`);
          else if (length > field.itemMax) problems.push(`${at(field.label)}: ${field.item} ${index + 1} is over ${field.itemMax} characters.`);
        });
      } else if (field.type === 'items') {
        const items = Array.isArray(current) ? current : [];
        if (items.length < field.min) problems.push(`${at(field.label)}: at least ${plural(field.min, field.item)}.`);
        if (items.length > field.max) problems.push(`${at(field.label)}: at most ${plural(field.max, field.item)}.`);
        const ids: string[] = [];
        items.forEach((entry, index) => {
          const id = field.id ? record(entry)?.[field.id.key] : undefined;
          const name = typeof id === 'string' && id ? `${field.item} ${id}` : `${field.item} ${index + 1}`;
          const label = name.charAt(0).toUpperCase() + name.slice(1);
          if (field.id) {
            if (typeof id !== 'string' || !id) problems.push(`${label} has no id.`);
            else ids.push(id);
          }
          walk(field.fields, entry, where ? `${where}, ${name}` : label);
        });
        if (new Set(ids).size !== ids.length) problems.push(`${at(field.label)}: an id is used twice.`);
        if (field.key === 'planned_files') {
          const paths = items.map((entry) => String(record(entry)?.path ?? '').trim().toLowerCase()).filter(Boolean);
          if (new Set(paths).size !== paths.length) problems.push(`${at(field.label)}: a path is planned twice.`);
        }
      }
    }
  };
  walk(DOCUMENT_FIELDS[kind], doc, '');
  if (kind === 'stories') {
    const kept = listIds(doc, ['stories'], 'key');
    const dropped = listIds(doc, ['dropped'], 'key');
    if (new Set([...kept, ...dropped]).size !== kept.length + dropped.length)
      problems.push('Dropped stories: a key is repeated or is also a kept story.');
  }
  const cap = DOCUMENT_CAPS[kind];
  if (canonicalBytes(doc) > cap) problems.push(`The ${kind} document is over its ${cap / 1024} KB cap.`);
  return problems;
}

// ------------------------------------------------------------------ reasons

export const REASON_MIN = 5;
export const REASON_MAX = 1000;
export const REASON_LENGTH_TEXT = 'Give a reason of 5 to 1000 characters.';
export const REASON_CONTROL_TEXT = 'Give a reason without control characters (tabs and line breaks are fine).';
// Control characters other than tab, line feed and carriage return (the server's rule).
const REASON_CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;

/** Why a track override or spec change reason would be refused (REQ-3), in the server's words, or null. */
export function reasonProblem(reason: string): string | null {
  const value = reason.trim();
  const length = chars(value);
  if (length < REASON_MIN || length > REASON_MAX) return REASON_LENGTH_TEXT;
  if (REASON_CONTROLS.test(value)) return REASON_CONTROL_TEXT;
  return null;
}

/** Refs typed as text ("REQ-1, REQ-2 REQ-3") as a list, empty entries dropped. */
export const parseRefs = (value: string) => value.split(/[\s,]+/).filter(Boolean);
