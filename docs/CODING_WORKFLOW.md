# Coding Runtime workflow

The new builder route is `/#/coding`, backed by actual `/api/v1/coding` endpoints in the paired backend branch `feat/governed-coding-runtime`. It preserves React 18, TypeScript, Vite and Tailwind. Next.js is not introduced. Candidate accounts cannot access the coding API or route.

Use the backend's `docs/CODING_RUNTIME.md` for database migration, private keys, manifest, Docker images, account grants, preflight and the reproducible demonstration. Register/provision two authorised builder accounts; there are no default credentials. Your account ID appears on the Coding Runtime page for operator configuration. Keys, host repository paths, images and commands are configured server-side. The frontend only selects actual server-advertised model/repository/reviewer profiles.

The journey is manual development assignment → authorised pinned repository inspection → structured plan/diff → explicit exact-plan approval → isolated file changes and actual fixed tests → distinct reviewer decision → evidence/feedback export. Failed, cancelled, proposed and executed work have different states. The plan view shows concise rationale, steps and risks; it does not expose hidden model reasoning. Terminal results show their evidence origin, stdout/stderr, exit code, truncation/redaction and cleanup status. Native UniGuru inference (the backend has an off-by-default adapter; native inference is unverified), SumScript and the other BHIV services stay pending until verified handoffs arrive. **Available capabilities → BHIV integration status** shows each one.

## Workbench layout (9 Dec 2026; "Hand to hand" redesign later the same day)

The page uses the task route's language (see `src/components/route`): every run says whose hands it is in, by name, and the one next step. Register-ink blue means only "yours to do". Amber means a named person must act, rose means stopped or sent back, and green appears only for an actual container run's pass or a distinct reviewer's acceptance. Configured settings, stand-ins and test doubles stay neutral.

On screens 1024 px and wider the page is an IDE-style workbench that fills the window below the top bar. The page itself does not scroll, sideways or down; the rail, the selected run and Activity scroll inside it. The workbench keeps a minimum height of 34rem, so a window shorter than about 650 px does scroll. The browser checks assert no vertical page scroll at 1440x1050, no page scroll in either direction at 1280x720 and 1024x768, and no sideways scroll at 390x844. On phones the panes stack in reading order (new run, runs, selected run, activity) with no horizontal overflow.

