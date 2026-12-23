# Spec workflow (WS15 step A, Stage 2 part 2, December 2026)

The browser side of the spec-driven hybrid: a task is planned as Direct (the default, no spec), a light spec or a full spec; a person approves every spec version; each approved story becomes one focused coding run. The server decides every rule and answers in its own words; the browser asks and shows them. **Nothing here approves, drafts or decides anything by itself**, and nothing is approved by a timer, by default or by a model.

- **Binding sources (workspace, not in this repository):** `.scratch/plan-2026-12-22/specs/REQUIREMENTS.md`, `ARCHITECTURE.md` (A-12 API, A-13 story runs, A-14 commands, A-16 frontend), `STORIES.md`, the build packets `packets/P4.md` and `packets/P5.md`, and `packets/P4-P5-integrator-notes.md` (interface facts of the built backend).
- **Paired backend:** `upstream-backend` `docs/SPEC_DRIVEN_HYBRID.md`; routes `app/api/routes/specs.py` at `/api/v1/specs`; story runs `app/coding/story_context.py` and `app/coding/service.py`; the commands `app/agent/commands/{triage,spec,stories}.md`.
- **Who built what:** plan P4 built the Spec tab (types, service, the `src/components/specs/` panel and its pure modules); plan P5 built story runs in the coding intake and the run page, the `/triage`, `/spec` and `/stories` commands, the browser check, the standards sync and this page. An independent four-lens review (`wf_d4afa647-318`) followed, then the review fixes and the integrator's fix round below.

## The UI

### The Spec tab of a task (P4)

