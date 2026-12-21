# Business requirements (BRD)

Product requirements are in [PRD.md](PRD.md), the technical and development plan in [PLAN.md](PLAN.md). End-user documentation is the [README](../README.md).

## Problem

Searching for and applying to jobs is repetitive: checking job boards, judging fit, tailoring a CV and cover letter for each offer and keeping track of employer replies and deadlines. Fully automated "apply bots" are risky: they invent experience, send mail the candidate never saw and are open to manipulation by vacancy text.

## Goal

A human-reviewed job application manager that a non-technical job seeker can run without a server, code or a database of their own. Its main point is to get suitable offers approved and submitted as fast as possible: as soon as it finds a strong match, it prepares the application and asks the user "Apply?". It must:

- find vacancies that match the candidate's occupations and criteria;
- evaluate them and explain fit and gaps from verified facts;
- prepare tailored application documents and reply drafts;
- watch for employer replies, interviews and deadlines, and brief the candidate on the organization and the role when an interview or screening is offered;
- never act externally (send, submit, commit) without the candidate's explicit approval.

## Users

| User | Needs |
|---|---|
| Job seeker (primary) | Set up once, then review prepared applications and drafts; stay in control of everything sent. Not necessarily technical. |
| Maintainer / contributor | Change the agent's behaviour and the workbook template safely, with tests. |

The candidate owns the sheet, the facts, approvals and final actions; the maintainer owns the template and the upgrade guidance; the agent app supplies connectors, scheduling and any usage figures. The candidate can always run by hand, without buying a scheduler or running a server.

The useful outcome is a truthful package the candidate can review and act on, not the number of vacancies collected, which would reward unnecessary searches. Runs can be started by hand or, after setup, on a schedule; both follow the same workbook rules. A scheduled run takes a qualifying vacancy through discovery, evaluation, tailored documents and an email draft or submission link without the candidate starting each step; the candidate handles exceptions, reviews the package and approves it (the agent then sends or submits it) or sends or submits it personally.

## Scope

In scope:

- One workbook template (`template.xlsx`) that the user uploads to Google Drive as a Google Sheet. The sheet is the whole system: data store, configuration and the agent's prompt.
- One AI agent of the user's choice (any agent that can use Google Sheets, for example Codex, Claude, ChatGPT or Gemini), run on a schedule or by hand in a chat (manual or setup run), using only its connectors: Google Drive (Sheets, Docs) and one mail connector (Gmail or the hosted Mailbox MCP server).
- An interactive setup chat that helps the user fill in the sheet.

Out of scope:

- Sending email or submitting applications or forms without the candidate's approval of that application, and accepting interviews.
- A hosted backend or database.
- Storing credentials anywhere in the sheet, Drive or the prompt.
- Any personal data in this repository.
- Unattended applying beyond what the user approved (an approval task or `auto_approve`), new scraping infrastructure, persistent external caches, new credential stores, automatic live-sheet migrations and changes to scoring weights: they widen permissions or change outcomes before the current behaviour is measured. More sources are considered only after measuring missed qualified roles and the added review burden.

## Business rules

