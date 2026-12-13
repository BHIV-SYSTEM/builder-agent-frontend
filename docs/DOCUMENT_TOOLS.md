# Document tools, step 1a (Stage 2 part 1, 13 December 2026)

WS7 step 1a of the 10 December plan, built against the binding contract `.scratch/plan-2026-12-10/impl/CONTRACT_STAGE2_PART1_DOCUMENTS.md` (sections 5.2, 5.3, 7 and 10) in the workspace. The backend side is `/api/v1/artifacts` (upload, list, get, content, delete) and the two new formats of `GET /api/v1/tasks/{id}/export`; the server's checks and answers are authoritative. In this step nothing starts a container, nothing reads, converts or OCRs an uploaded file, and nothing is sent to a model.

**Status of this page.** Everything below is built in this repository and covered by unit tests with stubbed requests, one real local HTTP server for the multipart body, and static renders (`src/documents.test.tsx`, plus one page-level check in `src/taskWorkspace.test.tsx`). The browser check `tests/documents_workflow.mjs` (AT-WS7-17) is wired into `npm run test:browser`, but it has **not been run yet**: it needs the step 1a backend, which was built at the same time in the other repository. See "What has been run" at the end.

## Hand-over exports

The task's Hand-over **Exports** sheet keeps Export brief, Export packet and the status snapshot unchanged and adds, beside them:

- **Brief as DOCX**: `GET /tasks/{id}/export?format=docx`, saved as `task-<first 8 characters of the id>-brief.docx`.
- **Packet as HTML**: `GET /tasks/{id}/export?format=html`, saved as `task-<first 8 characters>-packet.html`. The server builds one file with a Content-Security-Policy meta tag that allows no scripts; the browser saves it with `download` and never opens it.
- **Brief as PDF**: disabled, with *Needs the document container (coming in the next step).* beside it (`aria-describedby="brief-pdf-reason"`).

Both downloads are built by the API process from the task's own records: no uploaded file, no container, no model. They work without Docker. The browser names the files itself, because the API does not expose `Content-Disposition` across origins (no `Access-Control-Expose-Headers`). When the server's document tools are switched off it answers 503 `feature_disabled`, and the sheet shows *Brief as DOCX not downloaded: Document tools are switched off on this server.* The registry buttons *DOCX*, *PDF*, *OCR* and *HTML* (the `/docx`, `/pdf`, `/ocr`, `/html` commands) stay disabled with *needs WS7* in this step, as the contract asks.

## Documents tab (task records)

A fourth tab, **Documents**, after History & provenance (`src/components/docs/DocumentsPanel.tsx`). It loads `GET /artifacts?task_id=<task>` when opened.

- **Who sees what.** The task's creator and assigned builder (the task editors) see **Upload document**, the drop zone and **Delete**. Everyone else who can open the task, the mentor included, sees the list and **Download**, with *Only this task's creator and assigned builder can upload or delete documents.* Candidate accounts see only *Documents are available to builder accounts.* and nothing is requested (the server answers 403 to candidates). The server decides every request; a refusal is shown in its own words (for example a 403 *Only the builder owner or assigned builder can edit this task*).
- **Upload document** opens the file chooser. The **drop zone** below it is a native file input that covers the zone and is transparent: Tab reaches it, Enter or Space opens the chooser, a click opens it, and a file dropped on the zone lands on the input itself. No drag-and-drop code is involved, so the WCAG 2.2 dragging check (`src/accessibilityGuard.test.tsx`) still finds none; dropping is only ever an alternative to the button. The zone shows the global focus ring through `has-[:focus-visible]` because the input itself is invisible.
- **Before sending**, `uploadCheck(file)` (`src/services/artifacts.ts`) refuses a file over 25 MB with *Over the 25 MB upload limit.* and a name outside `.pdf`, `.docx`, `.png`, `.jpg`, `.jpeg`, `.tif`, `.tiff`, `.webp` with *Only PDF, DOCX, PNG, JPEG, TIFF and WebP files can be uploaded.* The server still decides the type from the file's bytes, refuses a mismatch, and names the pre-check rule of a 422 `upload_refused`; the panel shows the server's message with *(rule: …)* when a rule is sent.
- **The list** shows each document's name, type (from the media type the server sniffed), size and status. Status words: *Stored* (`ready`), *Pending*, *Failed*, *Quarantined*. None of them is green: storing a file verifies nothing in it. Pages (step 1b) are not shown yet. **Refresh** reads the list again; **Show more documents** follows the server's cursor.
- **Download** saves the content (`GET /artifacts/{id}/content`, always an attachment) under the stored name. A document that is not stored (failed, quarantined, pending) cannot be downloaded; its status is the reason (`aria-describedby`).
- **Delete** asks first, in a dialog on the shared `Modal` (focus trap, Escape, focus return): *Delete <name>?*, **Cancel** and **Delete document**. A delete is a soft delete on the server; the document leaves the list for everyone. If the server answers 404 (deleted meanwhile, or out of reach), the document leaves the list with a note saying so. After a delete, focus returns to **Upload document**.
- **Read, Convert to Markdown and OCR are not shown in step 1a.** They need the document container, which step 1b adds; the panel says so in one line (*Builder stores each file as uploaded. Reading, converting to Markdown and OCR need the document container (coming in the next step).*) instead of a row of disabled buttons on every document.
- When the server's document tools are switched off (503 `feature_disabled`), the panel shows the server's sentence and no upload controls.

