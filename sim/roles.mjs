/**
 * Deterministic stand-ins for the agent roles (no LLM, no network), revision 22. They act on the simulated workbook
 * (sim/workbook.mjs: one Jobs row per vacancy) and the local files in var/simulation/. The simulation keeps only the
 * safety-critical invariants and the run-cost rules, not the prose behaviour of the Agents rows:
 *
 * - preflight (R-13) and a missing or disabled AG-00 stop the run;
 * - nothing is sent or submitted without the user's approval (ToDo `Approved`) or `auto_approve` (ready, no open
 *   question, match_score >= min_auto_approve_score), only in `prod` with `send_after_approval`; every send happens once;
 * - idempotency (a second run creates no duplicate jobs, tasks, drafts or sends) and dedup by URL and company + title;
 * - no private candidate data in Logs;
 * - compact logging (C4): one read row, one row per search query, mail search and drafts, sends and submissions,
 *   created records grouped per tab, stage moves to blocked/closed/submitted; appended in one batch;
 * - a `ready` package is never re-read (C2); documents are verified once (`docs_verified_at`);
 * - triggers: schedule/manual search and prepare; submit (and review) only send approved packages: no search, mail
 *   reads, package finishing or document reads;
 * - run metrics in AgentRuns (run_seconds, step_times and the counters) from a fixed simulated cost per operation.
 *
 * Mail: the agent writes drafts (mail/drafts); mail/sent stands for the Sent mail. The agent writes there only to send
 * an approved application draft.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Book, paths } from "./workbook.mjs";

const SEARCH_TRIGGERS = new Set(["schedule", "manual"]);
export const TRIGGERS = ["schedule", "manual", "review", "submit"];
const ROLE_ORDER = ["finder", "evaluator", "email", "applications"];
/** Simulated seconds per operation, for run_seconds and step_times. */
const COST = { read: 5, search: 10, page: 5, doc_create: 15, doc_read: 10, form: 30, mail: 3, log: 2 };
const blank = (v) => v === null || v === undefined || String(v).trim() === "";
const truthy = (v) => v === true || /^(true|yes|1|y)$/i.test(String(v ?? "").trim());
const list = (v) => String(v ?? "").split(/[,;]/).map((s) => s.trim()).filter(Boolean);
const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const iso = (d) => d.toISOString().slice(0, 16).replace("T", " ");
const stamp = (d) => d.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
const MODES = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site", "on-site": "On-site" };
const SENIORITY = { intern: "Intern", junior: "Junior", mid: "Mid", senior: "Senior", lead: "Lead", principal: "Principal" };
const EMPLOYMENT = { "full-time": "Full-time", "part-time": "Part-time", contract: "Contract", freelance: "Freelance", internship: "Internship" };
const LOGGED_STAGES = new Set(["blocked", "closed", "submitted"]);

function parseEml(text) {
  const [head, ...rest] = text.split(/\r?\n\r?\n/);
  const headers = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return { headers, body: rest.join("\n\n") };
}

function classify(subject, body) {
  const t = `${subject}\n${body}`.toLowerCase();
  if (/interview/.test(t)) return "interview_invite";
  if (/screening|questions/.test(t)) return "screening_request";
  if (/unfortunately|other candidates|not (be )?moving forward/.test(t)) return "rejection";
  if (/received|thank you for applying/.test(t)) return "acknowledgement";
  return "other";
}

class Run {
  constructor(state, { dir, now, trigger, browser = true }) {
    this.book = new Book(state);
    this.browser = browser; // false: no browser or upload tool this run (R-39 keeps the task Approved)
    this.dir = dir;
    this.p = paths(dir);
    this.now = now;
    this.trigger = trigger;
    this.runId = `RUN-${stamp(now)}`;
    for (let n = 2; this.book.find("AgentRuns", this.runId); n++) this.runId = `RUN-${stamp(now)}-${n}`;
    this.logs = [];
    this.created = {}; // sheet -> [ids], logged as one change row per tab
    this.counts = { created: 0, updated: 0 };
    this.metrics = { searches: 0, pages_opened: 0, docs_read: 0, docs_created: 0, submissions: 0, browser_timeouts: 0,
      browser_turns: 0, mail_calls: 0 };
    this.steps = {};
    this.step = "preflight";
    this.report = [];
    this.events = [];
    this.newJobs = new Set();
    this.env = String(this.book.setting("environment", "prod")).toLowerCase() === "dev" ? "dev" : "prod";
    this.full = String(this.book.setting("run_log_level", "compact")).toLowerCase() === "full";
    this.prepareScore = Number(this.book.setting("min_auto_prepare_score", 65));
    this.approveScore = Number(this.book.setting("min_auto_approve_score", 85));
  }

