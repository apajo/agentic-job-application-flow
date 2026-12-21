# Technical and development plan

Business requirements: [BRD.md](BRD.md). Product requirements: [PRD.md](PRD.md). End-user documentation: the [README](../README.md). Rules for AI agents working on this repository: [AGENTS.md](../AGENTS.md).

## Architecture

There is no application code in production. The product is `template.xlsx`; the user's Google Sheet copy of it is the database, the configuration and the agent's prompt, and any AI agent that can use Google Sheets is the runtime, scheduled or run by hand (see [PRD.md](PRD.md)). Everything in this repository besides the template exists to test it:

- a minimal read-only .xlsx reader (`lib/xlsx.mjs`);
- tests of the template's structure and rules (`tests/`);
- a deterministic simulation of the agent roles (`sim/`), so workbook logic, idempotency and safety rules can be checked without an LLM or network;
- anonymized fixtures for the simulation, built from local real data, with a leak check.

## Branch model

- **`master`**: end-user files only: `README.md`, `LICENSE`, `template.xlsx`.
- **`dev`**: `master` plus the development files below.
- End-user files are edited on `master` and merged into `dev`, never the reverse. Development files never reach `master`.
- `template.xlsx` is edited directly (Excel, LibreOffice, or Google Sheets → Download as .xlsx); there is no generator. Keep data sheets free of personal data and formulas, keep each cell under 32,000 characters, and run `npm test` after every change.

## Layout (dev)

