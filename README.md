# BHIV Builder Agent Frontend

The new **Coding Runtime** at `/#/coding` adds assignment intake, server model selection, pinned source/diffs, plan approval, isolated test results, distinct review, revisions and feedback exports. Read [the workflow guide](docs/CODING_WORKFLOW.md) and the [review packet](review_packets/REVIEW_PACKET.md), whose newest section has the current evidence ([CODING_REVIEW_PACKET.md](review_packets/CODING_REVIEW_PACKET.md) is the 5 December record). Pair this build with the backend coding branch and its additive database migration. Actual runtime and external integration acceptance remain separate from a successful UI build.

The **Task Workspace** at `/#/tasks` implements the foundation brief: task creation/edit/archive, module context, seven-section guidance/editing/review, assignments, candidate-safe testing/evidence records and exports. Existing source-workspace features remain available to builders. See [foundation workflows and setup](docs/FOUNDATION_WORKFLOW.md), [contribution rules](CONTRIBUTING.md) and the current [review packet](review_packets/REVIEW_PACKET.md).

**Task → project → coding.** On a task's page, the **Delivery project** panel links the task to one of your projects or creates a project from the task, and **Start coding** opens `/#/coding?task=<id>` with the assignment prefilled from the task. Start coding is offered only when the plan is approved, a project is linked, the task is not archived and you are the task owner or its assigned builder. The **Projects** page lists the tasks linked to each project. The link is a record: a coding run works in the repository enrolled in the operator's runtime manifest, not in the project's files, and nothing is written back to the project yet.

**Builder Studio** at `/#/studio` keeps versioned coding-agent definitions (instruction, model profiles, repositories and operations) with a governed lifecycle: draft, deterministic server checks, approval by a builder who did not create or edit that version (or a version it was cloned from), activation by the supervisor (or the creator when no supervisor is set), suspension (kill switch) and retirement. An active version can be pinned to a Coding Runtime run, where it can only narrow the operator's grant. It is a local development stand-in, not BHIV Agent Builder/Registry approval.

**Light and dark themes.** Switch with the sun/moon button in the top bar, on the sign-in page (so you can choose before signing in) or under **Settings → Appearance**. The choice is saved in this browser only (`localStorage` key `bhiv-theme`); until you choose, the app follows the operating-system setting. A choice saved by the earlier upstream theme build under `bhiv_theme` is still read but never written, and `bhiv-theme` wins when both exist.

**Whose turn it is ("Hand to hand").** Every task follows a seven-step route: Brief, Plan, Mentor sign-off, Project, Coding, Review and Hand-over, then Parikshak validation and SETU closure outside Builder. The Task Workspace list groups the loaded tasks into lanes by whose turn it is (Your turn, Waiting for mentor sign-off, Waiting on others, Done). Each row shows seven dots for where the task stands and one line naming who acts next, for example "With Priya Rao (mentor): sign off the plan". The Dashboard, "What needs you", lists the tasks and coding runs whose next step is yours, agent versions waiting for approval or activation, and your newest notifications. Both are built only from records the API returns: the task list, the coding runs you own or review, one account lookup for names, and the Builder Studio agent list. The server lists only the coding runs you own or review, so a run you cannot see is shown as not known, never as missing. When a name is not known the page uses role words ("the mentor"). Downloads, exports and reviews outside Builder never mark a step as done. Text is set in Atkinson Hyperlegible Next and Mono, which are bundled with the app (no font CDN).

**Honesty checks and the done gate (Stage 1, 10 Dec 2026).** The Coding page's Plan tab lists Builder's honesty checks of a proposed plan: blocks first (Builder refuses the plan), then flags, each with its own *I have read this flag* box; **Approve this plan and file scope** stays disabled, with the reason, until every flag is ticked. The run header shows Builder's completion status from runner evidence, and only *Verified (real container run)* is green; a test double's result says *Verified by a test double — not real execution*. Saving a task as *Done* opens **Mark this task done**, which offers only the grounds the server allows (*Done (verified run)*, *Done without coding (reason)*, *Done — not verified by Builder (reason)*, the last never green). Builder Studio shows the **Builder base rules** read-only with their digest, the intake form takes optional **Placeholders you allow**, and **Settings → Model data use** shows the Gemini paid-tier attestation. See [the workflow guide](docs/CODING_WORKFLOW.md); the browser checks need the paired backend's Stage 1 routes.

