# Review packet - frontend - 13 December 2026: Stage 2 part 1b (document jobs: Read, Convert to Markdown, OCR, Brief as PDF, Editor document actions)

**Overall status: PARTIAL**, not an accepted delivery. On `feat/governed-coding-runtime`, on top of `adc2f21` (part 1a, merged into `main` as `4aaf424` by PR #7). Contract: `.scratch/plan-2026-12-10/impl/CONTRACT_STAGE2_PART1_DOCUMENTS.md`, step 1b. Decisions C1-C4, E1-E9 and G23-G36 are in `docs/DOCUMENT_TOOLS.md`.

**What it adds:**
- **`services/documents.ts`:** runtime, jobs, cancel and generate. It also adds `getManifest` and `readArtifact`. Request keys follow the uploads' rules through `requestTickets.ts`.
- **One job poller:** every 1.5 s, backing off after failures to at most 15 s. It stops on a final status and on unmount.
- **Exact status texts.** "Running in the offline test double" and "Done (offline test double)" appear whenever the backend's double ran (C1). No job state is ever green.
- **Labels:** the RapidOCR label appears only on real container OCR text (C2), and the double's outputs say they are fixed test text.
- **Brief as PDF:** generated from the task brief with no scope (C3), with the revision in its request identity. While the container is unreachable it is disabled with the server's reason and a "Check again" button.
- **The Documents tab:**
  - a Pages column;
  - Read, Convert to Markdown and OCR, by file type;
  - an inline plain-text reader: manifest, parts, Next part, anchors and the token estimate;
  - Cancel, and a type filter.
  - Job progress survives a tab switch.
- **The Editor's document actions:**
  - Export as PDF, DOCX or HTML of the editor text.
  - Import document converts a PDF or DOCX, shows the result in a confirm dialog, and adds it as a project file. It never discards unsaved edits. Afterwards Builder deletes the upload and its Markdown.
- **Commands:** `/docx`, `/pdf`, `/ocr` and `/html` run in the browser and send no prompt (D1).
- **Editor fix:** the CodeMirror file sync is no longer an edit, and it stays out of the undo history.

**Review:** the independent review's frontend findings were 1 major and 13 minor or nit, all confirmed and fixed (G23-G36). The major one was R4-01: text typed during an import could be lost when the imported file opened. Unit tests in the node environment cover the new job-control rules (`jobControl.ts`), with no new npm package. The backend findings are in that repository's packet.

**Verification:**
- `tsc` clean; vitest **649 passed** (35 files); `npm run build` passed; standards gate P1 passed.
- `npm run test:browser`: **86 checks passed**. They cover:
  - AT-WS7-10, by keyboard;
  - Cancel on a running job, using a slow double;
  - typing during an import;
  - AT-WS7-17 with the container unavailable.
- `npm run test:browser:daily`: **8 checks passed**.
- Both runs (13 Dec, 10:36Z and 10:37Z) used the backend tree committed alongside this one, with its labelled offline document double; no document container ran in them. The real container ran in the backend's opt-in tests (see that packet).

**Not run:** hosted CI, a screen-reader pass, and human acceptance. Hooks and effects have no unit tests, because jsdom was not added.

---

# Review packet - frontend - 13 December 2026: Stage 2 part 1a (Documents tab, Brief as DOCX and Packet as HTML)

**Overall status: PARTIAL**, not an accepted delivery. On `feat/governed-coding-runtime`, on top of `31b76f0` (same tree as `main` `6aa2478`). Contract: `.scratch/plan-2026-12-10/impl/CONTRACT_STAGE2_PART1_DOCUMENTS.md`, step 1a.

**What it adds:**
- **Hand-over Exports:** Brief as DOCX and Packet as HTML. Brief as PDF is disabled, with "Needs the document container (coming in the next step)."
- **A Documents tab in the task Records:**
  - Upload document, by button or by a keyboard-reachable drop zone that is a native file input.
  - The list shows type, size and status; a stored file is never shown green.
  - Download, and Delete with a `Modal` confirmation.
  - Only task editors can upload or delete. On an archived task both are disabled, with "Restore the archived task first."
  - Candidates see a note only.
- **`services/artifacts.ts`:**
  - `uploadCheck`.
  - Multipart upload with an Idempotency-Key. The key is kept after an uncertain answer, meaning a lost answer or a 5xx that is not final, such as 503 `storage_unavailable`.
  - `api.ts` keeps a caller's `Accept` header and never sets Content-Type on FormData; existing requests are unchanged.
- **Browser check `tests/documents_workflow.mjs`** (AT-WS7-17), part of `npm run test:browser`, with a disposable blob store outside the project tree.

**Review:** the independent review's frontend findings are fixed, with tests.
- **F3:** a 503 `storage_unavailable` keeps the upload key.
- **F4:** archived tasks disable upload and delete.
- The backend findings F1, F2 and F5–F7 are in that repository's packet.

**Verification:**
- `tsc` clean; vitest **565 passed** (33 files, at most 2 workers); `npm run build` passed; standards gate P1 passed.
- `npm run test:browser`: **74 checks passed**, including the 5 documents checks. `npm run test:browser:daily`: **8 checks passed**.
- Both browser runs used backend `a0744a6`, with the offline model and runner doubles, at 00:16Z and 00:17Z on 13 Dec. The backend code is identical; only its review packet was added after the runs.

**Not run:** hosted CI, a screen-reader pass, and human acceptance. Read, Convert to Markdown, OCR and Brief as PDF belong to step 1b (the document container), which is not built.

---

# Review packet - frontend - 10 December 2026: Stage 1 (honesty UI, command palette, daily AIM and end of day), merged with main

**Overall status: PARTIAL**, not an accepted delivery. On `feat/governed-coding-runtime`:
- `4269894`: Stage 1;
- `b15cb8c`: merge of `main` `e0f5657` (another developer's coding workflow evidence and test, kept in full);
- `c28a111`: the browser runner prefers `../upstream-backend`;
- `1e80c36`: the browser suite declares its synthetic task text.

The branch still contains `5793f99` (focus scroll margin and the honesty line), which is not yet in `main`.

**What it adds:**
- The honesty checks panel, with one acknowledgement per flag (Approve is disabled until each is ticked).
- The completion chip: green only for a real container run.
- The done dialog, offering the server's grounds.
- Read-only base rules in Studio, and the data-use card.
- Task text is not prefilled into a run unless the server allows it (decision 9a).
- The Ctrl+K palette and Commands button, the task command bar, and `/` in the Workspace.
- Today: AIM preview and confirm, end-of-day review (90% cap), the deep link with copy buttons, and the fill helper (pinned to Niyantran ae0ed40).
- Byte-identical standards copies.

**Verification** (on `1e80c36`):
- `tsc -b`: exit 0.
- vitest: **533 passed** in 32 files (532 of ours plus main's new escaping test).
- `npm run build`: passed.
- Standards gate P1: passed.
- `npm run test:browser`: **69 checks passed**.
- `npm run test:browser:daily`: **8 checks passed** (2026-12-10, 11:16Z).
- Both browser runs used `BHIV_BACKEND_DIR` = `upstream-backend` at `fba2ae7`, the offline model and runner doubles and the FakeNiyantran double. Screenshots were kept out of tracked evidence.

**Not run:**
- hosted CI;
- the opt-in fill-helper check against a real Niyantran page;
- a screen-reader pass;
- independent human acceptance.

---

# Latest update: Riddhi Khatate individual completion & Chrome verification — 2026-12-09

See [RIDDHI_COMPLETION_REPORT.md](RIDDHI_COMPLETION_REPORT.md) for the full requirement-by-requirement completion matrix across both task PDFs (verified against local `89bf44d` prior to merging `b064b34`).

- **Entry point:** `src/main.tsx` → `src/App.tsx` (Task Workspace `/#/tasks`, Coding Runtime `/#/coding`, Source Review `/#/workspace`). Run `npm run dev` against backend `http://127.0.0.1:8000/api/v1`.
- **Core execution flow:** `src/pages/CodingPage.tsx` · `src/components/editor/CodingEvidence.tsx` · `src/pages/TaskDetailPage.tsx`.
- **Proof & evidence retained:** `npm test` **7/7 files, 63/63 tests passed**; `tsc -b --noEmit && npm run build` **passed**; `npm run test:browser` **41/41 Chrome checks passed (0 page errors)** using explicit offline AI/runner doubles (`evidence/riddhi-completion-2026-12-09/browser-results.json`, plus desktop/mobile screenshots and JSON/Markdown sample exports).
- **Blocked / external limits:** Live in-app Docker coding execution and SumScript remain blocked pending Hemanth's Docker Linux daemon / `coding.local.json` setup, Harsha's SumScript handoff, Gate E reproduction, and external BHIV contracts.

---

# Review packet - frontend - 9 December 2026 (night): focus below the sticky top bar; demo honesty line restored

**Overall status: PARTIAL**, not an accepted delivery. A fourth commit on `feat/governed-coding-runtime`, on top of `be5a354`.

- **Focus not obscured (WCAG 2.2, 2.4.11).** The redesign made the window the scroll container under the 56px sticky top bar.
  - **How it was found:** a scratch probe walked keyboard focus backwards (Shift+Tab) from the bottom of Task detail, Settings and Tasks at 1366x768. At each focused control it asked `elementFromPoint` what is on top.
  - **Before:** on a build of `be5a354`, 6 Task detail controls were entirely hidden under the bar: *All tasks*, *Reload saved task*, *Generate guidance*, *Save plan*, a plan field and the *Evidence & mentoring* tab.
  - **The fix:** `src/index.css` gives focusable controls `scroll-margin-top: 4.5rem`. Elements with their own `scroll-mt-*` utility, and the route stations, keep their values.
  - **After:** none hidden, partly or entirely, among the 101 focus stops.
- **Honesty line restored.**
  - For accepted runs, `CodingPage.tsx` again says *PARIKSHAK validation and SETU closure remain external and pending.*, word for word as before the redesign.
  - The redesign's rewording broke the local demo check: `upstream-backend/scripts/demo/e2e_local_demo.py` waits for "... remain external". The design spec also asked to keep the honesty labels.
- **Verification (this commit):**
  - `npx tsc -p tsconfig.json --noEmit`: exit 0.
  - `npx vitest run`: 455 passed in 26 files.
  - `npm run build`: passed, with the existing CodeMirror chunk warning.
  - `npm run test:browser`: passed, 56 checks, `run_at` 2026-12-09T18:34:23Z. It refreshed `review_packets/evidence/`.
  - **Local Builder and Niyantran demo check:** `python -m scripts.demo.e2e_local_demo --confirm-reset --ui-dist <this build>` passed **37/37 steps** with this exact build. It ran against the real local Niyantran stack, its Parikshak stand-in and Mailpit, with Builder's model and runner doubles. Its screenshots show this design, and its evidence was kept outside this repository. At the end it reset the local stack, reseeded it and left it running.
- **Label check:** every UI text that the demo check and `tests/niyantran_workflow.mjs` click or wait for exists in the source. Texts that belong to Niyantran's own web pages were excluded. `tests/niyantran_workflow.mjs` itself was not run.
- **Unchanged:** the curated design screenshots in `review_packets/evidence/design-2026-12-09/`. This commit changes only focus scrolling and the accepted-run sentence, and none of those views shows either.
- **Known, cosmetic:** the demo check crops some panels with `scrollIntoView({block: 'start'})`. The sticky top bar therefore covers the top edge of those crops (a non-focusable panel keeps no scroll margin).

---

# Review packet - frontend - 9 December 2026 (night): design evidence retaken on the final tree

**Overall status: PARTIAL**, not an accepted delivery. A third local commit on `feat/governed-coding-runtime`, on top of `65c7a9e`. It changes evidence and documentation only, no source.

- **Why:** the 16 screenshots and `design-checks.json` in `review_packets/evidence/design-2026-12-09/` came from `ace1d5a`, before the review fixes. Those fixes changed visible text, for example the Tasks dot key and the Coding activity line.
- **What:** the same scratch tour (64 views) retook them from `65c7a9e` between 18:15:06 and 18:16:45 UTC. It ran on a fresh build of that commit (1,362,212 bytes), the same size as the build that passed the browser suite at 18:07:17 UTC. Three captures were byte-identical and are unchanged.
- **Results:**
  - On each of the 64 views: no horizontal overflow, one `h1` and no skipped heading level.
  - No text below WCAG AA among 7,272 elements, and no enabled field edge below 3:1.
  - None of the 688 route markers is below 3:1.
  - All 296 focus stops have a 2px outline at 3:1 or more.
  - No animation runs under reduced motion.
  - Fonts come only from the app's own files.
  - The sticky task page, the sign-in tab keys, the Coding tab-content heights and the Studio first screen measure the same as before.
- **Not covered:** the same limits as the entries below: no screen reader, zoom or high-contrast pass, no hosted CI, and no independent acceptance.

# Review packet - frontend - 9 December 2026 (night, follow-up): review fixes for the hand-to-hand design

**Overall status: PARTIAL**, not an accepted delivery. A second local commit on `feat/governed-coding-runtime`, on top of `ace1d5a` (the design commit below). Neither is pushed. Independent acceptance, a screen-reader pass and hosted CI are still pending.

**What the review found, and what changed.** An adversarial review of `ace1d5a` reported 15 findings (R1 to R15). All are fixed except R15, which is kept and documented.
- **R1, a run for an earlier plan.** A coding run counts only for the plan it started from, as the server's `accepted_run()` and `task_unchanged()` require.
  - On the task page, the history decides: a run is set aside when a plan was saved after it started and the plan differs from the one it started with. Coding then asks for a new run, and the band says why. The run stays listed, marked *Started for an earlier version of the plan*.
  - Lists and the Dashboard have no history. There, a run counts only while at most one write followed its start with the plan approved; otherwise Coding reads *not known*. No server field was added: the backend is outside this change.
- **R2, R5, archived and done tasks.** `taskRoute` now settles both: no turn markers, holders or next steps, and the stamps stay. The rail, strip, dots and band agree. Only the task owner or the assigned builder is asked to restore or reopen; everyone else reads that only they can. The task page and the list now treat a done task the same way.
- **R3.** A correction that is someone else's to fix starts with who holds it, for example *With coding-owner-fixture (run owner): start a revised attempt. You asked for a revision.*
- **R4.** Without the history, an editor's empty run list proves nothing while the other editor (the task owner or a builder assignee) may start runs. Coding then reads *not known* and names that person.
- **R6.** On a stopped run (tests failed, timed out, blocked) the reviewer gets the turn at Review: *Reject this attempt or request a revision*. This matches the Coding page, the reviewer's lane and the Dashboard.
- **R7.** A local Parikshak stand-in rejection is a neutral turn (rework, then resubmit) that keeps its stand-in label. It is never a red correction. A real Parikshak or reviewer decision stays a correction.
- **R8.** Without the history, an approval with no mentor is flagged as a self-approval. With a mentor, the list cannot tell who approved, so it shows a plain record.
- **R9.** The task page does not poll, so it says *Reload to see the outcome* (and, for a run, *Follow it on the Coding page*). It no longer promises to update by itself.
- **R10.** The Review of a hidden run reads *Not known here: the run is visible only to its owner and reviewer.*, not "not loaded".
- **R11.** Recorded names are never capitalised. Sentences no longer start with a name, for example *The reviewer, coding-reviewer-fixture, asked for a revision*. The band says *Your comment* when the viewer wrote it.
- **R12.** Screen-reader text and the dots' summary say *self-approval*. Station headings and rail buttons have a real space after the number (*4 Delivery project*, *4 Project*), and Chromium's accessibility tree names them that way.
- **R13.** Band jumps to Restore task, Task status or the assignment open the brief first, then focus that control below the top bar.
- **R14.** The remaining middle-dot meta strings are now label/value facts or plain phrases: the intake agent, model options and hint, record authors, the activity summary, Studio model labels and events, and the account picker's unavailable reason.
- **R15, kept and documented.** The rail sits beside the stations from 1280px (xl), not 1024px. At 1024px the 256px sidebar leaves 720px, and an 18rem rail would squeeze the plan and project forms to about 390px. Below xl, the strip and the turn band carry the route, and each station's section keeps its own notes, for example the self-approval warning in Mentor sign-off.
- Also: the list's dot key now explains the *self-approval* ring and the *not known* dot.

**Deliberate test edits** (every other pinned label is unchanged)
- `route`:
  - the run fixture carries the `task_revision` the server always sends;
  - the expectations follow R6, R7, R9 and R11;
  - an editor's empty list without the history is *not known* when a second editor exists (R4);
  - the rail-button markup has its space (R12);
  - new cases cover R1 to R12.
- `pagesWork`:
  - the run fixture carries `task_revision`;
  - a correction row starts with who holds it (R3);
  - a done task's route is settled at its source (R5);
  - new cases cover R1, R2, R3, R4, R6 and R8, plus the dot key.
- `taskWorkspace` and `taskProjectLink`: the heading markup has its space (R12), and new page cases cover R1, R2, R5, R6, R9, R10, R11 and R13 and the earlier-plan note.
- R14 copy:
  - `accountNames`: record authors as facts and Studio events without dots;
  - `accountSelect`: the reason on its own line;
  - `builderStudio`: model labels and events;
  - `codingWorkflow`: the agent option, the intake hint and the activity summary;
  - `tests/platform_workflow.mjs` waits for *Builder Studio version (not Registry approved). Operations:*.

**Verification (this commit)**
- `npx tsc -p tsconfig.json --noEmit`: exit 0.
- `npx vitest run`: **455 passed** in 26 files (434 before this commit).
- `npm run build`: passed, with the existing CodeMirror chunk warning. `dist` is 1,362,212 bytes.
- `npm run test:browser` with the local Python 3.11: **passed, 56 checks**, the same list as before, with `run_at` 2026-12-09T18:07:17Z, on this build. It refreshed `review_packets/evidence/`.
- A scratch re-check on the same build (a disposable fixture database and the backend's offline doubles) seeded the review's states and read them as owner, mentor and reviewer:
  - task pages at 1440x900, six of them in both themes;
  - the lists, including the archived filter, and the Dashboard;
  - band jumps;
  - accessible names;
  - contrast;
  - 320, 390 and 1024px.
- Its results:
  - every finding's state reads as listed above;
  - no text below WCAG AA among the 834 route, band and row text elements measured in both themes;
  - no horizontal overflow;
  - jumps land on the control, 80px from the top, with the brief open.
- Not checked live: a stand-in rejection, which needs a Niyantran submission. The rail and band markup for it are covered by unit tests.

# Review packet - frontend - 9 December 2026 (night): "Hand to hand (route first)" design

**Overall status: PARTIAL**, not an accepted delivery. One local commit on `feat/governed-coding-runtime`, on top of `02f760e`. It is not pushed. Independent acceptance, a screen-reader pass and hosted CI are still pending.

**What changed**
- **Design, chosen by the user ("Hand to hand", route first).** Every task has one route of seven stations: Brief, Plan, Mentor sign-off, Project, Coding, Review and Hand-over. A dashed *Outside Builder* tail covers Parikshak validation and SETU closure.
  - A station is stamped only by a record, with who and when. A self-approval gets an amber ring, never a clean stamp.
  - A turn band says whose turn it is, by name, and offers one next step.
  - The same markers show the coding run's stages and a Builder Studio version's lifecycle (Draft, Server checks, Approval by someone other than the author, Activation).
  - The logic is in `src/components/route` (`taskRoute`, `runTurn`, `RouteRail`, `TurnBand`, `HolderMarker`). It reads only records the pages already load.
- **Pages.**
  - The task page follows the route: rail, turn band, then the numbered stations. The plan is one sheet with a sticky Save plan bar, **Mentor sign-off** shows its provenance as facts, and the exports sit in Hand-over. Records are tabs.
  - The task list is grouped into lanes by whose turn it is.
  - The Dashboard is *What needs you*.
  - Coding Runtime groups runs by turn and shows a turn band; test-double results are labelled stand-ins and shown without pass or fail colours.
  - Builder Studio shows each version's lifecycle route.
  - Sign-in, Settings, Projects, New project, History, Testing, Sandbox, Preview and Code Editor use the new tokens and copy. Builder Workspace changed only its tokens and labels.
- **Tokens and type.**
  - `palette.js` holds graphite surfaces per theme and one register-ink blue that only means "yours to do". It feeds the same palette variables, so there are still no `dark:` variants.
  - Atkinson Hyperlegible Next and Mono 5.3.0 (OFL-1.1) are self-hosted and pinned exactly.
  - Sheets are flat, radius follows hierarchy, and only overlays have a shadow.

**Honesty and accessibility fixes** (the judge's required corrections)
- **Honest colours and states.**
  - A local Parikshak stand-in verdict is neutral in `verdictSummary` itself, not only in the panel.
  - Configured states (the AI provider, strict approval, a saved email preference, a linked account) are ink, never green.
  - The sidebar's static "Sandbox Guard / Approval Enforced" now reads `/health`.
  - Settings, Dashboard, Sandbox and Preview limit "no code execution" to Builder Workspace and point to Coding Runtime.
- **Honest coding-run lists.**
  - An empty coding-run list never reads as "no runs". On the task page the empty text is *No coding runs that you own or review yet.*
  - In the task list, a task whose runs the viewer cannot list reads *not known*, not "start a coding run".
- **Kept word for word:** the honesty labels (`STUDIO_LABEL`, *not Registry approved*, the stand-in labels, *BHIV validation pending*), the coding run `<h2>` as the run reference, the Workspace *AI Provider* / *Human Gate* pills and the notifications footer. The per-agent *Not registry approved* badge is kept, now neutral.
- **Accessibility.**
  - One `h1` per page (the top-bar title).
  - Sign-in labels are tied to their fields, and the Sign in / Create Account switch is a real tablist with arrow keys.
  - The 2px focus ring is never removed, and there are no Link-wrapped Buttons.
  - Field edges are at least 3:1.
  - Disabled buttons say why, through `aria-describedby`.
  - There is no ambient animation, and a global `prefers-reduced-motion` guard covers the rest.
  - A "Skip to main content" button, a drawer you can close from the keyboard, and the fonts now actually load.
- **Integration fixes in this commit, after the build phases.**
  - `<main>` is no longer a scroll container (`overflow-x: clip`), so the task page's sticky column and Save plan bar stick.
  - CodeMirror uses the mono font: its base theme had forced Courier New.
  - A task marked done shows no turn dot.
  - "Changes requested" jumps to the plan.
  - Disabled buttons without a reason now give one: **Update assignment**, **Link selected project**, Studio's **Save details** and Workspace's **Submit**.
  - The Workspace proposal card no longer skips a heading level.
  - Page containers are left-aligned, as the layout specifies.
  - `EmptyState` takes a heading level.
  - The turn band's actions wrap in narrow columns.

**Labels and tests.** The commit message lists every label change and every deliberate test edit. Pinned labels that browser checks click or wait for were kept. The main deliberate test edits:
- `themePolish` (palette, configured states not green, login);
- `workspaceLayout` (`isBadge` reads `data-badge`);
- `platform_workflow` (the new DARK/LIGHT backgrounds, plus two task-route assertions);
- `taskProjectLink` (the empty-runs wording, run facts as `dt`/`dd`);
- `niyantran` (the panel title is an `h3`, facts are label/value pairs, the stand-in verdict is neutral);
- `notifications` (a saved preference is in ink);
- `builderStudio` and `builderStudioPage` (action order, the neutral registry badge);
- `route` (empty lists that prove nothing read as not known);
- `codingWorkflow` (digests shown in full, facts as label/value pairs).

**Verification (this commit)**
- `npx tsc -p tsconfig.json --noEmit`: exit 0.
- `npx vitest run`: **434 passed** in 26 files (the tree before these phases had 337 in 24).
- `npm run build`: passed, with the existing CodeMirror chunk warning (over 500 kB). `dist` is 1,357,316 bytes. It contains the four Atkinson woff2 files (81,578 bytes; the two latin files, 51,748 bytes, are the only ones a page normally loads).
- `npm run test:browser` with the local Python 3.11: **passed, 56 checks**, `run_at` 2026-12-09T16:54:38Z, on the same build.
  - Setup: real HTTP, a fresh migrated SQLite database, and offline model and runner doubles; no live model ran and no generated code was executed.
  - Pixel budgets covered: Builder Workspace at 1366x768 and 1280x720; Coding at 1280x720 and 1024x768, with at least 300px of tab content after choosing a tab; Studio at 1366x768, with a banner of 60px or less and the tab bar above 648px; 390px overflow.
  - It refreshed the screenshots and samples in `review_packets/evidence/`.
- Scratch visual tour on the same build (`review_packets/evidence/design-2026-12-09/README.md`):
  - 64 views, light and dark, at 1366x768, 1600x900, 390x844 and 320x568: no horizontal overflow, one `h1`, no skipped heading level;
  - no text below WCAG AA (7,260 text elements checked), no enabled field edge below 3:1, and no route marker below 3:1 (676 checked);
  - no disabled button without a reason, and no nested interactive elements;
  - 296 keyboard focus stops, all with a 2px outline at 3:1 or more;
  - no animation with reduced motion, and fonts served from `dist` with no CDN;
  - the sticky route column and Save plan bar confirmed at 1440x900.
- Re-measured by the tour: Coding shows no tab content at 1024x768, and 26px at 1280x720 and 122px at 1366x768, right after a passing run is opened (37, 134 and 202px before the redesign). After choosing a tab, it shows 378, 411 and 483px (345, 374 and 442 before). See the known limitation in `docs/CODING_WORKFLOW.md`.

**Not run or not verified**
- Not run: `tests/niyantran_workflow.mjs` (it needs the local Niyantran stack) and `npm run test:browser:recovery`.
- No screen reader, zoom or high-contrast test.
- No hosted CI and no push.
- Font rendering was checked only in Chromium on Windows.
- Still to do outside this repository: `SYSTEM_OPERATIONS_GUIDE.html` and the Namita guide (finding F11) still show the old labels and screens.

**For the user to confirm**
- The task page warns the creator that approving their own plan is recorded as a self-approval. It does not say "You can't approve a plan you wrote", because the server allows it and records `self_review`.
- The per-agent *Not registry approved* badge was kept, as direction B specifies. A Pages-phase build had removed it.
- On the task list, a coding step the viewer cannot see reads *not known* instead of naming who must start a run.

# Review packet - frontend - 9 December 2026 (late evening): theme merge with origin/main and review fixes

**Overall status: PARTIAL**, not an accepted delivery. Two commits on `feat/governed-coding-runtime`:
- `130b52b` merges `origin/main` (`89bf44d` "feat: add light and dark theme modes", by another developer) into our `9a9497e`. It is a real merge commit: nothing was rebased.
- The commit that adds this entry fixes six review findings on that merge.

**What the merge did** (details in its commit message)
- One theme system, ours: palette CSS variables that invert under `html.light`, `text-white` as the theme ink with `text-on-accent` on solid accents, ThemeContext with the `bhiv-theme` key, and the pre-paint script in `index.html`. Their colour tokens, `dark:` variants and second ThemeContext were not taken: under our config the tokens generate no CSS, and `dark:` variants invert our palette a second time.
- Their functional changes, ported onto our design:
  - a theme toggle on the sign-in page; `ThemeToggle` is now the one shared toggle (top bar and sign-in page);
  - the aria labels "Open menu", "Sign Out" and the sidebar collapse/expand, and a tighter top-bar gap on phones;
  - a darker select chevron in the light theme;
  - the guidance error paragraph only when there is an error;
  - their `bhiv_theme` key, read as a fallback.
- Tests: `src/theme.test.tsx` keeps their six intents, rewritten for our API; `src/themeGuard.test.ts` is new.

**Checks on the merge, before the fixes**
- `tsc --noEmit` clean; vitest **334 passed** in 24 files; `npm run build` passed.
- `npm run test:browser` **passed 56 checks**. It ran at 16:30 (+04:00), before the merge was committed at 16:37. The review found the build output of that run identical to a fresh build of `130b52b` (same hashed asset names and `index.html`).
- An independent review in a scratch harness (real API, disposable SQLite) passed 11 of 14 checks. The failures were the light editor line numbers (F1), the sign-in toggle at 320x568 (F2) and a focus-ring read (I/J, explained under Verification).

**Review fixes (this commit)**
- **F1, editor line numbers** (`src/components/editor/CodeMirrorEditor.tsx`; this predates the merge).
  - Light theme: #8c959f on #f6f8fa was 2.85:1, and 2.66:1 on CodeMirror's default active-line gutter. It now uses upstream's light editor colours: #64748b on #f8fafc (4.55:1), and #0f172a on #e2e8f0 on the active line (14.48:1).
  - Dark theme: One Dark overrode our gutter colours, so its #7d8799 numbers were 3.86:1 on #282c34 (3.61:1 on the active line). Our gutter theme is now listed before One Dark, so it takes precedence, with #94a3b8 numbers: 5.46:1, and 5.09:1 on the active line. The gutter background stays One Dark's.
- **F2, sign-in toggle at 320px** (`src/pages/LoginPage.tsx`).
  - Below 640px the page keeps 64px (`pt-16`) above the brand header, so the heading no longer runs into the top-right toggle. Before, it did at 320x480 and 320x568, in both modes and both themes.
  - Trade-off on a 320x568 screen: Sign In now scrolls by 20px (588px tall; it fitted in 568px before), and Create Account, which already scrolled, grows from 620px to 668px.
- **F3, first paint** (`index.html`; this predates the merge). An unknown saved value (such as `sepia`) or blocked storage made the pre-paint script choose dark while ThemeContext followed a light system setting, so the page flashed dark on every load. The script now checks the value and reads storage in its own `try`, as ThemeContext does.
- **F4, guard** (`src/themeGuard.test.ts`).
  - It now also rejects the light-default colours: `bg-white` (also with an opacity), `border-white` (also one side), `ring-white`, `ring-offset-white`, `divide`/`outline`/`from`/`via`/`to`/`fill`/`stroke-white`, and `text-black`. The `bg-black/60` overlays stay allowed. Nothing in `src` or `index.html` uses these classes today.
  - The merge message says the two systems "cannot be mixed silently again"; that was too strong. The guard reads class names as text, so a class built at runtime is not checked.
- **F5, documentation**: this entry. README now mentions the sign-in toggle and the read-only `bhiv_theme` fallback.
- **F6, check count**: the merge's browser result is 56 checks, as stated above.

**New and changed tests**
- `src/themePolish.test.tsx`: line numbers stay at or above 4.5:1 in both themes, read from the CodeMirror theme rules in precedence order. The test fails with the old light colours, and also with One Dark listed first.
- `src/theme.test.tsx`:
  - the pre-paint equivalence now covers 36 cases (4 system settings × 9 saved states), including unknown values and blocked storage;
  - the sign-in page shows the toggle and keeps `pt-16` on phones.
- `src/themeGuard.test.ts`: checks the new pattern against known offenders and allowed classes. As a check, a temporary `bg-white/80` in a component made the guard fail; it was then removed.

**Verification (this commit)**
- `npx tsc -p tsconfig.json --noEmit`: exit 0.
- `npx vitest run`: **337 passed** in 24 files (334 plus the 3 new tests).
- `npm run build`: passed, with the existing >500 kB CodeMirror chunk warning.
- `npm run test:browser`: **passed, 56 checks**, the same check names as on the merge, `run_at` 2026-12-09T13:12:25Z. It used real HTTP, a fresh migrated SQLite database, and offline model and runner doubles. The evidence went to a scratch folder outside the repository and is not committed; `review_packets/evidence/` was not regenerated.
- Scratch browser checks (same fixture, not in the repository) passed 4 of 4:
  - With the JS bundle blocked, the pre-paint theme equals the mounted theme in all 27 cases. That is 3 system settings (light, dark, no preference) × 9 saved states, including `sepia` and theme reads that throw.
  - Line numbers in both themes, on a fresh load and after an in-place switch, with a contrast scan that includes the editor: light 4.55:1 (active line 14.48:1), dark 5.46:1 (active line 5.09:1).
  - The in-place switch keeps the same editor, the typed text and the undo history.
  - The sign-in toggle meets neither the brand header nor the card in 36 cases: 320x480 to 1440x900, both modes, both themes. The gap is at least 18px on phones, and there is no sideways scroll.
  - The same four checks on the review's build of `130b52b` passed 1 of 4, only the in-place switch. Pre-paint differed in 6 of 27 cases (`sepia` or throwing reads, on a light or no-preference system), the light line numbers were 2.66:1 and 2.85:1, and the toggle met the heading in 8 of 36 cases.
- The reviewer's own script, unchanged, on this build: **13 of 14** (was 11 of 14). I/J still fails as before, but it is not a defect. The script reads the focus outline at the moment of the Tab press, while the sidebar links animate the outline (`transition-all`). Read 1 s later, the outline is the expected 2px indigo-700 (light) or indigo-400 (dark).

**Seen, not changed**
- Dark editor: One Dark's identifier colour, #e06c75 on #282c34, is 4.38:1, just below 4.5:1. This comes from One Dark's syntax palette and predates the merge.
- During a theme switch, text with `transition-colors` passes briefly through lower contrast. In the Code Editor file list it had settled to the normal values when checked at 1.5 s.

**Not verified:**
- live model calls and real containers;
- PostgreSQL and hosted CI;
- human UI acceptance and BHIV Registry approval;
- any deployed BHIV service.

---

# Review packet - frontend - 9 December 2026 (evening): people, notifications and the Niyantran integration

**Overall status: PARTIAL**, not an accepted delivery. This change set builds on `e51be7e` and was verified locally.

**What changed**
- **Account pickers:** an accessible `AccountSelect` combobox ("Name <email>") for:
  - the task assignee and mentor (both preselected, so changing one never clears the other);
  - the coding reviewer;
  - the Builder Studio supervisor.
- **Names:** people, record authors and Studio events show "Name <email>" instead of IDs.
- **Notifications:** a bell in the top bar with an unread count. Settings has an email opt-out and shows the email mode.
- **Niyantran screens:**
  - Settings "Connected accounts": a local test-account link form; the password is cleared on send and never stored.
  - Tasks: "Import from Niyantran".
  - Task page: a Niyantran panel showing:
    - status and the Parikshak result, labelled when it comes from the local stand-in;
    - a progress note and "Submit to Niyantran for review", each with an exact preview and confirm;
    - status polling;
    - resubmit after a rejection.
  - A BIQOS status snapshot download.
- **Hardening from the review:**
  - no autofocus on confirm buttons, so a double Enter cannot skip the preview;
  - focus containment and return;
  - a non-live poll answer is never final;
  - the request key is kept after an unconfirmed write, so a retry cannot post twice;
  - honest retry advice;
  - stand-in wording in every verdict line.

**Verification** (record: `review_packets/evidence/platform-2026-12-09/verification-phaseB.json`)
- `tsc --noEmit` clean; **323 unit tests** passed; production build passed.
- Official browser suite **passed 56 checks** (foundation, coding and platform workflows, explicit offline doubles).
- The backend's local demo end-to-end check passed 37/37 against the locally run Niyantran, with screenshots in the backend evidence folder.
- The opt-in `tests/niyantran_workflow.mjs` runs only with `BHIV_LOCAL_NIYANTRAN=1`.

**Not verified:**
- live model and real containers through the UI;
- hosted CI;
- human acceptance;
- BHIV Registry approval;
- any deployed BHIV service.

---

# Builder platform review packet - frontend - 9 December 2026

**Overall status: PARTIAL.** The 8–9 December change set on `feat/governed-coding-runtime` (parent `d84381f`) passes the local checks below. Live model calls, real containers, PostgreSQL, hosted CI, human acceptance and BHIV Registry approval are not verified. The commit ID is to be recorded in the workspace `BUILD_STATUS.md` once this change set is committed.

**Entry point and run command.**
1. Backend, from `upstream-backend`: `python scripts/start_local.py`. It backs up the development SQLite database, then migrates it through `c41d7e2a9b10` to `d5a8e3f1c2b4` before serving. The developer database on this machine has not been migrated yet; only a read-only copy was checked (below). For the full coding demo, use `scripts/start_coding_demo.ps1` as in the 8 December section.
2. Frontend: `npm ci`, then `npm run dev -- --host 127.0.0.1`, and open http://127.0.0.1:5173/#/tasks.
3. Checks: `npx tsc -p tsconfig.json --noEmit`, `npm test`, `npm run build`, `npm run test:browser`.

**Core flow files.**
- `src/pages/TaskDetailPage.tsx`: Delivery project panel, Start coding, self-approval warning and Coding runs panel.
- `src/pages/CodingPage.tsx` and `src/components/coding/`: the IDE-style Coding Runtime workbench.
- `src/pages/BuilderStudioPage.tsx` and `src/services/agents.ts`: Builder Studio.
- `src/context/ThemeContext.tsx` and `tailwind.config.js`: light and dark themes.

**What changed (frontend).**
- **Task Workspace.**
  - **Delivery project** panel: link one of your projects, create and link one from the task, switch or unlink. The link is a record: coding runs use the operator-enrolled repository, and nothing is written back to the project yet.
  - **Start coding** opens `/#/coding?task=<id>`, or is disabled with the list of reasons.
  - A *Self-approval* warning based on the server's `self_review` flag, in the review panel and under Start coding.
  - The mentor rule: the form explains it, and the server refuses a mentor who is the creator or the assignee (422).
  - An optional **SETU PMC / Niyantran task ID** on the brief, the task header, task cards, search and both exports.
  - A **Coding runs** panel on the task page, an **Awaiting my review** filter, *Status:* / *Plan:* badge labels, and a phone layout for the filters.
  - The Projects page lists linked tasks on each project.
- **Coding Runtime** (`/#/coding`).
  - IDE-style workbench: a runs rail with a folding intake, a selected-run panel that scrolls as one unit under a sticky tab bar, and Activity.
  - Tabs Plan | Diff | Tests & terminal | Files | Evidence (Files is new) and a wrapping status stepper.
  - Busy and error messages stay on their own run, with an **Update:** notice for results on a run you left.
  - An inactive pinned-version notice that disables the refused owner steps.
  - `?task=<id>` prefill with the project name, the PMC ID and the mentor as default reviewer (when enrolled for the repository), and `?run=<id>` deep links.
  - Offset-less server times are read as UTC.
  - The integrity panel shows a gate of pass, fail or not scored, never reward eligibility.
- **Builder Studio** (`/#/studio`, new): versioned agent definitions with a governed lifecycle, a one-line *not BHIV Agent Builder/Registry approved* banner, and a note field that appears only after choosing Approve, Suspend or Retire.
- **Builder Workspace.** The message list is the scroll container, the pending proposal sits above its preview at 1024 px and wider, the review strip is one line, and the output panel starts collapsed. Measured before → after in a scratch browser run with fixture doubles: at 1280x720 the visible message list grew from 80 to 322 px and the page from 744 to 720 px tall (no page scroll); at 1366x768 the list grew from 94 to 370 px.
- **Theme.**
  - Light and dark themes. The top-bar sun/moon button and **Settings → Appearance** change the same setting, saved in this browser only (`localStorage` key `bhiv-theme`). Until you choose, the app follows the system setting. The theme is applied before first paint.
  - Light-mode contrast, measured before → after: badge *Not registry approved* 2.66 → 5.93:1, top bar *AI: Gemini* 3.44 → 7.01:1, Projects cyan tag 3.03 → 5.98:1, disabled primary *Submit* 2.32 → 6.15:1, sign-in placeholders 2.45 → 7.24:1. Low-contrast text groups fell from 136 to 16 across the 32 screenshots present in both runs.
  - CodeMirror switches theme in place and keeps its undo history.
  - The full table is in `evidence/theme-2026-12-09/README.md`.
- **Tests.** 8 new unit test files, the new `tests/platform_workflow.mjs`, and extended `tests/coding_workflow.mjs` and `tests/browser_smoke.mjs`.
- Authentication and the Builder Workspace's API calls are unchanged; those pages changed only in layout and styling.

**Verification** (recorded in `evidence/platform-2026-12-09/verification.json`, described in its README).
- `npx tsc -p tsconfig.json --noEmit`: exit 0.
- `npx vitest run`: **199 passed** in 14 files, 0 failed.
- `npm run build`: passed, with the existing >500 kB CodeMirror chunk warning.
- `npm run test:browser`: **passed, 56 checks**, `run_at` 2026-12-09T06:30:05.773Z. Real HTTP and a fresh migrated SQLite database. The AI provider is a deterministic offline double, and the coding model and container runner are explicit offline doubles. No live model was called and no generated code was executed.
- Paired backend, same record: 565 passed, 15 skipped (12 PostgreSQL, 2 Docker, 1 opt-in live model), 0 failed; the CI lint set and the format check passed. A read-only copy of the developer SQLite database migrated `b715c4d20a61` → `c41d7e2a9b10` → `d5a8e3f1c2b4`, with integrity `ok` and every existing table's row count unchanged.

**Evidence files.**
- Regenerated by that browser run (06:29:31–06:30:05 UTC) in `evidence/`:
  - `browser-results.json` (the 56 check names and the doubles used);
  - `coding-desktop.png`, `coding-mobile.png`;
  - `task-plan-desktop.png`, `task-evidence-desktop.png`, `task-mobile.png`, `task-review-packet.sample.json`, `task-brief.sample.md` (the exports now carry the PMC ID field);
  - `workspace.png`, `workspace-mobile.png`, `review_packet.sample.json`, and the new `workspace-1280x720.png` and `workspace-1366x768.png`;
  - new: `platform-task-project.png`, `platform-studio-active.png`, `platform-studio-1366x768.png`, `platform-coding-agent-suspended.png` and `theme-light.png`.
- `evidence/platform-2026-12-09/`: the verification record and a README describing each file above.
- `evidence/theme-2026-12-09/`: 16 curated light and dark screenshots with contrast measurements, captured at 06:20 UTC by a scratch harness. Its README lists the pages that changed after that capture.

**Limitations and residual items.**
- Coding page: right after selecting a run, the run header and Next step come first, so little tab content shows at laptop heights until a tab is chosen. `docs/CODING_WORKFLOW.md` has the measurements.
- Not built: the resizable rail, a terminal dock, a split diff, attempt comparison and line comments. The server stores `task_context` on linked runs, but the page does not display it.
- The delivery project is a record only: no project-to-repository enrolment, and no write-back of accepted changes.
- The coding prefill does not repeat the self-approval warning. The browser suite checks only that a distinct mentor's approval shows no warning; the warning itself and the mentor refusal are covered by backend and unit tests.
- The Workspace chips and the remaining `text-surface-500` text were changed after the 06:20 contrast capture and have not been re-measured. Badges, top-bar status pills and brand subtitles stay at 12 px.

**Not verified.**
- Live model calls.
- Real container execution in this run (the last real-container evidence is from 8 December, in the paired backend).
- PostgreSQL (12 tests skipped; two new race tests written, not run) and hosted CI on GitHub.
- Human UI acceptance, PARIKSHAK validation, BHIV Agent Builder/Registry approval and SETU PMC closure.
- Live UniGuru, TANTRA, Niyantran, SETU and BIQOS integrations.
- Security findings about the UniGuru and TANTRA repositories are documented in the paired backend for their owners. They have not been sent; the user must send them.

**Next steps.**
- The user, or a reviewer the user names: walk the flow in a browser and record a human decision. That means task → project → Start coding → plan approval → run → distinct review, and Builder Studio approve, activate and suspend.
- Start the backend through its launcher, so the developer database is backed up and migrated.
- Owners: real Docker and PostgreSQL runs, hosted CI, a live model check, and the UniGuru, TANTRA, SETU and Niyantran contracts.
- Deferred build items: project-to-repository enrolment and proposing accepted runs back to the project, the remaining IDE items, and dataset releases with recorded gate decisions.

**AI attribution (9 December 2026).** The changes made after commit `d84381f` (8–9 December) were produced by Claude Code agents under the user's direction. Human review is pending. The earlier sections below are unchanged history; the paired backend's `docs/CODING_ACCEPTANCE.md` records Codex as the implementation tool for the 5 December work.

---

# Coding Agent review packet - frontend - 8 December 2026

**Entry point and run command.**
1. From a normal PowerShell terminal, run `powershell -ExecutionPolicy Bypass -File "C:\Users\acer\Downloads\Agent Sandbox\upstream-backend\scripts\start_coding_demo.ps1"`.
2. Open http://127.0.0.1:5173/#/coding.
3. Unit tests and build: `npm test` and `npm run build`. Browser checks: `npm run test:browser`.

**Core flow files.**
- `src/pages/CodingPage.tsx`: intake, actions and review.
- `src/components/editor/CodingEvidence.tsx`: plan, diff, execution and failure evidence.
- `src/services/coding.ts`: idempotent API client, status labels and failure descriptions.

**Live flow and sample task.** Follow backend `docs/CODING_RUNTIME.md` steps 1-8: `manual-demo:add-001` as the success run and `manual-demo:fail-001` as the deliberately failing run, each with a distinct reviewer decision.

**What changed in this revision.**
- Planning failures now show their bounded cause (reason, contract fields, finish reason, tokens, HTTP status).
- Every model attempt is listed.
- **Generate** respects the two-attempt budget.
- Retry hints appear only for uncertain outcomes, and banners include the server code.
- The capabilities panel shows a per-repository permission summary (task pack A7).
- The evidence view shows the isolation runtime, policy and prompt-provenance digests, the plan-approval actor and recorded toolchain versions.
- All new fields are optional, so older runs still render.
- Not touched: the existing Builder Workspace source-only approval, routing, authentication and the other pages.

**Tests.** `npm test`: **59 passed** (3 new cases: failure explanation and attempt history; approval actor, provenance and toolchain versions; definitive vs uncertain errors). `npm run build` passed with the existing large CodeMirror chunk warning. `npm run test:browser` **passed**, including the coding workflow, which had never run before (Chromium could not launch on 5 Dec). Three pre-existing harness defects were fixed:
- the account switch now reloads the page;
- each intake waits for its own new run;
- coding fixtures live outside the Vite-watched tree.

New screenshots: `evidence/coding-desktop.png` and `evidence/coding-mobile.png` (model and runner doubles, labelled).

**Proof.** The paired backend packet records the live Gemini fix, the actual Docker success/failure runs and a live-model run through the real API into real containers. A UI-driven run with human approval and review in the browser is still the user's step. Local acceptance is not PARIKSHAK validation or SETU closure.

**Limitations and next owners.**
- Riddhi: capture browser screenshots of the success and failure runs.
- Hemanth: backend handover.
- Harsha: SumScript.
- The authorised reviewer: the human decision.

---

# Earlier delivery: governed Coding Runtime - 2026-12-05

Read [CODING_REVIEW_PACKET.md](CODING_REVIEW_PACKET.md) for the 5 December paired workflow, unit/build checks and the browser/runtime blockers at that time. Older entries below are historical and do not establish acceptance of the new coding workflow.

---

# Database readiness and HTTP resilience — 2026-12-03

Base: verified merged frontend `9136040`; paired backend base `2bd8465`. Branch: `feat/database-and-client-resilience`. Ordinary pushes are authorized. New fetches failed to GitHub:443; this packet does not claim remote delivery or hosted CI success. The stack remains React 18, TypeScript, Vite and Tailwind CSS; no Next.js migration was introduced.

`src/services/api.ts` now keeps request deadlines active while reading response bodies. A malformed 200 response is an uncertain error, preserving guidance retry identity. A late 401 only invalidates the session used by that request. `src/services/tasks.ts` uses the shared bounded/authenticated request for evidence exports. Settings checks database readiness separately from API liveness, reports upgrade/unavailable states and rechecks recovery. Existing source review and both task drafts remain intact.

| Evidence | Observed result |
| --- | --- |
| [Unit tests](evidence/resilience-2026-12-03/frontend/unit.log) | **52 passed**, including a real loopback HTTP server that sends headers and stalls the body, malformed proxy responses, cancellation, exports and a late unauthorized response. |
| [Build](evidence/resilience-2026-12-03/frontend/build.log), [commands](evidence/resilience-2026-12-03/frontend/results.json) | TypeScript and Vite production build passed. Existing deferred CodeMirror chunk warning remains. |
| [Browser workflows](evidence/resilience-2026-12-03/browser/browser-results.json) | **35 passed**, real HTTP and temporary migrated SQLite; AI providers are offline doubles. The Settings upgrade-required response is explicitly intercepted for a display check. |
| [Recovery workflows](evidence/resilience-2026-12-03/recovery/browser-results.json) | **36 passed**, including a real disposable SQLite backup/migration and registration recovery. |
| [Source fingerprints](evidence/resilience-2026-12-03/source-manifest.json) | LF-normalized source manifest, verified against the final commit when delivery was recorded. |

Backend checks: 217 passed, 9 PostgreSQL runtime checks skipped; lint passed. The optional PostgreSQL driver/configuration and CI job are implemented, but local PostgreSQL runtime and hosted CI are unverified. Shared Python dependency conflicts remain; see [environment](evidence/resilience-2026-12-03/environment.json) and [pip check](evidence/resilience-2026-12-03/pip-check.log). The paired backend's `docs/DATABASE.md` contains the database decision and operating guide. No user data, live AI configuration, hosted deployment or human acceptance was changed or claimed.

---

# Post-push audit and corrections — 2026-12-02

Base: frontend `aef3023ef1b8fa9d1247dc1756a594c7e49af057`, paired with backend `88b89c3cc97cf4debc30632a432c78c1d33c7e6d`. Local reflogs show the user's successful feature-branch pushes at 16:29 +04:00. Fresh GitHub fetch and public commit-page access failed; remote CI/review/merge remain unverified. The follow-up is committed locally for the user's ordinary push on the same branch.

Entry remains `src/main.tsx` → `src/App.tsx`. Core files: `src/pages/TaskDetailPage.tsx` saves either form while preserving the other draft; `src/services/tasks.ts` retains the existing revision contract; `tests/foundation_workflow.mjs` verifies both save orders and server status transitions through real browser/API interaction. Existing source workspace and API architecture are retained.

Actual flow: edit scope and plan together → save scope → retain plan draft → save plan, then repeat in the reverse order. A plan edit on completed work adopts the server's reopened status unless the user has deliberately changed status. Saved drafts, revisions and pending review persist. The previous build's disabled-save deadlock was reproduced before correction. Paired backend fixes enforce archive immutability and require an explicit Gemini model.

| Proof | Result |
| --- | --- |
| [Unit log](evidence/post-push-audit-2026-12-02/vitest.log), [commands](evidence/post-push-audit-2026-12-02/frontend-checks.json) | **44 tests passed** |
| [Production build](evidence/post-push-audit-2026-12-02/build.log) | TypeScript/Vite passed; existing deferred CodeMirror warning remains |
| [Browser checks](evidence/post-push-audit-2026-12-02/browser-results.json), [command/log](evidence/post-push-audit-2026-12-02/browser-checks.json) | **32 checks passed**, real HTTP and temporary migrated SQLite, explicitly offline AI |
| [Task packet](evidence/post-push-audit-2026-12-02/task-review-packet.sample.json), [brief](evidence/post-push-audit-2026-12-02/task-brief.sample.md) | Actual downloads include the edits/reviews and original model fixture output |
| [Source manifest](evidence/post-push-audit-2026-12-02/source-manifest.json) | Tested source hashes; exact final commit pair is recorded in workspace delivery metadata |

The first extended browser run omitted a required review comment after reload and failed; its [log](evidence/post-push-audit-2026-12-02/browser-fixture-correction.log) is retained. The corrected test supplies that human-action fixture explicitly; approval rules were preserved. The final run passed both original and new checks. The backend suite now has **203 passing tests** plus lint. Its shared Python environment still fails dependency consistency and fresh-install resolution, so clean install/live Gemini/hosted CI/independent acceptance remain open gates. No deployment or actual onboarding is claimed. The old 5:13 demo below describes the original commits, not a newly recorded demonstration of these fixes.

See `upstream-backend/docs/POST_PUSH_AUDIT.md`, `FOUNDATION_RESEARCH.md` and `FUTURE_DEVELOPMENT.md` in the paired checkout for both-task acceptance, current primary-source comparison and the conditional extension plan.

---

# Foundation task workspace submission — 2026-12-02

Repository: [builder-agent-frontend](https://github.com/blackholeinfiverse153-web/builder-agent-frontend). Default branch in the inspected checkout: `main`. Submission branch: `feat/foundation-task-workspace`, directly based on `be9d157d971a31b725d243d0f8b90da3725f7618`. The existing React/Vite workspace and source-review features are retained. [Source manifest](evidence/foundation-2026-12-02/source-manifest.json) identifies the tested files; final commit IDs are recorded in workspace `BUILD_STATUS.md` and `delivery/foundation-manifest.json`.

The user chose local build and deployment guide, requested both frontend/backend implementation and retained pushing. No Site or hosted URL was created. Gurukul is excluded by the user's updated direction.

## Entry point and core execution flow

Entry: `src/main.tsx` → `src/App.tsx`. Run `npm run dev -- --host 127.0.0.1` beside the prepared backend, or serve `dist/` after `npm run build`. Open `/#/tasks`.

1. `src/pages/TaskDetailPage.tsx` — saved task, plan editing, explicit human review, module context, assignment, provenance and guarded async state.
2. `src/components/tasks/TaskRecords.tsx` — typed learning/AI experiment/manual test/defect/submission/mentor forms and submission review.
3. `src/services/tasks.ts` — API contracts, task/record revisions, request-key retention and authenticated exports.

## Actual local flow and changes

Create a task in the UI → choose a real registry entry → save → request validated seven-section guidance → edit and explicitly approve → reload → change scope and observe invalidated approval → record test/defect/submission evidence → review candidate work → export JSON/Markdown → archive/restore. [Actual task packet](evidence/foundation-2026-12-02/task-review-packet.sample.json) and [readable brief](evidence/foundation-2026-12-02/task-brief.sample.md) came from real browser downloads.

Added task list/search/archive filter, creation/detail routes, complete plan editor/review UI, candidate navigation and server-aligned permission controls, registry inspection, record registers and provenance views. Task-local state is isolated across navigation and retains typed drafts on conflicts. Existing builder source review, editor and project capabilities remain. No generated content is rendered as active HTML or executed.

## Proof and failure cases

| Check | Actual result | Evidence |
| --- | --- | --- |
| Unit/contract tests | **44 passed** | [log](evidence/foundation-2026-12-02/vitest.log), [commands](evidence/foundation-2026-12-02/frontend-checks.json) |
| TypeScript/Vite build | Passed; retained deferred CodeMirror chunk warning | [log](evidence/foundation-2026-12-02/build.log) |
| Chromium / real HTTP / temporary SQLite | **30 checks passed**, explicitly offline provider doubles | [results](evidence/foundation-2026-12-02/browser-results.json), [log](evidence/foundation-2026-12-02/demo.log), [command](evidence/foundation-2026-12-02/demo-checks.json) |
| Desktop task plan | Actual saved and reviewed fixture | [screenshot](evidence/foundation-2026-12-02/task-plan-desktop.png) |
| Evidence register | Actual synthetic test/defect records | [screenshot](evidence/foundation-2026-12-02/task-evidence-desktop.png) |
| Narrow layout | 390px viewport fits without horizontal overflow | [screenshot](evidence/foundation-2026-12-02/task-mobile.png) |
| Five-to-seven-minute recording | **5:13**, 1440×1000 VP9; actual normal-speed browser automation | [file metadata/hash](evidence/foundation-2026-12-02/demo-verification.json), [chapter timings](evidence/foundation-2026-12-02/demo-recording.json); local `delivery/foundation-demo-indexed.webm` |

Failure checks include malformed AI output and provider outage without plan loss, stale task writes with draft preservation, explicit review invalidation, expired/uncertain request behavior in API/unit checks, late source/task responses after navigation, and confirmed writes surviving refresh failures. Candidate UI prevents scope/AI/source/approval actions; real API checks deny them and deny exports after assignment revocation. Test results and review clicks are **automated fixtures**, not independent human acceptance.

The recording file stays in the workspace's `delivery/` directory rather than inflating the source repository; its exact hash and reproduction option are tracked. Reproduce on a system with Chromium and FFmpeg using `node tests/browser_smoke.mjs --record-demo`, optionally setting `BHIV_DEMO_PATH`. The recorder inserts reading pauses during the real run, without changing playback speed or synthesizing UI states.

## Delivery limits

Companion backend: **198 tests** and scoped lint passed. Local Python dependencies differ from corrected clean-install constraints; that installation could not be downloaded/verified here. No live Gemini, hosted CI, PostgreSQL, shared-host deployment, independent human review or completed onboarding is claimed. Chromium required `BROWSER_NO_SANDBOX=1` for this restricted local test environment only. No generated source was executed.

GitHub fetch failed to reach port 443; remote freshness and branch protection remain unverified. No push was attempted. See [workflow/setup guide](../docs/FOUNDATION_WORKFLOW.md), contribution rules, and the companion backend's acceptance, deployment, research and onboarding documents. Use the final ordinary feature-branch push commands, then review paired PRs against main.

---

# Historical registration recovery verification — 2026-12-01

Parent commit: `3673698143f6aa05ea99e3d30672ec6c480223ca`. The existing React/Vite application and upstream history are preserved. The companion backend fixes the HTTPX constraint conflict confirmed in the user's CI screenshot, distinguishes missing migrations from transient storage failures, and adds a development SQLite backup/migration launcher.

The user confirmed that the registration screenshot came from another computer. Its database must be upgraded there; local tests do not establish that computer's recovery. The frontend README includes the launcher command and points to the backend runbook. The dashboard now labels a configured database as configured, removing an unsupported availability claim, and reports that code execution is unavailable instead of claiming enabled process isolation.

## Verification

| Check | Actual result | Evidence |
|---|---|---|
| Unit tests | 38 passed | [log](evidence/error-fixes-2026-12-01/vitest.log), [commands](evidence/error-fixes-2026-12-01/checks.json) |
| Production TypeScript/Vite build | Passed; existing deferred CodeMirror size warning remains | [build log](evidence/error-fixes-2026-12-01/build.log) |
| Chromium against real HTTP and disposable SQLite | 16 checks passed with an offline AI provider double | [results](evidence/error-fixes-2026-12-01/browser-results.json), [log](evidence/error-fixes-2026-12-01/browser.log), [command](evidence/error-fixes-2026-12-01/browser-check.json) |
| Registration before migration | Upgrade guidance, no authenticated session | [screenshot](evidence/error-fixes-2026-12-01/registration-upgrade-required.png) |
| Registration after backup/migration | Successful registration and authenticated dashboard | [screenshot](evidence/error-fixes-2026-12-01/registration-recovered.png), [preparation log](evidence/error-fixes-2026-12-01/database-preparation.log) |
| Source provenance | File hashes identify this implementation | [source manifest](evidence/error-fixes-2026-12-01/source-manifest.json) |

`npm run test:browser:recovery` starts the fixture API at the previous schema, attempts registration through Chromium, stops that API, upgrades its temporary database using the real local launcher, restarts the API and retries the form. It then exercises the established approval, source-evidence, stale-edit, project-switch, refresh-failure and mobile checks. The browser uses test-only account data and a deterministic offline provider double. Generated code is rendered as inert text and never executed.

The backend's full suite passed 156 tests, including account/project preservation and backup-failure checks. Its tests ran in the preinstalled shared Python environment; a clean installation of the corrected constraints remains unverified. No hosted CI success, push, deployment, live Gemini call, production database repair or independent human acceptance is established by this packet. The local browser used `BROWSER_NO_SANDBOX=1` inside the restricted environment; this is not a production isolation claim. The user authorized ordinary pushes on 2026-12-01.

The previous session's packet and artifacts below are historical records, not fresh results for this repair.

---

# Historical review packet — upstream frontend enhancement

Prepared 2026-11-30. Automated engineering verification is not independent human acceptance.

## Starting point / task scope

Base: user-provided clone `c8c8ced` on `main`, remote `blackholeinfiverse153-web/builder-agent-frontend`. React/TypeScript/Vite/CodeMirror, project management and the existing proposal workflow are preserved. This is an enhancement of that history; the independent local reference frontend was not substituted.

The task's bounded scaffold-and-review slice uses the existing workspace: brief → proposal → source inspection → owner decision → evidence download. The user handles onboarding, learning records, coordination and independent acceptance. `AGENTS.md` records honesty/accuracy and the instruction to commit without co-author lines and leave pushing to the user.

## Entry points and three core files

Start/build instructions: [README](../README.md). React entry: `src/main.tsx` → `src/App.tsx`.

1. [WorkspacePage.tsx](../src/pages/WorkspacePage.tsx): current/proposed source, recovered running/pending jobs, guarded asynchronous project state and explicit decisions.
2. [api.ts](../src/services/api.ts): bounded request waiting, typed API operations, persistent generation retry keys and owned evidence retrieval.
3. [aiWorkflow.ts](../src/utils/aiWorkflow.ts): proposal parsing, truthful status handling and preserving approval success if file refresh fails.

Supporting evidence component, responsive layout, hooks, route loading and tests are in the complete diff.

## Observed behavior and changes

- Owner decisions remain on the real backend; no simulated source approvals were added. Source approval never launches code.
- Read-only current/proposed panes render source as text. Generated HTML does not run in the browser.
- Review packets expose revision/fingerprint, actual source and validation limitations. Legacy proposals require regeneration before approval.
- Lost-response retries keep their request key. Running jobs reconnect by polling recorded status. Project switches cannot receive late output from the previous selection.
- A successful approval followed by a failed file refresh stays a successful decision, with a reload instruction. Stale approvals display the backend conflict instead of overwriting human edits.
- Simulated execution requests and unverified runtime-capacity claims were removed. The sandbox/preview views state which capabilities are unavailable.
- Lazy routes reduce the main entry bundle from the upstream baseline 806.03 kB to 203.82 kB (uncompressed). CodeMirror remains a deferred ~520.42 kB chunk and produces Vite's size warning. This is a bundle-size measurement, not a production latency claim.
- The mobile check exposed horizontal overflow; the layout, root width, toolbar and navigation were corrected and reverified at 390 px.

## Actual source/evidence flow

The API returns `pending_review` plus `proposed_changes_json`, `base_revision`, `proposal_sha256` and `validation_json`. The owner reviews current/proposed content. Approve/reject records a backend decision. The download button retrieves JSON from the owner-guarded `/generation-jobs/{id}/evidence` route and saves a source/evidence packet.

The [sample packet](evidence/review_packet.sample.json) is an actual browser download from the local integration run, with provider `offline-browser-test-double`. It is deliberately not represented as a live model result. The packet says code execution and deployment did not occur and independent acceptance is not recorded.

## Verification

| Check | Result | Evidence |
|---|---|---|
| Original upstream baseline | 30 tests and production build passed before edits | Recorded during initial inspection |
| Final unit tests | 38 passed | [test log](evidence/vitest.log), [commands/timestamps](evidence/checks.json) |
| TypeScript + Vite production build | Passed | [build log](evidence/build.log) |
| Chromium against actual HTTP API and freshly migrated SQLite | 15 checks passed | [results](evidence/browser-results.json), [log](evidence/browser.log), [command](evidence/browser-check.json) |
| Desktop/mobile review | Captured from the real local UI | [desktop](evidence/workspace.png), [390px mobile](evidence/workspace-mobile.png) |
| Source provenance | File hashes identify checked code | [source manifest](evidence/source-manifest.json) |

Browser checks cover account registration, proposal-before-write, evidence download, reload recovery, approval, rejection, stale human edits, provider error, project-switch races, failed file refresh after approval, inert HTML, mobile width, honest unavailable execution and no page errors. Only the provider is mocked; HTTP, persistence, migrations and UI interactions are real. The local test browser needed its sandbox disabled inside this restricted environment; that is recorded in the README and is not a production isolation test.

## Limits / delivery

No live Gemini call, production deployment, PostgreSQL test, hosted CI run, generated application test, vulnerability scan or independent human acceptance is claimed. Backend reliability/IBM research and future execution requirements are documented in the backend companion's `docs/` directory. Bearer-token storage remains the existing design and requires assessment for the production identity model.

Commit locally with blackholeinfiverse114 and no co-author line. The user will push; remote delivery remains their next step.
