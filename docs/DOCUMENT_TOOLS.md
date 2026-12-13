# Document tools (Stage 2 part 1, WS7, 13 December 2026)

WS7 of the 10 December plan in two steps, built against the binding contract `.scratch/plan-2026-12-10/impl/CONTRACT_STAGE2_PART1_DOCUMENTS.md` in the workspace. The server's checks and answers are authoritative; the browser only asks and shows them. **Nothing in either step sends anything to a model** (deviation D6), and the browser never parses a document: text that came from a document is shown as text, never as HTML.

- **Step 1b** (below): document jobs in the network-off document container, through `/api/v1/documents`, the manifest and paged reads, Brief as PDF, the Documents tab's Read, Convert to Markdown and OCR, the Editor's document actions, and the `/docx`, `/pdf`, `/ocr`, `/html` commands as browser commands. The fixes after the independent review are in "Review fixes (step 1b)", after the step 1b part.
- **Step 1a** (further down, as built; 1b changes are marked): uploads, Brief as DOCX, Packet as HTML and the Documents tab without the container.

## Step 1b: document jobs (13 December 2026)

Contract sections 5.1, 5.2, 5.4, 7, 9 (D1), 10, 11 and 13, plus the integrator decisions C1 to C4 of 13 Dec. The backend is the step 1b build (migration `75c2225428c4`; its `docs/DOCUMENT_TOOLS.md`, "Document jobs and routes (step 1b)"). Where the brief and the backend code differ, the code was followed (see "Differences found").

### Services

