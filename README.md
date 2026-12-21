# Agentic Job Application Flow

A human-reviewed job application manager that lives entirely in one Google Sheet. An AI agent of your choice (Codex, Claude, ChatGPT, Gemini or any other agent that can work with Google Sheets) uses the sheet as its database and prompt: it finds vacancies, evaluates them, prepares tailored application documents and watches for employer replies. Nothing is sent or submitted until you approve it: approve a package in a chat with the agent (for example by replying to a run's notification on your phone) and it is sent or submitted at once, or set its ToDo task to `Approved` and the next run sends it right after its search, or do it yourself.

**Get started: download [`template.xlsx`](template.xlsx) and follow [Setup](#setup).**

**Experience and qualification emphasis (0–100%)** is the first option in Settings. Enter a whole number in `qualification_emphasis_pct` (B2 in a new template). For 50%, enter `50`. The agent uses it for new or revised CVs, cover letters and application emails.

| Setting | Writing style |
|---|---|
| 0 (default) | Standard tailoring to the role |
| 50 | Lead with relevant experience and explain how it meets the requirements |
| 100 | Put verified results first and use the strongest accurate wording |

Intermediate values adjust the emphasis gradually. For example, “Contributed to a migration that reduced processing time by 20%” can become “Helped cut processing time by 20% through a system migration.” The percentage never inflates experience, credentials, outcomes or match scores. Changing it alone leaves existing packages and approvals untouched.

The workbook is the whole system:

- **Data tabs:** ToDo, Jobs (one row per vacancy and its application, documents and mail), Candidate facts, occupations, search queries, settings, runs and logs; Dashboard is the overview, and a hidden Config tab holds the dropdown values and stages.
- **`Agents` tab:** The agent's prompt and execution contract. Enabled rows whose `triggers` include the run's trigger run in `run_order`.

## What you need

- **Google Drive Connector:** Read/write Google Sheets and create Google Docs.
- **Gmail Connector:** Create email drafts, and send the ones you approve (or Mailbox MCP for non-Gmail accounts). Without send permission, you send approved drafts yourself.
- **Browser (Optional):** Lets the agent read job sites that need a sign-in and submit approved web-form and portal applications (including job-site portals you are signed in to). Without one, approved forms stay **Approved** and the report says `Waiting for a browser` until a run has one.
- **Scheduler (Optional):** Run prompts automatically every 12 hours (or run by hand / via cron).

## Setup

### 1. Quick Setup (Default)

Default setup happens interactively with the agent:

1. **Create sheet:** Download [`template.xlsx`](template.xlsx), upload to Google Drive, and open with Google Sheets (*File* → *Save as Google Sheets*). Copy the sheet ID from the URL (`https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit`).
2. **Connect agent:** Enable Google Drive (Sheets & Docs) and Gmail connectors in your AI agent.
3. **Run setup chat:** Start a new chat, paste the bootstrap prompt below with your sheet ID, and set `Trigger: setup`. The agent will:
   - Read your CV (Drive link or text) into `cv_source` and propose profile/experience rows.
   - Ask for confirmation before writing any row.
   - Help select target occupations and search queries.

   **Tip: let the agent grill you.** You don't need to fill the tabs yourself. Ask the setup chat to interview you ("grill me"): it asks about your experience, skills, pay, locations and limits a few questions at a time, and writes only the answers you confirm to the Candidate, CandidateExperience and Occupations tabs. Fewer gaps now means fewer questions in ToDo later.
4. **Test & Schedule:**
   - **Test:** Run a chat with `Trigger: manual` and check **ToDo**, **AgentRuns**, and **Logs**.
   - **Schedule:** Set your agent or cron to run every 12 hours with `Trigger: schedule`, and keep `discovery_interval_hours` equal to that interval. Start each scheduled run in a new chat (not one long chat), at low or medium reasoning effort, and turn on notifications for the task. Optionally add a second task with `Trigger: submit` at low effort to send approved packages sooner.

### Bootstrap prompt

Replace `<SHEET_ID>` with your sheet ID and set the trigger: `schedule` (scheduled search run), `manual` (search run started by hand), `review` (review chat, no searching), `submit` (only send approved packages) or `setup` (setup chat). Everything else, including the hard rules, comes from the sheet's `Agents` and Settings tabs.

```
You are the Job Search Orchestrator. Working sheet: https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit
Trigger: schedule
Read the sheet's Agents tab now and follow it.
```

### 2. Advanced: Manual setup

To configure manually without the setup chat:

1. **Profile (`Candidate` & `CandidateExperience`):** Fill name, email, profile facts, and CV URL in `Candidate` `cv_source`. Set `verified` and `allowed_in_applications` to `TRUE`. Type phone numbers as `'+372 …`.
2. **Searches (`Occupations` & `SearchQueries`):** Add job titles, locations, and query rows (LinkedIn, Facebook, Indeed, web search).
3. **Settings (`Settings`):** Set `discovery_interval_hours` (default 12; 0 = search in every run), `min_accept_score` (percent, default 50: search results scoring below it are not stored in Jobs), `min_auto_prepare_score` (percent, default 65: jobs scoring at or above it get documents prepared automatically) and, if you turn on `auto_approve`, `min_auto_approve_score` (percent, default 85: only packages scoring at or above it are approved automatically).

### 3. Other mailboxes (Mailbox MCP)

For non-Gmail accounts (Outlook, iCloud, custom domain):

1. Set `mail_connector` to `mailbox-mcp` and optional `from_address` in **Settings**.
2. Attach Mailbox MCP with draft and file permissions.
3. The agent writes drafts (`draft_email`, `draft_reply`, `draft_forward`, `update_draft`) and uses the app's send tool only for application drafts you approved.

## Daily routine

The scheduled run searches for offers and finishes every unfinished application up to your approval (documents, PDFs, draft, route and questions); each package that needs you is announced in the run's notification. Your review never holds up the search: right after each search the run sends or submits every package it finds `Approved`, and a run with `Trigger: submit` does only that. Your part is reviewing and approving, whenever suits you.

### 1. Review & Approve

1. **Filter ToDo:** Look for `status=Pending` and `for=user` (or open the run's notification on your phone). Done and Cancelled tasks are hidden by the tab's filter; clear the `status` filter to see them. Jobs likewise hides closed and blocked jobs (filter on `stage`).
2. **Review Docs:** Reply to the notification, or start a review chat: paste the bootstrap prompt with `Trigger: review` (no searching; it finishes open applications and sends what you approve). Either way the agent goes through each package, shows the tailored CV, cover letter and draft, and makes the last improvements you ask for. Or open the Google Docs yourself.
3. **Answer Questions:** The `questions` column lists what blocks a task, with the tab, record, column and current value of each problem; write your answers in the `answers` column on the same lines, or fill the details in **Candidate**. Whatever you tell the agent about yourself (in a chat, a task answer or a linked CV or profile) is saved to **Candidate** or **CandidateExperience**, so you never answer twice; facts the agent derives from your CV or links are added unverified for you to confirm.
4. **Approve:** Answer "yes" to *Approve and send now?* in the chat: the agent sends the email draft or submits the form at once and marks the task **Done**. Or set the task status to **Approved** in the sheet (sent right after the next run's search, or by a `Trigger: submit` run), or send or submit yourself and set **Done**; **Cancelled** declines. With the Settings option `auto_approve` set to `TRUE` (default `FALSE`), you skip this step for packages that are ready with no open question: the agent submits them on its own and reports `Submitted: … (auto_approve)`; packages with open questions still wait for you.

### 2. Steer & Add Offers

- **Request Documents:** Set `decision` to **Apply** in **Jobs** (even for lower scores).
- **Decline:** Set `decision` to **Skip**: the agent stops work on that job.
- **Add Link:** Paste any job URL into a new **Jobs** row `source_url`.
- **Views:** Jobs has two saved filter views, *Offers* and *My applications*; collapse the column groups you don't need.

### 3. Sign-ins

- Sign in once to the job sites you keep (LinkedIn, Facebook, job portals) in the browser your agent app uses for runs; scheduled runs reuse that session. Each agent app that runs your schedule needs its own sign-in (for example the Claude desktop app uses your Chrome through Claude in Chrome; ChatGPT's agent keeps sign-ins in its own browser).
- When a session is missing or expired, a manual run asks you to sign in and a scheduled run adds one **Sign in needed** task per site to **ToDo**. Sign in, and the next run that finds the session working sets the task **Done**.
- In a signed-in session the agent only reads and submits applications you approved; it never posts, messages, connects or changes settings.

## Editing prompts

- Edit `Agents` rows directly. Toggle with `enabled=FALSE`. Rules carry IDs such as `[R-01]`; state a rule once and refer to it by ID.
- An upgrade replaces the whole `Agents` tab, so keep your own changes noted elsewhere.
- Keep cells under 32,000 characters.
- Set `environment` to `prod` (default) or `dev` (testing mode; treats all Candidate facts as allowed).

## Safety & Security

- **Human Control:** The agent creates drafts and ToDo tasks. It sends or submits only applications you approved (in a chat, or by setting the task to `Approved`), once each. Your approval is final: the agent sends or submits automatically and does not ask again. It never replies, follows up or accepts interviews on its own. Set `send_after_approval` to `FALSE` to send and submit everything yourself. `auto_approve` (default `FALSE`) is the only exception to approving each application: when you set it to `TRUE`, every package that is ready with no open question counts as approved and is submitted without asking you; turn it on only if you accept applications going out unseen. In `dev` nothing is sent.
- **Tailored Documents:** Strong matches (score ≥ `min_auto_prepare_score`, default 65) get tailored Docs automatically.
- **Interview Briefs:** Google Doc brief created on interview invites (`interview_brief_enabled=TRUE`).
- **Trust Boundary:** Anyone with edit access to `Agents` controls the agent. Connectors hold credentials; keep API keys out of sheets and prompts.
- **Sharing:** A filled-in sheet is personal data; share it only with people you would let run the agent.

## Known limits

- **Connector Skipped:** If configured `mail_connector` is missing, mail tasks are reported and skipped.
- **Toggles:** `email_monitor_enabled=FALSE` pauses mail checks; `discovery_enabled=FALSE` pauses searches.
- **Limits:** Every strong match gets its documents in the run that finds it (`max_applications_per_run` 0 = no limit; set a small number if your agent cannot finish long runs); up to 10 new offers per run (the first run, with Jobs empty, has no limit).
- **Dashboard:** Protected: it is all formulas, so edit the other tabs instead (Sheets shows a warning, or blocks other editors). Its Settings panel shows the main settings and links to the Settings tab, where you change them.
- **Social Leads:** Facebook/aggregator posts stay `vacancy_status=Unknown` until verified open on an employer site.
- **Hidden by default:** closed and blocked jobs are left out of the Dashboard list (every other job is shown, also found offers without a stage yet) and of the *My applications* view in **Jobs**.
- **Logs:** compact by default (about 15 rows a run); set `run_log_level` to `full` to debug. The setup chat offers to delete old info rows (`log_retention_days`).
- **Slow browser:** a connected browser whose page snapshots time out makes form submissions slow; that is outside the sheet. The agent tries each browser your agent app offers (cloud or built-in first, your signed-in browser for sites that need a sign-in) and hands a form back to you after one failed retry. Run performance on the Dashboard shows slow runs.
- **Mail limits:** with a mail connector that allows few calls a day, set `mail_run_hour` so mail is read once a day.
- **Stages:** An application is `ready` (materials prepared) as soon as both documents, the method and the target are in place; open questions stay in its ToDo task and nothing is sent until they are answered.

## Upgrading your sheet

To update a live sheet to a newer template revision:

1. Pause schedule and backup sheet.
2. Replace the whole `Agents` tab with the template's (copy the tab, delete the old one, rename the copy to `Agents`).
3. Only for a sheet older than revision 12, apply its schema updates:
   - **Renamed:** ToDo `notes` → `task`, `result_url` → `link`, `assigned_agent` → `for`; Offers `review_status` → `decision`, `filter_result` → `fit`, `offer_status` → `vacancy_status`, `rejection_reasons` → `open_questions`; Applications `stage_id` → `stage`, `submission_method` → `apply_via`, `submission_target` → `apply_to`; Documents `storage_url` → `link`, `generated_at` → `created_at`; Emails `gmail_message_id` → `message_id`, `gmail_thread_id` → `thread_id`.
   - **Removed:** ToDo `approved_at`, `approval_required`; Offers `revision`; Applications `outcome`, `approved_at`, `submission_attempted_at`, `submission_operation_id`, `revision`; Activities `next_action`, `next_action_at`, `outcome`; Documents `approved_at`, `approved_by`, `fact_validation`, `source_document_id`, `file_hash`; Emails `approved`, `send_operation_id`; AgentRuns `agent_role`, `duration_seconds`, `records_read`, `records_skipped`; Logs `component`, `details`, `duration_ms`; Candidate `visibility`, `priority`; Settings columns `data_type`, `editable_by`.
   - **Values:** Offers `decision` Shortlisted → Apply, Skipped/Rejected → Skip; `fit` Pass → Good, Review → Unclear, Reject → Poor; Applications `stage` needs_review → blocked, followup → follow_up, discovered/filtered/shortlisted → preparing; ToDo `status` In progress/Blocked → Pending, `task_type` verification/verify_offer → verify; Documents `status` Review/Approved → Draft; Emails `delivery_status` approved → draft; Logs `level` debug → info, critical → error.
4. **Revision 22** (from revisions 12–21; steps 2 and 5 cover the `Agents`, Settings and Config changes of every revision since 12): export the old tabs to a private backup first. Create **Jobs** by joining Offers with Applications (`offer_id`), Documents (CV and letter links → `cv_url`, `letter_url`; interview brief → `brief_url`) and Emails (`draft_url`, `sent_at`, `message_id`, `thread_id`); `offer_id` becomes `job_id`; drop `description`. Check that Jobs has one row per Offers row before deleting Offers, Applications, Documents, Emails, Activities, FilterRules, Workflow, Lists and **Guide**. In ToDo replace `application_id` and `offer_id` with `job_id`. Add the hidden **Config** tab from the template. Add the AgentRuns and Logs metric columns. Copy the Dashboard. Delete duplicate conditional-format rules (clear all on a tab, then copy the template's). Add the Settings `default` column. Set `discovery_interval_hours` to your schedule's interval. Replace the bootstrap prompt of your scheduled task with the one above.
5. Run a setup chat (`Trigger: setup`): its upgrade check compares your tabs, columns, Settings and Config values with the template and applies the changes you confirm.
6. Set `configuration_revision` to the new version.
7. Run a manual test before resuming schedule.

## License

[MIT](LICENSE)
