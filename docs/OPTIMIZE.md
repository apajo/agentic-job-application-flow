# Plan: optimize template.xlsx (revision 22)

Status: implemented in the template, docs, tests and simulator on 2026-12-21 (see the progress log); the live migration is open. Written 2026-12-20.

## Findings

Measured from template.xlsx (rev 21) and anonymized run statistics of a live sheet.

| Area | Finding | Cost |
|---|---|---|
| Agents tab | 12 rows, ~45,300 chars (~11k tokens). AG-04 alone is 11,012 chars. Read on every run. | Tokens on every run; long reasoning at High effort |
| Duplicated rules | Send/approve rules are repeated in AG-00, AG-01, AG-04 §2, AG-05, AG-12, AG-13 and AG-07. Settings defaults are listed in AG-01 *and* Settings. Sign-in rules are in AG-10 and AG-04. | Prompt bloat; edits drift between rows |
| Migration text | AG-07 contains a revision 15→21 upgrade changelog. | Dead weight on every non-setup run |
| Logs | 1,550 live rows in 2 days: about 60–160 per run, including change rows for routine stage moves. | Write latency and tokens |
| Re-verification | Recent review runs re-read 10–38 existing CV/letter docs each and re-reviewed every application. AG-04 step 4 ("every run finish every unfinished application") and AG-01 ("recheck … before consequential writes") invite this. | Minutes per run |
| No submit-only path | A review run still finishes unfinished packages and runs interactive review. Approved sends wait for "after the search" in scheduled runs. | Approved packages sit unsent |
| Browser | Run logs show repeated connected-browser snapshot timeouts and failed PDF upload references. | Main cause of slow clicks; out of the template's control |
| Activities tab | Live: 21 rows, all `…-READY` or `…-PREP` stage markers, which duplicate Applications.stage. | Extra writes, no information |
| Emails tab | Live: 0 rows. The Mailbox MCP free tier allows 5 calls a day. | 15 columns, 9 validations and 12 CF rules unused |
| FilterRules tab | 1 rule (vacancy_status = Closed → reject), which AG-10/AG-04 already enforce. | Extra tab and read |
| Workflow tab | 12 static stage rows that repeat Lists and the Guide. | Extra read |
| Lists tab | 35 columns, some only for removed or optional tabs (activity_*, email_*, filter_*). | — |
| Sheet XML | 15 data tabs preformatted to 1,000 rows, with 4–12 CF blocks and up to 15 validations each. The live sheet also carries duplicate CF copies . | Slower Sheets UI and API reads |
| Dashboard | 945 shared formulas (My applications helpers M/N over 500 rows). | Recalculation on every agent write |
| Offers | 29 columns, including `description` (long text) and both `notes` and `application_requirements`. `open_questions` and `application_requirements` often hold identical text. | Wide reads |
| Settings | `first_run_all_offers` matters only on the first run. The live `discovery_interval_hours=6` does not match the 12 h schedule. | Confusion |

## Conflicts with the docs (to decide before editing)

1. **Search first (rev 18, AG-04)**: a decision by the user: search never waits for review. The report proposes sending approved packages first. Proposal: keep search first in scheduled runs, and add `Trigger: submit` (C1) so approved packages don't wait. The user must confirm.
2. **Single agent, no subagents (AGENTS.md, AG-00)**: the report lists this as a slowdown. Keep it. Parallel agents would break the one-agent contract, and the speed problem is the browser, not agent count.
3. **Logging rule in AGENTS.md** ("one row per search query, page, mail operation or document"): C4 trims it, so the AGENTS.md wording and PRD AG-06 have to change together with the template.

## Changes

### A. Agents tab: shrink to about 50% (target ≤ 22k chars)

1. **AG-00 owns approval and sending, once.** Other rows say "per AG-00 send rule" and nothing more. Drop the repeats from AG-01 (last paragraph), AG-05, AG-12 and AG-13.
2. **AG-01:** drop the inline Settings defaults list and point to the Settings tab (`allowed_values` plus a new `default` column, B3). Keep only the read and reconcile rules, rewritten as "read once per run; never re-read a record you already read this run".
3. **Split AG-04 (11k chars) by trigger** into short sections: `schedule/manual`, `review`, `submit`, `setup`, each a numbered list of at most 8 lines. Move the ToDo task-format rules (the revision 21 "name each problem" paragraph) into AG-05, which owns tasks and notifications.
4. **AG-07:** delete the revision 15–21 changelog and replace it with "compare Settings/Lists with the template's revision; add missing keys with defaults". Per-revision detail lives in PLAN "Migrating a live sheet".
5. **AG-10:** compress the method and sign-in paragraphs. Keep the rules on social leads, dedup and the 24 h page-recheck.
6. Drop the "revision N" markers inside rule text (revision 19, 21 …).
7. **Measure:** follow PLAN "Measuring instruction size" and add a test with a ceiling (for example Agents total ≤ 25k chars).

### B. Workbook structure

1. **Remove the Activities tab.** Stage history goes into Applications.notes and Logs change rows. Interview and screening events go into ToDo (`task_type=interview`) plus Applications.next_action/next_action_at. AG-12 interview briefs keep working through Documents.
2. **Remove the FilterRules tab.** Its one rule is built in. Move any per-occupation hard filters to the Occupations columns that already exist (excluded_roles, min_salary).
3. **Remove the Workflow tab.** The stage list stays in Lists (`stage` column) and in a Guide row with the allowed transitions.
4. **Keep the Emails tab but slim it** to email_id, application_id, direction, subject, to_address, delivery_status, draft_url, sent_at, message_id, thread_id, notes. Drop received_at/from_address/provider/classification and merge them into notes. Alternative to weigh: drop Emails and record draft/sent on Applications (`draft_url`, `sent_at`). That is simpler, and the live tab is empty.
5. **Offers:** drop `description`. Keep a short `summary` in notes, plus `application_requirements` only when it differs from open_questions. Rule: never copy the same text into two columns.
6. **Lists:** remove the columns that served only the removed tabs (activity_*, channel, filter_*, missing_value_action, email_provider, email_classification), and add `stage` if it isn't there yet.
7. **Settings:** add a `default` column (removes the duplication from AG-01). Retire `first_run_all_offers`: an empty Offers tab implies it. Add `run_log_level` (`compact` default, or `full` for debugging).
8. **Sheet size:** preformat 200 rows instead of 1,000 on data tabs (Google Sheets extends formatting as rows are added). Keep one CF block per rule instead of several. Validations only on enum columns.
9. **Dashboard:** limit the My applications helper formulas to 100 rows (ranked open applications), or switch them to a single `SORT(FILTER())` array formula. That replaces 945 shared formulas with about 5.
10. Remove the cell comments (17 comments files) that only repeat the Guide or the PRD. Keep the notes on enum columns.