- **`src/services/documents.ts`**: `runtimeStatus` (GET `/documents/runtime`), `createJob` (POST `/documents/jobs` `{artifact_id, operation, params}`), `getJob`, `cancelJob` (POST `/documents/jobs/{id}/cancel`, no body and no key), `generateDocument` (POST `/documents/generate` `{format, source, title?, task_id?, project_id?}`). Answers are read tolerantly: a runtime answer missing `reachable` reads as **not** reachable, never as available.
- **`src/services/artifacts.ts`** adds `getManifest`, `readArtifact` (`?anchor=&cursor=&max_tokens=`; follow `next_cursor` with the same anchor) and `artifactText` (a converted file's text for Import document's preview). The artifact view gains `pages`, `manifest_ready` and `extracted` (optional, so a step 1a server still renders).
- **Request keys (F3)**: `src/services/requestTickets.ts` is the one helper for uploads and document jobs. A key is tied to the API address and the request (the Markdown by its SHA-256; for Brief as PDF also the task's revision, which is never sent, G24); it is kept after a lost answer or a 5xx that is not final (such as 503 `storage_unavailable`), so a retry is answered from the server's record, and ended by every 2xx, every 4xx and 503 `feature_disabled`. The upload behaviour is unchanged (the upload tests pass as before).

### Job status and polling

- One poller (`watchJob` in `src/components/docs/jobs.ts`, used by `useDocumentJob` in `hooks.ts`): GET the job at once, then every **1.5 s** while it is `queued` or `running`; stop on a final status and on unmount. A lost answer or a 5xx that is not final is shown ("The job could not be checked just now (…). Trying again.") and polling goes on, waiting longer after each consecutive failure: 1.5 s, 3 s, 6 s, 12 s, then 15 s at most, and 1.5 s again after an answer (G35); a definite refusal (a 4xx) ends it. The decisions behind polling, starting, cancelling and a final status are pure functions in `src/components/docs/jobControl.ts` (G31). A result is shown only from a job view whose status is final, never from the 202 that started it (it may already say `succeeded` from the cache, or `failed` for the quota).
- Status texts, exact (contract 7): *Queued*, *Running in the document container*, *Done*, *Done (offline test double)*, *Failed: <error_text>*, *Timed out*, *Cancelled*. **C1:** while GET `/documents/runtime` says `offline_test_double`, a running job reads *Running in the offline test double*. *Done (offline test double)* follows `evidence.origin`, so a cached double result is never plain *Done*. A cached job adds *Reused the stored result of an earlier identical job.*
- Each status line is a `role="status"` region with `aria-live="polite"`. It stays in the accessibility tree while empty (visually hidden with `sr-only`, not `display: none`), so the first status is announced too.
- **Never green.** No job state, output or label uses a success colour: a container run proves the run, not the content. Failures and timeouts are rose; the honesty labels are amber.
- **C2 labels:** an `ocr_text` output from the real container (`tool_version` `bhiv-docs/…`) shows *OCR text from RapidOCR (PP-OCR models). Accuracy is not checked for this document.* Anything the offline double made (`evidence.origin` `offline_test_double`, or `tool_version` starting `bhiv-docs-offline-double/`) shows *Made by the offline test double: fixed test text, not a reading, conversion or OCR of your document.* and never the OCR label or container wording. While the runtime is the double, the Documents tab says *This server runs document jobs in the offline test double, not the document container: every result is fixed test text.* instead of its container sentence, never both; it reads the runtime for every builder account, a mentor included (G27). When nothing ran, the server's `evidence.origin` is null (backend G3), and no status or label then claims the container or OCR.

### Hand-over: Brief as PDF

**Brief as PDF** (`src/components/docs/ExportFormats.tsx`) is enabled while the runtime is reachable (the container or the labelled double). It calls `generateDocument({format: "pdf", source: {task_brief: <task id>}})` with **no** `task_id` or `project_id` (**C3**: the PDF is the caller's own temporary document, so a mentor can export it and the task's Documents list stays as it is), polls the job, and downloads its PDF output with the existing download helper, under the server's name (`task-<first 8>-brief.pdf`). While the runtime is being checked it says *Checking whether the document container is available…*; when it is not reachable the button is disabled with the server's reason **verbatim** (*The document container is not configured on this server.* or *The document container is not available (Docker is not running or not reachable).*), linked with `aria-describedby`, with **Check again** beside it (G30). While it can run, one line says what it keeps: *Brief as PDF keeps the brief and its PDF on this server as your temporary documents; they expire after 7 days by default.* (G34). Its request identity includes the task's revision, so a brief made after the task changed is a new request (G24). A candidate account sees *Brief as PDF is available to builder accounts.* (document routes answer 403 to candidates) and nothing is requested. Brief as DOCX and Packet as HTML are unchanged and never need the container. The 1a reason *Needs the document container (coming in the next step).* is gone.

### Documents tab

`src/components/docs/DocumentsPanel.tsx`, with one `DocumentRow.tsx` per document and `DocumentReader.tsx`:

- **The list** shows name, type, size, **pages** (`view.pages`; *—* when null), status and, for a job's output, its kind (*Converted*, *OCR text*, *Generated*, *Export*) and *From <name>* when the document it was made from is listed. **C4:** generation sources (`tool` `inline_source` or `task_brief`) are not listed.
- **Document tools by type** (labels exact): PDF: **Read**, **Convert to Markdown**, **OCR**; DOCX: **Read**, **Convert to Markdown**; PNG, JPEG, TIFF, WebP: **Read**, **OCR**; an OCR text with stored text: **Read**. Read opens the reader at once when the text is stored (`extracted`; for an image, `manifest_ready`), without a job, also while the row follows another job (G35); otherwise it runs `extract` (`manifest` for an image) and then opens the reader. Convert to Markdown runs `convert {target: "markdown"}`; on success the list is read again, keeping every page already loaded (G29), and the output appears with Download. OCR runs `ocr`; its `ocr_text` output appears the same way; an OCR job that succeeds with no output says *No OCR text was stored.* with its warnings' texts. Every succeeded job lists its warnings' texts.
- **Cancel** appears beside a job this row started while it is queued or running (POST cancel; the server lets only its creator cancel; *Not cancelled: <server text>* after a refusal; *The cancel was not confirmed: <message>* after a lost answer or a 5xx that is not final, until the polled job is final (G32); a job that finished meanwhile just shows how it ended).
- **The reader** (inline, under its document; keyboard reachable; plain text only): its heading takes focus when it opens for the person who asked; a manifest summary (type, title, pages or sections, words, images, tables, pages with and without text, warning codes); the text by parts in a keyboard-scrollable region (*Next part* follows `next_cursor` with the same anchor); jumps by outline entry, table and, for a PDF, page number (`?anchor=`); *Token estimate: N (characters ÷ 4)* and the anchors the part covers. An image says *An image has no text layer here. Use OCR: its text is added to the list as a new document you can read.* **Close reader** returns focus to Read.
- **Disabled reasons** (one line, linked with `aria-describedby`): a reader who is not a task editor (a mentor) sees the server's exact text *Only the task creator or its assigned builder can run document tools on this task's documents.*; an archived task, *Restore the archived task first.* (F4); otherwise the runtime's reason verbatim, with **Check again** below it (G30), or *Checking whether the document container is available…*. **Reading stored text needs no container and no job**, so Read of an extracted document stays enabled in all three cases.
- **A type filter** (*Show*: All, PDF, DOCX, Images, Images and PDFs, HTML; HTML is any `text/html` document). A document matches by its own type or by the type of the listed document it was made from, so */docx* shows a DOCX with its converted Markdown. A new upload that the filter would hide clears the filter. When nothing matches: *No listed document matches this filter.*

### Editor document actions

`src/components/docs/EditorDocActions.tsx` replaces the registry buttons in the Editor top bar:

- **Export as PDF**, **Export as DOCX**, **Export as HTML** for the open Markdown file (language `markdown`, or a `.md`/`.markdown` name): `generateDocument({format, source: {markdown: <editor text>}})` with no scope (C3), polled, then downloaded as `<file name>.<format>` (for example `notes.pdf`). **Decision: the export takes the text shown in the editor, so unsaved edits are exported**, and the bar says so: *Exports use the text in the editor, unsaved edits included.* A second line says what they keep: *Exports keep the Markdown and the exported file on this server as your temporary documents; they expire after 7 days by default.* (G34). Disabled reasons: *Choose a project first.*, *Open a Markdown (.md) file to export it.*, *The Markdown source is over the 200 KB limit.* (over 204,800 UTF-8 bytes, counted in the browser) and the runtime's reason, with **Check again** beside it (G30).
- **Import document**: choose a PDF or DOCX (a name that is not `.pdf` or `.docx` gets only *Import document takes a PDF or DOCX file.*; the size reason *Over the 25 MB upload limit.* still applies, G33), upload it with `project_id` = the open project (the server allows only the owner), run `convert {target: "markdown"}`, poll, fetch the output's text, then a confirm dialog on the shared `Modal` (focus trap): *Add /<name>.md?*, the new path (the first free one: `/spec.md`, `/spec-2.md`, …), the conversion's warnings under *Conversion warnings* (G26), a plain-text preview (the first 4,000 characters), for a double output the C2 label, and *When you add the file or cancel, Builder deletes its stored copy of <name> and the converted Markdown. Only an added project file stays.* (G28). **Add file** posts `POST /projects/{id}/files` and opens the new file; then, and on **Cancel**, Builder deletes the converted Markdown and then the upload (`DELETE /artifacts/{id}`), and says which file stays, and why, if a delete fails (G28). **Decision:** Import is disabled with *Save your edits first: Import document opens the new file.* while the open file has unsaved edits, and so is Add file while the dialog is open (G23), so opening the new file never discards them.
- The bar's job status line follows the same rules as above.

### Commands `/docx`, `/pdf`, `/ocr`, `/html` (deviation D1)

The four commands are `ui` commands (no registry button). `planInput` now plans them as browser commands while they are available (also before the registry loads); while the flag is off they are refused with the server's reason (*/pdf: Document tools are switched off on this server. Nothing was sent.*). A page with document tools registers itself while mounted (`src/components/docs/documentCommands.ts`, like `paletteEvents`):

- **on a task page** (the task command bar or the palette) they select the Documents tab with the filter (*/docx* DOCX, */pdf* PDF, */ocr* Images and PDFs, */html* HTML) and move focus to the panel heading;
- **in the Editor** they move focus to the document actions (the group labelled *Document actions*);
- **elsewhere** (for example the Builder Workspace box) they are refused locally: */pdf works on a task page (its Documents tab) or in the Code Editor. Nothing was sent.*
- **With a prompt** they also show *Document prompts need the agent runtime (WS0). Use the buttons for now.* and nothing is sent anywhere; in the task bar the unused prompt stays in the box.
- **The palette** shows that note on their detail view and a **Run /pdf** button that closes the palette and acts on the page; where no page handles them, Run is disabled with */pdf works on a task page (its Documents tab) or in the Code Editor.*
- Other `ui` commands (`/skills`, `/mcp`, `/context`) keep their refusal. `PLACEMENT_DEFAULTS` no longer has `handover.exports` or `editor.top_bar`.

### Decisions in step 1b (frontend)

- **E1. Unsaved edits are exported** (the editor's text); Import waits for saved edits (above).
- **E2. Read needs a job only when nothing is stored.** Read of stored text stays enabled while the container is unavailable, on an archived task and for a mentor, because reads never create a job (the brief lists Read among the container actions; this narrows it to the job it may start).
- **E3. Never green**, also for *Done* from the real container (the brief requires it for the double and OCR outputs; a run's success does not verify the content).
- **E4. Outputs follow their source in the filter**, and an upload hidden by the filter clears it.
- **E5. Export names** come from the open file (`notes.md` gives `notes.pdf`) instead of the server's `document.<ext>`; Brief as PDF keeps the server's name.
- **E6. A prompt after a document command stays in the task bar box** (it was not used); without a prompt the box is cleared.
- **E7. The reader is inline** under its document (not a dialog), so the list stays in view; it takes focus only when it opens for the person who pressed Read.
- **E8. Editor fix** (outside the document files): loading another file of the same language into the editor was reported as an edit, so opening a file showed *Unsaved changes* and would have disabled Import document. `src/components/editor/CodeMirrorEditor.tsx` now marks that programmatic sync (`externalSync`) and reports only the person's own edits (`isUserEdit`). Import also compares the editor text with the saved file. The sync also stays out of the undo history (G36).
- **E9. `npm run test:browser:documents`** (`--documents`) runs registration and the documents workflow only, for a shorter run on this machine.

### Differences found (brief and backend code)

- The brief names the server's answer to invoking a `ui` command "409 ui_command"; the backend answers **409 `command_unavailable`** with a `ui_command` reason (its `docs/COMMANDS.md`). The browser never invokes these commands, so nothing depends on it.
- The job view's `outputs` (an addition) is what the UI downloads; `output_artifact_ids` lists the same ids.

### Browser checks (`tests/documents_workflow.mjs`)

In `npm run test:browser` (last) and `npm run test:browser:documents`. Document jobs run in the backend's **labelled offline test double** (`BHIV_BROWSER_DOCUMENTS=double`, the default): it never opens the input and returns fixed fixture text that says so. **No document container runs in these checks.** The checks: Brief as PDF (*Done (offline test double)*, the double's label, a PDF starting `%PDF-`, no task scope); AT-WS7-10 keyboard only (a DOCX fixture uploaded, Read, the reader with the manifest and paged text, Close reader, Convert to Markdown, the output listed *From documents-fixture.docx* with the double's label, downloaded with the double's fixed text); `/ocr`, `/pdf` and `/docx` in the task bar (tab, filter, focus, the WS0 note, nothing sent); an image (Read, OCR, the OCR text listed and read, never the RapidOCR label); `/pdf` refused in the Workspace box; the Editor's Export as PDF and Import document through the confirm dialog by keyboard; `/pdf` from the palette in the Editor; then **AT-WS7-17**: the API restarted with `BHIV_BROWSER_DOCUMENTS=unavailable` (a runner whose docker executable does not exist; the user's Docker is never touched), Brief as DOCX still downloads (`PK`), and Brief as PDF and Convert to Markdown are disabled with exactly *The document container is not available (Docker is not running or not reachable).* while Read of stored text still works. *Review fixes:* the panel's note is the double's sentence and never the container's while the double runs (G27); Import's dialog states what Builder deletes, and afterwards the project stores no document (G28); before AT-WS7-17 the API restarts with `BHIV_BROWSER_DOCUMENTS=double_slow` (each job waits about 4 s) to type in the Editor while Import runs (Add file disabled with the unsaved-edits reason; Cancel keeps the edits and deletes both stored files; G23, G28) and to press **Cancel** on a running Convert to Markdown (the row reads exactly *Convert to Markdown: Cancelled*, the job stores no output and claims no origin, and no output is listed; G31); in AT-WS7-17, **Check again** reads the runtime again and the panel names the container (G27, G30). `tests/commands_workflow.mjs` (AT-WS3-22) now checks that the four registry buttons are gone from the task page and the Editor.

### What has been run (step 1b, 13 December 2026, by the frontend builder)

Against the **uncommitted** step 1b backend in `../upstream-backend` (its working tree on 13 Dec), on this machine (Windows 11), one heavy process at a time:

- `npx tsc -p tsconfig.json --noEmit`: clean.
- `npm test`: **619 passed** (34 files; the 1a baseline was 565 in 33).
- `npm run build`: passed (the existing warning that the CodeMirror chunk is over 500 kB).
- `python -I scripts/check_standards_evidence.py --phase P1`: passed (16 of 16 must items with evidence). `package.json` has no lint script.
- `npm run test:browser`: **84 checks passed** (the 1a baseline was 74; the documents checks went from 5 to 15), 06:37:55Z. `npm run test:browser:daily`: **8 checks passed**. `npm run test:browser:documents` also passed (18 checks) while building. Document jobs ran in the backend's labelled offline test double, then in its unavailable mode; **no document container ran**, and no model was called. The result files and the documents screenshots are kept in `.scratch/plan-2026-12-10/impl/frontend-1b-browser-evidence/` in the workspace; the repository's `review_packets/evidence` was restored, so the integrator's verification writes the committed evidence.
- **Not run:** hosted CI, a screen-reader pass, a real document container behind the UI (the backend measured the container through its API separately), PostgreSQL, and human acceptance.

## Review fixes (step 1b)

After the independent review of step 1b (13 December 2026), the integrator's decisions G23 to G36 were applied here, each with a test. The backend's decisions G1 to G22 are in its `docs/DOCUMENT_TOOLS.md`. No npm package was added.

- **G23 (R4-01). Add file waits for saved edits.** In Import's dialog, Add file is disabled with *Save your edits first: Import document opens the new file.* whenever the open file has unsaved edits. The check runs on every render while the dialog is open, again when Add file is pressed, and once more before the new file opens. If edits appeared meanwhile, the file is added but not opened: *Added /<path>. It was not opened, because the open file has unsaved edits.*
- **G24 (R4-02). Brief as PDF's request identity includes the task's revision** (`task.revision`, or `updated_at` without one). It is added in the browser only: `generateDocument(request, {version})` puts it in the identity, never in the body. A brief made after the task changed is a new request with a new key.
- **G25 (R4-03). Retry texts promise only what a retry does.** After a lost answer, Import says *It may have started. Importing again uploads the file again.*, because the upload's key ended with its answer. An Editor export says *It may have started: exporting the same text again reuses its request key, so it does not start twice. Edited text is a new export.* Brief as PDF says *It may have started: trying again before the task changes reuses its request key, so it does not start twice.* A document's Read, Convert to Markdown and OCR keep the old text, because their retry is always the same request.
- **G26 (R4-04). Import shows the conversion's warnings**, under *Conversion warnings* in the dialog and in the Editor's status line, as the Documents tab does for every succeeded job.
- **G27 (R4-05). One runtime note.** The Documents tab reads `GET /documents/runtime` for every builder account, a mentor included. While its origin is `offline_test_double`, the double's sentence replaces the container's.
- **G28 (R4-06). Import keeps nothing besides the new project file.** The dialog says so before Add file. After Add file, and on Cancel, Builder deletes the converted Markdown and then the upload with `DELETE /artifacts/{id}`. The 1a delete rule allows it: the importer created both, and owns the project. A 404 counts as gone. A failed delete names the file and why: *The converted spec.md stays in Builder: it was not deleted. <reason>*, or after a lost answer *… may still be in Builder: its delete was not confirmed. <reason>* **Choice:** an import that ends early also deletes the copies it holds: the job failed, timed out or was cancelled, its start or the text fetch failed, its poll was refused, or the person left the Editor. A conversion still queued or running then finds its input deleted and keeps no output (backend G13).
- **G29 (R4-07). Job progress survives tabs.** **Choice:** once opened, the Documents panel stays mounted, hidden while another records tab is shown, so its rows keep polling. `focusWhenReady` now tries again until focus lands, because a hidden panel cannot take focus before its tab renders. After a job succeeds, the list reads its first page again and keeps every document already loaded below it (`refreshedItems`), with the last loaded page's cursor. Refresh still starts from the first page.
- **G30 (R4-08). The runtime is checked again.** When the window regains focus or becomes visible, `GET /documents/runtime` is read again, at most once per 30 s. **Check again** sits beside the runtime's reason in Brief as PDF, the Editor's actions and the Documents tab, and reads it at once. The server caches its answer for 30 s, so an early check can repeat the last answer.
- **G31 (R4-09, R4-11). Job control as pure functions**, in `src/components/docs/jobControl.ts`: `rowStart`, `rowActionState`, `followJob` (the watch state), `afterFinal`, `cancelFailure`, `cancelNoteText` and `startFailureText`; `pollDelay` is in `jobs.ts`. `useDocumentJob` and the document row apply them, and node unit tests cover them. The browser presses Cancel on a running job in the backend's slow double (`BHIV_BROWSER_DOCUMENTS=double_slow`). The reader's text block is now `ReaderText`, tested with a `<script>` payload. The vacuous `dangerouslySetInnerHTML` assertion is gone.
- **G32 (R4-10). An unconfirmed cancel says so**: *The cancel was not confirmed: <message>*, after a lost answer or a 5xx that is not final. It goes once the polled job is final. A refusal still says *Not cancelled: <server text>*.
- **G33 (R4-12). Import's own type reason.** A name that is not `.pdf` or `.docx` gets only *Import document takes a PDF or DOCX file.* The upload check's size reason still applies.
- **G34 (R4-13). What Brief as PDF and the exports keep.** One line each: *Brief as PDF keeps the brief and its PDF on this server as your temporary documents; they expire after 7 days by default.* and *Exports keep the Markdown and the exported file on this server as your temporary documents; they expire after 7 days by default.* They show while the action can run. The task page's hint (*… Each downloads to your computer: nothing is sent anywhere, and a download is not recorded on the route.*) now sits under the three buttons it describes, before the document formats.
- **G35 (R4-14). Poll backoff, and Read while a job runs.** Consecutive poll failures wait 1.5 s, 3 s, 6 s, 12 s, then 15 s at most; an answer resets it. Read of stored text stays enabled while a row follows a job.
- **G36. Undo after opening another file.** The editor's sync of another file's text is kept out of the undo history (`Transaction.addToHistory.of(false)`), so Ctrl+Z never brings back the previous file's text.
- **The earlier fixers' notes.** The double's outputs now have the tool `bhiv-docs-offline-double`, and `evidence.origin` is null when nothing ran (backend G3). The labels read only `tool_version` and `evidence.origin`, so C1, C2 and C4 still hold; one test fixture now uses the new tool name. A cut page range (backend G19) is shown with its page count, for example *1,3,5 and 497 more ranges (500 pages)*. A poll of an interrupted job now ends with the server's own text (backend G4); nothing changed here for it.

### Tests of the review fixes

| G | Tests |
|---|-------|
| G23 | `src/documentReviewFixes.test.tsx` (G23 block); browser: typing while Import runs (slow double) |
| G24 | `src/documentReviewFixes.test.tsx` (G24 block: the kept key, a new key for a new revision, nothing sent) |
| G25 | `src/documentReviewFixes.test.tsx` (G25 block) |
| G26 | `src/documentReviewFixes.test.tsx` (G26 block: the dialog and `EditorJobStatus`) |
| G27 | `src/documentReviewFixes.test.tsx` (G27 block); `src/documentJobs.test.tsx` (the double's label); browser: the panel's note in double and unavailable modes |
| G28 | `src/documentReviewFixes.test.tsx` (G28 block: the note, the delete order, the problem texts); browser: no project document after Add file and after Cancel |
| G29 | `src/documentReviewFixes.test.tsx` (G29 block: `refreshedItems`, focus after a hidden panel shows); `src/taskWorkspace.test.tsx` |
| G30 | `src/documentReviewFixes.test.tsx` (G30 block: the 30 s rule, Check again in all three places); browser: Check again reads the runtime again |
| G31 | `src/documentReviewFixes.test.tsx` (G31 blocks: the watch state, row starts, `ReaderText`); browser: Cancel on a running job |
| G32 | `src/documentReviewFixes.test.tsx` (G32 block) |
| G33 | `src/documentReviewFixes.test.tsx` (G33 block) |
| G34 | `src/documentReviewFixes.test.tsx` (G34 block); `src/taskWorkspace.test.tsx` (the hint's place) |
| G35 | `src/documentReviewFixes.test.tsx` (G35 blocks: the delays, a fake-timer run, Read enabled) |
| G36 | `src/documentReviewFixes.test.tsx` (G36 block: CodeMirror history and undo) |

Six of these tests were checked to fail with their fix taken out (G24, G27, G29 focus, G35 backoff, G35 Read and G36).

### Honesty limits of the review fixes

- Hooks and effects still have no unit test of their own (no jsdom, decision G31). The focus and visibility re-check, Import's flow and the kept-mounted panel are covered by pure functions, static renders and the browser suite.
- An import whose upload answer was lost may leave the file stored with the project, because its id is unknown here. Importing the same file again reuses that upload's request key, and that import then deletes it.
- The deletes when the person leaves the Editor mid-import are best effort; nobody sees their answer.
- If the server answered Import's conversion from its result cache, the outputs exist at once. Deleting them after Add file or Cancel still applies, but an import that ends early only deletes the copies whose ids it has.
- A hidden Documents panel is not read again when its tab shows again; Refresh reads it.
- The slow-double browser checks rely on its 4 s wait. On a very slow machine a job could finish before Cancel is pressed.
- While the import dialog is open, the page behind it is inert, so its Save file button cannot be pressed. Cancel, save and import again works (the browser suite checks that Cancel keeps the edits). Ctrl+S while the dialog is open was not checked.

### What has been run (review fixes, 13 December 2026)

Against the uncommitted backend in `../upstream-backend` after its three fixers, on this machine (Windows 11), one heavy process at a time:

- `npx tsc -p tsconfig.json --noEmit`: clean.
- `npx vitest run` on each touched test file: `src/documentReviewFixes.test.tsx` (30 tests, new), `src/documentJobs.test.tsx` (49), `src/documents.test.tsx` (31) and `src/taskWorkspace.test.tsx` (25): all passed.
- `npm test`: **649 passed** in 35 files (619 in 34 before).
- `npm run build`: passed (the existing warning that the CodeMirror chunk is over 500 kB).
- `npm run test:browser:documents`: **20 checks passed** (18 before), with `BHIV_EVIDENCE_DIR` set to `.scratch/plan-2026-12-10/impl/frontend-1b-fix-evidence` in the workspace. Document jobs ran in the backend's labelled offline test double, then its slow mode, then its unavailable mode. **No document container ran**, and no model was called.
- **Not run by the fixer:** the full browser suites (`npm run test:browser` and `--daily`), hosted CI, a screen-reader pass and human acceptance.

### Integrator verification (13 December 2026, before the commit)

The integrator ran these against the backend tree committed with this one, one heavy process at a time:
- `tsc` clean.
- `npm test`: **649 passed** (35 files).
- `npm run build`: passed.
- The standards gate P1: passed.
- `npm run test:browser`: **86 checks passed** (10:36Z).
- `npm run test:browser:daily`: **8 checks passed** (10:37Z).

The evidence went to `.scratch/plan-2026-12-10/impl/browser-evidence-stage2-1b/` in the workspace, so `review_packets/evidence` is unchanged. The real container ran only in the backend's opt-in tests (22 container and 3 job tests passed on image `sha256:303ed1e8…`); none ran behind this UI. **Not run:** hosted CI, a screen-reader pass and human acceptance.

---

## Step 1a (as built on 13 December 2026; step 1b changes are marked)

**Status of the 1a part.** Covered by unit tests with stubbed requests, one real local HTTP server for the multipart body, and static renders (`src/documents.test.tsx`, plus one page-level check in `src/taskWorkspace.test.tsx`). The 1a browser checks ran in the integrator's verification (74 checks, see the review packet).

## Hand-over exports

The task's Hand-over **Exports** sheet keeps Export brief, Export packet and the status snapshot unchanged and adds, beside them:

- **Brief as DOCX**: `GET /tasks/{id}/export?format=docx`, saved as `task-<first 8 characters of the id>-brief.docx`.
- **Packet as HTML**: `GET /tasks/{id}/export?format=html`, saved as `task-<first 8 characters>-packet.html`. The server builds one file with a Content-Security-Policy meta tag that allows no scripts; the browser saves it with `download` and never opens it.
- **Brief as PDF**: disabled, with *Needs the document container (coming in the next step).* beside it (`aria-describedby="brief-pdf-reason"`). *Step 1b: enabled through the document container (see above); that reason is gone.*

Both downloads are built by the API process from the task's own records: no uploaded file, no container, no model. They work without Docker. The browser names the files itself, because the API does not expose `Content-Disposition` across origins (no `Access-Control-Expose-Headers`). When the server's document tools are switched off it answers 503 `feature_disabled`, and the sheet shows *Brief as DOCX not downloaded: Document tools are switched off on this server.* The registry buttons *DOCX*, *PDF*, *OCR* and *HTML* (the `/docx`, `/pdf`, `/ocr`, `/html` commands) stay disabled with *needs WS7* in this step, as the contract asks. *Step 1b: they have no registry buttons any more (see above).*

## Documents tab (task records)

A fourth tab, **Documents**, after History & provenance (`src/components/docs/DocumentsPanel.tsx`). It loads `GET /artifacts?task_id=<task>` when opened. *Step 1b review (G29): once opened, it stays mounted, hidden while another records tab is shown, so a running job keeps its status; Refresh reads the list again.*

- **Who sees what.** The task's creator and assigned builder (the task editors) see **Upload document**, the drop zone and **Delete**. Everyone else who can open the task, the mentor included, sees the list and **Download**, with *Only this task's creator and assigned builder can upload or delete documents.* Candidate accounts see only *Documents are available to builder accounts.* and nothing is requested (the server answers 403 to candidates). The server decides every request; a refusal is shown in its own words (for example a 403 *Only the builder owner or assigned builder can edit this task*).
- **Upload document** opens the file chooser. The **drop zone** below it is a native file input that covers the zone and is transparent: Tab reaches it, Enter or Space opens the chooser, a click opens it, and a file dropped on the zone lands on the input itself. No drag-and-drop code is involved, so the WCAG 2.2 dragging check (`src/accessibilityGuard.test.tsx`) still finds none; dropping is only ever an alternative to the button. The zone shows the global focus ring through `has-[:focus-visible]` because the input itself is invisible.
- **Before sending**, `uploadCheck(file)` (`src/services/artifacts.ts`) refuses a file over 25 MB with *Over the 25 MB upload limit.* and a name outside `.pdf`, `.docx`, `.png`, `.jpg`, `.jpeg`, `.tif`, `.tiff`, `.webp` with *Only PDF, DOCX, PNG, JPEG, TIFF and WebP files can be uploaded.* The server still decides the type from the file's bytes, refuses a mismatch, and names the pre-check rule of a 422 `upload_refused`; the panel shows the server's message with *(rule: …)* when a rule is sent.
- **The list** shows each document's name, type (from the media type the server sniffed), size and status. Status words: *Stored* (`ready`), *Pending*, *Failed*, *Quarantined*. None of them is green: storing a file verifies nothing in it. Pages (step 1b) are not shown yet. *Step 1b: pages are shown.* **Refresh** reads the list again; **Show more documents** follows the server's cursor.
- **Download** saves the content (`GET /artifacts/{id}/content`, always an attachment) under the stored name. A document that is not stored (failed, quarantined, pending) cannot be downloaded; its status is the reason (`aria-describedby`).
- **Delete** asks first, in a dialog on the shared `Modal` (focus trap, Escape, focus return): *Delete <name>?*, **Cancel** and **Delete document**. A delete is a soft delete on the server; the document leaves the list for everyone. If the server answers 404 (deleted meanwhile, or out of reach), the document leaves the list with a note saying so. After a delete, focus returns to **Upload document**.
- **Read, Convert to Markdown and OCR are not shown in step 1a.** They need the document container, which step 1b adds; the panel says so in one line (*Builder stores each file as uploaded. Reading, converting to Markdown and OCR need the document container (coming in the next step).*) instead of a row of disabled buttons on every document. *Step 1b: the tools are shown by type and that line now says where they run.*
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

- Brief as PDF is disabled with its reason (*step 1b: it runs in the offline double and is checked as above*);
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

## Not in step 1a (built in step 1b)

`src/services/documents.ts` (runtime status, jobs, generate), `getManifest` and `readArtifact`, the runtime reason on Brief as PDF and the container actions, job status texts and polling, Editor document actions, and the `/docx`, `/pdf`, `/ocr`, `/html` commands as `ui` commands: all built in step 1b (top of this page).
