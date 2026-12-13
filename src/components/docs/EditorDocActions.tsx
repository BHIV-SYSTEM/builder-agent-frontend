import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { FileCode2, FileDown, FileInput, FileText, Plus } from 'lucide-react';
import { Button } from '../common/Button';
import { Modal, preventRepeatedEnter } from '../common/Modal';
import { ApiError } from '../../services/api';
import {
  answerDefinite,
  artifactText,
  deleteArtifact,
  downloadArtifact,
  uploadArtifact,
  uploadCheck,
  UPLOAD_TOO_LARGE,
} from '../../services/artifacts';
import { createJob, generateDocument, MARKDOWN_SOURCE_MAX_BYTES, SOURCE_TOO_LARGE, utf8Bytes } from '../../services/documents';
import { CheckAgain } from './CheckAgain';
import { focusWhenReady, useDocumentCommands } from './documentCommands';
import { isMarkdownType } from './format';
import { useDocumentJob, useDocumentRuntime } from './hooks';
import { startFailureText } from './jobControl';
import {
  DOUBLE_LABEL,
  isDoubleEvidence,
  jobOutputLabel,
  jobStatusText,
  runtimeBlock,
  runtimeOrigin,
  runtimeReason,
  UNCERTAIN_EXPORT_START,
  UNCERTAIN_IMPORT_START,
  warningTexts,
} from './jobs';
import type { FileCreatePayload, Project, ProjectFile } from '../../types';
import type { ArtifactView } from '../../types/artifacts';
import type { DocumentJobView, DocumentRuntime, GenerateFormat, RuntimeOrigin } from '../../types/documents';

export const EDITOR_DOC_ACTIONS_ID = 'editor-doc-actions';
export const EDITOR_IMPORT_ID = 'editor-import-document';
export const EXPORT_LABELS: Record<GenerateFormat, string> = {
  pdf: 'Export as PDF',
  docx: 'Export as DOCX',
  html: 'Export as HTML',
};
export const IMPORT_LABEL = 'Import document';
/** Decision for 1b: an export takes the text shown in the editor, so unsaved edits are exported. */
export const EXPORT_SCOPE_NOTE = 'Exports use the text in the editor, unsaved edits included.';
/** What an export keeps (review fix G34): its Markdown source and its output, as temporary documents. */
export const EXPORT_STORAGE_NOTE =
  'Exports keep the Markdown and the exported file on this server as your temporary documents; they expire after 7 days by default.';
export const NO_PROJECT_REASON = 'Choose a project first.';
export const NO_MARKDOWN_REASON = 'Open a Markdown (.md) file to export it.';
/** Import opens the new file; unsaved edits in the open file are never thrown away for it. */
export const IMPORT_DIRTY_REASON = 'Save your edits first: Import document opens the new file.';
export const IMPORT_TYPES_REASON = 'Import document takes a PDF or DOCX file.';
export const IMPORT_ACCEPT = '.pdf,.docx';
/** How much of a converted text the confirm dialog shows (the whole text is added). */
export const PREVIEW_CHARS = 4000;
/** The confirm dialog says what Builder keeps of an import (review fix G28): only an added file. */
export const importCleanupNote = (source: string) =>
  `When you add the file or cancel, Builder deletes its stored copy of ${source} and the converted Markdown. Only an added project file stays.`;
const EXPORT_IDS: Record<GenerateFormat, string> = {
  pdf: 'editor-export-pdf',
  docx: 'editor-export-docx',
  html: 'editor-export-html',
};
const EXPORT_REASON_ID = 'editor-export-reason';
const IMPORT_REASON_ID = 'editor-import-reason';
const CHECK_ID = 'editor-runtime-check';
const STATUS_ID = 'editor-doc-status';
const ADD_REASON_ID = 'import-add-reason';
const OUTPUT_TYPES: Record<GenerateFormat, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  html: 'text/html',
};

/** A Markdown file of the project: by its language or its name. */
export const isMarkdownFile = (file: Pick<ProjectFile, 'language' | 'path'> | null | undefined) =>
  !!file && (file.language?.toLowerCase() === 'markdown' || /\.(md|markdown)$/i.test(file.path));