### C. Workflow and run cost (Agents rules)

1. **`Trigger: submit`:** the lightweight path. Read ToDo (Approved and auto-approvable only) plus the linked Applications, Documents and Emails rows. Send or submit each package once. Record it. Write 1 AgentRuns row and 1 Logs row per send or submission. No search, no package finishing, no document reading. Add it to Lists run_trigger and to the README bootstrap prompt.
2. **Prepared means done:** a package at stage=ready is not reopened or re-read unless the user answers or edits the task, the vacancy check is over 24 h old at send time, or a document link fails. Remove "every run … finish every unfinished application" for `ready`. It applies to `preparing` and `blocked` only.
3. **Verify a document once:** after creation, store `Documents.verified_at`. Later runs trust the link and don't re-read it.
4. **Compact logging (AG-06):**
   - one Logs row per run summarizing the workbook reads (as now)
   - one row per search query (not per page)
   - page reads only on failure
   - change rows only for created records, submissions and sends, and for stage → blocked, closed or submitted
   - all other detail goes into AgentRuns.report

   Target: at most 15 Logs rows per typical run.
5. **Browser actions (AG-04 step 2):** fill the whole form in one batched step where the tool supports it. Take one snapshot per page, not per field. On a snapshot timeout, retry once in the cloud or built-in browser, then return the task to Pending with "send it yourself". Log the elapsed time of each submission (`elapsed_s`).
6. **Attachments:** when a package becomes ready, export CV and letter PDFs to Drive and record their links in Documents (`pdf_link`), so a submission only uploads existing files. If the upload tool cannot take Drive files, the task says "attach manually" up front and doesn't fail during submission.
7. **Reminders:** at most one reminder headline per run (oldest), and the rest as a count. 16 reminders in one run is noise.

### D. Outside the template (README guidance only; can't be enforced in the workbook)

- Scheduled task: a new chat per run (not the existing chat), Low or Medium reasoning effort, and an interval that matches `discovery_interval_hours`. Set the live value to 12, or the schedule to 6 h.
- Fixing the connected-Chrome snapshot timeouts (extension or connection) is the critical item, and it is outside this repo. The README troubleshooting section should say so and recommend the cloud browser for form submissions.

## Order of work (one release, rev 22)

1. Decide the conflicts above with the user.
2. Template on `master`: B (structure), then A (Agents rewrite), then C (new rules). Bump configuration_revision to 22.
3. Docs in the same commit:
   - PRD: tabs, columns, Settings, Agents rows, Trigger: submit
   - BRD: scope (Activities/FilterRules/Workflow removed) and the logging rule
   - PLAN: layout, tests, backlog, migration notes for rev 22
   - README: bootstrap prompt, submit trigger, scheduler advice
   - Guide tab
   - AGENTS.md: logging rule
4. Code and tests:
   - `tests/template.test.mjs` and `tests/docs.test.mjs`: tab list, size ceiling, Lists
   - `tests/retired.mjs`: Activities, FilterRules, Workflow, first_run_all_offers, description
   - `sim/roles.mjs`, `sim/workbook.mjs`, `sim/anonymize.mjs` and `sim/fixtures/`: drop the removed tabs and columns, add a submit-trigger scenario
   - `npm test` and `npm run sim -- leakcheck`
5. Merge `master` into `dev`.
6. Live migration :
   - Export the Activities, FilterRules, Workflow and Emails tabs to `var/dump/` first.
   - Delete those tabs, drop the Offers description column and remove the duplicate CF rules.
   - Rewrite Agents and Settings, set `discovery_interval_hours=12` and B18=22.
   - Don't touch Applications, Documents or the files.

## Expected effect

- Agents tokens per run: about −50%.
- Logs rows per run: from about 60–160 down to 15 or fewer.
- Typical review/submit run: no document re-reads; approved packages go out in a dedicated short run.
- Workbook: 19 tabs → 16, and much less formatting overhead.
- Not fixed by this plan: Chrome snapshot timeouts (D).

## E. Token usage and agent speed

### Where time and tokens go today (a recent scheduled run: about 9 min)

| Cost driver | Estimate today |
|---|---|
| Agents tab read and reasoning | about 11k input tokens per run, re-read in long chats (existing-chat mode) |
| Workbook reads (19 tabs, wide Offers) | about 15–30k tokens |
| 14 searches plus page opens | 3–5 min |
| Document re-reads (10–38 docs) | 2–6 min, 20–60k tokens |
| Browser snapshot timeouts | 30–120 s each |
| Logs writes (60–160 rows) | 30–60 s, 5–10k tokens |

### Steps

1. **Lean context per run (A, B).** Agents ≤ 22k chars. Read only the columns the step needs: no `description`, and only open rows (filter out closed or submitted applications and Done tasks). Read ToDo, Applications and Offers once into a run cache.
2. **One trigger, one job (C1).** `schedule` = search + evaluate + prepare new packages. `submit` = send approved packages. `review` = chat review. Each trigger reads only its own sections and tabs.
3. **Skip unchanged work.** Fingerprint check: an offer, package or document is processed again only when its `updated_at` or a user answer is newer than the last run's `completed_at`.
4. **Cap the search per run.** At most 8 query searches per scheduled run, rotating the oldest `last_searched_at` first. No page opens for known URLs (already AG-10). Evaluate from the search snippet and open one page only for score ≥ min_match_score − 10.
5. **Generate documents once.** Write CV and letter in one pass from one fixed Candidate summary block. Add a Candidate row `cv_summary_cache` (generated, verified flags copied) so the full CV is not re-read per package. Export PDFs right away (C6).
6. **Batch writes.** One append for Logs, one update per tab (batchUpdate) at the end of each phase, not per record.
7. **Browser.** Use the cloud or built-in browser for form submissions by default. Connected Chrome only when a signed-in session is needed. One snapshot per page. 90 s budget per form, then hand it back to the user.
8. **Scheduler (README).** New chat per run, Medium reasoning effort for schedule and Low for submit, 12 h interval matching `discovery_interval_hours`.

### Target time and tokens per role (per typical run)