**Archived tasks** (review finding F4, 13 Dec 2026): the Documents tab still lists and downloads documents, but Upload document and Delete are disabled. The drop zone is hidden, and the page's own reason, "Restore the archived task first.", is shown and linked to both buttons with `aria-describedby`. The server answers 409 `task_archived` either way.

## Request keys and deadlines

- **Uploads** are multipart (`file`, and `task_id` from the task page) with an `Idempotency-Key` and a **120 s** deadline. The key is tied to the API address, the task or project and the SHA-256 of the file's bytes, and is kept (in memory and `sessionStorage`) until the server answers definitely. After a lost answer, a timeout or a 5xx that is not final, the panel says the file *may have been stored* and that choosing the same file again reuses its request key, so the server answers from its record (the stored document) instead of storing it twice. That includes 503 `storage_unavailable`, which can follow a commit whose answer was lost; the server asks for a retry with the same key (review finding F3, 13 Dec 2026). Only a 4xx or a final 5xx (503 `feature_disabled`) ends the key. Delete follows the same rule: an answer that is not final adds "Refresh the list to check whether it was deleted." Without Web Crypto (an insecure origin) the file's name, size and date stand in for its bytes.
- **Downloads** of stored documents have a 120 s deadline and the exports 30 s. Both ask for `Accept: */*`.

## API client change (`src/services/api.ts`)

- A caller's `Accept` header is kept; every request that sets none still asks for `application/json`, as before.
- A `FormData` body never gets a `Content-Type` from the client (a caller's value is dropped): `fetch` writes it with the multipart boundary. String bodies are still sent as JSON.
- The full-body deadline, the 401 handling and the error texts are unchanged (`src/apiResilience.test.ts` passes).

## Browser check (AT-WS7-17, `tests/documents_workflow.mjs`)

Runs after the commands workflow in `npm run test:browser`, against the backend's browser fixture, with the blob store in a disposable folder outside the project tree (`ARTIFACT_STORE_ROOT`, removed afterwards). On a synthetic task whose title contains `<script>`:

- Brief as PDF is disabled with its reason;
- **Brief as DOCX** saves a file whose bytes start with `PK`;
- **Packet as HTML** saves one HTML file that the browser's HTML parser reads with the contract's CSP in the meta tag, no `script` element and no `on…` attribute, and the title never runs;
- keyboard only: from the records tab list, End chooses Documents, Tab reaches **Upload document**, Enter opens the file chooser; a small valid PDF (made in the test) is uploaded, listed as PDF, its size in bytes and *Stored*, and the server lists it;
- **Download** saves it under its name with exactly the uploaded bytes;
- **Delete**, confirmed in the dialog, removes it from the list and from the server's list, and focus returns to Upload document.

## What has been run (13 December 2026)

- `npx tsc -b`: passed.
- `npx vitest run` on single files, one process at a time: `src/documents.test.tsx` (29 tests), `src/taskWorkspace.test.tsx` (25), `src/honesty.test.tsx` (14; it also renders the task page), `src/apiResilience.test.ts` (8), `src/themeGuard.test.ts` (3), `src/accessibilityGuard.test.tsx` (2): all passed.
- `node --check` on `tests/documents_workflow.mjs` and `tests/browser_smoke.mjs`, and a structure check of the fixture PDF: passed.
- Tailwind generates the drop zone's `has-[:focus-visible]` ring classes (checked with the Tailwind CLI on the panel).
- **Not run:** the browser suite (needs the step 1a backend), the full unit suite (including the other files that import the task page: `src/accountNames.test.tsx`, `src/taskPeople.test.tsx`, `src/taskProjectLink.test.tsx`, `src/taskReference.test.tsx`, `src/planReview.test.ts`; a read of their assertions found none that counts tabs, buttons or disabled controls page-wide) and the production build (`vite build`), because this machine has little free memory; the integrator runs them.

## Not in this step (1b)

`src/services/documents.ts` (runtime status, jobs, generate), `getManifest` and `readArtifact`, the runtime reason on Brief as PDF and the container actions, job status texts and polling, Editor document actions, and the `/docx`, `/pdf`, `/ocr`, `/html` commands as `ui` commands.