  /** Count an operation: metric counter and simulated time of the current step. */
  op(kind, metric = null, n = 1) {
    if (metric) this.metrics[metric] += n;
    this.steps[this.step] = (this.steps[this.step] ?? 0) + COST[kind] * n;
  }

  log(role, values) {
    this.logs.push({ agent_role: role, level: "info", elapsed_s: null, ...values });
  }

  create(sheet, values) {
    const row = this.book.append(sheet, values);
    this.counts.created++;
    (this.created[sheet] ??= []).push(row[this.book.key(sheet)]);
    if (sheet === "Jobs") this.newJobs.add(row.job_id);
    return row;
  }

  /** Field update; only stage moves to blocked, closed or submitted get a change row (C4). */
  set(role, sheet, row, field, value, reason) {
    if (row[field] === value) return;
    const old = row[field];
    row[field] = value;
    this.counts.updated++;
    if (sheet === "Jobs" && field === "stage" && LOGGED_STAGES.has(value)) {
      this.log(role, { operation: "change", record_type: sheet, record_id: row.job_id, field, old_value: old ?? null,
        new_value: value, message: `${row.job_id} stage ${value}: ${reason}` });
    }
  }

  jobs() { return this.book.rows("Jobs"); }
  task(job, type = "approval") { return this.book.rows("ToDo").find((t) => t.job_id === job.job_id && t.task_type === type); }
  taskId() {
    const prefix = `TODO-${stamp(this.now).slice(0, 8)}`;
    return this.book.nextId("ToDo", prefix, 1);
  }

  candidateFlag(row, key) {
    const value = row[key];
    return blank(value) ? truthy(this.book.setting(`candidate_default_${key}`, false)) : truthy(value);
  }

  usableFacts() {
    return this.book.rows("Candidate").filter((r) => ["profile", "narrative", "skill"].includes(r.section) && !blank(r.value)
      && (this.env === "dev" || (this.candidateFlag(r, "verified") && this.candidateFlag(r, "allowed_in_applications"))));
  }

  // ------------------------------------------------------------------ preflight (AG-03): one read summary row
  preflight() {
    this.op("read");
    const occ = new Set(this.book.rows("Occupations").filter((o) => truthy(o.enabled)).map((o) => o.occupation_id));
    const empty = [];
    if (!occ.size) empty.push("Occupations");
    if (!this.book.rows("SearchQueries").some((q) => truthy(q.enabled) && (occ.has(q.occupation_id) || (q.occupation_id === "*" && occ.size)) && !blank(q.query))) empty.push("SearchQueries");
    const facts = this.usableFacts();
    if (!["full_name", "email"].every((key) => facts.some((r) => r.key === key))) empty.push("Candidate identity");
    const cv = this.book.rows("Candidate").find((r) => r.key === "cv_source" && !blank(r.value));
    const experience = this.book.rows("CandidateExperience").some((r) => this.env === "dev"
      || (this.candidateFlag(r, "verified") && this.candidateFlag(r, "allowed_in_applications")));
    if (!cv && !experience) empty.push("Candidate evidence");
    const open = this.jobs().filter((j) => !["closed", "rejected"].includes(j.stage)).length;
    this.log("orchestrator", { operation: "sheet_read", target: "Settings, Agents, ToDo, Jobs, Candidate, Occupations, SearchQueries",
      result_count: open, level: empty.length ? "error" : "info",
      message: empty.length ? `preflight: Setup incomplete: ${empty.join(", ")}` : "preflight: setup complete" });
    return empty;
  }