| Role / trigger | Work unit | Target time | Target tokens |
|---|---|---|---|
| Preflight + reads (AG-01–03) | 1 batched read | ≤ 30 s | ≤ 12k |
| Finder (AG-10) | ≤ 8 queries, ≤ 5 page opens | ≤ 2.5 min | ≤ 25k |
| Evaluator (AG-11) | per new offer | ≤ 10 s each (≤ 1 min total) | ≤ 1.5k each |
| Applications (AG-12) | per new package (CV + letter + PDFs) | ≤ 60 s each | ≤ 8k each |
| Email (AG-13) | draft or send per package | ≤ 15 s each | ≤ 2k each |
| Submit (Trigger: submit) | per web form | ≤ 90 s each | ≤ 5k each |
| Notifications + logging (AG-05/06) | 1 batched write | ≤ 30 s | ≤ 4k |
| **Scheduled run total** | 4 new offers, 3 packages | **≤ 5 min** (from 9 min) | **≤ 70k** |
| **Submit run total** | 2 approved packages | **≤ 4 min** | **≤ 20k** |

### Tracking

1. **AgentRuns:** add columns `run_seconds`, `tokens_in`, `tokens_out` (when the app reports them, else blank), `searches`, `pages_opened`, `docs_read`, `docs_created`, `submissions`, `browser_timeouts`, `log_rows`. The agent fills them at the end of the run.
2. **Logs:** every external step carries `elapsed_s` (new column; `duration_ms` and `duration_seconds` are retired names, tests/retired.mjs), so slow steps are visible: snapshot, form fill, search.
3. **Dashboard:** a "Run performance" block with the median duration and tokens of the last 10 runs per trigger, browser timeouts in the last 7 days, and log rows per run. Each is a conditional red flag when over the targets above (thresholds in Settings: `target_run_minutes`, `target_run_tokens`).
4. **Baseline and check:** record the baseline from the last 10 live runs before the release (from AgentRuns and Logs timestamps). Compare after 10 runs on revision 22, and add the result to the PLAN backlog.
5. **Simulation:** `npm run sim` counts reads, writes and Logs rows per scenario. Add test assertions (Logs rows ≤ 15 for a typical schedule run, no document reads in a submit run), so regressions fail `npm test`.

### Order (added to "Order of work")

- Step 2a: the AgentRuns and Logs tracking columns go into rev 22 first, so the baseline-vs-after comparison works.
- Step 6a: before the live migration, compute the baseline from the existing AgentRuns started_at/completed_at and Logs counts, and store it in `var/dump/perf-baseline.md`.

## F. Further optimizations (deep review of sheet and codebase)

### F1. Agents contract and its tests

1. **Phrase-locked tests block shrinking the Agents tab.** `tests/template.test.mjs` has about 230 `assert.match`/`includes` checks, many on exact Agents sentences (for example `/every strong match immediately, never batch/`). Any rewrite fails dozens of tests. Replace them with a short **rule catalogue**: a table of rule IDs (R-01 "never send without approval", R-02 …), each pointing to the Agents row that states it. Tests check that each ID is present (one marker token per rule, for example `[R-02]`), not the wording. The PRD keeps the catalogue, the template the text.
2. **Rule IDs make cross-references cheap.** Rows say "per R-02" instead of repeating the rule. That alone removes most of the duplication in A1.
3. **Separate agent text by trigger tab.** Put the setup assistant (AG-07, 4.5k chars) in a hidden `AgentsSetup` tab, or keep it in Agents with `enabled` limited to setup runs. A non-setup run then never loads it. That's about 10% of the contract saved on every run.
4. **Retired-name list.** `tests/retired.mjs` should also cover the rev 22 removals (Activities, FilterRules, Workflow, first_run_all_offers, description), so the docs can't drift back.

### F2. Revision churn and migration cost

1. **21 configuration revisions in 2 days, about 90 commits.** Each one needs a manual live migration: findReplace on Agents, Settings edits and README "Upgrading your sheet" notes (rev 12–21 listed one by one). Proposal:
   - batch changes into dated releases (at most one a week);
   - README keeps only "copy the Agents tab, then run Trigger: setup (upgrade check)";
   - collapse the per-revision lists into one rev 12 → 22 table.
2. **Whole-tab Agents copy.** Make migration "replace the whole Agents tab" (one copy action) instead of per-row findReplace. The Agents tab is trusted and never user-edited, so nothing is lost.
3. **Upgrade check.** AG-07 compares against a hidden `TemplateManifest` tab: tab names, column headers, Settings keys and defaults, Lists values. It doesn't use prose. The setup run then diffs mechanically, and AG-07 no longer needs to name revisions.

### F3. Sheet integrity (live findings)

1. **A Settings key was blanked in the live sheet** (row 9: value kept, key lost). Protect the Settings key column, the Lists tab, Agents and all header rows (warning-only protection, like the Dashboard). Add a preflight check (AG-03): unknown or blank Settings key → warning in the report.
2. **Duplicate conditional-format rules** accumulate in the live sheet with every migration. Add a migration step: delete all CF rules on a tab, then re-add them from the template. Also add a test that the template has no duplicate CF ranges or rules.
3. **Text booleans:** the agent wrote "TRUE" as text in ToDo.approval_required and elsewhere. AG-06 already asks for typed values. Add data validation (checkbox) on every boolean column so the sheet coerces them.
4. **ID formats:** live IDs mix styles (`OFF-LI-…`, `OFF-WISE-…`, `RUN-20261220-2320`, `RUN-20261220-REVIEW`). Define one format per record type in the PRD (`OFF-<source>-<external id>`, `RUN-<yyyymmdd-HHMMSS>`) and validate it with a regex in data validation. That makes dedup and reconciliation cheaper.
5. **Log retention:** Logs grows by about 750 rows a day at current volume. Add Settings `log_retention_days` (default 30). The setup run (or a monthly run) moves older rows to a `LogsArchive` spreadsheet or deletes rows whose level is `info`. Workbook reads stay small.
6. **Closed-work archive:** the same for Offers with decision Skip, vacancy Closed, or older than 60 days and not applied. Move them to an `Archive` tab, which is read only for dedup (URL and company + title columns). Offers stays small, and reads get faster.

### F4. Simulation and tests

1. `sim/roles.mjs` (616 lines) re-implements the Agents rules in code. Every rule change needs a code change too. Keep the sim only for the safety-critical invariants (no send without approval, idempotency, dedup, no private data in Logs, preflight), and drop the simulation of prose-only behaviour (headline wording, reminder text).
2. Add performance assertions to the sim (E tracking): Logs rows per scenario, workbook reads per run, no document read in submit runs.
3. `tests/sim.test.mjs` (621 lines) and `tests/template.test.mjs` (635 lines) are about 35% of the codebase. After F1.1 the template tests should shrink to structure (tabs, headers, Settings, Lists, CF/validation, rule IDs) at about 250 lines.

### F5. Documentation