A fifth records tab, **Spec**, on the task page. `?tab=spec` selects it (the run page's Story link and a spec review notification use it). Once opened it stays mounted, hidden on the other tabs, so a model draft in flight keeps its status. A candidate account sees *Specs are available to builder accounts.* and nothing is requested.

- **Track card.** The track on screen, the rules' score, margin and signals (with the matched text), and the model-call estimate of the full track. Without a decision: *No track is recorded for this task yet. Direct is the default.*, and Direct says *Builder creates no spec and makes no model call for a Direct task. Start coding works from the approved plan as before.* **Check the track** records the rules' decision. When the rules ask, the three tracks are listed with the rules' track first. **Use a different track** opens a dialog: a track and a *Reason (required)* of 5 to 1000 characters, then **Record this track** or **Keep the current track**. Without a spec, the override is recorded first (`POST /specs/triage`, decided by the user), then the spec starts from that decision's id; with a spec, the dialog switches it between light and full (`PATCH /specs/{id}`).
- **Artifact cards**, in the order the work goes: the brief (optional; on the full track or when one exists), the requirements, the architecture (full track), then the stories (one set on a light spec, one per epic of the approved requirements on a full spec). Each card shows the version, a status chip, the origin, the digest an approval pins, the lint counts and the Builder Markdown view in a `<details>` (inert text in a `<pre>`). Actions, each disabled with its reason: **Start from template**, **Draft with AI** (disabled with the server's reason while drafting is off), **Edit draft**, **Send for approval**, **Approve version** *n* and **Reject version** *n* (for the required approvers: a task editor, and the mentor for full-track requirements and architecture).
- **Editor.** A dialog with a labelled field for every part of the document kind; lists are edited with **Add …**, **Move … up**, **Move … down** and **Remove …** buttons, never by dragging; ids are handed out and never reused in the edit; **Save this draft** sends the version's `expected_revision`, **Close without saving** keeps the draft as it was.
- **Readiness card.** The verdict chip (PASS, CONCERNS, FAIL), every finding in Builder's words and the dependency waves.
- **Story board.** Stories by wave: key, title, status chip, size, risk and the packet estimate, and **Start story run**, a link to `/coding?task=<id>&story=<key>`. It is disabled with the reasons the server's prefill would give (who may start one, an archived task, an abandoned spec, stories or requirements not approved, readiness FAIL, a stale spec, a packet over the hard cap, a dependency not accepted). The intake form asks the server again before a run is created.

### Story runs: the coding intake form and the run page (P5)

- **The intake form** (`/coding?task=<id>&story=<key>`; `?story=` counts only with `?task=`). Once the task is linked, the form reads the task's spec (`GET /specs?task_id=`) and the story's prefill (`GET /specs/{id}/stories/{key}/prefill`). It fills **Assignment**, **Acceptance criteria** and **Out of scope** from the prefill (clipped to the assignment limits), and the write paths are the story's planned files that the chosen repository permits. A note shows what the run will pin: *Story S-1.1 · packet 0123456789ab · about 412 tokens* (the first 12 characters of the packet digest). The linked-task box then says *Story S-1.1 of the task’s approved spec prefilled the assignment; edit it as needed.*, and the story box under it explains that the run sends the server's copy of the story packet to the model instead of the task plan, and that the server checks the story again before it plans, approves or runs.
- **`story_key`** is sent only with the task link (a story run needs `task_id`); every other run's request body is exactly as before story runs.
- **Blockers.** The prefill's blockers are listed in the server's words under *Story S-1.1 cannot start a run yet:* (`role="alert"`), and Create, the form's **Inspect approved repository** button, is disabled with *This story cannot start a run yet: resolve the reasons listed above first.* Create also stays disabled while the story loads (*Loading the story…*), after a failed read (*The story could not load, so a story run cannot start yet.*, with the error in its words and a link back to the task's Spec tab), and while a checked file is not one the story plans (the server's own words: *Write paths must be files the story plans to change.*). Planned files that the repository does not permit are named in an amber line.
- **Decision 9a.** The story is task text. When the server's data-use view does not allow task text, the story's text is not copied (the form keeps the task title, as for any linked run), and a note says that with Gemini the server refuses to plan a story run until the operator confirms a paid tier or marks task text as synthetic. The planned files still fill the scope and `story_key` is still sent.
- **The Plan tab.** When the plan has `story_packet_sha256`, a fact *Story context packet digest (server copy sent to the model)* shows it with the `Digest` component. When the run's `story_checks.uncited` lists criteria, an amber note says *The plan does not cite AC-2, AC-3.* It is advisory: not a honesty flag, in no digest, and it blocks nothing.
- **Run context.** A story run shows a small **Story S-1.1** link to `/tasks/<id>?tab=spec`, next to the Task link.

### Commands `/triage`, `/spec` and `/stories` (P5)

Browser commands in `src/components/specs/specCommands.ts`, following `src/components/docs/documentCommands.ts`: a task page registers itself as their target while it is mounted. On a task page each one opens the Spec tab and moves focus to its heading. Anywhere else they are refused with *Open a task first.* **They never send a prompt**, not to the model and not to the command API. Text typed after them stays in the box with *The spec commands open the Spec tab and never send a prompt: the text after the command was not sent anywhere.* While the spec tools are off, they are refused with the server's reason (*/spec: Spec tools are switched off on this server. Nothing was sent.*).

- **Palette (Ctrl+K):** **Run /spec** is enabled on a task page and disabled with *Open a task first.* elsewhere; there is no prompt field, and the detail says *Runs in your browser: it opens this task's Spec tab and never sends a prompt.*
- **Task command bar and other message boxes:** a typed `/spec` goes through the shared `submitInput`. The task command bar passes its own `spec` handler (`handleSpecInput` with the bar's message line), so the note after a prompt is a status (`role="status"`) and only a refusal such as *Open a task first.* is an alert (`role="alert"`), as for the document commands. A box without that handler (the Builder Workspace box) shows the refusal in its own refusal line.

## Labels (exact texts)

- **Tracks:** *Direct — one agent, no spec*; *Light spec — one short spec and a few focused runs*; *Full spec — requirements, architecture and stories*.
- **Version statuses:** *Draft*; *Waiting for approval*; *Approved*; *Approved by its author (not independent review)* (every approval was by an author of the version); *Rejected*; *Superseded*; *Stale — an earlier step changed* (an extra chip); *Staleness not reported* (an extra neutral chip when the server sent no flag).
  - Added by the review fixes (amber, never green): *Approved by a task editor — still needs the mentor's approval* (D-A11, worded from the server's required and missing roles), and the server's own `approval_label`, for example *Approved by the mentor, who is also the only task editor (not independent review)* (D-A12).
- **Origins:** *Template*; *AI draft — not approved*; *AI draft (offline test double)* (provider `offline-test-double`); *Written by a person*; a model draft a person approved later says *AI draft*, because its status chip names the approval.
- **Story statuses:** *Not ready*; *Ready to start*; *Planning*; *Plan waiting for approval*; *Running*; *In review*; *Needs work*; *Blocked*; *Accepted*; *Changed since accepted — run it again* (D-A13, amber); *Dropped*.
- **Readiness:** *Every readiness check passes.*; *The stories may start; read the concerns first.*; *Not ready: resolve the FAIL findings first.*
- **Drafting off:** *Draft with AI: Model drafting is off on this server. Use a template draft.* (the server's text, shown beside the cards).
- **Track card buttons:** *Check the track* (no decision yet); *Check the track again* (a decision and no spec, IR-1); *Use a different track*; *Start the light spec* or *Start the full spec*.

## Honesty rules

- **Colour is earned.** The only green in the Spec tab is an *Accepted* story: the server reports it only for a run whose completion was verified from real container evidence and that its distinct reviewer accepted (REQ-24). An approved version, a readiness PASS, a template, an AI draft, the offline double, a story prefill, a story packet digest and the uncited note are never green. A self-approval is amber and says so; FAIL is rose; a person's turn is amber.
- **Inert text.** Document text, Markdown views and model text are rendered as text in `<pre class="whitespace-pre-wrap">` or plain elements, never as HTML.
- **Pinned decisions.** An approval or rejection is pinned to the version's sha256; edits and proposals send `expected_revision`; a conflict reloads the spec and shows the server's words.
- **Server records only.** The packet, its digest, the prefill, the readiness verdict and the story statuses are the server's. The browser never builds or sends a story packet; the run sends the server's copy.
- **Off states are said plainly.** Model drafting off, spec tools off and every disabled control carry the server's reason.
- **Commands send nothing**, and decision 9a applies to story text.

## Decisions in plan P5 (frontend)

| Id | Decision |
|----|----------|
| P5-D1 | The spec commands live in a new `src/components/specs/specCommands.ts` (the packet allowed it), with their own target registry; `documentCommands.ts` is unchanged. |
| P5-D2 | `src/components/commands/CommandPalette.tsx` changed although it is not a planned file: without it the palette listed `/spec` as available with no Run button. The hunks are additive (a `specTarget` prop, one branch in Run). |
| P5-D3 | Superseded after verification (finding MF-3): `TaskCommandBar.tsx` now passes a `spec` handler (one additive line), so the prompt note is a notice (`role="status"`), not an error. `submitInput` still hands a spec command to the registry when a caller passes no `spec` handler; there the note goes to the caller's refusal line. |
| P5-D4 | "Create" in the packet is the intake form's submit button, **Inspect approved repository**; its label is kept, because the browser checks press it. |
| P5-D5 | Decision 9a covers story text (the AGENTS.md rule "task text is not prefilled into a run unless the server's data-use view allows it"). |
| P5-D6 | `IntakeForm` takes an optional `initial` seed (a linked task, a story prefill, a repository) for static tests, as `DocumentsPanel` takes `initialItems`; the browser never passes it. |
| P5-D7 | A prefill refusal (409 `stories_not_approved` or `upstream_not_approved`, 404) is a failed read with Create disabled, not a blocker: the server answered with an error, not a prefill. |
| P5-D8 | The full browser suite runs the spec workflow last, after the documents workflow (whose last API restart is in the documents `unavailable` mode, which the spec flow does not use). |

## Differences found (packet and code)

- The prefill route needs the spec id, but the intake URL carries the task id: the form reads `GET /specs?task_id=` first (no backend change).
- P4 put **Spec** last in the records tablist, so End on that tablist chooses Spec. `tests/documents_workflow.mjs` pressed End from Evidence & mentoring and expected **Documents**. Fixed after verification (finding MF-2): that step now presses ArrowRight twice (History & provenance, then Documents), which also keeps the Spec panel unmounted during the documents check. The tab order is unchanged.
- The notification kind `spec_review_requested` now has an explicit label in `src/services/notifications.ts`: *Spec review requested*, the server's own title. The humanised fallback gave the same text.

## Browser check (`tests/spec_workflow.mjs`)

`npm run test:browser:specs` (`node tests/browser_smoke.mjs --specs`) runs registration and this workflow only; the full suite runs it last. Like every browser suite it serves the built `dist/`, so `npm run build` comes first. The results go to `review_packets/evidence/browser-results-specs.json` (or `BHIV_EVIDENCE_DIR`), with the screenshots `spec-workflow-ready.png` and `spec-workflow-story-run.png`.

- **Doubles, named in the results:** template drafts only (the fixture keeps `SPEC_MODEL_CALL_BUDGET` at 0, so model drafting is off and the labelled spec draft double, provider `offline-test-double`, is installed but never called); the story run is planned by the labelled coding model double (`offline-browser-model-double`) and never approved or executed, so the runner double does not run; synthetic accounts and task; the plan approval is the mentor fixture account's automated API call and the spec approvals are the owner fixture account's self-approvals.
- **Steps:** set-up through the API (a task, its plan approved by the mentor fixture, a delivery project); the Spec tab opens as Direct with no decision and no spec; **Use a different track** records Light with a reason (decided by the user) and the light spec starts from that decision; *Draft with AI* is disabled with the drafting-off text; a requirements template is edited, proposed and approved (*Approved by its author (not independent review)*); a stories template gets the three planned files `calculator.py`, `calculator.js` and `calculator.ts` (the coding double proposes exactly those and the fixture repository permits exactly those), then is proposed and approved; readiness PASS (its chip has the neutral chip tone) and *Ready to start*, with no green in the tab; `/spec` in the task command bar opens the Spec tab, focuses its heading and sends no write request and no prompt (every request is recorded, reads included); **Start story run** opens the intake form with the story note and the server's prefill; the run is created with `story_key`; **Generate implementation plan** (the coding double) gives a plan whose Plan tab shows the story packet digest (equal to the prefill's) and the uncited note; nothing in the run is green; the run's Story link opens the task's Spec tab, where the story chip *Plan waiting for approval* has the warning (amber) chip tone.

## What has been run (23 December 2026, by the P5 builder)

On this Windows machine, in the foreground, one process at a time:

- **vitest** (no jsdom; static renders and stubbed fetch), never the full suite: `src/specRuns.test.tsx` 21 passed; the guards and covering files in four batches, all passed: `src/themeGuard.test.ts` 3, `src/accessibilityGuard.test.tsx` 2, `src/commands.test.tsx` 28; `src/codingWorkflow.test.tsx` 22, `src/codingWorkbench.test.tsx` 16, `src/reviewerSupervisor.test.tsx` 5, `src/taskTextPrefill.test.tsx` 3; `src/honesty.test.tsx` 14, `src/builderStudio.test.tsx` 33, `src/pagesWork.test.tsx` 31, `src/accountNames.test.tsx` 8; `src/taskWorkspace.test.tsx` 25, `src/specPanel.test.tsx` 16, `src/taskProjectLink.test.tsx` 31, `src/taskPeople.test.tsx` 11, `src/planReview.test.ts` 13, `src/taskReference.test.tsx` 9. In all, 291 tests in 18 files.
- **`npx tsc -b`:** the first run found two type errors in the new test's call shape; after the fix (a parameter type, no runtime change) it passed with exit code 0.
- **Standards copy:** `cmp upstream-backend/standards/l1_subsets.json upstream-frontend/standards/l1_subsets.json` exit 0 after `cp` (both sha256 `ef218476c3e191249534c707a47b63c4686453a70dd9ce2e5e5ec3bbea442a58`).
- **The browser check was not run** by the P5 builder: free memory stayed under the 3 GB the browser suite needs on this machine (every reading was between 0.95 and 2.0 GB). Also, `dist/` was built on 13 December, before the Spec tab, so a run needs `npm run build` first (the integrator's step).
- **Not run:** `npm run build`, the full vitest suite, the full browser suite, hosted CI, a screen reader, PostgreSQL, a live model, a real container run, and any human review.

## Fixes after verification (23 December 2026, by the P5 fixer)

A clean-context verifier checked the P4 and P5 code against their packets. The fixer changed:

- **MF-3:** `src/components/commands/TaskCommandBar.tsx` passes a `spec` handler (one import, one line; the file is outside plan P5's files). `/spec focus S-1.2` in the task bar now shows the prompt note as a status (`role="status"`), not as an error.
- **MF-2:** `tests/documents_workflow.mjs` reaches Documents with ArrowRight twice from Evidence & mentoring instead of End, because Spec is now the last tab. The file is outside both plans' files; the tab order is unchanged.
- **SF-1:** `src/specRuns.test.tsx` renders the Spec heading with `tabindex="-1"` (the focus target), and pins as source text the wiring lines that static renders cannot run (see Honesty limits).
- **SF-3:** `spec_review_requested` has an explicit label in `src/services/notifications.ts` (outside both plans' files).
- **SF-4:** the story notice boxes, the planned-files line and the uncited note use the `ui.ts` tones (`toneBox.error`, `toneBox.warning`, `toneText.warning`). The blockers box border is now the tone's amber-800.
- **SF-2, not changed:** decision 9a also covers story text (P5-D5). When task text is withheld, the form fills only the planned files and still sends `story_key`. This narrows AC-1's wording, so it needs the integrator's confirmation.
- **MF-1, not done by the fixer:** the browser check has still not run. It needs `npm run build` (the integrator's step) and at least 3 GB of free memory. The fixer desk-checked every step against the components and the backend: the selectors and texts, the stories template (story S-1.1, no planned files, empty epic key), the readiness rules, the packet digest, and the coding double's plan (no `AC-` id, so AC-1 is uncited). No defect was found, but only a run can show the walk works.

Run by the fixer, in the foreground, one process at a time, with free memory checked before each run:
- `src/specRuns.test.tsx`: 24 passed.
- `src/themeGuard.test.ts` 3 and `src/accessibilityGuard.test.tsx` 2: passed.
- `src/commands.test.tsx` 28 and `src/notifications.test.tsx` 17: passed.
- `src/codingWorkbench.test.tsx` 16, `src/codingWorkflow.test.tsx` 22, `src/honesty.test.tsx` 14 and `src/taskTextPrefill.test.tsx` 3: passed.
- In all, 129 tests in 9 files. `npx tsc -b` exited with code 0.
- **Not run by the fixer:** `npm run build`, any browser check (`--specs` or `--documents`), and the full vitest suite.

## Integrator checks and fixes (23 December 2026)

These runs came before the SF-1 and SF-4 edits and before the review fixes, so they do not cover the final tree; its results are under *Fix round R2 and final checks* below.

- `npm run build` passed (`tsc -b` and `vite build`; the only warning is the existing chunk-size warning for the CodeMirror editor).
- **MF-1 closed:** `npm run test:browser:specs` passed all 12 checks against the real FastAPI process and a migrated SQLite database, with no browser page errors. The results file is `review_packets/evidence/browser-results-specs.json`; the screenshots are `spec-workflow-ready.png` and `spec-workflow-story-run.png`.
- `npm run test:browser:documents` passed, which confirms the ArrowRight change in `tests/documents_workflow.mjs`.
- **SF-1 fixed:** while task text is withheld, the story note now reads `STORY_PREFILL_FILES_ONLY_NOTE` ("The approved story filled in its planned files only…"). The linked-task note says "Story … filled in its planned files; the assignment keeps the task title." `src/specRuns.test.tsx` checks that neither note claims the assignment was filled.
- **SF-2 accepted** (integrator decision D-A10): while task text may not be sent, a story prefill fills only the planned files.
- **SF-3 fixed:** `src/specRuns.test.tsx` pins the palette's spec Run branch as source text: it closes the palette, remembers the command, calls `runSpecCommand` and returns before `runner.run`.
- **SF-4 fixed:** `package.json` has `test:browser:specs`.
- **SF-5:** not a defect. `standards/builder-self.json` is each repository's own definition of done (backend `docs/STANDARDS.md`), and the shared-standards rule in `AGENTS.md` now names the shared files.
- After these fixes, `src/specRuns.test.tsx` with the two guard tests passed (29 tests), and `npx tsc -b` exited with code 0.
- **Not run at that point:** the full vitest suite, the full browser suite, hosted CI, a screen reader, PostgreSQL, a live model, a real container run, and any human review. The independent review of the whole step came next.

## Review fixes (23 December 2026, frontend fixer; decisions D-A11 to D-A16)

The independent review (`wf_d4afa647-318`) found FE-1 to FE-6 in this frontend. The integrator's decisions D-A11 to D-A16 changed what the backend reports. The frontend changes:

- **FE-1:** after **Use a different track** records the choice, a failed `POST /specs` says *the spec did not start* only for a definite refusal (`specAnswerDefinite`). For a lost answer or a 5xx that is not final, the panel reads the task's spec again (`GET /specs?task_id=`). The text follows that read: the task now has a spec, it has none yet (start it again), or the read failed too (not confirmed). Code: `startSpecAfterChoice` and `startOutcome` in `SpecPanel.tsx`.
- **FE-2:** *Needs approval by …* appears only while a version is a draft or proposed. A decided version shows the rule (*Required approvers: a task editor.*).
- **FE-3:** when the spec's track differs from its triage decision's, the decision is labelled *Triage decision the spec started from*. The card adds *Track changed later by <person>: <reason>* from the newest `track_changed` event. The panel reads `GET /specs/{id}/events` page by page (200 per page, at most 50 pages) and says so when the pages run out. Names come from the task page's people; the viewer is *you*, and an unknown account shows its short id.
- **FE-4:** a save refused with 409 `revision_conflict` (or `not_draft`) reads the current version.
  - While the draft is still a draft, the editor offers **Apply my edits to the current version**. After that click the panel's `editing` moves to the new revision, and the edited document stays in the dialog: the editor is keyed by the version id, not the revision. The next **Save this draft** sends it over the current revision. The text says that the document replaces what was saved meanwhile.
  - Save stays disabled until then, because the old revision cannot succeed.
  - **Copy my edits** keeps the edits in every case, also when the version is no longer a draft. If the current version cannot be read, Save stays available to retry.
- **FE-5:** `tests/spec_workflow.mjs` records every request during `/spec`, reads included. It asserts that none writes and none carries a prompt: no request body, and nothing to `/agent/commands/invoke`. It asserts that the readiness PASS chip has the neutral chip tone and the *Plan waiting for approval* chip the warning tone. Its result lines now claim only that, and `src/specRuns.test.tsx` pins those tone strings to `ui.ts`.
- **FE-6:** a missing `stale` flag reads as `null`, shown as the neutral chip *Staleness not reported*, never as current.
- **D-A11:** versions carry `approval_complete` and `missing_roles`. An approved version that lacks a role required now gets the amber chip *Approved by a task editor — still needs the mentor's approval*. The covered roles are the server's: required minus missing. Such a version counts as not approved: stories from a template and the full track's epic cards wait for it. A holder of a missing role is offered **Approve** and **Reject** for it, also when a newer draft is the latest version. The decision outcome says what the version still needs.
- **D-A12:** the server's `approval_label` (*Approved by the mentor, who is also the only task editor (not independent review)*) is the version's amber chip. The viewer's decision role follows the server's rule: the mentor role first when the version needs the mentor.
- **D-A13:** the story status *Changed since accepted — run it again* is amber. Its run link reads *Open the run accepted for its earlier content*, and as a dependency it blocks like any story that is not accepted.
- **D-A14 to D-A16:** the new refusals (`kind_not_in_track`, `duplicate_story_key`, `version_superseded`, `dependency_not_accepted`, `dependency_not_in_base`) are shown in the server's words. Refs that the words already name are not repeated. The story board's mirrored dependency blocker uses D-A16's text.
- **B14:** `triage.conflicts_with_spec` adds an amber note on the Track card. Nothing changes by itself; the server's next steps say what to do.
- **Reactivate spec:** an abandoned spec offers its task editors **Reactivate spec**. A reason dialog (5 to 1000 characters) then sends `PATCH /specs/{id}` with `status: "active"` and the spec's `expected_revision`. The button is disabled with its reason on an archived task.

Run by the fixer, in the foreground, with free memory checked before each batch (2.52 to 2.71 GB). These were vitest only, at most 3 files per run with `--no-file-parallelism`:
- `src/specs.test.ts`, `src/specPanel.test.tsx` and `src/specRuns.test.tsx`: 100 passed.
- `src/decisionValidator.test.tsx`, `src/themeGuard.test.ts` and `src/accessibilityGuard.test.tsx`: 21 passed.
- `src/commands.test.tsx`, `src/builderStudio.test.tsx` and `src/themePolish.test.tsx`: 83 passed.
- `src/taskWorkspace.test.tsx`, `src/codingWorkbench.test.tsx` and `src/codingWorkflow.test.tsx`: 63 passed.
- `node --check tests/spec_workflow.mjs`: the syntax is valid.

**Not run by the fixer:** `npm run build`, `tsc -b`, the full vitest suite and every browser check, including `--specs`. The integrator ran them on the final tree (next section).

## Fix round R2 and final checks (23 December 2026, integrator)

A clean-context verifier checked the review fixes (`wf_5fdf33e1-b01`). The integrator fixed its new frontend issues:

- **IR-1 (major):** after 409 `triage_outdated` ("The task changed since its triage. Check the track again.") the Track card had no way to run the rules again, because **Check the track** showed only before the first decision. With a decision on screen and no spec, the card now offers **Check the track again** (`CHECK_TRACK_AGAIN`), after the start button. Once a spec exists, the track changes only through the reasoned dialog.
- **IR-7:** the Niyantran panel names the new readiness blocker `spec_stories_not_accepted` in words, after the server's count when it sent one (*1 of 2 stories accepted. Every story of the task's approved spec needs an accepted run of its current content…*). The done dialog adds *The task's spec: N of M stories accepted.* to **Done (verified run)** when the server sends the count. When the ground is unavailable, its reason already carries the count.

Run on the final tree, in the foreground, one at a time:
- `npm run build`: passed (`tsc -b` and `vite build`; only the existing chunk-size warning).
- The full vitest suite (`npx vitest run --no-file-parallelism`): 766 tests in 39 files passed.
- `npm run test:browser:specs`: passed all 12 checks, including FE-5's (no request of any kind during `/spec`; the PASS chip neutral; the *Plan waiting for approval* chip amber). The results file and both screenshots were written by this run.
- `npm run test:browser:documents`: passed (20 checks).
- The full browser suite (`npm run test:browser`): passed 95 checks with no browser page errors.
- `python scripts/check_standards_evidence.py --phase P1` (the CI step): passed.
- **Not run:** hosted CI, a screen reader, PostgreSQL, a live model, a real container run, and any human review.

## Honesty limits

- Without jsdom, hooks and effects have no unit test of their own: the intake form's story read (the effect), the scope narrowing when a story loads after a repository was chosen, the command target a task page registers, and the focus move. The pure rules and the static renders are tested. Source checks in `src/specRuns.test.tsx` pin the lines that wire them: the page's `useTaskSpecCommands` call, the task bar's `spec` handler, the intake's `loadStoryPrefill` call and the run page's Story link. They show that the code is there, not that it works; the browser check covers that when it is run.
- The run page's Story link has only that source check (the Coding page loads its run through effects); the browser check asserts the link itself.
- The review fixes have the same limit, because no click or effect runs in a static render. That covers the track-change read (an effect), **Apply my edits to the current version** (a click that moves the panel's `editing`), the editor's conflict after a real save, and the reactivate dialog's submission. Their pure parts are tested: `startSpecAfterChoice`, `draftConflict` and `latestTrackChange` over a stubbed fetch, plus `startOutcome`, `conflictText` and `trackChangeText`. Their states are tested as static renders with seeds (`trackChange`, `initialConflict`). A source check pins the editor's key and the `onRebase` wiring. No browser check covers them yet.
- The browser check uses only labelled doubles: it shows the browser flow and the server contract, not live inference, a real container run or a person's acceptance.