  // ------------------------------------------------------------------ user-added Jobs rows (only source_url)
  completeUserJobs(role) {
    const board = this.board();
    const occ = this.book.rows("Occupations").find((o) => truthy(o.enabled))?.occupation_id ?? null;
    for (const job of this.jobs().filter((j) => !blank(j.source_url) && (blank(j.company_name) || blank(j.job_title)))) {
      if (blank(job.job_id)) job.job_id = this.book.nextId("Jobs", "OFF-USER", 3);
      this.op("page", "pages_opened");
      const match = board.find((j) => j.url === job.source_url);
      const social = /facebook|telegram|twitter|x\.com|linkedin\.com\/posts|instagram/i.test(job.source_url);
      Object.assign(job, {
        occupation_id: job.occupation_id ?? occ,
        company_name: job.company_name ?? match?.company_name ?? "Company U",
        job_title: job.job_title ?? match?.job_title ?? "Software Engineer",
        vacancy_status: job.vacancy_status ?? (social ? "Unknown" : "Open"),
        location: job.location ?? match?.location ?? null,
        tech_stack: job.tech_stack ?? match?.tech_stack ?? null,
        last_verified_at: iso(this.now), updated_at: iso(this.now),
      });
      this.counts.updated++;
      this.report.push(`Completed user job: ${job.company_name} - ${job.job_title}`);
    }
  }

  board() {
    return existsSync(this.p.jobs) ? JSON.parse(readFileSync(this.p.jobs, "utf8")).jobs : [];
  }

  // ------------------------------------------------------------------ Finder (AG-10): dedup, limits, one row per query
  finder() {
    const role = "finder";
    const board = this.board();
    const existing = this.jobs().length;
    const max = existing ? Number(this.book.setting("max_new_offers_per_run", 10)) : Infinity; // no limit while Jobs is empty
    const occ = new Map(this.book.rows("Occupations").filter((o) => truthy(o.enabled)).map((o) => [o.occupation_id, o]));
    const urls = new Set(this.jobs().map((j) => j.source_url));
    const fingerprints = new Set(this.jobs().map((j) => `${norm(j.company_name)}|${norm(j.job_title)}`));
    const searches = [], notSimulated = [];
    for (const q of this.book.rows("SearchQueries").filter((x) => truthy(x.enabled) && !blank(x.query))) {
      if (q.occupation_id !== "*") { if (occ.has(q.occupation_id)) searches.push({ q, occupation_id: q.occupation_id, text: q.query }); continue; }
      if (q.source !== "other") { notSimulated.push(`${q.query_id} (${q.source})`); continue; }
      for (const o of occ.values()) {
        searches.push({ q, occupation_id: o.occupation_id, text: q.query.replaceAll("{occupation}", o.occupation_name ?? "").replaceAll("{location}", "") });
      }
    }
    let added = 0;
    for (const { q, occupation_id, text } of searches) {
      if (added >= max) break;
      this.op("search", "searches");
      const words = norm(text).split(" ").filter(Boolean);
      const hits = board.filter((j) => words.every((w) => norm(`${j.job_title} ${j.tech_stack} ${j.description}`).split(" ").includes(w)));
      this.log(role, { operation: "job_search", target: "jobs.json", query: text, result_count: hits.length,
        elapsed_s: COST.search, message: `query ${q.query_id}` });
      q.last_searched_at = iso(this.now);
      for (const j of hits) {
        const fp = `${norm(j.company_name)}|${norm(j.job_title)}`;
        const closed = j.status !== "open" || (j.closes_at && j.closes_at < this.now.toISOString().slice(0, 10));
        if (urls.has(j.url) || fingerprints.has(fp) || closed || added >= max) continue;
        urls.add(j.url);
        fingerprints.add(fp);
        added++;
        this.create("Jobs", { job_id: `OFF-SIM-${j.job_id.replace(/^JOB-/, "")}`, company_name: j.company_name, occupation_id,
          job_title: j.job_title, location: j.location, work_mode: MODES[j.work_mode] ?? "Unknown",
          seniority: SENIORITY[j.seniority] ?? "Unknown", employment_type: EMPLOYMENT[j.employment_type] ?? "Unknown",
          salary_min: j.salary_min, salary_max: j.salary_max, currency: j.currency, salary_period: j.salary_period,
          tech_stack: j.tech_stack, source: "other", source_url: j.url,
          application_url: /^https?:/.test(j.apply_target ?? "") ? j.apply_target : null, posted_at: j.posted_at?.slice(0, 10) ?? null,
          discovered_at: iso(this.now), deadline: j.closes_at, last_verified_at: iso(this.now), vacancy_status: "Open",
          updated_at: iso(this.now) });
      }
    }
    if (notSimulated.length) {
      this.log(role, { level: "warning", operation: "job_search", target: "web sources", result_count: 0,
        message: `not simulated: ${notSimulated.join(", ")}` });
      this.report.push(`Not simulated (web sources): ${notSimulated.join(", ")}.`);
    }
    this.report.push(`Finder: ${added} new verified jobs.`);
  }