1. The docs total about 112k chars (PRD 40k, PLAN 32k), and the PRD restates the Agents rows. The PRD should keep only the rule catalogue (F1.1), tabs, columns and Settings, and link to the template for the text. Contributors and agents working on the repo then read less.
2. PLAN "Validation of revision 7" and "Design rationale" are historical. Move them to a `docs/HISTORY.md`, or drop them (they are in git).
3. A stray gitignored `node_modules/` (1 file) exists although the project has no dependencies. Delete it locally. Optionally add a test that `package.json` has no `dependencies` or `devDependencies`.

### F6. Run economics (beyond E)

1. **Cheaper offer dedup:** keep a hidden `SeenUrls` column (or tab) of canonical URLs and normalized company + title, including archived and skipped ones. The Finder compares against one narrow column instead of reading Offers in full.
2. **Evaluate without opening pages:** score from the search snippet plus the title and company first. Open the page only for candidates near or above the threshold (E step 4). Most of the rejected results never cost a page read.
3. **Stop searching dead sources:** track per-source yield (new offers per search, in the AgentRuns counters). A source with 0 new offers across its last 10 searches is suggested for `enabled=FALSE` in the run report. The agent never changes it itself.
4. **Mail budget:** with a 5-calls-a-day connector limit, read mail only in one run per day (a Settings `mail_run_hour` instead of the interval). That avoids failed calls and warnings in other runs.
5. **Templates for documents:** keep a CV base doc per occupation and fill in only the tailored parts (summary, top three achievements, letter body). It's faster and cheaper than writing a full CV per offer, and it's consistent.
6. **Notifications:** one compact headline format, with reminders aggregated (E step 7). Fewer tokens in the final reply.

### Priority (impact ÷ effort)

| # | Item | Impact | Effort |
|---|---|---|---|
| 1 | C1 Trigger: submit, C2 no reopen of ready packages | high | low |
| 2 | C4 compact logging + F3.5 retention | high | low |
| 3 | F1.1 rule catalogue and tests, then A shrink | high | medium |
| 4 | B1–B3 remove Activities, FilterRules, Workflow | medium | medium |
| 5 | F2.2 whole-tab Agents copy, F2.3 manifest | medium | medium |
| 6 | F3.1–F3.3 protection, CF dedupe, checkboxes | medium | low |
| 7 | F6.1–F6.3 dedup column, snippet scoring, source yield | medium | medium |
| 8 | F3.6 archive, F6.5 document templates | medium | medium |
| 9 | F4, F5 sim/test/docs trims | low (runtime), high (maintenance) | medium |

## G. Step-by-step run timing and tracking

Approximate agent work time per run step, today (from recent live runs) and the target after rev 22. Each step writes its own tracking value, so slow steps show up in AgentRuns, Logs and the Dashboard.

### G1. Scheduled run (Trigger: schedule)

| # | Step | Today | Target | Tracked as |
|---|---|---|---|---|
| 1 | Start: read Agents + Settings, preflight (AG-00–03) | 40–90 s | ≤ 20 s | AgentRuns `step_preflight_s` |
| 2 | Batched workbook read (open rows only, run cache) | 30–60 s | ≤ 15 s | `step_read_s`, Logs read row `result_count` (rows read) |
| 3 | User-added Offers rows, sign-in tasks | 0–60 s | ≤ 20 s | `step_inbox_s`, count `user_rows` |
| 4 | Finder: up to 8 queries, snippet dedup (AG-10, F6.1) | 3–5 min | ≤ 2.5 min | `step_search_s`, `searches`, `pages_opened`, per-query Logs `elapsed_s` |
| 5 | Evaluator: score new offers (AG-11, F6.2) | 30–90 s | ≤ 45 s | `step_eval_s`, `offers_new`, `offers_strong` |
| 6 | Send/submit Approved tasks (AG-04 §2) | 1–5 min per form (timeouts) | ≤ 90 s per form | `step_submit_s`, `submissions`, `browser_timeouts`, per-form Logs `elapsed_s` |
| 7 | Finish preparing/blocked packages (no ready ones, C2) | 2–6 min (re-reads) | ≤ 30 s | `step_finish_s`, `docs_read` (target 0 for ready) |
| 8 | New packages: CV + letter + PDFs (AG-12, F6.5) | 1.5–3 min each | ≤ 60 s each | `step_prepare_s`, `docs_created`, `packages_ready` |
| 9 | Mail: drafts, then a gated read (AG-13, F6.4) | 20–60 s | ≤ 20 s (≤ 1 read/day) | `step_mail_s`, `mail_calls` |
| 10 | ToDo tasks, reminders, headline (AG-05) | 30–60 s | ≤ 20 s | `step_notify_s`, `reminders` |
| 11 | Batched Logs + AgentRuns write (AG-06) | 30–60 s | ≤ 15 s | `step_log_s`, `log_rows` (target ≤ 15) |
| | **Total** (4 new offers, 3 packages, 0 forms) | **~9 min** | **≤ 5 min** | `run_seconds`, `tokens_in`, `tokens_out` |

### G2. Submit run (Trigger: submit)

| # | Step | Target | Tracked as |
|---|---|---|---|
| 1 | Read Agents (submit section) + Settings | ≤ 15 s | `step_preflight_s` |
| 2 | Read Approved ToDo + linked Applications, Documents, Emails | ≤ 10 s | `step_read_s` |
| 3 | Per package: vacancy recheck only if over 24 h old | ≤ 15 s each | `pages_opened` |
| 4 | Per package: send email draft, or fill and submit the form (batched, cloud browser) | ≤ 15 s email / ≤ 90 s form | `step_submit_s`, `submissions`, `browser_timeouts`, `elapsed_s` per form |
| 5 | Record submission, close task, headline, logs | ≤ 15 s | `step_log_s`, `log_rows` |
| | **Total** (2 packages) | **≤ 4 min** | `run_seconds` |

### G3. Review run (Trigger: review, chat)

| Step | Target | Tracked as |
|---|---|---|
| Load ready packages and open questions (no doc re-reads) | ≤ 20 s | `step_read_s`, `docs_read` = 0 |
| Per package: show it, apply edits, ask "Approve and send now?" | user-paced; agent ≤ 30 s per edit | `packages_reviewed` |
| Send at once on approval (as G2 step 4) | ≤ 90 s | `submissions`, `elapsed_s` |

### G4. Tracking implementation

1. **Columns (rev 22):**
   - AgentRuns: `run_seconds`, `tokens_in`, `tokens_out`, `step_times` (one compact text value, `preflight=18;read=12;search=140;…`, instead of 11 columns), plus the counters `searches`, `pages_opened`, `docs_read`, `docs_created`, `submissions`, `browser_timeouts`, `mail_calls`, `log_rows`.
   - Logs: `elapsed_s`.