/** Why the three exports are disabled, or null: a project, an open Markdown file, the 200 KB limit, then the container. */
export function exportReason(
  project: unknown,
  file: Pick<ProjectFile, 'language' | 'path'> | null,
  text: string,
  runtime: Parameters<typeof runtimeBlock>[0],
): string | null {
  if (!project) return NO_PROJECT_REASON;
  if (!isMarkdownFile(file)) return NO_MARKDOWN_REASON;
  if (utf8Bytes(text) > MARKDOWN_SOURCE_MAX_BYTES) return SOURCE_TOO_LARGE;
  return runtimeBlock(runtime);
}

/** Why Import document is disabled, or null. */
export function importReason(project: unknown, dirty: boolean, runtime: Parameters<typeof runtimeBlock>[0]): string | null {
  if (!project) return NO_PROJECT_REASON;
  if (dirty) return IMPORT_DIRTY_REASON;
  return runtimeBlock(runtime);
}

/**
 * Why a chosen file is not imported (review fix G33): a name that is not .pdf or .docx gets only
 * Import's own reason (the upload check's type text would also name images, which Import refuses);
 * the upload check's size reason still applies.
 */
export function importCheck(file: Pick<File, 'name' | 'size'>): string[] {
  const reasons: string[] = uploadCheck(file).filter((reason) => reason === UPLOAD_TOO_LARGE);
  if (!/\.(pdf|docx)$/i.test(file.name.trim())) reasons.push(IMPORT_TYPES_REASON);
  return reasons;
}

/**
 * Why Add file is disabled now, or null (review fix G23): it opens the new file, so it waits while
 * the open file has unsaved edits. Checked on every render while the dialog is open and again when
 * Add file is pressed.
 */
export const addFileBlock = (unsaved: boolean): string | null => (unsaved ? IMPORT_DIRTY_REASON : null);

/** A project path for an imported file that no file uses yet: `/spec.md`, then `/spec-2.md`, ... */
export function importPath(files: Pick<ProjectFile, 'path'>[], name: string): string {
  const taken = new Set(files.map((file) => file.path.toLowerCase()));
  const dot = name.lastIndexOf('.');
  const stem = (dot > 0 ? name.slice(0, dot) : name).trim() || 'document';
  const extension = dot > 0 ? name.slice(dot) : '.md';
  let path = `/${stem}${extension}`;
  for (let index = 2; taken.has(path.toLowerCase()); index += 1) path = `/${stem}-${index}${extension}`;
  return path;
}

/** The saved name of an export: the open file's name with the format's extension (`notes.md` gives `notes.pdf`). */
export function exportFileName(fileName: string, format: GenerateFormat): string {
  const dot = fileName.lastIndexOf('.');
  const stem = (dot > 0 ? fileName.slice(0, dot) : fileName).trim() || 'document';
  return `${stem}.${format}`;
}

/** A document Import stored in the project's documents, which it deletes again (review fix G28). */
export interface StoredCopy {
  id: string;
  name: string;
  role: 'converted' | 'upload';
}

/**
 * Why a stored copy stays after its delete failed, or null when it is gone. A 404 means it is
 * already gone (or out of this account's reach). A definite refusal: it stays. A lost answer or a
 * 5xx that is not final: it may still be there.
 */
export function copyProblem(copy: StoredCopy, error: unknown): string | null {
  if (error instanceof ApiError && error.status === 404) return null;
  const what = `${copy.role === 'upload' ? 'The uploaded' : 'The converted'} ${copy.name}`;
  const why = error instanceof Error ? error.message : 'no answer';
  return answerDefinite(error)
    ? `${what} stays in Builder: it was not deleted. ${why}`
    : `${what} may still be in Builder: its delete was not confirmed. ${why}`;
}

/**
 * Deletes Import's stored copies in order (the converted Markdown first, then the upload) with
 * DELETE /artifacts/{id}, and returns the problems: one line for each copy that stays.
 */
export async function discardCopies(
  copies: StoredCopy[],
  remove: (id: string) => Promise<unknown> = deleteArtifact,
): Promise<string[]> {
  const problems: string[] = [];
  for (const copy of copies) {
    try {
      await remove(copy.id);
    } catch (error) {
      const problem = copyProblem(copy, error);
      if (problem) problems.push(problem);
    }
  }
  return problems;
}

interface Pending {
  source: string;
  path: string;
  text: string;
  double: boolean;
  /** The conversion job's warnings, in the server's words (review fix G26). */
  warnings: string[];
}