  // ------------------------------------------------------------------ Evaluator (AG-11): fit and score, never decision
  evaluator() {
    const occs = new Map(this.book.rows("Occupations").map((o) => [o.occupation_id, o]));
    let n = 0;
    for (const job of this.jobs().filter((o) => blank(o.fit))) {
      n++;
      const occ = occs.get(job.occupation_id) ?? {};
      const reasons = [];
      let score = 50;
      let fit = null;
      const stack = norm(`${job.tech_stack} ${job.job_title}`);
      const skills = list(occ.required_skills);
      const matched = skills.filter((s) => stack.includes(norm(s)));
      score += Math.min(30, matched.length * 10);
      if (skills.length && !matched.length) reasons.push("no required skill found");
      const modes = list(occ.work_modes).map(norm);
      if (modes.length && job.work_mode !== "Unknown") {
        if (modes.includes(norm(job.work_mode))) score += 10;
        else { score -= 20; reasons.push(`work mode ${job.work_mode}`); }
      }
      if (list(occ.excluded_roles).some((x) => norm(job.job_title).includes(norm(x)))) { fit = "Poor"; reasons.push("excluded role"); }
      if (job.vacancy_status === "Closed") { fit = "Poor"; reasons.push("vacancy closed"); }
      const floor = Number(occ.min_salary_gross_monthly_eur);
      if (floor && job.salary_max && job.salary_period === "month" && job.currency === "EUR" && Number(job.salary_max) < floor) {
        score -= 20; reasons.push("salary below minimum");
      }
      score = Math.max(0, Math.min(100, score));
      Object.assign(job, { fit: fit ?? (score >= this.prepareScore ? "Good" : "Unclear"), match_score: score,
        open_questions: reasons.join("; ") || null });
      this.counts.updated++;
    }
    this.report.push(`Evaluator: ${n} jobs evaluated.`);
  }