2. **Agent rule (AG-06):** note the clock time at the start of each step and write `step_times` and the counters in the final AgentRuns write. Tokens only when the app shows them. Never estimate them.
3. **Dashboard "Run performance":**
   - median `run_seconds` and the slowest step of the last 10 runs per trigger
   - `browser_timeouts` in the last 7 days
   - `log_rows` per run
   - red when over the Settings targets `target_run_minutes` (schedule 5, submit 4) or `target_log_rows` (15)
4. **Baseline:** before the migration, derive `run_seconds` for past runs from AgentRuns `started_at`/`completed_at`, and the log rows per run from Logs `run_id`. Store the result in `var/dump/perf-baseline.md` (private).
5. **Review:** after 10 runs on rev 22, compare against the baseline and the targets in G1/G2. Add the result and any step still over target to the PLAN backlog.
6. **Tests:** the sim writes `step_times` and the counters too. Assertions: schedule scenario `log_rows ≤ 15` and `docs_read` for ready packages = 0; submit scenario reads no Offers search data and no documents.

### G5. Implementation effort (agent work time, approximate)

| Work item | Agent time | Includes |
|---|---|---|
| Decide the conflicts with the user | 10 min | chat |
| F1.1 rule catalogue and test rewrite | 2–3 h | template tests, PRD catalogue |
| A Agents rewrite (≤ 22k chars) | 2–3 h | all rows, size test |
| B structure (remove 3 tabs, slim Emails/Offers, Lists, Settings, formatting, Dashboard) | 2–3 h | template, sim/workbook, fixtures |
| C rules (submit trigger, no reopen, compact logs, browser, PDFs) | 1.5–2 h | Agents, Lists, README prompt |
| G tracking columns, Dashboard block, sim counters | 1.5–2 h | template, sim, tests |
| F2 manifest + whole-tab migration, F3 protection/CF/checkboxes | 1.5–2 h | template, README upgrade |
| F4/F5 sim, test and docs trims | 2–3 h | sim/roles, tests, PRD, PLAN |
| Docs sync + `npm test` + leakcheck + merge to dev | 45 min | all docs |
| Live migration (dump, tabs, Agents, Settings, CF) and baseline | 45–60 min | live sheet only |
| **Total** | **≈ 14–20 h** | can ship in two steps: 1–2 (C, C4, G, F3) first ≈ 5 h, then the rest |

## H. Expected overall gain (estimates)

| Metric | Today (rev 21) | After rev 22 | Change |
|---|---|---|---|
| Agents tab text read per run | ~45k chars (~11k tokens) | ≤ 22k chars (~5.5k tokens); non-setup runs skip AG-07 | −50 to −60% |
| Tokens per scheduled run | ~120–180k (estimate; not yet tracked) | ≤ 70k | −45 to −60% |
| Tokens per submit (approved send) | runs inside a full or review run, ~80–150k | ≤ 20k (Trigger: submit) | −75 to −85% |
| Scheduled run time | ~9 min | ≤ 5 min | −45% |
| Time until an approved package is sent | up to the next scheduled run (≤ 12 h) plus a 10–15 min run | a submit run of ≤ 4 min | — |
| Document re-reads per review run | 10–38 | 0 (ready packages) | −100% |
| Logs rows per run | 60–160 | ≤ 15 | −85 to −90% |
| Live sheet growth | ~750 Logs rows/day | ~60/day, plus retention | −90% |
| Workbook tabs | 19 | 16 | −3 |
| template.xlsx | 360 KB (≈ 4.1 MB XML) | ≈ 120–150 KB (200 preformatted rows, deduplicated CF, fewer comments) | −60 to −65% |
| Dashboard formulas | 945 | ~5–100 | −90% or more |
| Tests | 1,256 lines (template + sim tests) | ~600 | −50% |
| Simulation roles | 616 lines | ~350 | −40% |
| Docs (BRD/PRD/PLAN) | ~88k chars | ~60k | −30% |

Browser timeouts are not counted in these figures. Fixing them (D) removes the remaining 30–120 s pauses per form. All figures are estimates until the G4 baseline is measured.

## I. Why the agent was slow in the browser (analysis)

Symptom: long waits between mouse movements, and every browser action was slow.

### Evidence from the run logs

- **Browser:** connected Chrome was unavailable or its snapshots timed out in three runs on two days. Each time the agent fell back to the cloud browser or a page fetch, so one form was opened up to three ways.
- **Attachments:** PDF exports worked, but the upload connector refused the exported file reference. The form step could not finish, and later runs repeated it.
- **One review run** (about 6 min) wrote 246 Logs rows:
  - 119 change rows
  - 24 document reads and 24 PDF exports for 19 packages
  - 16 searches and 10 offer pages

  The run's job was to review and submit.
- **All of a run's Logs rows carry one timestamp** (batched at the end). That makes the gaps between actions invisible, so per-action timing can't be measured today (fixed by G4 `elapsed_s`).
- **Conflicting instructions within one chat** ("prepare, then submit" and later "preparation only") made the agent re-check and re-record state.
- **The mailbox quota** (5 calls a day) was exhausted, which added failed calls and caution steps.

### Causes, most likely first

1. **Each mouse action is a full model turn.** Screenshot or snapshot → model reasoning → one action → next screenshot. With **High reasoning effort** and a **long existing chat** (every earlier run, screenshot and sheet read still in context), each turn takes about 15–60 s before the next movement. That is the "waiting between mouse movements". It grows with every step, because each screenshot or page snapshot is added to the context.
2. **Snapshot timeouts.** Large ATS pages (SmartRecruiters, Workable, Lever, HiBob) produce big accessibility trees. Connected-Chrome snapshots time out, the agent waits for the full timeout (often 30–60 s), retries, then switches browser. One form costs several timeouts.
3. **Pixel-level interaction instead of form filling.** Moving, clicking and typing per field, with a screenshot after each, means 3–5 turns per field. A form with 15 fields takes 50+ turns. Direct field input (form_input/find by label) or a batch of actions per turn cuts this 5–10×.
4. **Re-checking between actions.** The contract asks the agent to "recheck mutable facts, approvals and targets before consequential writes" and to reconcile before every write. In practice it re-reads the sheet or documents between form steps.
5. **Run scope too wide.** Review and submit happen inside a run that also searches, re-reads all packages and exports all PDFs. The browser work starts late, and every browser turn carries that extra context.
6. **Attachment dead end.** The upload of exported Drive files failed. The agent tried alternatives (re-export, other browser, native Docs) before giving up, and every attempt is several turns.
7. **Extension relay latency.** Connected Chrome is driven through the extension from a remote agent. Every action is a network round trip, plus extension availability checks ("connected browser unavailable").
8. **Sign-in, consent and permission prompts.** Cookie banners, terms checkboxes, site-permission prompts of the extension and captchas each stop the flow for a turn or a user wait.
9. **Logging and writing during the run.** Per-step change rows (119 in one run) and sheet writes between actions add turns, even though they're batched at the end.