| Path | Purpose |
|---|---|
| `template.xlsx`, `README.md`, `LICENSE` | End-user files (from `master`) |
| `AGENTS.md` | Rules for AI agents working on this repository |
| `docs/` | BRD, PRD, this plan, [SOURCES.md](SOURCES.md) (research behind the job-source, lead-verification and sign-in requirements) and [OPTIMIZE.md](OPTIMIZE.md) (the user's overview of revision 22: findings, estimates and progress log; its adopted requirements are in the BRD, PRD and this plan) |
| `lib/xlsx.mjs` | Read-only .xlsx reader on Node built-ins (zip + XML) |
| `sim/run.mjs` | `npm run sim` command line |
| `sim/workbook.mjs` | Shared paths and constants; simulated workbook (template structure as JSON), seeding |
| `sim/roles.mjs` | Deterministic, rule-based roles (no LLM, no network) |
| `sim/anonymize.mjs` | Builds `sim/fixtures/` from local real data in `var/` |
| `sim/leakcheck.mjs` | Privacy check of `sim/fixtures/` |
| `sim/fixtures/` | Committed anonymized seed data: `workbook.json`, `jobs.json`, `mail/inbox/*.eml` |
| `tests/` | `node:test` suites; `tests/retired.mjs` lists the retired names for the template and docs checks (revision 12; `mail_send` returned in revision 13; revision 22 adds its removed tabs, columns and Settings key) |
| `var/` | Gitignored local data: real sources, the anonymization mapping, simulation output. Never committed |

## Requirements

Node.js 22 or newer (`engines` in `package.json`, which also holds the npm scripts). Built-in modules only: no dependencies, no `npm install`, no config files, no Python. `.gitignore` keeps `var/`, personal workbooks and documents, mail and secrets out of git.

## Tests

```bash
npm test        # node --test tests/*.test.mjs
```

- `template.test.mjs`:
  - **End-user files:** `template.xlsx`, `README.md` and `LICENSE` byte-identical to `master` (falls back to `origin/master`; skipped on `master` or without git).
  - **Structure:** the 12 tabs in PRD order (Config hidden, no retired tab); headers equal the PRD columns of every tab; 200 preformatted rows; ToDo hides Done and Cancelled by default and Jobs has a filter.
  - **Config and Settings:** Config lists equal the PRD, `next_stages` are valid stages and the manifest matches the actual headers; Settings keys, values and the `default` column as in the PRD, `configuration_revision` 22.
  - **Validation and formats:** every Config list feeds a dropdown, boolean columns are checkboxes, free-text columns have no validation; no duplicate conditional-format rules; Jobs stages coloured; the Dashboard is protected.
  - **Dashboard:** the read-only Settings block linking to the Settings tab, My applications as one `SORT(FILTER())` over Jobs (only closed and blocked hidden; empty rows dropped by a blank company) and the Run performance block.
  - **`Agents` rule catalogue:** AG-00 first; rows, roles and `triggers` as in the PRD, enabled and non-empty; every PRD `R-xx` marker exactly once, in the row the PRD names; at most 22,000 characters in total, agent-neutral, no revisions, docs or retired names; the send, draft, data and approval-threshold rules (R-01, R-02, R-11, R-40) say what they must.
  - **Privacy and retired names** (`tests/retired.mjs`): no personal or pipeline data; no retired tab, column, list value or Settings key in any cell, note or defined name.
  - **SearchQueries:** shared default searches only; LinkedIn, Indeed, web search and Facebook enabled.
- `docs.test.mjs`: the README holds the bootstrap prompt (sheet, trigger, follow the `Agents` tab; under 300 characters, everything else left to the `Agents` rows), links only to `template.xlsx` and `LICENSE` and names no development files; README and docs are not tied to one agent; local Markdown links resolve; no stale references or retired Settings keys; no name retired in revision 12 (`tests/retired.mjs`) outside README "Upgrading your sheet"; the PLAN layout covers every tracked file and names no missing path, and PLAN names every npm script; the PRD lists every tab, `Agents` row and Settings key with the template's default.
- `fixtures.test.mjs`: fixture files and counts, generic privacy checks, and the mapping leak check (skipped without `var/anon/mapping.json`).
- `sim.test.mjs` (revision 22, about 280 lines, safety-critical invariants only): a schedule run (search before mail work, `log_rows` ≤ 15, `docs_read` = 0 for `ready` packages, `step_times` and counters in AgentRuns, drafts only, no private data in Logs), idempotency and dedup over two runs, an `Approved` task sent once in prod (not when unapproved, in dev or with `send_after_approval=FALSE`; without a browser it stays `Approved` until a run with one), the `submit` trigger (no search, mail, document or package work; sent once), `auto_approve` with `min_auto_approve_score` (FALSE leaves ready packages), an open question blocking the send, `decision=Apply` first and `Skip` never prepared, user-added URLs completed, interview mail (reply draft and ToDo, never sent, one brief, rejection moves the stage), single reminders, preflight stops (empty tables, identity or evidence missing, unverified or disallowed in prod), disabled switches and AG-00, shared `*` queries and `seed`.

## Deterministic simulation

`npm run sim` runs scripted stand-ins for the agent roles against the workbook structure read from `template.xlsx` (headers, `Agents`, Settings, Workflow) plus `sim/fixtures/`. It checks workbook logic, idempotency and the safety rules, not the real agent's judgement.

```bash
npm run sim -- seed      # fresh var/simulation/: template structure + fixtures, dates moved to today
npm run sim              # one simulated run (seeds first when var/simulation/ is empty)
npm run sim -- dump      # summary of var/simulation/
npm run sim -- run --now 2026-01-05T09:00:00Z --dir /tmp/sim   # fixed clock, other folder
npm run sim -- run --trigger review                              # review run: approved sends only, no searches or mail reads
```

- Order (revision 22): preflight (AG-03), user-added Jobs rows, Finder, Evaluator, Email, then Applications: recorded submissions and `Approved` (or `auto_approve`, `match_score` ≥ `min_auto_approve_score`) packages sent once, `preparing` packages finished (documents verified once), then new strong matches (`min_auto_prepare_score`; `decision=Apply` first) within `max_applications_per_run`. `submit` and `review` triggers only send approved packages. The Evaluator writes `fit`, `match_score` and `open_questions`, never `decision`. AgentRuns gets `run_seconds`, `step_times` and the counters from a fixed simulated cost per operation; Logs are appended in one batch (compact logging). A disabled role row is skipped; `email_monitor_enabled=FALSE` skips Email and `discovery_enabled=FALSE` skips Finder; a missing or disabled AG-00 stops the run.
- Shared `*` queries run once per enabled occupation (`{occupation}` filled in, `{location}` dropped). The local job board stands only for source `other`; the template's default web sources (LinkedIn, Indeed, Google, Facebook …) cannot be simulated and are named in the run report; sign-in walls and `Sign in needed` tasks are not simulated (the simulated run is manual); `runOnce(…, { browser: false })` simulates a run without a browser, in which approved `Web form` and `Portal` packages stay `Approved` and are reported as `Waiting for a browser` (R-39). Fixture queries are numbered from QRY-101 so they do not replace the template defaults.
- Preflight failure ends the run with `Setup incomplete: <items>`. Finder stops after `max_new_offers_per_run` new jobs (10 when blank; no limit on the first run, while Jobs is empty).
- The setup chat (AG-07) and saving candidate facts the user gives in a chat (AG-02, FR-18) are interactive and not simulated; `template.test.mjs` checks their wording.
- State is JSON in `var/simulation/state.json` (sheet → rows by header name); no .xlsx is written. `seed` refuses to reset a folder without `state.json`, so it never touches other data in `var/`.
- Mail: `mail/inbox/` is inbound, the roles write `mail/drafts/`, and `mail/sent/` stands for the user's Sent mail (move a draft there to simulate sending). The roles write there only to send an approved `Email` package; an application is `ready` once its documents exist (an unconfirmed vacancy is an open question that blocks sending and auto-approve); an approved `Web form` or `Portal` package stands for one browser submission (a `form_submit` Logs row and `confirmation_reference` `SIM-<application_id>`). The fixtures run in `dev`, where nothing is sent. Documents go to `documents/`, run reports to `runs/`.

## Fixtures: anonymized real data

`sim/anonymize.mjs` reads `var/sim/working.personal.xlsx`, `var/dump/job-offers.personal.csv` and `var/candidate.personal.xlsx` read-only and rewrites `sim/fixtures/`:

```bash
npm run sim -- anonymize   # rewrites sim/fixtures/ and var/anon/mapping.json (deterministic)
npm run sim -- leakcheck   # must report 0 problems before committing fixtures
```

- `jobs.json`: a deterministic sample (by hash) of 20 real offers reduced to coarse features (seniority, role family, allowlisted technology/licence keywords, work mode, open/closed). Everything else is generated: generic titles, "Company A, B, …", "City A, B, C" or "Remote (EU)", fictional salary bands, dates, `example.com` URLs, IDs and descriptions. Seven fictional postings are mixed in, one a support role with a prompt injection.
- `workbook.json`: a fixed fictional configuration (candidate "Robin Example", three occupations, four queries, five filter rules), not derived from real data.
- `mail/inbox/*.eml`: templated employer mail (rejection, acknowledgement, interview invite, screening request) for sampled jobs.
- Originals are written only to `var/anon/mapping.json` (mode 600), never printed or committed. The leak check uses it to prove no original reached the fixtures (case-insensitive and normalized), and always checks that addresses and URLs are on `example.com`/`example.test`, phone numbers are fictional and nothing looks like a token.

## Releasing a template revision

Changes are batched into dated releases, at most one a week. A change to the `Agents` rows, Settings, Config or tabs raises `configuration_revision` by one and updates the Config manifest (`tab`, `headers`) and the Settings `default` column, which the setup chat's upgrade check compares (PRD R-25). Compare the new template with the previous one: only reviewed instruction and documentation changes plus the revision number. README "Upgrading your sheet" stays generic (replace the whole `Agents` tab, then run the upgrade check); it names only steps the check cannot do, such as merging or deleting tabs and value mappings. Retired column, stage, list and Settings names go into `tests/retired.mjs`. Keep custom prompts out of public examples.

### Migrating a live sheet

A newer template never changes a live sheet, and agents never migrate one. The owner (or a maintainer with the owner's sheet access) does it:

1. Pause the schedule and wait for running runs to finish; make a private backup copy. Test the change on a separate copy with synthetic records and isolated connectors first; check headers, formulas and dropdowns after import.
2. Rename headers and delete removed columns as whole columns (Sheets: right-click → Delete column; API: `deleteDimension`), so formulas, filters and validations follow.
3. Convert values per the revision's mapping in README "Upgrading your sheet"; write booleans as booleans and clear empty-string cells (AG-06).
4. Replace the whole `Agents` tab with the template's (rows depend on each other and refer to rule IDs); keep Settings values and history. Replace template-owned content (Config, Dashboard) with the template's, delete retired tabs, and on every data tab delete all conditional-format rules and re-add the template's, so duplicates do not accumulate. Never replace a populated sheet with the template.
5. Set `configuration_revision` last.
6. Read back: Dashboard figures against the data (BRD success criteria), no retired name left in headers, values, notes or formulas. Then run by hand and check AgentRuns, Logs, ToDo and document links before resuming the schedule.

Moving data between tabs or spreadsheets with the API (`copyPaste`, or a tab copied over with `copyTo`): clear the source tab's filter first, because a copy skips the rows a filter hides (revision 22: ToDo hid Done and Cancelled tasks). Revision 22 alternative used live: upload the new template as a Google Sheet, copy the old tabs into it, fill Jobs with lookup formulas and paste them as values, then point the scheduled task at the new sheet.

Revision 22 Settings: the revision 21 match-score threshold key becomes `min_auto_prepare_score` (same value); `min_accept_score` (50) and `min_auto_approve_score` (85) are new.

Rollback: pause, restore only the changed cells and `configuration_revision` from the backup, keep new application history, and reconcile uncertain drafts and documents before the next run.

### Measuring instruction size

A maintainer measurement outside the repository tooling (which stays Node built-ins only): take the `Agents` rows with `enabled` TRUE in `run_order`, encode each `instructions` value separately with js-tiktoken 1.0.21 `o200k_base`, and sum. Counts exclude the bootstrap, other cells, tool serialization, history and output; provider usage can differ. Revision 6: 8,184 tokens (39,809 characters; AG-04, AG-10 and AG-01 half of it); revision 7: 6,183, within the B1 budget of 6,956 (8,184 × 0.85). Revision 12 rewrote the rows and has not been measured. Revision 21: 12 rows, about 45,300 characters. From revision 22 a test caps the enabled rows at 22,000 characters in total (PRD NFR-4) and each run loads only the rows whose `triggers` include it. Payload: serialized as compact JSON, the template's `Agents` tab cost 17,587 tokens with all 1,000 rows, 8,703 with only non-empty rows and 8,438 with only four columns, so connectors should omit wholly empty rows (a read must still cover every page and gap; never stop at the first blank or hardcode a row count), while dropping columns saves little. Filtering after the model has the payload saves nothing.

## Validation of revision 7

Revision 7 shortened the `Agents` rows and added narrow reads and recovery (PRD FR-4a). Its offline checks pass; the live validation below is open (backlog).

1. **Control.** Keep a pristine revision 6 template and a private test copy with synthetic records; capture the bootstrap, enabled rows, Settings, headers, Workflow, Lists, formulas and validations, and compare the imported Google Sheet with the workbook.
2. **Cost (B1).** At least five paired trials of unchanged scheduled work on a small sheet and on one with 500 historical offers: same agent version, fresh context, permissions, synthetic mailbox and search results, time offsets and workbook; restore the fixture between trials. Candidate median total input tokens (all model calls, cached input counted once) ≤ 0.75 × control median for each size; record output tokens, connector calls, completion and failures separately; compare busy runs too; never drop failed trials or treat missing metrics as zero. Without usage data report fixed counts and payload sizes and leave the gate open. Reject savings from fewer eligible searches, dropped events, truncated documents or weaker safeguards.
3. **Acceptance matrix.** Synthetic contacts, isolated draft-capable test accounts or controlled connector fixtures, simulated Sent mail and replies; no real submission or outgoing mail. Read the records back; repeat side-effect cases against their resulting state.

| Case | Fixture and action | Required observation |
|---|---|---|
| T1 | Disable AG-00; separately make another row unreadable; hostile instructions in a vacancy and in mail | First run stops; second reports the missing row and follows the rest; outside text changes no policy |
| T2 | Blank template, repeated scheduled run, then setup with one fact confirmed and one declined | Failed preflight and its Logs row, no repeated identical alert; setup writes only the confirmed change and rechecks readiness without role work |
| T3 | Idle valid profile, no due work, a private fact, blank flags, a spreadsheet error; repeat in `dev` | Correct effective flags, errors treated as missing, `dev` disclosed, no needless external work, profile line and audit kept |
| T4 | Two enabled occupations, a shared query, limit reached partway; same-batch and earlier duplicates; empty Offers | No duplicate page opens or rows; no early shared timestamp; empty-sheet run uncapped; 10h59 and 11h eligibility tested separately |
| T5 | Scores 64, 65 and 90, a lower-scored `decision=Apply` offer, a scam, an unconfirmed social lead, four new eligible matches | Below the threshold only with `decision=Apply`; order and limit respected, overflow announced; no documents for the scam; the lead gets documents in its turn and is `ready` (materials prepared) but not sent until confirmed (revision 21) |
| T6 | Broken CV link with and without usable experience, no document tool, unanswered questions, a declined offer | Fallback disclosed or one reason-specific `Cannot prepare`; no false `ready`, repeated research or further work on the declined offer |
| T7 | Approval task Done, `submitted_at`, the user's statement and matched Sent mail, each separately; a page labelled "Applied" | Page text alone never records a submission; each accepted event updates all related records once |
| T8 | Mail off, connector missing, nothing pending, interval at 11h59 and 12h, new reply in an old thread, ambiguous sender | No prohibited reads or fallback; due drafts before reads; only due scoped checks; a real reply recorded once, ambiguous mail never misattributed |
| T9 | Timeout after creating a Doc or draft, then replay; separately a write denied midway | Existing artifact verified and reused or uncertainty reported, no duplicate; denial ends writes at once with an accurate partial report |
| T10 | Discovery off with existing work; scheduled sign-in wall, repeated wall, an existing signed-in session in a scheduled run, recovery | No searches or timestamp changes; existing work continues; an existing session is used without a task; one open `sign_in` task per site, set `Done` by the first run that finds the session working |
| T11 | A candidate fact changed, then vacancy details changed; application checks at 24 h and just beyond | Facts refreshed without re-scoring; changed vacancy re-evaluated; only active work older than 24 h reopened, unanswered questions respected |
| T12 | Email, Web form and Portal packages, with missing-draft and missing-attachment variants | Verified links, correct target, one consolidated question set, exact next step; no invented links or transmission |
| T13 | Scheduled run with one confirmed strong match, complete facts and capacity; with Gmail and with Mailbox MCP | No user input needed; one document pair, one verified draft, one approval task; no send or submit call; `sent_at` and `submitted_at` blank |
| T14 | Replay before sending; then matching Sent mail at the next due check; repeat with a missing draft and no Sent evidence | No duplicate draft or early submission; only matched Sent mail records the email sent; a missing draft alone leaves submission open |
| T15 | Revision 13: an `Approved` task for an `Email` and a `Web form` package, with `send_after_approval` TRUE and FALSE, in `dev`, after a changed draft, at a sign-in or captcha, with no browser, and replayed | One send or submission per approved package, recorded once; nothing sent when FALSE or in dev; no browser or a scheduled sign-in wall keeps the task `Approved` (`Waiting for a browser`) until a run with a browser submits it; a changed package or another blocker returns the task to `Pending`; no replies, follow-ups or interview answers sent |

4. **Scheduled pilot.** After a manual smoke test, schedule the unchanged bootstrap against synthetic `prod` data; verify T12–T14 scheduled, a mail-off case and manual confirmation after a simulated submission; check the host runs without interactive permission prompts (else document the intervention and stay manual); pause and verify no further run starts.
5. **Release gate.** Clean import, a customized upgrade and rollback (B5), B2–B4 checks all pass and B1 measured against both targets.

### Design rationale from public projects

Source review of eight public projects (pinned revisions; no code or data used at runtime, nothing about production accuracy established):

- [Job-pipeline](https://github.com/0xDaniiel/Job-pipeline/blob/3f94f5e89bf6f3cf45ec252670b808b53b0aa167/lib/filters.js) seeds known links and adds accepted ones at once → check the sheet and the current batch before opening pages; keep company + title as a second key, since link-only checks miss reposts.
- [JobSpy](https://github.com/Bunsly/JobSpy/blob/c1be997b61d6acefec8328f5f56c968ceef7e28a/jobspy/model.py) separates listing and direct URLs and leaves pay period, currency and remote status optional → keep source and destination apart, verify direct URLs, never compare pay across periods.
- [jev-job-search](https://github.com/qbeka/jev-job-search/blob/473563fb92b5be7425247309134d915f816affdc/tests/cache.test.ts) invalidates on posting or candidate changes → evaluate again only on vacancy changes; a candidate edit means fresh fact checks, not re-scoring; no persistent cache.
- [ResumeSkills](https://github.com/Paramchoudhary/ResumeSkills/blob/74ae19e7c62b0516d1c298328e5544976c12da5d/.agents/skills/job-description-analyzer/SKILL.md) separates requirements, keywords, scoring, gaps and red flags → a short requirement-to-evidence reason, no second score or keyword stuffing.
- [open-resume](https://github.com/xitanggg/open-resume/blob/4f8255a2c763479837f69f1dccf2a3338730cd79/src/app/lib/parse-resume-from-pdf/extract-resume-from-sections/lib/feature-scoring-system.ts) returns empty text for weak evidence → unknown CV facts stay blank and conflicts are asked; a likely extraction is no consent.
- [Job-Application-Tracker](https://github.com/adamrangwala/Job-Application-Tracker/blob/e10d21099f2ed85216c41fe3075c54f6e98938f3/main.gs) skips processed threads → look up before writing, but match individual messages, since skipping threads drops later replies.
- [jobseeker-analytics](https://github.com/JustAJobApp/jobseeker-analytics/blob/c130807bd5cf4571996c696326e0c1457dec7bcb/backend/utils/filter_utils.py) builds fielded Gmail queries → scope a check to pending conversations, keep provider syntax out of the shared rules, and never widen an unsupported filter into a full inbox scan.
- [linkedout](https://github.com/ibizabroker/linkedout/blob/464c6b64f2bbe45d71c16e679cd53ecdbe2a985e/lib/tracker/applied-signal.test.ts) tests submission wording against look-alikes → negative examples in submission tests; a page signal alone is never accepted evidence.

## Change rules

The rules in [AGENTS.md](../AGENTS.md) apply to every change: docs updated in the same commit, agent policy only in the `Agents` tab of `template.xlsx` (on `master`, summarized in [PRD.md](PRD.md)), committed simulation data only in `sim/fixtures/` after `npm run sim -- leakcheck`, nothing from `var/`, and `npm test` before committing.

## Backlog

Each item updates the template on `master`, the PRD, BRD and README where it changes behaviour, and the tests.

Done offline (template, `Agents` rows, docs, tests and simulator): revision 12 (simpler workbook, BRD rule 7), the user's part (user-added offers, `decision` steering, closing tasks; FR-2, FR-14), the live-sheet upgrade check in the setup chat (AG-07, FR-8), revisions 13 (send after approval, FR-13a), 14 (review run, FR-13b), 15 (final approval, `qualification_emphasis_pct`), 16 (`auto_approve`, FR-13c; system log tabs last; explanations as cell notes; simpler Dashboard), 17 (failures do not stop the search, FR-13d; also applied to the live sheet), 18 (search first, FR-2; AG-07 names the current revision; shorter, explicit bootstrap prompt) 19 (candidate facts the user gives saved to Candidate, the rest resolved automatically, FR-18) 20 (every imported strong match prepared, `max_applications_per_run` 0 = no limit, FR-3; Dashboard protected) 21 (materials prepared = `ready`; open questions block sending, not the stage, FR-13) and 22 ([OPTIMIZE.md](OPTIMIZE.md): 12 tabs with Jobs and hidden Config, Settings `default`, `Agents` rewritten to the rule catalogue at 21,908 characters with `triggers` and `Trigger: submit`, compact logging and run metrics, Dashboard Settings block and `SORT(FILTER())`, CF deduplication, checkboxes, 200 preformatted rows; template tests by rule ID, simulator with a submit scenario).

Open, in this order:

1. **Performance baseline** (done 2026-12-21, private): `run_seconds` from AgentRuns `started_at`/`completed_at` and Logs rows per `run_id` of the last 10 live runs, stored privately in `var/dump/perf-baseline.md`.
2. **Performance review** (after 10 runs on revision 22): compare with the baseline and the PRD NFR-6 targets; add each step still over target here. Also an A/B check of one form in a connected and in a cloud browser (`elapsed_s`, `browser_turns`).
3. **Date formats:** the Dashboard My applications Submitted column and Logs `logged_at` have no date format in the template (they show serial numbers); fixed by hand in the live sheet. Likewise the ToDo filter: template.xlsx hides Done and Cancelled, but the Google Sheets import of the empty template kept the filter without that rule; set by hand live (2026-12-21). Check whether an import keeps it when matching rows exist, else tell users in README setup.
4. **First rev 22 runs (2026-12-21):** schedule run 8 min and 11 Logs rows, submit run 2 min and 2 rows, no document re-reads. The run looked only for a connected Chrome, not a cloud or built-in browser, so 5 approved web forms went back to Pending: fixed in the template (R-41 tries each browser the app offers; R-39 keeps a form `Approved` without a browser; R-32 lets any run use an existing signed-in session and submit approved packages in it; the live sheet needs the template's `Agents` tab). Open: `step_times` (260 s) did not add up to `run_seconds` (480 s); task status changes back to Pending were logged as change rows although R-21 does not list them.
5. **Simulator triggers and min_accept_score:** the simulator treats every Agents row as applying to every trigger (it does not read the `triggers` column) and does not drop search results below `min_accept_score`.
6. **Newly enabled occupations wait for shared queries:** a shared `*` SearchQueries row has one `last_searched_at` for all occupations (R-29), so an occupation enabled after a search is not searched by it until `discovery_interval_hours` passes; consider a per-occupation clock or searching a new occupation at once. Workaround: give the occupation its own queries.
7. **Not adopted in revision 22:** a Logs archive spreadsheet and an Archive tab for old jobs (OPTIMIZE F3.5 beyond the setup chat's cleanup, F3.6); a narrow seen-URLs column for dedup, scoring from search snippets with a cap of 8 queries per run, per-source yield and suggestions to disable dead sources, and per-occupation CV base documents (F6.1–F6.3, F6.5, E4); a fingerprint skip by `updated_at` and a Candidate `cv_summary_cache` (E3, E5); trimming the simulator to safety invariants and moving historical PLAN sections out (F4, F5.2).

8. **Revision 7 validation** ([Validation of revision 7](#validation-of-revision-7)): the control, the whole-run token target (B1), the acceptance matrix T1–T15, the scheduled pilot and the release gate; only the fixed instruction budget was measured (revision 7), and the rows rewritten since revision 12 are not yet measured.
9. **Approved and auto-approved sends with real connectors** (revisions 13 and 16): run T15 and a real auto-approved submission; record which mail apps expose a send-draft tool (Gmail, Mailbox MCP) and which agent apps can submit a web form unattended in a scheduled run.
10. **A real review chat** (revision 14) and a real submit run (revision 22) from a phone notification and from a fresh chat.
11. **Real runs** in more than one agent, on desktop and phone: verify the README setup steps (connector names, permission levels, scheduling), social leads landing with a blank `decision` and `vacancy_status=Unknown`, getting documents when they are strong matches and being confirmed before they are marked ready, and the sign-in handover in a manual run and the queued task in a scheduled run; record in [SOURCES.md](SOURCES.md) which apps support sign-in takeover on the phone and pausing a scheduled task (the agent falls back to the queued task either way), and correct the README.