  // ------------------------------------------------------------------ Email (AG-13): drafts only
  email() {
    const role = "email";
    const files = existsSync(this.p.inbox) ? readdirSync(this.p.inbox).filter((f) => f.endsWith(".eml")).sort() : [];
    this.op("mail", "mail_calls");
    this.log(role, { operation: "mail_search", target: "mailbox", query: "inbox", result_count: files.length, elapsed_s: COST.mail, message: "inbox scanned" });
    const byCompany = new Map(this.jobs().map((j) => [slug(j.company_name), j]));
    const facts = Object.fromEntries(this.usableFacts().map((r) => [r.key, r.value]));
    let drafts = 0;
    for (const file of files) {
      const { headers, body } = parseEml(readFileSync(join(this.p.inbox, file), "utf8"));
      const id = headers["message-id"];
      const from = headers.from?.match(/<([^>]+)>/)?.[1] ?? headers.from;
      const job = byCompany.get(String(from).split("@").pop().split(".")[0]);
      if (!job || String(job.notes ?? "").includes(id)) continue; // unmatched or already recorded
      this.op("mail", "mail_calls");
      if (this.full) this.log(role, { operation: "mail_read", target: "mailbox", query: id, result_count: 1, elapsed_s: COST.mail, message: "read" });
      const kind = classify(headers.subject ?? "", body);
      job.notes = [job.notes, `mail ${id}: ${kind}`].filter(Boolean).join("\n");
      job.last_response_at = iso(new Date(Date.parse(headers.date)));
      if (kind === "rejection") this.set(role, "Jobs", job, "stage", "rejected", "employer rejection mail");
      if (kind !== "interview_invite" && kind !== "screening_request") continue;
      const name = `${job.job_id}-reply-${drafts + 1}-${stamp(this.now)}.eml`;
      writeFileSync(join(this.p.drafts, name), [`From: ${facts.full_name ?? "Candidate"} <${facts.email ?? "candidate@example.com"}>`,
        `To: ${from}`, `Subject: Re: ${headers.subject}`, `In-Reply-To: ${id}`, `Message-ID: <draft-${slug(name)}@sim.example.com>`,
        `Date: ${this.now.toUTCString().replace("GMT", "+0000")}`, "X-Draft: true", "Content-Type: text/plain; charset=utf-8", "",
        `Hello,\n\nThank you for your message. I will reply with the requested details after review.\n\n${facts.full_name ?? ""}`].join("\r\n"));
      this.op("mail", "mail_calls");
      this.log(role, { operation: "mail_draft", target: "mailbox drafts", query: job.job_id, result_count: 1, elapsed_s: COST.mail, message: "reply draft" });
      drafts++;
      this.create("ToDo", { task_id: this.taskId(), status: "Pending", task_type: "interview", priority: "high", for: "user",
        job_id: job.job_id, link: `mail:${id}`, created_at: iso(this.now), run_id: this.runId, notified_at: iso(this.now),
        task: `Interview: ${job.company_name} - ${job.job_title}; reply draft mail/drafts/${name}; send it yourself` });
      job.next_action = "Reply to the employer (draft ready)";
      job.next_action_at = iso(this.now);
      this.events.push(`Interview: ${job.company_name} - ${job.job_title}`);
    }
    // Sent mail: application drafts the user sent themselves.
    const sent = existsSync(this.p.sent) ? readdirSync(this.p.sent).filter((f) => f.endsWith(".eml")) : [];
    for (const file of sent) {
      const { headers } = parseEml(readFileSync(join(this.p.sent, file), "utf8"));
      const job = this.jobs().find((j) => j.message_id && j.message_id === headers["message-id"] && blank(j.sent_at));
      if (job) job.sent_at = iso(new Date(Date.parse(headers.date) || this.now));
    }
    this.report.push(`Email: ${files.length} inbox messages, ${drafts} reply drafts.`);
  }

  // ------------------------------------------------------------------ Applications (AG-12, AG-14)
  /** Auto-approve, send approved packages once, record submissions (task Done or submitted_at). */
  approvals(role) {
    this.step = "submit";
    const auto = new Set();
    if (truthy(this.book.setting("auto_approve", false))) {
      for (const job of this.jobs().filter((j) => j.stage === "ready")) {
        const task = this.task(job);
        if (task?.status !== "Pending" || job.vacancy_status !== "Open" || !blank(task.questions)
          || !(Number(job.match_score) >= this.approveScore)) continue;
        task.status = "Approved";
        auto.add(job.job_id);
      }
    }
    for (const job of this.jobs().filter((j) => ["preparing", "ready"].includes(j.stage))) {
      const task = this.task(job);
      let source = !blank(job.submitted_at) ? "submitted_at set by the user" : "approval task Done";
      if (task?.status === "Approved" && blank(job.submitted_at)) {
        const reason = !truthy(this.book.setting("send_after_approval", true)) ? "send_after_approval is FALSE"
          : this.env !== "prod" ? "dev environment" : job.stage !== "ready" ? "not ready"
          : job.vacancy_status !== "Open" || !blank(task.questions) ? "open question" : null;
        if (reason) { this.report.push(`Approved, not sent: ${job.company_name} - ${job.job_title} (${reason})`); continue; }
        if (!this.send(role, job)) continue;
        source = auto.has(job.job_id) ? "sent by the agent (auto_approve)" : "sent by the agent after approval";
        this.events.push(`Submitted: ${job.company_name} - ${job.job_title} via ${job.apply_via}${auto.has(job.job_id) ? " (auto_approve)" : ""}`);
      } else if (task?.status !== "Done" && blank(job.submitted_at)) continue;
      job.submitted_at = job.submitted_at ?? task?.completed_at ?? iso(this.now);
      if (source.startsWith("sent by")) job.stage = "submitted"; // the mail_send / form_submit row records it
      else this.set(role, "Jobs", job, "stage", "submitted", source);
      job.decision = "Applied";
      if (task) { task.status = "Done"; task.completed_at = task.completed_at ?? iso(this.now); }
      this.report.push(`Submitted: ${job.company_name} - ${job.job_title} (${source})`);
    }
  }