**Commands and Today (Stage 1, 10 Dec 2026).** **Ctrl+K** (or the top bar's **Commands** button, which always works) opens the command palette; a task page has a command bar (**Start today**, **Stop for today**, and later workstreams' commands disabled with their reason), and a Builder Workspace message that starts with `/` runs a command instead of reaching the model (unknown commands are refused, a leading space sends text). **Today** (`/#/today`) shows the day's AIM lines (**Preview and post AIM**, confirm only, never automatic) and one end-of-day card per task in Niyantran's labels, with a 90% cap, **Confirm and post**, copy buttons, **Open Niyantran Progress** and an optional, fragile fill-helper bookmarklet; **Settings → Daily AIM and end of day** sets the work-day clock (IST by default, both clocks shown) and the Dashboard reminder. Start today and Stop for today never start or end the Niyantran attendance day. See [Commands and Today](docs/COMMANDS_AND_TODAY.md); `npm run test:browser:daily` runs Today against the backend's FakeNiyantran double.

**Advisory checks (Stage 2 part 3).** **Review**, **Security** and **Audit** (`/review`, `/security`, `/audit`) are on the Coding run page's **Checks** tab, between **Files** and **Evidence**, and in the task command bar's **Checks** group, each listed with the server's reason while it cannot run: on a default server the operator's review budget (`REVIEW_MODEL_CALL_BUDGET`) is 0, so they read *Model reviews are off on this server: the operator's review budget (REVIEW_MODEL_CALL_BUDGET) is 0.* Every report is advisory, inert text and never green: the banner, the verdict in amber or neutral, the server's limits, the findings with their author label and the evidence checks computed by Builder. Only the run's owner gets **Approve for fixing**, **Dismiss** and **Use approved findings in a revision**, which fills the Revised assignment box and sends nothing. The browser check `npm run test:browser:reviews` uses labelled doubles only (the offline review double `offline-review-double`, the coding model double `offline-browser-model-double` and the runner double, origin `offline_test_double`). On 1 January 2027, by script, on part 3's final tree (after the independent review and its fixes, decisions D-R115 to D-R117): `vite build` exited 0; `node tests/browser_smoke.mjs --reviews` passed 13 checks on its first run (P10's 12 plus the command palette's check); the full browser suite passed 143 checks, with its evidence kept outside `review_packets/evidence`; the full vitest suite passed 57 files and 1,249 tests; and `tsc -b` passed. Not exercised: the Checks tab's poll loop, its dropping of late answers, **Show older checks**, the running line while a check waits (the double answers within the request) and the focus returns (nothing asserts focus). Not run: a live model, a real container, PostgreSQL, a screen reader or axe check, and hosted CI. See [the workflow guide](docs/CODING_WORKFLOW.md) and the backend's `docs/REVIEW_COMMANDS.md`.

**Design rules.** Colours come from `palette.js` (graphite surfaces tuned per theme and one register-ink blue that only means "yours to do") through the palette CSS variables, so components keep their class names and use no `dark:` variants. Green and red mark only outcomes backed by an actual container run or a distinct person's decision. Configured settings, stand-ins (such as a local Parikshak stand-in verdict) and test doubles stay neutral, and amber means a named person must act. The route markers, the route rail and the turn band live in `src/components/route` and are shared by the task page, the task list, the Coding workbench and the Builder Studio version lifecycle. Pages are built to these rules: one `h1` (the top-bar title), the same 2px focus ring (`src/index.css`), form fields with edges at 3:1 or more, a reason next to each disabled button, and nothing that animates on its own; `prefers-reduced-motion` turns off the remaining transitions. The latest review packet lists what was checked and where.

