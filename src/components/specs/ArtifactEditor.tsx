import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Button } from '../common/Button';
import { CopyButton } from '../common/CopyButton';
import { FIELD_CLASS, FIELD_HINT_CLASS, FIELD_LABEL_CLASS } from '../common/fieldStyles';
import { Modal, preventRepeatedEnter } from '../common/Modal';
import { toneBox } from '../coding/ui';
import type { SpecDocument, VersionView } from '../../types/specs';
import { domId } from './board';
import {
  addItem,
  canAdd,
  canRemove,
  DOCUMENT_FIELDS,
  documentProblems,
  getIn,
  idsInUse,
  listKey,
  moveDown,
  moveUp,
  newItem,
  normalizeDocument,
  parseRefs,
  removeItem,
  setIn,
  type FieldSpec,
  type ItemsField,
  type Path,
  type TextsField,
} from './editing';
import { artifactTitle, versionStatus } from './labels';

export const EDITOR_ID = 'spec-editor';
export const SAVE_DRAFT = 'Save this draft';
export const CLOSE_EDITOR = 'Close without saving';
export const EDITOR_NOTE =
  'Builder checks the document again when you save. Ids are given out for you and are never reused in this edit, because other versions, stories and runs may name them.';
export const APPLY_EDITS = 'Apply my edits to the current version';
export const COPY_EDITS = 'Copy my edits';
const PROBLEMS_ID = 'spec-editor-problems';
const CONFLICT_ID = 'spec-editor-conflict';
const SAVE_ID = 'spec-editor-save';

/**
 * FE-4: a save the server refused because the draft moved on (409 revision_conflict, or not_draft
 * once it was sent for approval). `current` is the version as it is now; null when it could not be
 * read (`readError` says why). The editor keeps the edits in every case.
 */
export class DraftConflict extends Error {
  readonly current: VersionView | null;
  readonly readError: string | null;
  constructor(message: string, current: VersionView | null, readError: string | null = null) {
    super(message);
    this.name = 'DraftConflict';
    this.current = current;
    this.readError = readError;
  }
}

/** The current version is still a draft with readable content, so the open edits can apply to it. */
export const canApplyTo = (current: VersionView | null): current is VersionView =>
  !!current && current.status === 'draft' && !!current.content;

/** Save can be tried again: there is no conflict, or the current version could not be read. */
const retryable = (conflict: DraftConflict | null) =>
  !conflict || !conflict.current || (conflict.current.status === 'draft' && !conflict.current.content);

/** What a conflict means for the open edits, in words (FE-4); the edits stay in the editor. */
export function conflictText(editing: Pick<VersionView, 'version' | 'revision'>, conflict: DraftConflict): string {
  const current = conflict.current;
  if (!current || (current.status === 'draft' && !current.content))
    return `${conflict.message} The current version could not be read${conflict.readError ? `: ${conflict.readError}` : '.'} Your edits are kept here: save again to retry, or copy them before you close the editor.`;
  if (current.status !== 'draft')
    return `Version ${current.version} is no longer a draft (now ${versionStatus(current).label.toLowerCase()}), so these edits cannot be saved to it. Your edits are kept here: copy them before you close the editor.`;
  if (current.revision === editing.revision)
    return `${conflict.message} Version ${current.version} itself is unchanged (revision ${current.revision}). Your edits are kept here: apply them to the current version, then save again.`;
  return `Version ${current.version} was saved by someone else after you opened it (it is now at revision ${current.revision}). Your edits are kept here. Apply them to the current version, then save: your document replaces what was saved meanwhile.`;
}

/** Ids reserved before, plus every id the current version holds (none is handed out again). */
const mergeIds = (a: Record<string, string[]>, b: Record<string, string[]>) => {
  const out: Record<string, string[]> = { ...a };
  for (const [key, ids] of Object.entries(b)) out[key] = [...new Set([...(out[key] ?? []), ...ids])];
  return out;
};

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const article = (word: string) => (/^[aeiou]/i.test(word) ? 'an' : 'a');
const fieldId = (path: Path) => domId('spec-field', ...path.map(String));
const controlClass = `mt-1.5 ${FIELD_CLASS} py-2`;
const optionText = (value: string) => capital(value.replace(/_/g, ' '));

