/**
 * Stored documents (WS7 document tools, Stage 2 part 1 contract 5.2): the artifact view the server
 * returns from /api/v1/artifacts. The server sniffs `media_type` from the bytes and sanitises
 * `original_name`; the browser never decides either.
 */

/** `ready` means stored; it says nothing about what is inside the file. */
export type ArtifactStatus = 'pending' | 'ready' | 'failed' | 'quarantined';

export interface ArtifactView {
  id: string;
  sha256: string;
  bytes: number;
  media_type: string;
  original_name: string;
  /** upload, derived, generated, ocr_text, page_image or export (later stages add more). */
  kind: string;
  /** An ArtifactStatus; kept as a string so a newer server's value still renders. */
  status: string;
  project_id: string | null;
  task_id: string | null;
  run_id: string | null;
  parent_artifact_id: string | null;
  tool: string | null;
  tool_version: string | null;
  created_by: string;
  created_at: string;
  expires_at: string | null;
  /**
   * Step 1b (decision B13): the page count from the stored manifest (null when there is none or it
   * has no pages), whether a manifest is stored, and whether the text is stored for paged reads (a
   * succeeded extract; for an OCR text, its chunks exist). Optional: a step 1a server omits them.
   */
  pages?: number | null;
  manifest_ready?: boolean;
  extracted?: boolean;
}

/** GET /artifacts: one page, newest first; `next_cursor` is null on the last page. */
export interface ArtifactPage {
  items: ArtifactView[];
  next_cursor: string | null;
}

/** Where a document belongs. With neither, it is the caller's own unscoped document. */
export interface ArtifactScope {
  projectId?: string | null;
  taskId?: string | null;
}

export interface ArtifactQuery extends ArtifactScope {
  kind?: string;
  cursor?: string | null;
  /** The server's default is 50 and its cap 100. */
  limit?: number;
}