### Fixes (added to the plan)

| Cause | Fix | Where |
|---|---|---|
| 1 | Submit runs in a **new chat** with **Low/Medium effort**. The context holds only the submit section, the package and the form. | D, C1 |
| 1, 3 | Prefer **DOM-level input**: find a field by label and set its value, several fields per turn, one snapshot per page. Screenshots only to check the final page before submitting. | C5 (AG-04 §2) |
| 2 | **Cloud or built-in browser by default** for public ATS forms. Connected Chrome only when a signed-in session is needed. On the first snapshot timeout, switch at once (no second wait). | C5 |
| 2, 7 | Use the ATS's **direct apply URL** (oneclick/apply pages) rather than navigating from the vacancy page. Fewer pages and smaller snapshots. Store it in Applications.apply_to while preparing. | AG-04 §4 |
| 3 | **Pre-fill sheet:** while preparing, store the exact answers to every known form field in the approval task (questions/answers), so submitting is copying, not thinking. | AG-04 §6 |
| 4 | No re-reads during a submission. Read once at the start of the package, then act. Recheck only the vacancy, and only if over 24 h old. | C2, C3 |
| 5 | **Trigger: submit** does nothing else. | C1 |
| 6 | **Check uploads once** in the setup run with one test file. If the upload tool can't take Drive files, the package says "attach manually" up front and the agent stops at the upload field and hands over. No retries. | C6 |
| 8 | Accept only cookie and consent dialogs that are needed to reach the form. On sign-in or captcha, hand over immediately (AG-10). Record the site, so the next package for that site is prepared as "send it yourself". | AG-10 |
| 9 | Logs and change rows are written once at the end (already the case). Cut change rows to the C4 set. | C4 |

### How to confirm (tracking)

- Logs `elapsed_s` for every browser step (open, snapshot, fill, upload, submit). AgentRuns counters `browser_timeouts` and the new `browser_turns` (model turns spent in the browser).
- Targets: **≤ 3 s of browser time per action**, **≤ 20 turns per form**, **≤ 90 s per form** (G2). The Dashboard flags a form over 3 minutes or more than 1 timeout per run.
- A/B check: submit the same kind of form once with connected Chrome and once in the cloud browser, each in a new chat with Low effort, and compare `elapsed_s` and `browser_turns`.

### Expected effect

Waits between mouse movements drop from about 15–60 s to about 3–8 s (smaller context, lower effort, no timeouts). A typical web form takes about 1–2 min instead of 10+ min (fewer turns from DOM input and pre-filled answers). The remaining risk is connected-Chrome reliability itself, which is outside the template (D).

## J. Combining tabs (analysis)

### What the live data shows

- **Offers ↔ Applications is strictly 1:1.** Every application has exactly one offer, no offer has two applications, and `application_id` is always `APP-` + the offer ID suffix. Applications only adds 13 columns to an offer that has reached the preparing stage.
- **Documents is always 2 rows per application** (`…-CV-1`, `…-CL-1`), with no second versions and no other types used. That's 52 rows that are really 2 link columns.
- **Emails is empty**, and Activities holds only stage markers (B1).
- **Workflow, FilterRules and Lists** are all static configuration. Lists only feeds validations.

Every run joins Offers → Applications → Documents → Emails by ID and reconciles them (AG-12 "reconcile stable IDs, linked Documents and Emails"). Most of the reconcile work and many Logs change rows (one per created record) exist only because one job is spread over four tabs.

### Proposed merges

| New tab | Built from | How | Gain |
|---|---|---|---|
| **Jobs** | Offers + Applications + Documents + Emails | One row per vacancy, keyed by `job_id` (the offer ID). Offer columns first. The application columns (stage, apply_via, apply_to, submitted_at, confirmation_reference, next_action, next_action_at, last_response_at) are blank until preparation starts. Document links become columns: `cv_url`, `letter_url`, `cv_pdf_url`, `letter_pdf_url`, `brief_url`, `docs_verified_at`. Email becomes `draft_url`, `sent_at`, `message_id`, `thread_id`. Replies and interview events go to ToDo plus `next_action`. Column groups (Offer, Application, Files, Mail) can be collapsed, and two saved filter views ("Offers", "My applications") replace the separate tabs. | −3 tabs. One read and one write per package instead of 4. No ID joins or reconciliation. A created package is 1 change row instead of 3–4. Dashboard formulas without lookups. |
| **Config** (hidden) | Lists + Workflow | Workflow becomes a `stage` column with `next_stages` beside it in Lists. FilterRules is removed (B2). | −2 tabs (Workflow, FilterRules) |
| **Runs** | AgentRuns + Logs, *optional* | Keep separate: AgentRuns is 1 row per run and Dashboard-facing, Logs is high-volume with retention (F3.5). Merging would make retention delete run history. | not merged |
| **Candidate** | Candidate + CandidateExperience, *not recommended* | The shapes differ (key/value against one row per position). The user edits both by hand, so merging hurts usability. | keep |
| **Search** | Occupations + SearchQueries, *not recommended* | Queries need their own `last_searched_at` per row, and shared `*` rows apply to every occupation. | keep |
| **Guide** | Guide + Dashboard, *optional* | Put a 5-line "Start here" box at the top of the Dashboard and move the rest of the Guide into the README. Keep the Guide if the user prefers in-sheet help. | −1 tab (optional) |

### Result

19 tabs today → **13** (12 with the Guide moved to the README, K):

| Group | Tabs |
|---|---|
| Everyday | Dashboard, Guide, ToDo, Jobs |
| About the user | Candidate, CandidateExperience |
| Search | Occupations, SearchQueries |
| Configuration | Settings, Agents, Config (hidden) |
| Run history | AgentRuns, Logs |

Optionally 12 without the Guide, and plus Archive (F3.6) when it exists.

### Effect on run cost (adds to H)

- Workbook reads per run: about 9 tab ranges → about 6. Typical read tokens about −25%, because ID columns, joins and duplicate titles across tabs disappear.
- Writes per new package: 4–6 rows in 3–4 tabs (Applications, Documents ×2, Emails, Activities) → 1 row update. Change rows per package: 3–5 → 1.
- AG-12 reconciliation text ("linked Documents and Emails …") goes away. Agents is about 1.5k chars shorter.
- A submit run reads a single Jobs row per package, plus its ToDo task.

### Risks and how to handle them