  /** One send or submission; false when it cannot be done (no browser: stays Approved; else back to Pending). Never twice. */
  send(role, job) {
    if (job.apply_via === "Email") {
      if (blank(job.draft_url)) { this.blocker(job, "no application draft"); return false; }
      if (blank(job.sent_at)) {
        writeFileSync(join(this.p.sent, job.draft_url.split("/").pop()), readFileSync(join(this.dir, job.draft_url)));
        this.op("mail", "mail_calls");
        job.sent_at = iso(this.now);
        this.log(role, { operation: "mail_send", target: "mailbox", query: job.job_id, result_count: 1, elapsed_s: COST.mail,
          record_type: "Jobs", record_id: job.job_id, message: "approved application sent" });
      }
    } else {
      if (!this.browser) { this.report.push(`Waiting for a browser: ${job.company_name} - ${job.job_title}`); return false; }
      this.op("form", "browser_turns");
      this.log(role, { operation: "form_submit", target: job.apply_to ?? "unknown", query: job.job_id, result_count: 1,
        elapsed_s: COST.form, record_type: "Jobs", record_id: job.job_id, message: `approved ${job.apply_via} submission` });
      job.confirmation_reference = job.confirmation_reference ?? `SIM-${job.job_id}`;
    }
    this.metrics.submissions++;
    return true;
  }

  blocker(job, why) {
    const task = this.task(job);
    if (task) task.status = "Pending";
    this.report.push(`Not sent: ${job.company_name} - ${job.job_title} (${why}; send it yourself)`);
  }

  /** `preparing` jobs: verify documents once, then ready + approval task. `ready` jobs are never reopened (C2). */
  finish() {
    this.step = "finish";
    for (const job of this.jobs().filter((j) => j.stage === "preparing")) {
      if (blank(job.docs_verified_at)) {
        for (const url of [job.cv_url, job.letter_url].filter(Boolean)) {
          this.op("doc_read", "docs_read");
          if (!existsSync(join(this.dir, url))) { this.set("applications", "Jobs", job, "stage", "blocked", "document link fails"); break; }
        }
        if (job.stage === "blocked") continue;
        job.docs_verified_at = iso(this.now);
      }
      this.ready(job);
    }
  }

  ready(job) {
    job.stage = "ready";
    if (this.task(job)) return;
    const open = job.vacancy_status === "Open";
    this.create("ToDo", { task_id: this.taskId(), created_at: iso(this.now), status: "Pending", priority: "high",
      task_type: "approval", for: "user", job_id: job.job_id, run_id: this.runId, notified_at: iso(this.now),
      link: job.source_url, questions: open ? null : `Is the vacancy still open? ${job.source_url}`,
      task: `Apply? ${job.company_name} - ${job.job_title} (match ${job.match_score}, ${job.source_url}); status: ${open ? "Ready" : "Confirm"}; `
        + `submit via ${job.apply_via} to ${job.apply_to ?? "destination unknown"}; set Approved to let the agent send it, Cancelled to decline` });
    this.events.push(`Apply? ${job.company_name} - ${job.job_title} (${open ? "ready" : "confirm: vacancy open"})`);
  }