- **Header.** The top bar's title names the page (there is no second page title). The header has a quiet information line, *Development test workflow. BHIV platform handoffs are pending.*, with the rest of the explanation behind **What this means**. It is graphite, not amber, so amber keeps meaning "a named person must act". The header also holds runtime blockers, **Available capabilities** and **Refresh capabilities**. **Available capabilities** expands whether the runtime is enabled, the built-in agent, the number of active Builder Studio versions, the per-repository permission summary (as label/value pairs), the toolchains and the BHIV integration status. Configured toolchains are shown neutrally: a setting is not evidence. If the capabilities cannot load, the header shows your account ID instead.
- **Left rail.**
  - **New run** is a collapsible intake form. It starts folded when you already have runs. It opens when you have none, when you arrive with `?task=<id>`, or when you open it yourself.
  - When open, the form takes at most 45% of the rail and scrolls inside it, with its header pinned. The runs list keeps at least 8rem.
  - The form folds after a run is created, so the runs list and the new run come into view.
  - **Your runs and reviews** lists the runs you own or review (the server lists nothing else; the list says so), grouped by turn and in the server's order (newest first, at most 30) inside each group:
    - **Your turn**: owner steps (generate, approve, run, revise);
    - **Reviewing** (*You are the reviewer*): runs whose review is yours;
    - **Waiting on others**: a named owner or reviewer, or Builder while it plans or runs;
    - **Finished or stopped**: accepted, rejected or cancelled runs.
  - Empty groups are hidden.
  - Each entry has:
    - the run reference (still the button's first text, which the browser checks select by);
    - the goal on two lines;
    - the status in its tone;
    - the turn line: *Your turn*, *With Priya Rao*, *Builder is working* or *Finished*;
    - the repository, whether a task is linked, and the last update.
  - A route marker shows the turn: your initials in register ink, the holder's initials in an ink ring, a spinner only while Builder works, or rose "!" when the run was sent back.
  - Names come from the repository's enrolled reviewers, one `GET /users/lookup` for other accounts, and your own session. Without a recorded name the line uses role words (*With the reviewer*); a name is never invented.
  - The selected run is marked with ink weight, a sheet fill and an ink bar, not with the register ink. A spinner line shows while an action on that run is still running.
  - An empty list invites the next step: *Start one with New run above, or with Start coding on a task whose plan is approved.*
  - The rail ends with **Export feedback dataset**. A hint under it says it exports feedback for review only, and why it is disabled when you have no runs. Your account ID, with **Copy**, follows it; operators need the ID for enrolment.
- **Selected run (centre).** On screens 1024 px and wider this panel scrolls as one unit; the tab body has no scroll of its own.
  - The run header and the turn band scroll away. The tab bar sticks to the top of the panel on an opaque background. Once the header has scrolled away, the bar also names the run and its status.
  - Choosing a tab whose content does not fit brings the bar to the top of the panel, so the tab gets the rest of the height. If the whole run already fits, nothing moves.
  - **Known limitation.** Selecting a run, or finishing an action on it, scrolls the panel back to its top. The run header and the turn band come first, so the next action buttons stay in view, but little or no tab content shows at laptop heights until you choose a tab or scroll. Re-measured on the redesigned build (9 Dec, 16:55 UTC; scratch visual tour with the fixture doubles, not the repository suite; a passing run awaiting review, seen by its owner): right after opening the run, no tab content is visible at 1024x768 (the tab bar starts 82 px below the first screen), 26 px at 1280x720 and 122 px at 1366x768. Before the redesign the same view showed 37 px, 134 px and 202 px: the goal lead, the labelled run facts and the turn band made the header taller. After choosing a tab, the run shows 378 px, 411 px and 483 px of tab content at those three sizes (345 px, 374 px and 442 px before), or the whole tab when it is shorter, and the page itself still does not scroll. At 1024x768 the five tabs wrap onto two rows. A failed run, whose next-step area is taller, was not re-measured.
  - On phones the panel has a scroll margin, so the run title is not hidden under the sticky top bar when a run is selected.
  - The run header shows:
    - the run reference as the run's heading (`h2`, monospace; the browser checks read it);
    - the status and attempt number, and **Reload run**;
    - the goal as a two-line lead, with **Show the whole assignment** for long goals;
    - the run context as label/value facts: **Task** and **Project** (links to `/tasks/<id>` and `/workspace?project=<id>`), **Source** `repository@commit`, **Agent** `agent@version` with *(not Registry approved)*, and **Model** `provider/model` (declared). They wrap onto further rows instead of scrolling sideways, so the *not Registry approved* label is always visible.
  - The status stepper (**Intake, Plan, Approved, Running, Tests, Review, Done**) is derived from the actual backend status values and recorded evidence. It uses the task route's markers:
    - recorded stages recede in ink-grey;
    - Builder's planning or running spins (motion-safe only, and only while it runs);
    - a stop is rose;
    - a waiting stage shows whose turn it is: your initials in register ink, or the owner's or reviewer's initials, and the screen-reader text names them (*waiting for Priya Rao (reviewer)*).
  - Stage numbers come from a CSS counter, so each stage's text still starts with its name. Nothing pulses. The stepper wraps instead of scrolling, so every stage, including **Done**, stays visible. Failed, timed-out, blocked, cancelled, rejected and revision-requested runs are shown as stopped at the stage where they stopped.
  - The **turn band** under the stepper says whose hands the run is in: *Your turn*, *With Priya Rao (reviewer)*, *Builder is working*, *Outside Builder* (after local acceptance: PARIKSHAK validation and SETU closure are still pending) or *Finished*. Under the title is the next step in words.
  - The band holds:
    - any recorded failure cause;
    - a note when results came from a test double rather than a container run;
    - the recorded review, as a quote naming its reviewer (*Reviewed by Name &lt;email&gt; on …*, with *(you)* for your own review). Names come from the repository's enrolled reviewers in the capabilities, otherwise from one `GET /users/lookup`; the full account ID is shown when neither knows the account;
    - the action buttons (generate, approve, run);
    - the reviewer decision form and the revised-assignment form. Each disabled control says why next to it.
  - **Cancel and revoke run** is an outline danger button at the end of the band's action row while the run can still be cancelled. It is never the heaviest control.
    - Busy, error and retry messages appear next to the control that caused them. Busy text uses `role="status"` and errors use `role="alert"`.
    - They belong to the run they were started on. Selecting another run never shows them, and never disables that run's buttons.
    - If an action finishes after you have moved to another run, the run on screen does not change. The rail shows a short **Update:** notice with **Open run** and a dismiss button, and a confirmed result also refreshes the runs list. A failure reads *Update: <action> did not complete for <reference>. Open the run to see why.*
  - **Pinned agent version no longer active.** A run can be pinned to a Builder Studio version that `capabilities.agents` no longer advertises (it was suspended or retired). While such a run waits for an owner step, the turn band says *Pinned agent version is no longer active*, and **Generate implementation plan**, **Approve this plan and file scope**, **Run approved changes and tests** and **Create a new reviewed attempt** stay visible but disabled, with the reason in their tooltip. For an inspected, awaiting-approval or approved run, the stepper also marks the waiting stage *agent version inactive*. The server remains authoritative: it refuses these steps with `agent_suspended` (409). When it does, the page reloads the advertised versions. Reviewer decisions and **Cancel and revoke run** are not affected.
  - Tabs: **Plan | Diff | Tests & terminal | Files | Evidence**. The selected tab is marked with ink weight and an ink bar (a location, not an action). When a run is selected or its status changes, the tab holding the newest evidence opens automatically: Tests & terminal once execution has started, otherwise Plan. A tab you pick stays selected until the status changes.
    - **Plan** shows the plan-approval time in your local time, as do the model planning attempts. The approval digest, the prompt instruction digest and the response schema digest show in full, in 4-character groups (spacing only, so a selection copies the exact value), each with **Copy**. Nothing is cut with an ellipsis.
    - **Diff** lists the changed files with +/− counts. Added, removed and hunk lines are tinted at 10% of their accent colour (as in Builder Studio's instruction diff), so the tints are visible in light mode and subtle in dark mode. Every line also keeps its +/− marker, so colour is never the only signal.
    - **Tests & terminal** shows each command as a ruled row: `id: status · exit code N`, its kind, its duration and its evidence origin, aligned in columns. Rows expand to the always-dark terminal block with the exit-code badge.
    - Pass and fail colours, and the green or red exit badge, appear only when `evidence_origin` is `actual_container_execution`. Any other origin (for example the browser fixture's `offline_test_double`) is shown neutrally and labelled *(stand-in)*; its badge reads *exit 0, offline test double*. The tab's pass count follows the same rule.
    - **Files** is the run's scope tree: the files pinned when the repository was inspected (read scope) and the permitted write paths chosen at intake (write scope). Each file says *read · write*, *read-only*, *write · not in the snapshot* or *outside the recorded scope* in words. Files in the proposed change are highlighted, marked *changed*, and show their +/− line counts from the diff; **Show in diff** opens the Diff tab at that file. Paths are inert text.
    - **Evidence** holds run metadata (label/value pairs; the operator policy and source snapshot digests in full, with **Copy**), the pinned source context, external handoff status (each step marked as outside Builder), **Export evidence** and **Export execution event**. The execution event is `GET /coding/runs/{id}/execution-event`, labelled *Proposed TANTRA mapping - not sent*. It is a local download; nothing is sent.
- **Deep links.** `/#/coding?run=<id>` selects that run once the page has loaded; the task page's coding-runs list uses it. A run you cannot see shows the server's error in the run area.
- **Times.** Times are shown in your local time zone. The runs list API can return times without a UTC offset (seen with SQLite). The page reads such values as UTC, which is what the API records, so the runs list and the timeline agree. The task page's **Coding runs** list does the same.
- **Activity** (sentence case, no tracked capitals). It is a right-hand column at 1536 px and wider, and a one-line folded summary under the run between 1024 and 1535 px (use **Show** to expand it). The execution summary and the timeline use neutral colours for the owner's own plan approval, the model's proposals, test-double results and a clean integrity heuristic, because none of these is a verified outcome.
  - The execution summary.
  - One timeline that merges run events and model calls in time order.
  - **Integrity flags** from `details.integrity`: static heuristics over the proposed files, with the affected paths per flag and whether protected paths were checked. The panel shows **Integrity gate: pass / fail / not scored** from `integrity_gate`: any flag is a fail, a clean proposal checked against the run's pinned protected paths is a pass, and anything else is not scored. The gate covers integrity only. Reward eligibility also requires actual container execution and an execution verdict, so it is decided only in the evaluation dataset (`GET /coding/evaluation/dataset`), never on this panel. No training is performed. Older servers sent an execution-blind `reward_eligible` instead. The page tolerates it but never shows it as eligibility; for those responses it derives the same gate from the flags and the protected-path check. If the server sends no assessment it says so, and before a plan exists it says the assessment is pending. No integrity result is ever assumed.
  - The agent identity.
- After creating, selecting or acting on a run, the run panel returns to its top and scrolls into view (this matters on phones), and focus moves to the run title. The title is underlined while its focus is visible.

## Starting from an approved task

Task Detail's **Start coding** opens `/#/coding?task=<id>`. The page loads the task. A linked run is offered only when all of these hold:

- the task plan is approved and the task is not archived;
- a delivery project is linked;
- you are the task's creator or assignee.

The backend enforces the same rules and remains authoritative. In that case:

- the reference becomes the read-only `task:<id>@r<revision>`;
- the assignment is prefilled from the title and the approved execution plan;
- acceptance criteria are prefilled from the description, and out of scope from *What NOT to do*. Both stay editable;
- **decision 9a (10 Dec 2026):** task text goes to the model only when `GET /agent/data-use` reports the paid-tier attestation, or the operator marked `task_text` (and `niyantran_text` for a Niyantran import) as synthetic. Otherwise only the title is filled in, the plan, criteria and non-goals stay empty, and the form explains why (`TASK_TEXT_WITHHELD_NOTE`). If that view cannot be read, the text is withheld;
- the request carries `task_id` and `project_id`;
- the **New run** form is open, even when you already have runs.

The linked-task box names the delivery project by its name; the project ID appears only while the name is loading or if it cannot be read. When the task records a SETU PMC/Niyantran ID (the optional `external_ref` field), the box shows it. The page does not send the ID; the run reference stays `task:<id>@r<revision>`, and the server copies the task's ID into the run's `task_context` (below).

The link is a record. The run reads and changes only the operator-enrolled repository you choose in the form, and accepted changes are not written into the delivery project. The box says so.

The server binds a linked run to the approved plan (`app/coding/service.py` in the backend):

- The reference must be `task:<task id>@r<n>` for a revision the task has reached; otherwise the run is refused with `task_ref_mismatch` (422).
- The run stores `task_context`: the task ID, the task revision it was read at, the plan's SHA-256, the PMC ID and the title. It is never sent to the model, and the Coding page does not display it yet.
- Starting the run advances the task's revision. If the task changed while the repository was being inspected, the run is refused with `task_changed` (409) and nothing is stored. A task page left open elsewhere gets the usual conflict on its next save.
- Before planning, again after the model reply, before plan approval and before execution, the server checks that the task still has that approved plan. If the plan was edited or sent back for review, or the task was archived, the request is refused with `task_plan_changed` (409). If that happens during the model call, the run is blocked with that failure recorded, and no proposal is stored. Start a new run from the task page. Re-approving the identical plan lets the run continue.
- Other refusals: `task_not_found` (404), `plan_approval_required` (409), `project_mismatch` (409) and `task_required` (422, a project link without its task).
- A revised attempt follows the task's current delivery project.

**Distinct reviewer account** defaults to the task's mentor when the mentor is one of the chosen repository's enrolled reviewers. That option is labelled *(task mentor)*. If the mentor is not enrolled for that repository, the page says so and asks you to choose one of its enrolled reviewers; the first enrolled reviewer is preselected, as before. The run owner is never preselected. A reviewer you pick yourself is kept until you choose another repository. The server still checks the choice.

Otherwise the page explains why and links back to the task, and you can still start an unlinked manual run. **Use a manual run instead** removes the link and starts a blank manual form. `task_id` and `project_id` are sent only for task-prefilled runs.

The form is rebuilt whenever the `?task=` value changes. No reference or text from one task can carry over into a run for another task, or into a manual run.

## Agent version

**Agent version** lists only ACTIVE Builder Studio versions from `capabilities.agents`. These are local development stand-ins, not BHIV Agent Builder/Registry approved. **Built-in development agent** is the default; it omits `agent_version_id` and behaves as before. Choosing a version does three things:

- it limits the repository and model choices to that version's grants;
- it sends `agent_version_id` with the run;
- it warns when the version cannot propose plans, or cannot write files or run the fixed tests.

The server still intersects the version's grants with the operator manifest and decides.

## Builder Studio

`/#/studio` is where those versions are made. It is open to builder accounts only; `?agent=<id>` opens one agent. A one-line banner always reads *Local development stand-in — not BHIV Agent Builder/Registry approved*, and **What this means** expands the explanation. The banner is graphite rather than amber: it is a stand-in label, not a call to act. The agent header keeps the agent's own *Not registry approved* label word for word, as a neutral badge next to its slug and role; the Overview no longer repeats it as a fact.

- **Agents** lists the agent definitions, which every builder can see (the server returns up to 100, ordered by slug), each with its version badges (draft, tested, approved, active, suspended, retired). **New agent** asks for a name, slug, role, optional description and optional supervisor account ID. Version 1 starts as a draft with the runtime's default coding instruction.
- The selected agent has the tabs **Overview | Version editor | Test evidence | Diff | Events**, plus **Reload** and **Export JSON**. The export is a proposed format; nothing is submitted to a registry.
- The selected version's **lifecycle route** uses the task route's markers: **1 Draft**, **2 Server checks**, **3 Approval**, **4 Activation**. It reads only the version's recorded fields (`created_by`, `test_evidence`, `approved_by`/`approved_at`, `activated_by`/`activated_at`).
  - A station is stamped only by a record, with its signer: *authored by …*, *passed on …*, *approved by … on …*, *activated by … on …*.
  - The step the version waits on carries a turn tab: *Your turn* in register ink, or *Waiting* with the holder's initials when the server names one person (the supervisor, or the creator when there is none).
  - Approval always reads *by someone other than the author*, so the separation-of-duties rule is visible before anyone acts.
  - A suspended version marks Activation as stopped and says that runs pinned to it stop at their next owner step. A retired version says it is final.
  - *Registry approval: outside Builder, never requested from here* sits beside the route with a dashed marker. It is never stamped.
  - The route replaces the old *Selected: v1 …* line, and the version chips show only when an agent has more than one version, so the 1366x768 first screen keeps its height budget. Measured on the redesigned build (scratch tour, one draft agent): the banner is 42 px tall and the tab bar ends 579 px down; the browser suite allows at most 60 px and 648 px.
- The action bar offers only the steps that can succeed for you: **Run server checks**, **Approve**, **Activate**, **New draft from vN**, **Suspend** and **Retire**.
  - Destructive **Suspend** and **Retire** sit apart at the end of the row as outline danger buttons. Their confirm buttons are solid.
  - Choosing **Approve**, **Suspend** or **Retire** opens a required note field (*Approval note*, *Reason for suspending* or *Reason for retiring*) and a confirm button. The other steps have no note field.
- Lifecycle badges and check results are neutral records. Only a suspended version (rose), a failed check (rose), a blocked check (amber) and a flagged check (amber: instruction lines the approver should read; it does not change the result) are coloured. Tabs use the same ink-bar style as the Coding workbench, with arrow-key, Home and End navigation.
- The server enforces the rules, and the page mirrors them:
  - only the agent's creator or supervisor runs checks, starts drafts, suspends or retires;
  - approval needs passing server checks for that exact version, and the approver must not have created or edited it, or any version it was cloned from;
  - the supervisor activates, or the creator when no supervisor is set, and activating suspends the previously active version;
  - one draft exists at a time, and a retired version is final.
- Server checks are deterministic. The live model check is recorded as *not run*.
- **Suspend** is the kill switch: runs pinned to that version stop at their next owner step (see *Pinned agent version no longer active* above).
- If a draft changed elsewhere, **Save draft** is disabled until you choose **Discard my edits and load the latest** or **Keep my edits over the latest**. The second keeps only the fields you edited and takes everything else from the latest version.
- If a lifecycle action finishes after you switched to another agent, the page shows *For “<agent name>”: …* and refreshes the list. The agent on screen keeps its tab.

The backend's `docs/BUILDER_STUDIO.md` describes the API and the lifecycle rules.

## Honesty checks, completion and the done gate (WS1 Stage 1, 10 Dec 2026)

Built against the Stage 1 contract while the backend half was written in parallel, so the unit tests use typed fixtures of the contract's API shapes. Every new field is optional: an older server's runs and tasks render as before, and missing data is called *not recorded*, never assumed. The browser checks below need the paired backend with these routes; see the newest review packet or implementer report for whether they have run.

- **Honesty checks (Plan tab).** `details.honesty` (`coding-honesty/0.1`) holds Builder's static checks of the proposed files and the plan text.
  - **Blocks (Builder refuses this plan)** come first, in rose. Then **Flags (read each one before approving)**, in amber, each with its own checkbox, *I have read this flag*, for the run owner while the plan waits for approval. Then *Not checked: …* for checks that had nothing to run on (for example no collect command), and the placeholders a person allowed.
  - **Approve this plan and file scope** stays disabled while a block exists or any flag is unticked. The reason sits under the button and is linked with `aria-describedby`: *Tick “I have read this flag” for every flag before approving.* **Show the honesty checks** opens the Plan tab and moves focus to the first unticked flag.
  - Approval sends the flag codes as `acknowledged_flags`, only when there are flags. If the server refuses with 409 `flags_not_acknowledged` and returns its recomputed checks (plans stored before the rule), the page shows those checks for ticking.
  - Reviewers, and runs past approval, see the flags read-only: *Read and acknowledged by the run owner at plan approval.*
  - The checks are evidence for a person, not proof of intent. A mock with no tell-tale word passes them; runner evidence decides completion.
- **Activity** lists the honesty blocks above the integrity flags, whose texts are unchanged.
- **Completion chip (run header).** `details.completion` (`coding-completion/0.1`) is computed by Builder from runner evidence, never from model text.
  - *Verified (real container run)* is green, and it is the only green chip.
  - *Verified by a test double — not real execution* is neutral.
  - *Failed* is rose only when an actual container recorded it.
  - *Blocked — not verified* is amber; a blocked run is never shown as failed or passed.
  - *Not run* is neutral.
  - A failed or blocked run on a repository that the operator has not marked verification-ready also says: *This repository is not marked verification-ready: a failure may come from the toolchain image, not the code.*
  - Without a reported completion (older servers) no chip is shown.
- **Plan provenance.** When the server records them, the Plan tab also shows the Builder base rules digest with its version, the *Standards layer (L1) digest* (the SHA-256 of the L1 text sent with this call; not the *Checklist sha256* of `standards/checklist.json` that the PR template and the evidence script print), the composed system text digest, the approved task plan digest and the model data use. The data use is written only from what the server recorded: its basis, the data classes the request carried (`classes`, for example *The request carried repository source.*), the classes sent because the operator stated they are synthetic on that server (`synthetic_data_classes`) and the classes the gate left out with its reason (`withheld_classes`, `withheld_reason`: *Left out of this request: the Niyantran text and task text, because the paid tier is not confirmed.*). A class is called left out only when the server lists it. For a run recorded by an older server (no `synthetic_data_classes`), whose synthetic-repository mark covered the whole request, the text says that the mark also covered the task and Niyantran text it carried. The approval line names the flags acknowledged. The Tests tab adds parsed test counts, the image and the `collect_baseline` rows (the pinned source before the change).
- **Placeholders you allow (optional)** is on the intake form after *Out of scope*: one `path, marker, reason` per line (*One per line: path, marker, reason. Example: calculator.py, TODO, tracked in issue 12*).
  - The page applies the server's rules before sending: a relative path, a marker of 1–80 characters, a reason of 5–300 characters, at most 10 lines, and no repeated path and marker (compared case-insensitively, as the server matches them). **Inspect approved repository** stays disabled until the problems are fixed.
  - `allowed_placeholders` is sent only when there is at least one, so earlier request digests do not change. A note says when a path is not among the permitted file changes.
- **Marking a task done** (decision 1b (i)). On the task page, saving *Done* as the **Task status** opens **Mark this task done** instead of saving.
  - The dialog loads `GET /tasks/{id}/done-options` and offers only the grounds the server allows: *Done (verified run)*, *Done without coding (reason)* and *Done — not verified by Builder (reason)*. The others are listed under *Why other grounds are not offered*, with the server's reason.
  - A ground that needs a reason asks for 5–1000 characters (*Reason (required)*). **Mark done** ignores a held Enter. **Cancel** closes the dialog and restores the saved status; nothing is saved.
  - The save sends `done: {ground, reason}` with the brief, only on the transition to done.
  - The task header (with the reason and when it was recorded) and the task rows show the done chip: *Done (verified run)* (green only when the accepted run's origin is `actual_container_execution`), *Done (verified by a test double — not real execution)*, *Done without coding*, *Done — not verified by Builder* (amber, never green) and *Done (recorded before the evidence rule)*.
  - The Tasks page's **Done** lane counts the *not verified by Builder* tasks separately, in amber.
- **Builder Studio.** The Version editor shows **Builder base rules (cannot be changed here)** above the instruction: the base-rule text from `GET /agent/base-layer`, read-only, with its version, size and SHA-256 (with **Copy**). Every model call puts these rules first, then the standards checklist, then the version's instruction.
  - The local pre-check no longer requires the two old clauses (*Return only JSON*, *Only change exact permitted write_paths*).
  - Lines that may ask the model to relax the base rules (the server's role-conflict phrases, on a line without a negation such as *never* or *do not*) are listed as a note for the approver, not as a problem.
- **Settings → Model data use** (under *Set on the server*, after *AI provider*; builder accounts) shows `GET /agent/data-use`: Google's terms for Gemini requests, the paid-tier attestation (*Paid tier confirmed: …* or *Not confirmed — Gemini receives only what the operator marked synthetic (below) and test-harness data; other real code, task text, documents and Niyantran text are not sent. A coding run on a synthetic repository leaves its linked task’s text and Niyantran text out unless they are marked synthetic too.*), what the gate covers, the consent classes, the repositories marked synthetic (the mark covers a repository's files and the runs written for it, not a linked task's text or Niyantran text) and **Data stated synthetic** (`synthetic_data_classes`: task or Niyantran text the operator states is synthetic test material on a development or test server; never inferred). Against an older server whose view has no `synthetic_data_classes`, whose synthetic mark covered the whole run request, the card says so instead (*… Such a run’s request goes whole and may include its linked task’s text and Niyantran text …*). They are settings, so they are shown in ink, never green.
- **Reviewer decision.** *Accept local result* is enabled only for a run whose completion is verified with a real container origin or the labelled test double; any other completion disables it and the hint under the buttons says why (the server refuses it with `unverified_work_not_acceptable`). A result verified by the test double also notes that the server accepts it only when the operator allows labelled doubles.
- **Niyantran readiness** names the two new blockers, `completion_not_verified` and `honesty_block_present`, in words.

Limits: the browser suite runs only the backend's labelled doubles, so a green *Verified (real container run)* chip is covered by unit tests only. The terminal (a sandbox shell for people and agents) is not part of Stage 1; the Coding page's **Tests & terminal** tab still only shows recorded command results.

## Planning failures and retries

Planning failures are shown with their bounded cause, not just a generic code. The alert lists:

- the allow-listed reason (for example "Model output failed the strict plan schema");
- contract fields with their error types;
- the finish reason and token counts, or the provider HTTP status.

The Plan tab's collapsible **Model planning attempts** list keeps every attempt's outcome, so a successful retry does not hide an earlier failure. Once both model attempts are used, **Generate** is replaced by a note pointing to a new reviewed attempt. Messages offer "reload/retry" only when the outcome is genuinely uncertain (network loss or 5xx), and they include the server error code.

Uncertain requests keep their key and body in session storage, scoped to API destination, account and operation:

- **Intake and revision** requests are replayed only for identical input, compared as key-order-independent JSON. If you edit the input after a timeout or 5xx, the saved request is discarded and the edit is sent as a new request. This fixes an earlier defect where any later intake silently resent the first unconfirmed assignment.
- **Plan and execute** requests replay the original request for the same run operation.

While a saved request is replayed, the action shows *Retrying the previous request*, and a note confirms that the server returned the recorded outcome. Reload to confirm a write outcome; a replay can return an in-progress or terminal saved result. A stale approval or review returns a conflict rather than overwriting a newer decision. The UI polls the selected run while an operation runs, and it never lets an older response replace a newer revision of the same run. A confirmed result for a run you have left refreshes the runs list and shows an **Update:** notice instead of replacing the run on screen. Responses that arrive after you switch accounts are discarded. Local reviewer acceptance cannot close SETU work or satisfy PARIKSHAK validation.

For a local demonstration, run the backend's guided launcher (`upstream-backend/scripts/start_coding_demo.ps1`) from a normal PowerShell terminal. If this Vite server is already on port 5173 it is kept running. Then open http://127.0.0.1:5173/#/coding.

## Decision Validator (Developer Tools, 23 Dec 2026)

**Decision Validator** in the sidebar (*Tools and records*, builder accounts only) opens `/developer-tools/decision-validator`, a lazy route. It was rebuilt on the current design from the unmergeable branch `origin/fix/sumscript-validator-ui` (`5064047`). That branch's `/coding` → `/coding/workspace` redirect (it dropped `?task=` and `?story=`), its Coding page restructure, sidebar redesign and `CodingEvidence` rewrite were **not** taken; `/coding` is unchanged.

- **What it is:** the backend's loopback-only client for the local SUM-SCRIPT decision validator (`POST /coding/sumscript/compile-validate`, `app/coding/sumscript.py`). Builder compiles one `TransferFunds` decision and runs the validator's forward, enforce and validate stages. The backend never calls the validator's execute route, and nothing is executed. It is separate from coding runs and from the SUM-SCRIPT language runtime.
- **Server status** (from `GET /coding/capabilities`): the Coding Runtime gate (the route answers 503 `runtime_disabled` while it is off), the validator status in words (*Loopback only not live verified*), *Live verified: no* and *Validator execute route called: no*, each said plainly. A field the server leaves out is *not reported*, never *yes*. Coding Runtime blockers are listed in the server's words.
- **The form:** labelled *Decision ID*, *Trace ID*, *Actors (JSON object)*, *Constraints (JSON array)* and *Context (JSON object)*, plus a confirmation that the data is synthetic (the stages may write records to the validator's local store). The client checks mirror the strict backend schema: exactly `left`, `operator` and `right` per constraint, 1 to 100 constraints, and the six operators. They also enforce the 48,000-byte `/coding` request limit. Problems name fields and items, never their values. The server decides; no Idempotency-Key is sent (the route reads none), and the deadline is 160 s (five sequential loopback stages).
- **Honesty:** the answer is shown as *Validated by the local validator (this is not SumScript execution)* in a neutral chip, **never green**. It also shows the execution and trace ids, the `cet_hash` digest, *SUM-SCRIPT execution invoked: no*, *Canonical evidence: no* and *Live verified*. The validator's stage answers are inert JSON text in a `<pre>`. A failure is shown in the server's words. When the stages may have run (a lost answer, or a 5xx without the gate's code), it adds that local stage records may already exist and should be checked before submitting again.
- **Code:** `src/pages/DecisionValidatorPage.tsx`, `src/components/editor/SumScriptValidator.tsx`, the pure rules `src/components/editor/sumscript.ts`, `codingApi.compileValidateSumScript` and the optional `sumscript_validator` capability type. Tests: `src/decisionValidator.test.tsx` (static renders and a stubbed fetch). No validator, no browser check and no live run were used.

## Build and test

```powershell
npm ci
npm test
npm run build
npm run test:browser
```

`src/codingWorkflow.test.tsx` covers:

- the stale-intake fix, including persisted session-storage requests and revisions;
- the stepper mapping for every actual status;
- task prefill (approved and linked, against unapproved, unlinked or foreign tasks);
- agent-version restriction and the optional request fields;
- the execution-event download;
- diff parsing and inert rendering;
- the integrity view and the merged timeline;
- the formatted plan-approval time.

`src/codingWorkbench.test.tsx` covers:

- the run list grouped by turn (your turn, reviewing, waiting, finished), recorded names only, the status tone that separates owner and reviewer waits, and the turn band's titles (`components/coding/runTurns.ts`);
- the stepper's holder markers and CSS-counter numbering;
- test-double results never coloured as a pass or a fail, and the aligned kind, time and origin columns;
- digests in 4-character groups with **Copy**;

- per-run busy, error and notice state (`components/coding/runActions.ts`);
- offset-less timestamps read as UTC;
- the Files scope tree and its rendering;
- the inactive pinned-version check and its stepper stage;
- the wrapping stepper markup and the diff tints;
- the mentor reviewer default, and the SETU PMC/Niyantran ID and project name in the prefill box;
- the task-scoped run listing (`codingApi.list(taskId)` calls `GET /coding/runs?task_id=`).

`tests/coding_workflow.mjs` checks the layout in a real browser:

- the automatically selected tab after each status change;
- the stepper's current stage;
- the desktop workbench without page scroll;
- at 1280x720 and 1024x768, for the passing run on the Plan and Tests & terminal tabs: no sideways or page scroll, no nested tab scroll, tab content starting below the sticky tab bar, and at least 300 px of visible tab content (or all of it) after choosing the tab. The view right after selecting a run is not asserted (see the known limitation above);
- the Files tab scope tree;
- the `?run=<id>` deep link;
- an action error staying on its own run when another run is selected;
- no horizontal overflow at 390 px;
- the *not sent* label on the execution-event export.

`src/honesty.test.tsx` covers the Stage 1 honesty UI against typed fixtures of the contract's shapes: blocks before flags and one checkbox per flag; **Approve this plan and file scope** disabled with its announced reason until every flag is ticked, and the `acknowledged_flags` request; the five completion chips with only the real container run green, and the not-ready note; the done dialog offering only the allowed grounds, the done chips (never green for *not verified*) and the Done lane count; the read-only base rules with their digest in Studio, the role-conflict note and a flagged check; the placeholders field and its parser; and the Model data use card.

`tests/honesty_workflow.mjs` (run by `npm run test:browser` after the platform workflow) checks in a real browser: Approve stays disabled until each flag of the model double's *honesty flag fixture* plan is ticked, and the codes are recorded with the approval; a test double's verified run is labelled and not green, and a *honesty block fixture* plan is refused with its block listed and the chip *Not run*; the done dialog offers exactly the grounds the server lists (the platform task's accepted run and a task without coding runs), **Cancel** saves nothing, and *Done without coding* is recorded with its reason; Studio shows the base rules read-only, matching the server's text and digest. `tests/foundation_workflow.mjs` now marks its task done through the dialog with *Done without coding (reason)*.

`tests/platform_workflow.mjs` checks the task → delivery project → **Start coding** → linked run journey, the Builder Studio lifecycle and the kill switch end to end. After a Builder Studio version is suspended, both runs pinned to it show the inactive-version notice: **Generate implementation plan** is disabled on the inspected run, and **Approve this plan and file scope** on the run awaiting approval. Direct API calls are still refused with `agent_suspended`, and nothing advances.

Browser tests need the paired backend, Python dependencies, Git and a permitted Chromium. They use a disposable migrated SQLite database with real HTTP, Git and workspace writes and **explicit model and runner doubles**, not actual generated-code execution. `BHIV_BACKEND_DIR` selects another backend path, `BROWSER_EXECUTABLE` selects an installed Chromium, and `PYTHON` selects the interpreter. The harness closes its servers and browser and removes only its own temporary directory. See `review_packets/REVIEW_PACKET.md` (newest section first) for each revision's actual results and blockers; `review_packets/CODING_REVIEW_PACKET.md` is the 5 December record. Older screenshots are not new UI proof.

The old Builder Workspace approval continues to save source only. The separate Coding Runtime is opt-in and performs only approved non-production development work. No deploy, production action, model promotion or autonomous task closure control exists. Canonical BCAES/GC/MDU/PARIKSHAK and BHIV interface approvals are still external.

AI attribution (9 December 2026): the changes after commit `d84381f` described here (8–9 December) were produced by Claude Code agents under the user's direction. Human review is pending.