- **Wide row (about 40 columns).** Mitigate with column groups, frozen key columns (company, title, stage, decision, score), and filter views. B5 (no `description`, no duplicated text) keeps it narrower.
- **Multiple document versions in future.** A new version overwrites the link, and the old link goes into `notes`. Versioning was never used live.
- **Several applications to one vacancy** (re-applying) are not supported. Re-applying is a new Jobs row with a suffix (`-2`). It has never happened live.
- **Migration:** build Jobs by joining live Offers → Applications on `offer_id`, Documents by `application_id` and `document_type`, and Emails (empty). Check the counts before deleting the old tabs: Jobs rows = Offers rows, links = Documents rows. Dump the old tabs to `var/dump/` first. Remap ToDo `application_id` and `offer_id` to `job_id`.
- **Docs and code:**
  - PRD schema tables and the BRD data model
  - `sim/workbook.mjs`, `sim/roles.mjs` and the fixtures (`workbook.json`)
  - `tests/template.test.mjs`
  - `tests/retired.mjs`: application_id, document_id, email_id, Applications, Documents, Emails
  - README upgrade steps

  Extra effort: about 4–6 h agent time (add to G5). Best done in the same rev 22 as B, so the live sheet is migrated once.

### Order

Do J together with B (structure) in rev 22. B1–B4 in section B become: B1 Activities removed, B2 FilterRules removed, B3 Workflow → Config, B4 Emails and Documents merged into Jobs.

## K. Move the Guide tab into the README

Decision (user, 2026-12-20): the Guide tab goes away and its content lives in the README. This settles the "optional" Guide row in J: 13 tabs → **12**.

### Guide rows compared with the README (rev 21)

| Guide row | Already in README? | Action |
|---|---|---|
| START HERE: What this is | Yes, intro paragraph | none |
| START HERE: First-time setup | Yes, "Setup" and the emphasis paragraph | none |
| START HERE: Your daily part | Yes, "Daily routine" (ToDo filter, review, Approved, add link) | add the one missing line: Offers `decision=Apply` asks for documents, `Skip` drops an offer |
| START HERE: Running the agent | Yes, "Setup" bootstrap prompt and headline | add one line: turn on notifications for the scheduled task |
| TABS: Start / Daily / Setup / Advanced / Agent log (colour groups) | **No** | new README section **"Tabs"**: one line per tab, grouped as in J (Everyday, About you, Search, Configuration, Run history), written for the rev 22 tab set (Jobs, Config) |
| TABS: Columns (header notes, IDs link tabs, filters) | **No** | add to "Tabs": every header has a note; agents find columns by header name; every data tab has a filter |
| PRIVACY: Sharing | Partly ("Trust Boundary") | extend Safety & Security: a filled-in sheet is personal data; share it only with people you'd let run the agent |
| UPDATING: New template | Yes, "Upgrading your sheet" | none |

### In-sheet pointer

The Dashboard keeps one protected text cell at the top: "How to use this sheet: see the README" + URL. No other help in the sheet. The header notes on columns stay, because they are the in-sheet help per field.

### Changes this needs (part of rev 22)

- `template.xlsx` (on `master`): delete the Guide tab, add the Dashboard pointer cell, drop "Guide" from the Lists/tab colour groups.
- README (on `master`): the "Tabs" section and the three additions above. Update the "Upgrading your sheet" step: delete the Guide tab.
- Agents: drop the references to Guide (AG-07 upgrade check names Guide rows; README/Guide links).
- Docs: PRD tab table and "Guide" requirements, PLAN layout and release steps (they mention "Guide C…" cells), BRD if it names the Guide.
- Tests:
  - `tests/template.test.mjs` "Guide: short, START HERE first …" becomes "Dashboard links the README"
  - `tests/docs.test.mjs` tab lists
  - add `Guide` to `tests/retired.mjs` (README "Upgrading" may name it)
- Sim: `sim/workbook.mjs` tab list.
- Live migration: delete the Guide tab, add the pointer cell.

Effort: about 45 min agent time (add to G5). Gain: −1 tab. The agent no longer reads or maintains Guide text: about 3k chars that most recent revisions had to edit as well.

## Progress log (implementation of rev 22)