interface Ops {
  disabled: boolean;
  set: (path: Path, value: unknown) => void;
  add: (path: Path, field: ItemsField | TextsField) => void;
  remove: (path: Path, index: number, field: ItemsField | TextsField) => void;
  /** Moves an item one place; focus follows it to the button of the same kind at its new place. */
  move: (path: Path, index: number, step: -1 | 1) => void;
}

/** Refs typed as text: the typed text stays as typed; the document gets the parsed list. */
function RefsInput({
  id,
  refs,
  disabled,
  describedBy,
  onChange,
}: {
  id: string;
  refs: string[];
  disabled: boolean;
  describedBy: string;
  onChange: (refs: string[]) => void;
}) {
  const [text, setText] = useState(refs.join(', '));
  return (
    <input
      id={id}
      type="text"
      value={text}
      disabled={disabled}
      aria-describedby={describedBy}
      className={controlClass}
      onChange={(event) => {
        setText(event.target.value);
        onChange(parseRefs(event.target.value));
      }}
    />
  );
}

/** Move up, Move down and Remove for one item: buttons only, never dragging (FE-06). */
function ItemButtons({
  name,
  baseId,
  index,
  count,
  removable,
  disabled,
  onMove,
  onRemove,
}: {
  name: string;
  baseId: string;
  index: number;
  count: number;
  removable: boolean;
  disabled: boolean;
  onMove: (step: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex shrink-0 flex-wrap gap-1">
      <Button
        id={`${baseId}-up`}
        type="button"
        variant="ghost"
        size="sm"
        aria-label={`Move ${name} up`}
        title={`Move ${name} up`}
        disabled={disabled || index === 0}
        icon={<ArrowUp aria-hidden="true" className="h-4 w-4" />}
        onClick={() => onMove(-1)}
      />
      <Button
        id={`${baseId}-down`}
        type="button"
        variant="ghost"
        size="sm"
        aria-label={`Move ${name} down`}
        title={`Move ${name} down`}
        disabled={disabled || index === count - 1}
        icon={<ArrowDown aria-hidden="true" className="h-4 w-4" />}
        onClick={() => onMove(1)}
      />
      <Button
        id={`${baseId}-remove`}
        type="button"
        variant="ghost"
        size="sm"
        aria-label={`Remove ${name}`}
        title={`Remove ${name}`}
        disabled={disabled || !removable}
        icon={<Trash2 aria-hidden="true" className="h-4 w-4" />}
        onClick={onRemove}
      />
    </div>
  );
}

const addLabel = (item: string, owner: string) => `Add ${article(item)} ${item}${owner ? ` to ${owner}` : ''}`;

/** One field of a document, generated from its spec; every control sits inside its <label>. */
function FieldView({ field, path, doc, ops, owner }: { field: FieldSpec; path: Path; doc: unknown; ops: Ops; owner: string }) {
  const id = fieldId(path);
  const value = getIn(doc, path);
  if (field.type === 'text') {
    const hintId = field.hint ? `${id}-hint` : undefined;
    const current = typeof value === 'string' ? value : '';
    return (
      <div className="min-w-0">
        <label className={FIELD_LABEL_CLASS}>
          {field.label}
          {field.long ? (
            <textarea
              id={id}
              rows={3}
              value={current}
              maxLength={field.max}
              disabled={ops.disabled}
              aria-describedby={hintId}
              className={controlClass}
              onChange={(event) => ops.set(path, event.target.value)}
            />
          ) : (
            <input
              id={id}
              type="text"
              value={current}
              maxLength={field.max}
              disabled={ops.disabled}
              aria-describedby={hintId}
              className={controlClass}
              onChange={(event) => ops.set(path, event.target.value)}
            />
          )}
        </label>
        {field.hint && (
          <p id={hintId} className={`mt-1 ${FIELD_HINT_CLASS}`}>
            {field.hint}
          </p>
        )}
      </div>
    );
  }
  if (field.type === 'choice') {
    return (
      <div className="min-w-0">
        <label className={FIELD_LABEL_CLASS}>
          {field.label}
          <select
            id={id}
            value={typeof value === 'string' ? value : field.initial}
            disabled={ops.disabled}
            className={controlClass}
            onChange={(event) => ops.set(path, event.target.value)}
          >
            {field.options.map((option) => (
              <option key={option} value={option}>
                {optionText(option)}
              </option>
            ))}
          </select>
        </label>
      </div>
    );
  }
  if (field.type === 'flag') {
    return (
      <label className="flex items-center gap-2 text-sm text-surface-200">
        <input
          id={id}
          type="checkbox"
          checked={value === true}
          disabled={ops.disabled}
          className="h-4 w-4 shrink-0 accent-brand-600"
          onChange={(event) => ops.set(path, event.target.checked)}
        />
        {field.label}
      </label>
    );
  }
  if (field.type === 'refs') {
    const hintId = `${id}-hint`;
    return (
      <div className="min-w-0">
        <label className={FIELD_LABEL_CLASS}>
          {field.label}
          <RefsInput id={id} refs={strings(value)} disabled={ops.disabled} describedBy={hintId} onChange={(refs) => ops.set(path, refs)} />
        </label>
        <p id={hintId} className={`mt-1 ${FIELD_HINT_CLASS}`}>
          {field.hint} At most {field.max}.
        </p>
      </div>
    );
  }
  const items = list(value);
  const legend = <legend className="px-1 text-sm font-semibold text-white">{field.label}</legend>;
  const addButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      icon={<Plus aria-hidden="true" className="h-4 w-4" />}
      disabled={ops.disabled || !canAdd(items, field.max)}
      onClick={() => ops.add(path, field)}
    >
      {addLabel(field.item, owner)}
    </Button>
  );
  if (field.type === 'texts') {
    return (
      <fieldset className="min-w-0 space-y-2 rounded-md border border-surface-800 p-3">
        {legend}
        {items.length === 0 && <p className="text-sm text-surface-400">None yet.</p>}
        {items.map((entry, index) => {
          const name = `${field.item} ${index + 1}`;
          const full = owner ? `${owner}, ${name}` : name;
          const itemId = `${id}-${index}`;
          return (
            <div key={index} className="flex flex-wrap items-end gap-2">
              <label className={`${FIELD_LABEL_CLASS} min-w-0 flex-1`}>
                {capital(name)}
                <input
                  id={itemId}
                  type="text"
                  value={typeof entry === 'string' ? entry : ''}
                  maxLength={field.itemMax}
                  disabled={ops.disabled}
                  className={controlClass}
                  onChange={(event) => ops.set([...path, index], event.target.value)}
                />
              </label>
              <ItemButtons
                name={full}
                baseId={itemId}
                index={index}
                count={items.length}
                removable={canRemove(items, field.min)}
                disabled={ops.disabled}
                onMove={(step) => ops.move(path, index, step)}
                onRemove={() => ops.remove(path, index, field)}
              />
            </div>
          );
        })}
        {addButton}
      </fieldset>
    );
  }
  return (
    <fieldset className="min-w-0 space-y-3 rounded-md border border-surface-800 p-3">
      {legend}
      {items.length === 0 && <p className="text-sm text-surface-400">None yet.</p>}
      {items.map((entry, index) => {
        const ident = field.id ? record(entry)?.[field.id.key] : undefined;
        const name = typeof ident === 'string' && ident ? `${field.item} ${ident}` : `${field.item} ${index + 1}`;
        const full = owner ? `${owner}, ${name}` : name;
        const itemId = `${id}-${index}`;
        return (
          <fieldset
            key={typeof ident === 'string' && ident ? ident : index}
            className="min-w-0 space-y-3 rounded-md border border-surface-700 bg-surface-900 p-3"
          >
            <legend className="px-1 text-sm font-medium text-surface-100">{capital(name)}</legend>
            <div className="flex justify-end">
              <ItemButtons
                name={full}
                baseId={itemId}
                index={index}
                count={items.length}
                removable={canRemove(items, field.min)}
                disabled={ops.disabled}
                onMove={(step) => ops.move(path, index, step)}
                onRemove={() => ops.remove(path, index, field)}
              />
            </div>
            {field.fields.map((sub) => (
              <FieldView key={sub.key} field={sub} path={[...path, index, sub.key]} doc={doc} ops={ops} owner={full} />
            ))}
          </fieldset>
        );
      })}
      {addButton}
    </fieldset>
  );
}