  /** New packages for strong matches without documents: CV, letter and their PDFs, verified once on creation. */
  prepare() {
    this.step = "prepare";
    const limit = Number(this.book.setting("max_applications_per_run", 0)) || Infinity;
    const strong = (j) => j.decision === "Apply" || (Number(j.match_score) >= this.prepareScore && j.fit !== "Poor");
    const all = this.jobs().filter((j) => blank(j.stage) && strong(j) && j.vacancy_status !== "Closed" && !["Skip", "Applied"].includes(j.decision))
      .sort((a, b) => (b.decision === "Apply") - (a.decision === "Apply") || (b.match_score ?? 0) - (a.match_score ?? 0) || a.job_id.localeCompare(b.job_id));
    const todo = all.slice(0, limit);
    const facts = this.usableFacts();
    const fact = (k) => facts.find((r) => r.key === k)?.value;
    const skills = facts.filter((r) => r.section === "skill").map((r) => r.key);
    for (const job of todo) {
      const matching = skills.filter((s) => norm(job.tech_stack).split(" ").includes(norm(s)));
      const texts = {
        cv: `${fact("full_name") ?? "Candidate"}\n${fact("professional_headline") ?? ""}\n\nSkills: ${(matching.length ? matching : skills).join(", ")}\n`,
        letter: `Dear ${job.company_name} team,\n\nI am applying for ${job.job_title}. My relevant skills: ${matching.join(", ") || "see CV"}.\n\n${fact("full_name") ?? ""}\n`,
      };
      for (const [type, text] of Object.entries(texts)) {
        for (const ext of ["txt", "pdf.txt"]) writeFileSync(join(this.p.documents, `${job.job_id}-${type}.${ext}`), text);
        this.op("doc_create", "docs_created", 2);
      }
      Object.assign(job, { stage: "preparing", apply_via: "Web form", apply_to: job.application_url,
        cv_url: `documents/${job.job_id}-cv.txt`, letter_url: `documents/${job.job_id}-letter.txt`,
        cv_pdf_url: `documents/${job.job_id}-cv.pdf.txt`, letter_pdf_url: `documents/${job.job_id}-letter.pdf.txt`,
        docs_verified_at: iso(this.now), prepared_at: iso(this.now), updated_at: iso(this.now) });
      this.counts.updated++;
      this.ready(job);
    }
    for (const j of all.slice(todo.length).filter((j) => this.newJobs.has(j.job_id))) {
      this.events.push(`Apply? ${j.company_name} - ${j.job_title} (match ${j.match_score}; documents next run)`);
    }
    this.report.push(`Applications: ${todo.length} packages prepared.`);
  }

  /** One interview brief per job with an interview task (brief_url); off with interview_brief_enabled=FALSE. */
  briefs() {
    if (!truthy(this.book.setting("interview_brief_enabled", true))) return;
    for (const t of this.book.rows("ToDo").filter((x) => x.task_type === "interview")) {
      const job = this.book.find("Jobs", t.job_id);
      if (!job || !blank(job.brief_url)) continue;
      const file = `${job.job_id}-interview_brief.txt`;
      writeFileSync(join(this.p.documents, file), `${job.company_name} - ${job.job_title} - interview brief\n\nSource: ${job.source_url}\n`);
      this.op("doc_create", "docs_created");
      job.brief_url = `documents/${file}`;
    }
  }

  applications() {
    this.approvals("applications");
    this.finish();
    this.prepare();
  }

  // ------------------------------------------------------------------ AG-05 reminders and headline
  waiting() {
    return this.book.rows("ToDo").filter((t) => t.status === "Pending" && t.for === "user");
  }

  /** One reminder line for the oldest due task, the rest as a count (C7). */
  reminders() {
    const hours = Number(this.book.setting("todo_reminder_hours", 24));
    if (!(hours > 0)) return;
    const since = (t) => Date.parse(`${String(t.notified_at ?? t.created_at).replace(" ", "T")}Z`);
    const due = this.waiting().filter((t) => t.run_id !== this.runId && this.now.getTime() - since(t) >= hours * 3600000)
      .sort((a, b) => since(a) - since(b));
    if (!due.length) return;
    this.events.push(`Reminder: ${String(due[0].task).split(";")[0]}${due.length > 1 ? ` (+${due.length - 1} more)` : ""}`);
    for (const t of due) t.notified_at = iso(this.now);
  }

  headline() {
    const waiting = this.waiting();
    const room = waiting.length ? 2 : 3;
    const lines = this.events.slice(0, room);
    if (this.events.length > room) lines[room - 1] += ` +${this.events.length - room} more in the run report`;
    if (!this.events.length) lines.push(`No action needed (new jobs ${this.newJobs.size}, submitted ${this.metrics.submissions})`);
    if (waiting.length) lines.push(`To do: ${waiting.length} waiting in ToDo`);
    return lines.join("\n");
  }

  profileLine() {
    const rows = this.book.rows("Candidate").filter((r) => ["profile", "narrative", "preference"].includes(r.section));
    const filled = rows.filter((r) => !blank(r.value));
    const usable = new Set(this.usableFacts().map((r) => r.key));
    const u = filled.filter((r) => r.section === "preference" || usable.has(r.key)).length;
    const pct = (x) => Math.round((100 * x) / (rows.length || 1));
    return `Profile: filled ${filled.length}/${rows.length} (${pct(filled.length)}%), usable ${u}/${rows.length} (${pct(u)}%)`;
  }

