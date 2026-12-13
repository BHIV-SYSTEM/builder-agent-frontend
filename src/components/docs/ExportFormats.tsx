import { useEffect, useRef, useState } from 'react';
import { FileCode2, FileDown, FileText } from 'lucide-react';
import { Button } from '../common/Button';
import { downloadArtifact } from '../../services/artifacts';
import { generateDocument } from '../../services/documents';
import { tasksApi, type TaskDocumentFormat } from '../../services/tasks';
import { CheckAgain } from './CheckAgain';
import { useDocumentJob, useDocumentRuntime } from './hooks';
import { startFailureText } from './jobControl';
import { jobOutputLabel, jobStatusText, runtimeBlock, runtimeOrigin, runtimeReason, UNCERTAIN_BRIEF_START } from './jobs';
import type { DocumentJobView, DocumentRuntime } from '../../types/documents';

export const BRIEF_PDF_LABEL = 'Brief as PDF';
export const BRIEF_PDF_REASON_ID = 'brief-pdf-reason';
export const BRIEF_PDF_STATUS_ID = 'brief-pdf-status';
export const BRIEF_PDF_CHECK_ID = 'brief-pdf-check';
/** Document jobs are for builder accounts (the server answers 403 to candidates). */
export const BRIEF_PDF_CANDIDATE = 'Brief as PDF is available to builder accounts.';
/**
 * What Brief as PDF keeps (review fix G34): the server stores the brief's HTML and the PDF as the
 * caller's temporary documents (ARTIFACT_TEMP_RETENTION_DAYS, 7 by default).
 */
export const BRIEF_PDF_STORAGE_NOTE =
  'Brief as PDF keeps the brief and its PDF on this server as your temporary documents; they expire after 7 days by default.';
export const EXPORT_FORMAT_LABELS: Record<TaskDocumentFormat, string> = {
  docx: 'Brief as DOCX',
  html: 'Packet as HTML',
};
const BUTTON_IDS: Record<TaskDocumentFormat | 'pdf', string> = {
  docx: 'export-brief-docx',
  html: 'export-packet-html',
  pdf: 'export-brief-pdf',
};

/** The PDF a finished Brief as PDF job made (the caller's own temporary document). */
const pdfOutput = (job: DocumentJobView) =>
  job.outputs.find((output) => output.media_type.split(';')[0].trim() === 'application/pdf') ?? job.outputs[0] ?? null;

/**
 * The document formats of the Hand-over exports (WS7). Brief as DOCX and Packet as HTML download
 * from GET /tasks/{id}/export?format=docx|html, which the API process builds from this task's own
 * records (no container, no model). Brief as PDF (step 1b) asks the document container to render
 * the brief: POST /documents/generate with a task_brief source and no task or project (integrator
 * decision C3: the PDF is the caller's own temporary document, so a mentor can export it too and
 * the task's Documents list stays as it is), then polls the job and downloads its output. It is
 * disabled with the server's reason, verbatim, while the container is not configured or reachable.
 */