/**
 * The confirm dialog of Import document: the new file's path, the conversion's warnings, the
 * converted text as plain text, and what Builder keeps. Add file waits while the open file has
 * unsaved edits (`blocked`).
 */
export function ImportDocumentDialog({
  pending,
  busy,
  error,
  blocked = null,
  onConfirm,
  onClose,
}: {
  pending: Pending;
  busy: boolean;
  error: string;
  /** Why Add file is disabled now (unsaved edits in the open file), or null. */
  blocked?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const shown = pending.text.length > PREVIEW_CHARS ? pending.text.slice(0, PREVIEW_CHARS) : pending.text;
  return (
    <Modal
      id="import-document-dialog"
      title={`Add ${pending.path}?`}
      description={`The Markdown that the document job returned for ${pending.source}, shown as plain text. Check it before you add it to the project.`}
      onClose={onClose}
      busy={busy}
      wide
      returnFocus={() => [document.getElementById(EDITOR_IMPORT_ID), document.getElementById(EDITOR_DOC_ACTIONS_ID)]}
    >
      {pending.double && <p className="max-w-prose text-sm font-medium text-amber-300">{DOUBLE_LABEL}</p>}
      <dl className="flex flex-wrap gap-x-2 text-sm">
        <dt className="text-surface-400">New file</dt>
        <dd className="break-all font-mono text-[13px] text-surface-100" data-testid="import-path">
          {pending.path}
        </dd>
      </dl>
      {pending.warnings.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-surface-200">Conversion warnings</h3>
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-surface-200" data-testid="import-warnings">
            {pending.warnings.map((text, index) => (
              <li key={index}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-1.5">
        <h3 className="text-sm font-semibold text-surface-200">Preview</h3>
        {/* Plain text; React escapes it, so nothing in a converted document can run here. */}
        <pre
          tabIndex={0}
          role="region"
          aria-label="Preview of the converted text"
          data-testid="import-preview"
          className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-surface-800 bg-surface-950 p-3 font-mono text-[13px] text-surface-100"
        >
          {shown}
        </pre>
        {shown.length < pending.text.length && (
          <p className="text-sm text-surface-400">
            Showing the first {PREVIEW_CHARS.toLocaleString('en-US')} of {pending.text.length.toLocaleString('en-US')} characters; the whole
            text is added.
          </p>
        )}
      </div>
      <p className="max-w-prose text-sm text-surface-300" data-testid="import-cleanup">
        {importCleanupNote(pending.source)}
      </p>
      {blocked && (
        <p id={ADD_REASON_ID} className="max-w-prose text-sm font-medium text-surface-100">
          {blocked}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-md border border-rose-800 bg-rose-950/30 px-4 py-3 text-sm text-rose-200">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          loading={busy}
          disabled={!!blocked}
          aria-describedby={blocked ? ADD_REASON_ID : undefined}
          icon={<Plus aria-hidden="true" className="h-4 w-4" />}
          onKeyDown={preventRepeatedEnter}
          onClick={onConfirm}
        >
          Add file
        </Button>
      </div>
    </Modal>
  );
}

/**
 * The Editor bar's job status line (contract 7), announced politely as it changes; visually hidden
 * while empty but kept in the accessibility tree, so its first status is announced. A succeeded
 * job's warnings are listed, as in the Documents tab (review fix G26). Never green.
 */
export function EditorJobStatus({
  phase,
  label,
  view,
  origin,
  pollError,
}: {
  /** A step before the job exists ("Uploading spec.pdf…"). */
  phase: string | null;
  /** The action whose job this is (Export as PDF, Import document, ...). */
  label: string | null;
  view: DocumentJobView | null;
  origin: RuntimeOrigin | null;
  pollError: string | null;
}) {
  const outputLabel = view ? jobOutputLabel(view) : null;
  const warnings = view?.status === 'succeeded' ? warningTexts(view) : [];
  return (
    <div
      id={STATUS_ID}
      role="status"
      aria-live="polite"
      className={phase || (view && label) || pollError ? 'max-w-md space-y-0.5 text-right text-sm' : 'sr-only'}
    >
      {phase && <p className="text-surface-100">{phase}</p>}
      {view && label && (
        <p className={view.status === 'failed' || view.status === 'timed_out' ? 'text-rose-300' : 'text-surface-100'}>
          <span className="font-medium">{label}:</span> <span data-job-status="">{jobStatusText(view, origin)}</span>
        </p>
      )}
      {outputLabel && <p className="font-medium text-amber-300">{outputLabel}</p>}
      {warnings.length > 0 && (
        <ul className="space-y-0.5 text-surface-300" data-testid="editor-job-warnings">
          {warnings.map((warning, index) => (
            <li key={index}>{warning}</li>
          ))}
        </ul>
      )}
      {pollError && <p className="text-surface-300">{pollError}</p>}
    </div>
  );
}

type Busy = GenerateFormat | 'import' | null;
type Message = { tone: 'error' | 'notice'; text: string };

/**
 * The Editor's document actions (WS7 step 1b), in its top bar: Export as PDF, DOCX or HTML for the
 * open Markdown file (POST /documents/generate from the editor's text, with no task or project:
 * the caller's own temporary output, integrator decision C3), and Import document (a PDF or DOCX
 * uploaded to the open project, converted to Markdown in the document container, then added as a
 * new project file only after the confirm dialog; Builder then deletes the upload and its
 * Markdown, G28). Every action starts a document job; while the container is not configured or
 * reachable they are disabled with the server's reason, verbatim, and "Check again" beside it.
 * The /docx, /pdf, /ocr and /html commands move focus here.
 */
export function EditorDocActions({
  project,
  file,
  text,
  dirty,
  files,
  onCreate,
  onOpen,
  initialRuntime,
}: {
  project: Pick<Project, 'id'> | null;
  file: ProjectFile | null;
  /** The text in the editor now (unsaved edits included). */
  text: string;
  dirty: boolean;
  files: Pick<ProjectFile, 'path'>[];
  onCreate: (projectId: string, payload: FileCreatePayload) => Promise<ProjectFile>;
  onOpen: (file: ProjectFile) => void;
  /** The runtime to start from, for rendering without a server (static tests). */
  initialRuntime?: DocumentRuntime;
}) {
  const [runtime, recheck, checking] = useDocumentRuntime(true, initialRuntime);
  const job = useDocumentJob();
  const [busy, setBusy] = useState<Busy>(null);
  // The action whose job the status line shows (Export as PDF, Import document, ...).
  const [jobLabel, setJobLabel] = useState<string | null>(null);
  const [phase, setPhase] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const pressed = useRef<string | null>(null);
  const live = useRef(true);
  // Import's stored copies not deleted yet (G28): the converted Markdown first, then the upload.
  const held = useRef<StoredCopy[]>([]);
  // Unsaved edits: the editor's text differs from the file as saved (the page's flag alone can be stale).
  const unsaved = dirty && !!file && text !== file.content;
  const unsavedNow = useRef(unsaved);
  unsavedNow.current = unsaved;

  /** Deletes Import's stored copies, once; returns the lines for copies that stay. */
  const release = () => {
    const copies = held.current;
    held.current = [];
    return discardCopies(copies);
  };
  /** Shows `shown` (if any) now, then adds a line for each stored copy whose delete failed. */
  const releaseAndReport = async (shown: Message | null) => {
    if (shown) setMessage(shown);
    const problems = await release();
    if (live.current && problems.length) setMessage({ tone: 'error', text: [shown?.text ?? '', ...problems].filter(Boolean).join(' ') });
  };

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      // Leaving the Editor during an import: Builder keeps nothing of it (best effort).
      void release();
    };
  }, []);
  useDocumentCommands('editor', () => focusWhenReady(EDITOR_DOC_ACTIONS_ID));
  // A button is disabled while its job runs, which drops keyboard focus to the page: give it back.
  useEffect(() => {
    if (busy || pending || !pressed.current) return;
    const id = pressed.current;
    pressed.current = null;
    if (!document.activeElement || document.activeElement === document.body) document.getElementById(id)?.focus();
  }, [busy, pending]);
  // A poll refused for good (for example the job is no longer visible) ends the wait.
  useEffect(() => {
    if (!(busy && job.jobId && job.ended && job.pollError)) return;
    setBusy(null);
    if (busy === 'import') void releaseAndReport(null);
  }, [busy, job.jobId, job.ended, job.pollError]);

  const fail = (label: string, error: unknown, uncertain = ''): Message => {
    setBusy(null);
    setPhase(null);
    const failed: Message = { tone: 'error', text: startFailureText(`${label} did not finish: `, error, uncertain) };
    setMessage(failed);
    return failed;
  };
  const importFailed = (error: unknown, uncertain = '') => void releaseAndReport(fail(IMPORT_LABEL, error, uncertain));

  const exported = async (format: GenerateFormat, final: DocumentJobView, name: string) => {
    if (!live.current) return;
    if (final.status !== 'succeeded') {
      setBusy(null);
      return;
    }
    const output = final.outputs.find((item) => item.media_type.split(';')[0].trim() === OUTPUT_TYPES[format]) ?? final.outputs[0];
    try {
      if (!output) throw new Error('the job listed no output that this account can read.');
      await downloadArtifact({ id: output.id, original_name: name });
      if (live.current) setMessage({ tone: 'notice', text: `Exported ${name}.` });
    } catch (error) {
      if (live.current) setMessage({ tone: 'error', text: `${EXPORT_LABELS[format]}: ${name} was not downloaded: ${(error as Error).message}` });
    } finally {
      if (live.current) setBusy(null);
    }
  };

  const exportAs = async (format: GenerateFormat) => {
    if (busy || !file) return;
    const name = exportFileName(file.name || file.path.split('/').pop() || 'document', format);
    pressed.current = EXPORT_IDS[format];
    setBusy(format);
    setJobLabel(EXPORT_LABELS[format]);
    setMessage(null);
    job.reset();
    try {
      const accepted = await generateDocument({ format, source: { markdown: text } });
      if (!live.current) return;
      job.watch(accepted.job_id, (final) => void exported(format, final, name));
    } catch (error) {
      // The same text reuses its kept request key; edited text is a new export (G25).
      if (live.current) fail(EXPORT_LABELS[format], error, UNCERTAIN_EXPORT_START);
    }
  };

  const converted = async (final: DocumentJobView, source: ArtifactView) => {
    if (!live.current) return;
    if (final.status !== 'succeeded') {
      // The status line says how the job ended; Builder keeps nothing of this import (G28).
      setBusy(null);
      void releaseAndReport(null);
      return;
    }
    held.current = [...final.outputs.map((item): StoredCopy => ({ id: item.id, name: item.original_name, role: 'converted' })), ...held.current];
    const output = final.outputs.find((item) => isMarkdownType(item.media_type)) ?? final.outputs[0];
    try {
      if (!output) throw new Error('the job listed no converted text that this account can read.');
      const converted = await artifactText(output.id);
      if (!live.current) return;
      setAddError('');
      setPending({
        source: source.original_name,
        path: importPath(files, output.original_name || 'document.md'),
        text: converted,
        double: isDoubleEvidence(final.evidence),
        warnings: warningTexts(final),
      });
    } catch (error) {
      if (live.current) importFailed(error);
    } finally {
      if (live.current) setBusy(null);
    }
  };

  const onPick = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    // Cleared at once, so choosing the same file again (a retry) is a new choice.
    input.value = '';
    if (!chosen || !project || busy) return;
    const reasons = importCheck(chosen);
    if (reasons.length) {
      setMessage({ tone: 'error', text: `${chosen.name} was not imported. ${reasons.join(' ')}` });
      return;
    }
    pressed.current = EDITOR_IMPORT_ID;
    setBusy('import');
    setJobLabel(IMPORT_LABEL);
    setMessage(null);
    job.reset();
    setPhase(`Uploading ${chosen.name}…`);
    let stored: ArtifactView;
    try {
      stored = await uploadArtifact(chosen, { projectId: project.id });
    } catch (error) {
      if (live.current) importFailed(error);
      return;
    }
    held.current = [{ id: stored.id, name: stored.original_name, role: 'upload' }];
    if (!live.current) {
      void release();
      return;
    }
    setPhase(null);
    try {
      const accepted = await createJob({ artifact_id: stored.id, operation: 'convert', params: { target: 'markdown' } });
      if (!live.current) return;
      job.watch(accepted.job_id, (final) => void converted(final, stored));
    } catch (error) {
      // The upload's key ended with its answer: importing again uploads again (G25). Its copy is
      // deleted here, so a conversion that did start finds its input gone (G28).
      if (live.current) importFailed(error, UNCERTAIN_IMPORT_START);
    }
  };

  const add = async () => {
    if (!pending || !project || adding || addFileBlock(unsavedNow.current)) return;
    setAdding(true);
    setAddError('');
    try {
      const name = pending.path.split('/').pop() || 'document.md';
      const created = await onCreate(project.id, { name, path: pending.path, content: pending.text, language: 'markdown', is_folder: false });
      if (!live.current) return;
      setPending(null);
      // Opening the new file never discards edits made meanwhile (G23).
      const opened = !addFileBlock(unsavedNow.current);
      if (opened) onOpen(created);
      void releaseAndReport({
        tone: 'notice',
        text: opened
          ? `Added ${created.path} and opened it.`
          : `Added ${created.path}. It was not opened, because the open file has unsaved edits.`,
      });
    } catch (error) {
      if (live.current) setAddError(`The file was not added: ${(error as Error).message}`);
    } finally {
      if (live.current) setAdding(false);
    }
  };

  const toExport = exportReason(project, file, text, runtime);
  const toImport = importReason(project, unsaved, runtime);
  const importReasonId = toImport && toImport === toExport ? EXPORT_REASON_ID : IMPORT_REASON_ID;
  // "Check again" goes beside the line that shows the container's own reason (G30).
  const reasonNow = runtimeReason(runtime);
  const recheckFor = reasonNow && toExport === reasonNow ? EXPORT_REASON_ID : reasonNow && toImport === reasonNow ? importReasonId : null;
  return (
    <div id={EDITOR_DOC_ACTIONS_ID} role="group" aria-label="Document actions" tabIndex={-1} className="flex min-w-0 flex-col items-end gap-1">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {(['pdf', 'docx', 'html'] as const).map((format) => (
          <Button
            key={format}
            id={EXPORT_IDS[format]}
            type="button"
            size="sm"
            variant="secondary"
            icon={
              format === 'pdf' ? (
                <FileDown aria-hidden="true" className="h-4 w-4" />
              ) : format === 'docx' ? (
                <FileText aria-hidden="true" className="h-4 w-4" />
              ) : (
                <FileCode2 aria-hidden="true" className="h-4 w-4" />
              )
            }
            loading={busy === format}
            disabled={!!toExport || (busy !== null && busy !== format)}
            aria-describedby={toExport ? EXPORT_REASON_ID : undefined}
            onClick={() => void exportAs(format)}
          >
            {EXPORT_LABELS[format]}
          </Button>
        ))}
        <Button
          id={EDITOR_IMPORT_ID}
          type="button"
          size="sm"
          variant="secondary"
          icon={<FileInput aria-hidden="true" className="h-4 w-4" />}
          loading={busy === 'import'}
          disabled={!!toImport || (busy !== null && busy !== 'import')}
          aria-describedby={toImport ? importReasonId : undefined}
          onClick={() => picker.current?.click()}
        >
          {IMPORT_LABEL}
        </Button>
        <input ref={picker} type="file" accept={IMPORT_ACCEPT} hidden tabIndex={-1} onChange={(event) => void onPick(event)} />
      </div>
      {toExport ? (
        <p id={EXPORT_REASON_ID} className="max-w-md text-right text-sm text-surface-400">
          {toExport}
        </p>
      ) : (
        <>
          <p className="max-w-md text-right text-sm text-surface-400">{EXPORT_SCOPE_NOTE}</p>
          <p className="max-w-md text-right text-sm text-surface-400">{EXPORT_STORAGE_NOTE}</p>
        </>
      )}
      {toImport && toImport !== toExport && (
        <p id={IMPORT_REASON_ID} className="max-w-md text-right text-sm text-surface-400">
          {toImport}
        </p>
      )}
      {recheckFor && <CheckAgain id={CHECK_ID} describedBy={recheckFor} checking={checking} onCheck={recheck} />}
      <EditorJobStatus phase={phase} label={jobLabel} view={job.job} origin={runtimeOrigin(runtime)} pollError={job.pollError} />
      {message &&
        (message.tone === 'error' ? (
          <p role="alert" className="max-w-md rounded-md border border-rose-800 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">
            {message.text}
          </p>
        ) : (
          <p role="status" className="max-w-md text-right text-sm text-surface-300">
            {message.text}
          </p>
        ))}
      {pending && (
        <ImportDocumentDialog
          pending={pending}
          busy={adding}
          error={addError}
          blocked={addFileBlock(unsaved)}
          onConfirm={() => void add()}
          onClose={() => {
            if (adding) return;
            setPending(null);
            // Cancel: nothing is added, and Builder deletes the upload and its Markdown (G28).
            void releaseAndReport(null);
          }}
        />
      )}
    </div>
  );
}