| Step | Owner | Estimate (G5) | Started | Ended | Duration | Result |
|---|---|---|---|---|---|---|
| 0 Docs: fold this plan into BRD/PRD/PLAN/README/AGENTS.md | agent docs | 45 min | 2026-12-21 00:16 | 2026-12-21 00:24 | 7.3 min | done; npm test: 2 expected fails (template still rev 21, README differs from master) |
| 1A Template structure (B, J, K, tracking columns) | agent template | 6–9 h (B + J + K) | 2026-12-21 00:22 | 2026-12-21 00:29 | 7 min | stopped by user: build script unfinished, template.xlsx untouched |
| 1C Simulation (sim/, fixtures) | agent sim | 2–3 h (F4 + G sim) | 2026-12-21 00:22 | 2026-12-21 00:29 | 7 min | stopped by user: sim/ and fixtures partly edited, tests/sim.test.mjs not rewritten |
| 1B Tests (rule catalogue, structure, retired) | agent tests | 2–3 h (F1.1) | 2026-12-21 00:24 | 2026-12-21 00:27 | 3 min | done; tests read expectations from the PRD; fail until template is rev 22 |
| 2 Agents tab rewrite (A, C, rule IDs) | agent | 2–3 h | 2026-12-21 00:27 | 2026-12-21 00:29 | 2 min | stopped by user: draft generator only |
| 1A' Template structure (resumed) | agent template | 6–9 h | 2026-12-21 00:30 | 2026-12-21 00:32 | 2 min | interrupted (session cleared); template.xlsx rebuilt from build.mjs, 31 tests failing |
| 1C' Simulation (resumed) | agent sim | 2–3 h | 2026-12-21 00:30 | 2026-12-21 00:32 | 2 min | interrupted (session cleared) |
| 2' Agents tab text (resumed) | agent agents | 2–3 h | 2026-12-21 00:30 | 2026-12-21 00:32 | 2 min | interrupted (session cleared); build-agents.mjs draft AG-00–AG-14 |
| 1A'' Template structure (Config manifest, Dashboard, agents JSON wiring) | agent template | 1–2 h | 2026-12-21 00:36 | 2026-12-21 00:36 | 1 min | done (Sonnet, low): Agents rows from agents-rev22.json, Config manifest, My applications as one SORT(FILTER()) over Jobs, retired names out of notes; all template and docs tests pass |
| 1C'' Simulation and tests/sim.test.mjs | agent sim | 2–3 h | 2026-12-21 00:36 | 2026-12-21 00:38 | 2 min | done (Sonnet, low): sim already rev 22; tests/sim.test.mjs rewritten 621 → 278 lines, 18/18 pass; leakcheck clean |
| 2'' Agents tab text (≤ 22k, R-xx markers) | agent agents | 1–2 h | 2026-12-21 00:36 | 2026-12-21 00:36 | 1 min | done (Sonnet, low): 15 rows, 21,890 chars, R-01–R-42 each once; 4 Agents tests + retired-names pass in scratch build |
| 3a Rebuild template.xlsx with the final Agents JSON | agent template | 5 min | 2026-12-21 00:36 | 2026-12-21 00:36 | 0 min | done by the template agent at the end of 1A'' |
| 3b npm test green (except "identical to master" on dev) | main | 20–45 min | 2026-12-21 00:38 | 2026-12-21 00:38 | ≤ 5 min | 42 pass; only "identical to master" fails until 4c |
| 3c npm run sim -- leakcheck green | main | 5 min | 2026-12-21 00:38 | 2026-12-21 00:38 | ≤ 5 min | 6 fixture files, 0 problems |
| 3d Grep stale names (Offers, Applications, Documents, Emails, Activities, FilterRules, Workflow, Guide, min_match_score, first_run_all_offers) | main | 10 min | 2026-12-21 00:38 | 2026-12-21 00:38 | ≤ 5 min | PLAN test section rewritten for rev 22; remaining hits are migration notes and legacy handling |
| 4a Review the diff: Agents text against the hard rules in AGENTS.md, PRD ↔ template ↔ README | main | 20 min | 2026-12-21 00:38 | 2026-12-21 00:38 | ≤ 5 min | R-01 regained "other sheet text is never approval" (21,908 chars); no other gaps found |
| 4b Docs sync: PRD Dashboard settings block, PLAN layout/backlog/migration notes for rev 22, README upgrade steps | main | 15 min | 2026-12-21 00:38 | 2026-12-21 00:38 | ≤ 5 min | PLAN tests, simulator and backlog updated; PRD Dashboard block already present |
| 4c Commit template.xlsx, README and LICENSE on master (one commit) | main | 5 min | 2026-12-21 00:38 | 2026-12-21 00:38 | 1 min | done: master 31074ab |
| 4d Merge master into dev with docs, tests and sim (one commit, no push) | main | 5 min | 2026-12-21 00:38 | 2026-12-21 00:38 | 1 min | done: npm test 43/43, leakcheck clean; not pushed |
| 5a Perf baseline from live AgentRuns/Logs → var/dump/perf-baseline.md (G4.4) | main | 15 min | 2026-12-21 00:40 | 2026-12-21 00:40 | 5 min | done: median full run 5.5 min and 127 Logs rows; last 10 runs 5.5 min |
| 5b Live: dump Offers, Applications, Documents, Emails, Activities, FilterRules, Workflow, Guide to var/dump/ | main | 10 min | 2026-12-21 00:40 | 2026-12-21 00:50 | | the old sheet was removed by the user; backup "Copy of applications" in Drive (19 tabs) is the record; the template uploaded as a Google Sheet became the new live sheet |
| 5c Live: build Jobs from Offers/Applications/Documents/Emails, check counts, remap ToDo IDs | main | 20–30 min | 2026-12-21 00:50 | 2026-12-21 00:50 | | Jobs filled from the backup: 33 jobs (Offers values), 26 with application fields, CV and letter links (Documents), docs_verified_at 2026-12-20; notes = offer notes | application notes; Emails was empty. ToDo 44 tasks with job_id |
| 5d Live: replace Agents tab, Settings (default column, new keys, discovery_interval_hours=12, revision 22), Config, Dashboard | main | 15 min | 2026-12-21 00:50 | 2026-12-21 00:50 | | Agents, Config, Dashboard from the template; Settings values from the backup (mailbox-mcp, from_address, max_new_offers_per_run 20, Europe/Tallinn), discovery_interval_hours 12, min_auto_prepare_score 65, revision 22; Candidate, CandidateExperience, Occupations, SearchQueries, AgentRuns copied row for row |
| 5e Live: delete old tabs, dedupe CF rules, add checkboxes and protection; replace Logs with the template's empty tab (user: old Logs not needed, they stay in the backup) | main | 10 min | 2026-12-21 00:50 | 2026-12-21 00:50 | | nothing to delete (fresh sheet); formats, checkboxes and protection come from the template; Logs empty (user). Dashboard Submitted column given a date format live. Lesson: copyPaste skips rows a filter hides, so clear the source filter first |
| 5f Live: one manual run (schedule) and one submit run, check headline, Logs rows ≤ 15 | user + main | 15 min | 2026-12-21 00:52 | 2026-12-21 01:07 | | done: schedule run 8 min (480 s), 11 Logs rows, docs_read 0, search mostly not due; submit run 2 min, 2 Logs rows, no search or document work. 5 Approved packages not submitted: no browser in the task session (set back to Pending per R-39); mailbox-mcp not connected in the task session |
| 6 After 10 runs on rev 22: compare against the baseline and the G1/G2 targets, add results to the PLAN backlog | main | 15 min | | | | |

**Open:** 6 after 10 scheduled runs; connect a browser and the Mailbox MCP connector to the scheduled task (see the PLAN backlog).

### Handoff (work stopped 2026-12-21 00:29, nothing committed)

Done (uncommitted, branch dev): docs (PRD rev 22 spec with rule catalogue R-01–R-42, BRD, PLAN, README, AGENTS.md); min_auto_prepare_score (replaces min_match_score, default 65) and min_auto_approve_score (default 85) in PRD and README; tests/template.test.mjs, tests/docs.test.mjs and tests/retired.mjs (expectations read from the PRD). Decided but not yet in the PRD: a read-only Settings block on the Dashboard with a link to the Settings tab.

Partial, review before continuing: sim/*.mjs and sim/fixtures/workbook.json. Unfinished, unreviewed scripts in var/rev22-wip/ (build.mjs: template restructure; build-agents.mjs: Agents text; out.xlsx: unfinished output).

Remaining, in order:
1. Template structure (1A) in template.xlsx per the PRD: 12 tabs, Jobs, hidden Config, Settings default column and new keys, Dashboard settings block and SORT(FILTER()), tracking columns, CF dedupe, 200 rows, checkboxes, revision 22.
2. Agents tab text (2): at most 22,000 chars, each [R-xx] once in its PRD row, triggers column.
3. Simulation (1C): finish sim/ and rewrite tests/sim.test.mjs (submit scenario, min_auto_approve_score, log_rows at most 15, docs_read 0 for ready packages).
4. Integration (3): add the Dashboard settings block to the PRD, then npm test and npm run sim -- leakcheck.
5. Review, grep stale names, commit template.xlsx and README on master, merge master into dev with the rest (one change, no push). Keep this file.