  // ------------------------------------------------------------------ AG-06: batched Logs, metrics
  finish_run(runRow, status, error = null) {
    for (const [sheet, ids] of Object.entries(this.created)) {
      this.log("orchestrator", { operation: "change", record_type: sheet, record_id: ids.join(", "), result_count: ids.length,
        message: `${ids.length} ${sheet} rows created` });
    }
    this.step = "log";
    this.op("log");
    this.logs.forEach((l, i) => this.book.append("Logs", { log_id: `${this.runId}-${i + 1}`, logged_at: iso(this.now), run_id: this.runId,
      message: l.message ?? l.operation, ...l }));
    const run_seconds = Object.values(this.steps).reduce((a, b) => a + b, 0);
    Object.assign(runRow, { status, completed_at: iso(this.now), records_created: this.counts.created, records_updated: this.counts.updated,
      error_summary: error, report: [this.profileLine(), `env=${this.env}`, ...this.report, ...this.events].join("\n"),
      run_seconds, step_times: Object.entries(this.steps).map(([k, v]) => `${k}=${v}`).join(";"), ...this.metrics,
      log_rows: this.logs.length });
  }
}

/** Is the role's Agents row enabled for this trigger (blank or `all` triggers = every trigger)? */
function enabledRoles(agents, trigger) {
  return new Set(agents.filter((a) => truthy(a.enabled) && (blank(a.triggers) || /\ball\b/.test(a.triggers) || list(a.triggers).includes(trigger)))
    .map((a) => a.agent_role));
}

/** One simulated run. Returns { runId, status, headline, report, metrics }. */
export function runOnce(state, { dir, now = new Date(), trigger = "manual", browser = true } = {}) {
  if (!TRIGGERS.includes(trigger)) throw new Error(`unknown trigger ${trigger}`);
  const run = new Run(state, { dir, now, trigger, browser });
  const runRow = run.book.append("AgentRuns", { run_id: run.runId, started_at: iso(now), trigger, status: "running",
    config_revision: Number(run.book.setting("configuration_revision", 1)) });
  const done = (status, error) => {
    run.finish_run(runRow, status, error);
    const headline = status === "success" ? run.headline() : error;
    if (status === "success") writeFileSync(join(run.p.runs, `${run.runId}.md`), `# ${run.runId}\n\n${headline}\n\n${runRow.report}\n`);
    return { runId: run.runId, status, headline, report: runRow.report, run: runRow };
  };
  const agents = run.book.rows("Agents");
  if (!agents.some((a) => a.agent_id === "AG-00" && truthy(a.enabled))) {
    run.log("orchestrator", { level: "error", operation: "sheet_read", target: "Agents", message: "AG-00 missing or disabled" });
    return done("failed", "AG-00 missing or disabled");
  }
  const empty = run.preflight();
  if (empty.length) return done("failed", `Setup incomplete: ${empty.join(", ")}`);
  const enabled = enabledRoles(agents, trigger);
  if (!SEARCH_TRIGGERS.has(trigger)) {
    // Submit and review runs: approved packages only; no search, mail reads, finishing or document reads.
    if (enabled.has("applications")) run.approvals("applications");
    run.report.push(`${trigger} run: approved packages only.`);
  } else {
    if (enabled.has("applications")) { run.step = "inbox"; run.completeUserJobs("applications"); }
    for (const role of ROLE_ORDER.filter((r) => enabled.has(r))) {
      if (role === "email" && !truthy(run.book.setting("email_monitor_enabled", true))) { run.report.push("Mail work skipped: email_monitor_enabled=FALSE"); continue; }
      if (role === "finder" && !truthy(run.book.setting("discovery_enabled", true))) { run.report.push("Discovery skipped: discovery_enabled=FALSE"); continue; }
      run.step = { finder: "search", evaluator: "eval", email: "mail", applications: "submit" }[role];
      run[role]();
      if (role === "email" && enabled.has("applications")) run.briefs();
    }
  }
  run.step = "notify";
  run.reminders();
  return done("success");
}
