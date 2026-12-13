/**
 * Document jobs (WS7 step 1b; Stage 2 part 1 contract 5.4 and 7; backend app/api/routes/documents.py
 * and docs/DOCUMENT_TOOLS.md "Document jobs and routes (step 1b)"). The server decides every job:
 * the browser starts one, polls its view and shows the server's own texts. Nothing here reaches a
 * model, and the browser never parses a document.
 */

/** Why the document container cannot run jobs, in the server's exact words. */
export interface RuntimeReason {
  code: string;
  text: string;
}

/** `container` is the real document container; `offline_test_double` is the labelled browser-test double. */
export type RuntimeOrigin = 'container' | 'offline_test_double';

/** GET /documents/runtime (cached 30 s on the server). */
export interface DocumentRuntime {
  enabled: boolean;
  container: {
    configured: boolean;
    image: string | null;
    reachable: boolean;
    origin: RuntimeOrigin;
    reason: RuntimeReason | null;
  };
}

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'timed_out';
export type JobOperation = 'manifest' | 'extract' | 'convert' | 'ocr';
export type ConvertTarget = 'markdown' | 'html' | 'text';

/** POST /documents/jobs body (sent with an Idempotency-Key). */
export interface JobRequest {
  artifact_id: string;
  operation: JobOperation;
  params?: { target?: ConvertTarget };
}

/** The 202 answer of POST /documents/jobs and POST /documents/generate. Never a final text by itself. */
export interface JobAccepted {
  job_id: string;
  /** May already be succeeded (a cached result) or failed (quota): read the job view before saying so. */
  status: string;
  replayed: boolean;
}

/** An output the caller can read now (the job view lists no other ids). */
export interface JobOutput {
  id: string;
  kind: string;
  media_type: string;
  original_name: string;
  bytes: number;
}

export interface JobWarning {
  code: string;
  text: string;
}

export interface OcrPage {
  anchor: string;
  confidence: number;
  lines: number;
  characters: number;
}

/**
 * What the server recorded about a run (null while queued or running). `origin` says whether a real
 * container ran (`actual_container_execution`) or the labelled offline double
 * (`offline_test_double`); it is null when nothing ran (backend review fix G3: not configured, not
 * reachable, cancelled before a run, input deleted), so no label then claims a container or OCR.
 */
export interface JobEvidence {
  origin?: string | null;
  cached?: boolean;
  warnings?: JobWarning[];
  ocr?: { engine?: string; pages?: OcrPage[] } | null;
  tool_version?: string | null;
  [key: string]: unknown;
}

/** GET /documents/jobs/{id}, and the answer of POST /documents/jobs/{id}/cancel. */
export interface DocumentJobView {
  id: string;
  operation: string;
  /** A JobStatus; kept as a string so a newer server's value still renders. */
  status: string;
  input_artifact_id: string | null;
  output_artifact_ids: string[];
  outputs: JobOutput[];
  evidence: JobEvidence | null;
  error_code: string | null;
  /** Always one of the server's fixed texts, never a container's words. */
  error_text: string | null;
  created_at: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export type GenerateFormat = 'docx' | 'pdf' | 'html';
export type GenerateSource = { markdown: string } | { artifact_id: string } | { task_brief: string };

/** POST /documents/generate body (sent with an Idempotency-Key). */
export interface GenerateRequest {
  format: GenerateFormat;
  source: GenerateSource;
  title?: string;
  task_id?: string;
  project_id?: string;
}

/** `[anchor, rows, columns]` of a table the container found. */
export type ManifestTable = [string, number, number];
/** `[anchor or null, level, title]` of an outline entry. */
export type ManifestOutlineEntry = [string | null, number, string];

/**
 * GET /artifacts/{id}/manifest: the container's JSON (at most 4 KB). Every field is optional and
 * read tolerantly; the values come from a container that may have read a hostile file, so they
 * are only ever shown as text.
 */
export interface DocumentManifest {
  type?: string;
  title?: string;
  pages?: number | null;
  sections?: number | null;
  words?: number | null;
  images?: number | null;
  /** Page ranges ("1-3,5"); a long one is cut by the container ("1,3 and 458 more ranges"). */
  text_pages?: string;
  no_text_pages?: string;
  /** The page counts, present only when a range string was cut (backend review fix G19). */
  text_pages_total?: number;
  no_text_pages_total?: number;
  tables?: ManifestTable[];
  tables_total?: number;
  outline?: ManifestOutlineEntry[];
  outline_total?: number;
  warnings?: string[];
  tool_version?: string | null;
  [key: string]: unknown;
}

/** GET /artifacts/{id}/read: one part of the stored text, at most `max_tokens` (estimate = characters / 4). */
export interface ArtifactRead {
  anchor: string | null;
  /** The anchors this part covers. */
  anchors: string[];
  text: string;
  next_cursor: string | null;
  token_estimate: number;
}

export interface ReadQuery {
  anchor?: string | null;
  cursor?: string | null;
  maxTokens?: number;
}