**Backend design notes** live in the paired backend repository, [builder-agent-backend](https://github.com/blackholeinfiverse153-web/builder-agent-backend): `docs/ARCHITECTURE_AND_LEARNING.md` (the brief → plan → project → coding flow, components and the status of the learning loop) and `docs/BUILDER_STUDIO.md` (the Studio API, lifecycle rules and Coding Runtime binding). In the usual sibling checkout, open [ARCHITECTURE_AND_LEARNING.md](../upstream-backend/docs/ARCHITECTURE_AND_LEARNING.md) and [BUILDER_STUDIO.md](../upstream-backend/docs/BUILDER_STUDIO.md).

The existing React/TypeScript/Vite workspace, enhanced for versioned source review. Project management, CodeMirror editing, authentication and Gemini proposal review remain. Route loading defers editor code until it is needed.

**Existing source-review workflow:** submit an instruction → inspect current/proposed source and static-check scope → approve/reject → download the review packet. Approval here saves source only. The new, separately configured Coding Runtime has its own explicit plan approval and isolated test workflow; neither workflow grants production/deployment authority.

## Setup

Node.js 22+ and npm; local verification used Node 22.19.0. Start the updated backend and apply its database migration first.

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
```

Set `VITE_API_BASE_URL` to the backend's `/api/v1` URL. The **API base URL** field under **Settings → Connection** can override it for the current browser. Allow the frontend's exact origin in the backend's `BACKEND_CORS_ORIGINS`. Keep Gemini and JWT signing keys in the backend environment only. Do not send credentials in source or build instructions.

If registration reports that the service database needs an upgrade, update the database used by that backend. For local development with the sibling backend checkout, stop the old API and run `python ../upstream-backend/scripts/start_local.py`. The launcher backs up existing SQLite data and applies migrations before serving. Check `/api/v1/ready` on the configured API; a healthy `/health` response alone does not establish database readiness. Hosted databases require the backend runbook's explicit backup and migration procedure.

```powershell
npm test
npm run build
npm run preview
```

## Recovery behavior

- Settings checks `/ready` independently of `/health` and reports a required database upgrade even when the API responds normally. The database is managed by FastAPI, never by the browser; see the paired backend's `docs/DATABASE.md` for SQLite/PostgreSQL setup.
- Request deadlines cover both headers and response bodies, including evidence exports. Invalid successful JSON responses remain uncertain failures; guidance retries retain their original request key. Export authentication failures update the current login state, while a late 401 from an older session cannot clear a newer token.
- Pending proposals and running-job status reconnect from persisted backend state on reload.
- Uncertain submissions retain a request key in browser session storage; retrying the same instruction/project checks the same job. A known terminal response ends that attempt. New instructions create a new key. Disabled storage falls back to memory and cannot survive a full reload.
- A 409 on approval means the proposal cannot be applied to the current project state. Reload and, for a changed revision, reject/regenerate it.
- If approval succeeded but file refresh failed, the UI preserves the confirmed decision and asks you to reload. It does not label the write as failed.
- Responses from an earlier project selection cannot populate the currently selected project.

The downloaded JSON packet contains bounded proposed source, per-file hashes, validation scope and recorded decision metadata. Static Python/JSON checks are not functional/security testing; other languages require manual syntax review. Owner approval is not independent acceptance. Do not execute downloaded source merely because static checks passed.

## Real browser checks

`npm run test:browser` serves the production build and starts the sibling backend's `tests/browser_server.py` with a temporary migrated SQLite database. It exercises actual HTTP and browser behavior with **deterministic offline doubles** for the AI provider, the coding model and the container runner; it does not call Gemini or any other live model, and it runs no real container. Install the backend dependencies first and set these paths if your layout differs:

```powershell
$env:BHIV_BACKEND_DIR = 'C:\path\to\builder-agent-backend'
$env:BROWSER_EXECUTABLE = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm run build
npm run test:browser
```

The harness only binds to loopback, creates an isolated browser profile/database, and cleans them up. In the restricted local verification environment Chromium required `BROWSER_NO_SANDBOX=1`; that flag affects only the browser test process. It is not a generated-code sandbox or production isolation claim. The default harness retains the browser's normal sandbox. Never direct this harness at a live user database.

`npm run test:browser:recovery` also starts the temporary API with the previous schema, verifies the registration error in Chromium, stops the fixture API, runs the local backup/migration launcher, restarts the fixture and retries registration. It then runs the existing source-review checks. Set `BHIV_EVIDENCE_DIR` to keep a new run's artifacts separate from historical evidence.

See [review packet](review_packets/REVIEW_PACKET.md) for actual check results, screenshots, sample evidence and limitations. The GitHub workflow defines unit/build checks but has not been run remotely in this session. Historical phase reports and earlier `e2e_*.js` scripts are retained as prior work; the reproducible harness above is the validation entry point for this increment.

See the dated review packets for verification and delivery status. A successful local build does not establish hosted CI or deployment success.