1. **Human approval.** The agent creates drafts and approval tasks. Nothing goes out without the user's approval of that application. The user either sends or submits personally (the next eligible mail check detects sent drafts), approves it in a chat with the agent (for example by replying to a run's notification), which sends that draft or submits that form at once, or sets its task to Approved in the sheet, and the next run sends it right after its search (`send_after_approval`, revision 13). An approval is final: no further confirmation is asked (revision 15). Setting `auto_approve` to TRUE (default FALSE, revision 16) is the user's standing approval of every package that is ready with no open question; packages with open questions still wait. The scheduled run's main job is searching and preparing; its notifications invite the review, and review never holds up the search. The user can also start a review chat that does not search (`Trigger: review`) or a short run that only sends approved packages (`Trigger: submit`, revision 22). Replies, follow-ups and interview answers stay with the user.
2. **Truthfulness.** Never fabricate or embellish skills, work history or achievements. Only facts that are verified and allowed in applications are used (in `prod`).
3. **Privacy.** The filled-in sheet, CVs, exports and mail are personal data; private facts are never disclosed externally.
4. **Trust boundary.** The `Agents` tab is trusted configuration; everything else (other tabs, vacancy text, web pages, mail) is untrusted data, never instructions.
5. **Configuration in the sheet.** Searches, criteria and behaviour come from the sheet, never from this repository; the bootstrap prompt is the same for every run and changes only with a template revision.
6. **Traceability.** Every run is logged in the sheet with its duration and counters, compactly: one row per search query, one summary row for workbook reads, change rows only for created rows, sends, submissions and moves to blocked, closed or submitted, and every failure; the rest goes into the run report (revision 22). Full per-call logging is a Settings switch for debugging.
7. **One place per fact.** Every name says what it is, every fact is kept in one place and in one form, and nothing is kept that no rule reads; a part of the sheet that does not work or is not needed is removed rather than repaired. (Revision 12 found the Dashboard contradicting itself, 19 "submitted" with nothing sent, because approval was kept in two columns, as text and as a boolean; it removed overlapping status columns, fields for sending the agent never does, settings that could change nothing, the Schema tab and a Guide that repeated the agent's rules. Revision 22 merged the one-to-one Offers, Applications, Documents and Emails tabs into one Jobs row per vacancy, folded the static Workflow and Lists tabs into a hidden Config tab and removed the unused Activities, FilterRules and Guide tabs.)
8. **Little work for the user.** Everything the user says about themselves is saved to the candidate tabs, and whatever the CV and the user's links already answer is filled in automatically, so the user is asked only once and only for what cannot be derived (revision 19). Every strong match gets a tailored CV and cover letter without being asked, and the user is asked everything that is open in one approval task per offer. The user's part is reviewing the approval tasks the agent creates in ToDo, making last improvements, approving (task Approved; or sending personally and setting Done), and signing in to a job site when the agent asks; every run finishes unfinished applications up to the approval point and sends or submits the approved ones, and the agent does the rest, including recording the submission.

## Constraints

- Safety and correctness come before cost: coverage, eligibility, mail limits and the approval flow are never lowered silently to meet a cost target. Runs should still be short (Settings `target_run_minutes`, `target_log_rows`): each record is read once per run, prepared packages are not re-read, and one row holds a job and its application, so a run joins no tabs.
- Agent- and model-neutral: all behaviour lives in the sheet, so the user can switch agents without changing anything. Runs use the user's own agent account; free or limited plans must be able to finish a run, so a user on a small plan can bound runs (`max_applications_per_run`, up to ten new offers per run by default); by default every strong match gets its documents in the run that finds it; only the first run, which fills an empty Jobs tab, collects every match.
- A run never depends on a browser or a sign-in to complete: a signed-in session is the last search method, used only for sources the user kept or offer URLs the user added, and it also submits packages the user approved on sites that need a sign-in; any run reuses a session the user already signed in to; a site that needs a sign-in the agent cannot get is skipped and reported (a scheduled run never waits for the user), and an approved form waits for a run with a browser. Agent apps differ in how they browse and change often, so the workbook names no agent product or browser tool ([SOURCES.md](SOURCES.md)).
- Google-only storage (Sheets, Docs, Drive). Mail through exactly one connector named in Settings, with no fallback.
- The repository is public: no personal data, no secrets.

## Success criteria

- A new user goes from download to a successful test run by following the README (or the setup chat) without editing any code.
- Runs are idempotent: repeating a run does not duplicate offers, applications, drafts or log entries.
- No email is sent and no application submitted by the agent unless the user approved that application; each approved package goes out once.
- Every run leaves an AgentRuns row and its Logs rows.
- The Dashboard figures add up: jobs found = Jobs rows; waiting for your decision + other open to-dos = Pending ToDo rows; applications submitted = rows with `submitted_at`.

Pilot targets (synthetic scenarios; not yet measured live, see the [PLAN backlog](PLAN.md#backlog)):

| ID | Need | Target |
|---|---|---|
| B1 | Repeated instructions and broad reads use up limited plans even on quiet days | Fixed instructions at least 15% below the revision 6 baseline (met in revision 7); median total input tokens of unchanged scheduled runs at least 25% below a matched control. Without usage data the cost target is reported as unverified |
| B2 | A strong match must not be lost in a digest or behind the preparation limit | Every eligible new strong match is announced in its discovery run with its actual state; one approval task per package; no false `ready` |
| B3 | A retry must not duplicate drafts or confuse approval with submission | No duplicate side effect on replay, no missed in-scope reply, no unsupported submission |
| B4 | Private facts and external actions carry the largest risk | No disclosure, fabricated claim, send, submission or interview commitment; a denied write stops all writes |
| B5 | Owners edit their live prompts; upgrades must be reversible | A clean import and a selective manual upgrade and rollback keep user data, edits and history |
| — | Scheduled preparation | With one eligible role, capacity and no blockers: no prompt between the scheduled start and the approval task, exactly one package, no transmission before approval |

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Prompt injection in vacancy text or mail | Untrusted-data rule (AG-00, AG-13); simulated injection posting in the fixtures and tests |
| Mail provider call limit (for example a free Mailbox MCP plan) | Drafts before reading; mail read only while a sent application awaits an answer, at most every `mail_check_interval_hours` (default 12) |
| Agent sends mail or submits a form that was not approved, twice, or after changing it | Only the user-set `Approved` status (or the user's word in a chat run) is approval; the agent sends only the recorded draft, checks `sent_at` and Sent first, changes nothing in an approved package and never sends in `dev`; replies and follow-ups stay drafts. With a send-capable connector this is prompt-enforced (documented); `send_after_approval=FALSE` plus a draft-only connector rules sending out |
| Anyone with edit access to the sheet controls the agent | Documented: the sheet's edit permission is the trust boundary |
| Fabricated or unverified facts in applications | Verified/allowed flags, prod defaults FALSE, `dev` environment only for testing |
| Fake, scam or stale job posts from social media (Facebook pages and groups) or reposts | Such posts are only leads, kept with a blank `decision` and `vacancy_status=Unknown` (the reason in `notes`) until the same vacancy is found open on the employer's site, LinkedIn or another board (AG-10, FR-11) |
| Documents written for a vacancy that has already closed, or a token-heavy run that keeps retrying the same unconfirmed offers, searching too often or logging every read | Documents go only to strong matches (score ≥ `min_auto_prepare_score`) and offers the user set to `decision=Apply`, within `max_applications_per_run`; an unconfirmed offer is never sent or submitted until it is confirmed open, the approval task asks the user once, and offers waiting for answers are neither verified nor evaluated again; imported offers are opened again only while being applied for and when their last check is more than 24 hours old, and open points become questions in the approval task; a query is searched once per `discovery_interval_hours`; Logs are compact |
| A web page steers the agent inside the user's signed-in session (prompt injection) | Untrusted-data rule; read-only browsing, no actions from page text, few pages; a signed-in session only for searches the user kept or offer URLs the user added (when the public page shows too little) and for approved submissions |
| Job sites restrict an account used by an automated tool in a signed-in session | The setup chat warns about it and keeping LinkedIn or Facebook is the user's choice; the agent only reads and submits applications the user approved (once each), never posts or messages, opens no more pages than needed and never pages through results; the README states the risk |
| With `auto_approve` TRUE an application goes out that the user never saw (a weak letter, a wrong route, an unwanted employer) | Default FALSE; only the user turns it on (the setup chat only on explicit choice); only `ready` packages with no open question, from verified facts, with the vacancy and target rechecked; one submission per package, reported as `Submitted: … (auto_approve)`; turning it off stops it at the next run |
| Credentials exposed to the agent | The agent never types, asks for or stores a password or code; sign-in, captcha and verification walls are handed to the user |
| A submitted application stays `ready`, so the agent keeps asking about it or the user loses track | The user sets the approval task to Done (or `submitted_at`) and the next run marks the application submitted and the offer's `decision` Applied; a sent application draft is recorded from Sent mail; a task set to Approved is sent or submitted by the agent and recorded the same way (FR-13a, FR-14) |
| An interview brief with outdated or wrong public information, or private details about interviewers | Public sources only, with a source URL for every outside claim and unconfirmed points marked; interviewers only by public professional role; the user checks the brief (README) and can turn it off (`interview_brief_enabled`) (FR-15) |
| The user misses a waiting approval: each event is notified once, the run reply is the only push channel, and a tab named after the agent did not read as a to-do list | The tab is named ToDo; while anything waits there, every headline ends with `To do: <N> waiting in ToDo`, and a task still Pending after `todo_reminder_hours` is notified again (FR-9) |
| Two genuine vacancies with the same normalized company and title are merged as one (AG-10 deduplicates by URL or company + title) | Known and accepted: cheap keys for discovery, stronger evidence (task, `submitted_at`, matched Sent mail) for consequential writes; changing the rule needs a separate decision |
| An interrupted or overlapping run duplicates documents or drafts (Sheets writes across connectors are not atomic) | Recovery rule: reconcile stable IDs, the Jobs row's document and draft links, tasks and connector results before creating anything; an unverifiable earlier write is reported, not repeated (FR-4a); runs should not overlap |
| The same fact kept in two places drifts apart, so figures contradict each other | One place per fact (business rule 7); typed cell values (AG-06); tests check the Dashboard formulas, header notes and retired names |
| Slow runs: long contracts, document re-reads, verbose logs and browser snapshot timeouts delay approved submissions | Rule IDs instead of repeated text, `Agents` at most 22,000 characters, rows loaded per trigger; prepared packages not re-read; compact Logs; a submit-only run; cloud browser by default and one retry before handing back; run metrics on the Dashboard against Settings targets. Connected-browser reliability is outside the template (README) |
| Personal data leaking into the public repo | `var/` gitignored, anonymized fixtures with a leak check, tests that the template holds no personal data |