export function ExportFormats({
  taskId,
  briefRevision,
  candidate = false,
  initialRuntime,
}: {
  taskId: string;
  /**
   * The task's revision (or its last update time): part of Brief as PDF's request identity in the
   * browser only, so a changed brief is a new request with a new key (review fix G24).
   */
  briefRevision?: string | number;
  /** Candidate accounts have no document jobs: Brief as PDF says so and nothing is requested. */
  candidate?: boolean;
  /** The runtime to start from, for rendering without a server (static tests). */
  initialRuntime?: DocumentRuntime;
}) {
  const [busy, setBusy] = useState<TaskDocumentFormat | 'pdf' | null>(null);
  const [message, setMessage] = useState<{ tone: 'error' | 'notice'; text: string } | null>(null);
  const [runtime, recheck, checking] = useDocumentRuntime(!candidate, initialRuntime);
  const job = useDocumentJob();
  const live = useRef(true);
  const pressed = useRef<TaskDocumentFormat | 'pdf' | null>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  // A button is disabled while its download runs, which drops keyboard focus to the page: give it back.
  useEffect(() => {
    if (busy || !pressed.current) return;
    const id = BUTTON_IDS[pressed.current];
    pressed.current = null;
    if (!document.activeElement || document.activeElement === document.body) document.getElementById(id)?.focus();
  }, [busy]);

  const run = async (format: TaskDocumentFormat) => {
    const label = EXPORT_FORMAT_LABELS[format];
    pressed.current = format;
    setBusy(format);
    setMessage(null);
    try {
      await tasksApi.exportDocument(taskId, format);
      if (live.current) setMessage({ tone: 'notice', text: `${label} downloaded.` });
    } catch (error) {
      if (live.current) setMessage({ tone: 'error', text: `${label} not downloaded: ${(error as Error).message}` });
    } finally {
      if (live.current) setBusy(null);
    }
  };

  // Brief as PDF: the job is polled; only a succeeded job's own output is downloaded.
  const finished = async (final: DocumentJobView) => {
    if (!live.current) return;
    if (final.status !== 'succeeded') {
      setBusy(null);
      return;
    }
    const output = pdfOutput(final);
    try {
      if (!output) throw new Error('the job listed no PDF that this account can read.');
      await downloadArtifact(output);
      if (live.current) setMessage({ tone: 'notice', text: `${BRIEF_PDF_LABEL} downloaded.` });
    } catch (error) {
      if (live.current) setMessage({ tone: 'error', text: `${BRIEF_PDF_LABEL} not downloaded: ${(error as Error).message}` });
    } finally {
      if (live.current) setBusy(null);
    }
  };

  const briefPdf = async () => {
    pressed.current = 'pdf';
    setBusy('pdf');
    setMessage(null);
    job.reset();
    try {
      const accepted = await generateDocument({ format: 'pdf', source: { task_brief: taskId } }, { version: briefRevision });
      if (!live.current) return;
      job.watch(accepted.job_id, (final) => void finished(final));
    } catch (error) {
      if (!live.current) return;
      setBusy(null);
      setMessage({ tone: 'error', text: startFailureText(`${BRIEF_PDF_LABEL} did not start: `, error, UNCERTAIN_BRIEF_START) });
    }
  };
  // A poll refused for good (for example the job is no longer visible) ends the wait.
  useEffect(() => {
    if (busy === 'pdf' && job.jobId && job.ended && job.pollError) setBusy(null);
  }, [busy, job.jobId, job.ended, job.pollError]);

  const reason = candidate ? BRIEF_PDF_CANDIDATE : runtimeBlock(runtime);
  // "Check again" goes beside the container's own reason, never beside the candidate note (G30).
  const recheckable = !candidate && runtimeReason(runtime) !== null;
  const view = job.job;
  const outputLabel = view ? jobOutputLabel(view) : null;
  return (
    <div className="space-y-2">
      <div role="group" aria-label="Document formats" className="flex flex-wrap items-center gap-2">
        {(['docx', 'html'] as const).map((format) => (
          <Button
            key={format}
            id={BUTTON_IDS[format]}
            type="button"
            variant="secondary"
            icon={
              format === 'docx' ? (
                <FileText aria-hidden="true" className="h-4 w-4" />
              ) : (
                <FileCode2 aria-hidden="true" className="h-4 w-4" />
              )
            }
            loading={busy === format}
            disabled={busy !== null && busy !== format}
            onClick={() => void run(format)}
          >
            {EXPORT_FORMAT_LABELS[format]}
          </Button>
        ))}
        <Button
          id={BUTTON_IDS.pdf}
          type="button"
          variant="secondary"
          icon={<FileDown aria-hidden="true" className="h-4 w-4" />}
          loading={busy === 'pdf'}
          disabled={!!reason || (busy !== null && busy !== 'pdf')}
          aria-describedby={reason ? BRIEF_PDF_REASON_ID : undefined}
          onClick={() => void briefPdf()}
        >
          {BRIEF_PDF_LABEL}
        </Button>
        {reason && (
          <span id={BRIEF_PDF_REASON_ID} className="text-sm text-surface-400">
            {reason}
          </span>
        )}
        {recheckable && <CheckAgain id={BRIEF_PDF_CHECK_ID} describedBy={BRIEF_PDF_REASON_ID} checking={checking} onCheck={recheck} />}
      </div>
      {!reason && <p className="max-w-prose text-sm text-surface-400">{BRIEF_PDF_STORAGE_NOTE}</p>}
      {/* Brief as PDF's job, announced politely as it changes (contract 7); visually hidden while
          empty but kept in the accessibility tree, so its first status is announced. Never green. */}
      <div id={BRIEF_PDF_STATUS_ID} role="status" aria-live="polite" className={view || job.pollError ? 'space-y-1 text-sm' : 'sr-only'}>
        {view && (
          <p className={view.status === 'failed' || view.status === 'timed_out' ? 'text-rose-300' : 'text-surface-100'}>
            <span className="font-medium">{BRIEF_PDF_LABEL}:</span> <span data-job-status="">{jobStatusText(view, runtimeOrigin(runtime))}</span>
          </p>
        )}
        {outputLabel && <p className="max-w-prose font-medium text-amber-300">{outputLabel}</p>}
        {job.pollError && <p className="text-surface-300">{job.pollError}</p>}
      </div>
      {message &&
        (message.tone === 'error' ? (
          <p role="alert" className="rounded-md border border-rose-800 bg-rose-950/30 px-4 py-3 text-sm text-rose-200">
            {message.text}
          </p>
        ) : (
          <p role="status" className="text-sm text-surface-300">
            {message.text}
          </p>
        ))}
    </div>
  );
}
