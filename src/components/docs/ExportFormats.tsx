import { useEffect, useRef, useState } from 'react';
import { FileCode2, FileText } from 'lucide-react';
import { Button } from '../common/Button';
import { tasksApi, type TaskDocumentFormat } from '../../services/tasks';

export const BRIEF_PDF_REASON = 'Needs the document container (coming in the next step).';
export const BRIEF_PDF_REASON_ID = 'brief-pdf-reason';
export const EXPORT_FORMAT_LABELS: Record<TaskDocumentFormat, string> = {
  docx: 'Brief as DOCX',
  html: 'Packet as HTML',
};
const BUTTON_IDS: Record<TaskDocumentFormat, string> = {
  docx: 'export-brief-docx',
  html: 'export-packet-html',
};

/**
 * The document formats of the Hand-over exports (WS7 step 1a). Brief as DOCX and Packet as HTML
 * download from GET /tasks/{id}/export?format=docx|html, which the API process builds from this
 * task's own records: no uploaded file, no container and no model. Brief as PDF needs the document
 * container that the next step adds, so it is disabled with that reason beside it.
 */
export function ExportFormats({ taskId }: { taskId: string }) {
  const [busy, setBusy] = useState<TaskDocumentFormat | null>(null);
  const [message, setMessage] = useState<{ tone: 'error' | 'notice'; text: string } | null>(null);
  const live = useRef(true);
  const pressed = useRef<TaskDocumentFormat | null>(null);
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
        <Button id="export-brief-pdf" type="button" variant="secondary" disabled aria-describedby={BRIEF_PDF_REASON_ID}>
          Brief as PDF
        </Button>
        <span id={BRIEF_PDF_REASON_ID} className="text-sm text-surface-400">
          {BRIEF_PDF_REASON}
        </span>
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