/**
 * Edit a draft version (architecture A-16): a dialog with a labelled field for every part of the
 * document kind (A-3), lists edited with Add, Move up, Move down and Remove buttons, ids handed
 * out by editing.ts, and the client checks listed before Save. `onSave` sends the document with
 * the version's expected_revision and resolves on success (the panel then closes the dialog); a
 * failure is shown here and the dialog stays open with the edits.
 *
 * When the draft moved on (`onSave` throws a DraftConflict, FE-4), Save stays disabled, since the
 * old revision cannot succeed, and the editor offers "Apply my edits to the current version":
 * after that click `onRebase` hands the panel the current version (a newer revision of the same
 * draft) while this dialog keeps the edited document; the next Save sends it over the current
 * revision. "Copy my edits" keeps them in every case, also when the draft can no longer be saved.
 */
export function ArtifactEditor({
  version,
  onSave,
  onRebase,
  onClose,
  initialConflict = null,
}: {
  version: VersionView;
  onSave: (content: SpecDocument) => Promise<void>;
  /** The edits now apply to `current`, a newer revision of the same draft (the panel's `editing`). */
  onRebase?: (current: VersionView) => void;
  onClose: () => void;
  /** A conflict to start from, for static tests; the browser never passes it. */
  initialConflict?: DraftConflict | null;
}) {
  const kind = version.kind;
  const [doc, setDoc] = useState<SpecDocument>(() => normalizeDocument(kind, version.content, version.epic_key));
  // Every id the version held when editing began, plus each one removed since: never handed out again.
  const [reserved, setReserved] = useState<Record<string, string[]>>(() =>
    idsInUse(kind, normalizeDocument(kind, version.content, version.epic_key)),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState<DraftConflict | null>(initialConflict);
  // The revision the edits were applied to after a conflict (FE-4).
  const [rebased, setRebased] = useState<number | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const problems = documentProblems(kind, doc);
  const ops: Ops = {
    disabled: busy,
    set: (path, value) => setDoc((current) => setIn(current, path, value)),
    add: (path, field) =>
      setDoc((current) => {
        const items = list(getIn(current, path));
        if (field.type === 'texts') return setIn(current, path, addItem(items, '', field.max));
        const item = newItem(kind, current, path, field, reserved);
        return item ? setIn(current, path, addItem(items, item, field.max)) : current;
      }),
    remove: (path, index, field) => {
      if (field.type === 'items' && field.id) {
        const id = record(list(getIn(doc, path))[index])?.[field.id.key];
        const key = listKey(doc, path);
        if (typeof id === 'string' && id) setReserved((current) => ({ ...current, [key]: [...(current[key] ?? []), id] }));
      }
      setDoc((current) => setIn(current, path, removeItem(list(getIn(current, path)), index)));
    },
    move: (path, index, step) => {
      const count = list(getIn(doc, path)).length;
      const target = index + step;
      if (target < 0 || target >= count) return;
      setDoc((current) => setIn(current, path, (step < 0 ? moveUp : moveDown)(list(getIn(current, path)), index)));
      // The moved item's buttons now carry its new place; keep focus on the same action there.
      const direction = step < 0 ? (target === 0 ? 'down' : 'up') : target === count - 1 ? 'up' : 'down';
      const focusId = `${fieldId(path)}-${target}-${direction}`;
      window.requestAnimationFrame(() => document.getElementById(focusId)?.focus());
    },
  };
  const saveBlocked = !retryable(conflict);
  async function save() {
    if (busy || problems.length || saveBlocked) return;
    setBusy(true);
    setError('');
    setConflict(null);
    setRebased(null);
    try {
      await onSave(doc);
    } catch (failure) {
      if (!live.current) return;
      if (failure instanceof DraftConflict) setConflict(failure);
      else setError(failure instanceof Error ? failure.message : 'The draft was not saved.');
    } finally {
      if (live.current) setBusy(false);
    }
  }
  /** FE-4: the person confirmed: the edits now apply to the current revision; nothing is sent yet. */
  function applyToCurrent() {
    const current = conflict?.current ?? null;
    if (!canApplyTo(current) || !onRebase) return;
    setReserved((ids) => mergeIds(ids, idsInUse(kind, normalizeDocument(kind, current.content, current.epic_key))));
    setConflict(null);
    setRebased(current.revision);
    onRebase(current);
    // The Apply button goes away with the conflict: focus moves to Save, the next step.
    window.requestAnimationFrame(() => document.getElementById(SAVE_ID)?.focus());
  }
  const title = artifactTitle(kind, version.epic_key);
  return (
    <Modal
      id={EDITOR_ID}
      wide
      title={`Edit ${title}, version ${version.version}`}
      description={EDITOR_NOTE}
      busy={busy}
      onClose={onClose}
    >
      {kind === 'stories' && (
        <p className="text-sm text-surface-300">
          {version.epic_key ? `Stories for epic ${version.epic_key}.` : "The light spec's stories (no epic)."}
        </p>
      )}
      <div className="space-y-4">
        {DOCUMENT_FIELDS[kind].map((field) => (
          <FieldView key={field.key} field={field} path={[field.key]} doc={doc} ops={ops} owner="" />
        ))}
      </div>
      {problems.length > 0 && (
        <div id={PROBLEMS_ID} role="note" className="rounded-md border border-amber-800 bg-amber-950/30 p-3 text-sm text-amber-200">
          <p className="font-medium">Fix these before saving:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {problems.map((problem, index) => (
              <li key={`${index}-${problem}`} className="break-words">
                {problem}
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && (
        <p role="alert" className="break-words text-sm text-rose-300">
          {error}
        </p>
      )}
      {conflict && (
        <div id={CONFLICT_ID} role="alert" className={`space-y-2 rounded-md border p-3 text-sm ${toneBox.warning}`}>
          <p className="break-words">{conflictText(version, conflict)}</p>
          <div className="flex flex-wrap items-center gap-2">
            {canApplyTo(conflict.current) && onRebase && (
              <Button type="button" variant="secondary" size="sm" onKeyDown={preventRepeatedEnter} onClick={applyToCurrent}>
                {APPLY_EDITS}
              </Button>
            )}
            <CopyButton label={COPY_EDITS} text={() => JSON.stringify(doc, null, 2)} />
          </div>
        </div>
      )}
      {rebased !== null && !conflict && (
        <p role="status" className="text-sm text-surface-200">
          Your edits now apply to revision {rebased} of version {version.version}. {SAVE_DRAFT} to store them: your document
          replaces the current one.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          id={SAVE_ID}
          type="button"
          loading={busy}
          disabled={problems.length > 0 || saveBlocked}
          aria-describedby={problems.length ? PROBLEMS_ID : saveBlocked ? CONFLICT_ID : undefined}
          onKeyDown={preventRepeatedEnter}
          onClick={() => void save()}
        >
          {SAVE_DRAFT}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
          {CLOSE_EDITOR}
        </Button>
      </div>
    </Modal>
  );
}
