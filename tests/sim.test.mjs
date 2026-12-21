// Deterministic simulation (revision 22): scripted roles on the template structure + fixtures, in a temp dir. No LLM, no network.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FIXTURE_NOW, load, paths, save, seed } from "../sim/workbook.mjs";
import { runOnce } from "../sim/roles.mjs";

const at = (h) => new Date(FIXTURE_NOW.getTime() + h * 3600000);
const setting = (state, key, value) => { state.sheets.Settings.rows.find((r) => r.key === key).value = value; };

/** Simulation folder; `prod` = environment prod with verified identity and a cv_source (the sending path). */
function sim({ prod = true, tweak } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sim-"));
  seed({ dir, now: FIXTURE_NOW });
  const state = load(dir);
  if (prod) {
    setting(state, "environment", "prod");
    for (const r of state.sheets.Candidate.rows) if (r.key === "full_name" || r.key === "email") Object.assign(r, { verified: true, allowed_in_applications: true });
    state.sheets.Candidate.rows.push({ key: "cv_source", section: "instruction", value: "https://drive.example.com/cv" });
  }
  tweak?.(state);
  save(state, dir);
  const run = (now, trigger = "schedule", opts = {}) => {
    const st = load(dir);
    const r = runOnce(st, { dir, now, trigger, ...opts });
    save(st, dir);
    return { ...r, state: st, rows: (s) => st.sheets[s].rows };
  };
  const edit = (fn) => { const st = load(dir); fn(st); save(st, dir); };
  return { dir, p: paths(dir), run, edit, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
const approve = (st, status = "Approved") => { for (const t of st.sheets.ToDo.rows.filter((x) => x.task_type === "approval")) t.status = status; };

test("schedule run: preflight, search first, compact logs, tracking columns, drafts only", () => {
  const s = sim();
  try {
    const r = s.run(at(0));
    assert.equal(r.status, "success");
    const [run] = r.rows("AgentRuns");
    assert.equal(run.trigger, "schedule");
    const logs = r.rows("Logs");
    assert.ok(logs.every((l) => l.run_id === run.run_id));
    assert.ok(logs.some((l) => l.message === "preflight: setup complete"));
    assert.equal(logs.filter((l) => l.operation === "job_search" && l.level === "info").length, 3, "first run runs every eligible query");
    const first = (op) => logs.findIndex((l) => l.operation === op);
    for (const op of ["mail_search", "change"]) assert.ok(first("job_search") < first(op), `search before ${op}`);
    assert.ok(logs.length <= 15 && run.log_rows === logs.length, `log_rows ${logs.length}`);
    assert.equal(run.docs_read, 0, "ready packages are not re-read");
    assert.ok(run.docs_created > 0 && run.searches === 3 && run.run_seconds > 0);
    assert.match(run.step_times, /preflight=\d+;search=\d+/);
    const jobs = r.rows("Jobs");
    assert.ok(jobs.length > 1 && jobs.every((j) => ["Good", "Unclear", "Poor"].includes(j.fit) && j.decision === null), "evaluator writes fit, never decision");
    for (const j of jobs.filter((x) => x.stage === "ready")) {
      assert.equal(j.submitted_at, null);
      assert.ok(r.rows("ToDo").some((t) => t.job_id === j.job_id && t.task_type === "approval" && t.status === "Pending" && t.for === "user"));
    }
    assert.deepEqual(readdirSync(s.p.sent), [], "nothing sent");
    const text = JSON.stringify(logs);
    assert.ok(!/robin@example\.com|\+372/.test(text), "no private candidate data in Logs");
  } finally { s.cleanup(); }
});

test("second run is idempotent: no duplicate jobs, tasks or drafts; first-run limit only while Jobs is empty", () => {
  const s = sim();
  try {
    const first = s.run(at(0));
    const n = first.rows("Jobs").length, tasks = first.rows("ToDo").length, drafts = readdirSync(s.p.drafts).length;
    const r = s.run(at(12));
    const urls = r.rows("Jobs").map((j) => j.source_url);
    assert.equal(new Set(urls).size, urls.length);
    const keys = r.rows("Jobs").map((j) => `${j.company_name}|${j.job_title}`.toLowerCase());
    assert.equal(new Set(keys).size, keys.length, "dedup by company + title");
    assert.ok(r.rows("Jobs").length - n <= 10, "max_new_offers_per_run");
    assert.equal(r.rows("ToDo").filter((t) => t.task_type === "approval").length, new Set(r.rows("ToDo").filter((t) => t.task_type === "approval").map((t) => t.job_id)).size);
    assert.ok(r.rows("ToDo").length >= tasks);
    assert.equal(readdirSync(s.p.drafts).length, drafts);
    assert.equal(r.rows("AgentRuns").length, 2);
    assert.equal(r.rows("AgentRuns")[1].docs_read, 0);
  } finally { s.cleanup(); }
});

test("approved packages are sent once, by the agent, only in prod with send_after_approval", () => {
  const s = sim();
  try {
    s.run(at(0));
    s.edit(approve);
    const r = s.run(at(1));
    const sent = r.rows("Jobs").filter((j) => j.stage === "submitted");
    assert.ok(sent.length > 0);
    assert.equal(r.rows("AgentRuns").at(-1).submissions, sent.length);
    assert.ok(sent.every((j) => j.decision === "Applied" && j.submitted_at && j.confirmation_reference));
    assert.equal(r.rows("Logs").filter((l) => l.operation === "form_submit").length, sent.length);
    const again = s.run(at(2));
    assert.equal(again.rows("Logs").filter((l) => l.operation === "form_submit").length, sent.length, "never twice");
    // no browser: an approved form stays Approved and waits; the next run with a browser submits it
    const w = sim();
    try {
      w.run(at(0));
      w.edit(approve);
      const none = w.run(at(1), "schedule", { browser: false });
      const forms = none.rows("Jobs").filter((j) => j.stage === "ready" && j.apply_via !== "Email");
      assert.ok(forms.length > 0 && /Waiting for a browser: /.test(none.report));
      assert.ok(forms.every((j) => none.rows("ToDo").find((t) => t.job_id === j.job_id && t.task_type === "approval").status === "Approved"));
      assert.equal(none.rows("Logs").filter((l) => l.operation === "form_submit").length, 0);
      const later = w.run(at(2));
      assert.ok(forms.every((f) => later.rows("Jobs").find((j) => j.job_id === f.job_id).stage === "submitted"));
    } finally { w.cleanup(); }
    // not approved, dev, or send_after_approval=FALSE: nothing is sent
    for (const mode of ["pending", "dev", "send_after_approval"]) {
      const t = sim({ prod: mode !== "dev", tweak: (st) => { if (mode === "dev") setting(st, "environment", "dev"); if (mode === "send_after_approval") setting(st, "send_after_approval", false); } });
      try {
        t.run(at(0));
        if (mode !== "pending") t.edit(approve);
        const x = t.run(at(1));
        assert.ok(!x.rows("Jobs").some((j) => j.stage === "submitted"), mode);
        assert.equal(x.rows("AgentRuns").at(-1).submissions, 0);
      } finally { t.cleanup(); }
    }
  } finally { s.cleanup(); }
});

test("Trigger: submit sends approved packages only: no search, mail, document or package work", () => {
  const s = sim();
  try {
    s.run(at(0));
    const before = s.run(at(0.5)).rows("Jobs").filter((j) => j.stage === "ready").length;
    s.edit(approve);
    const r = s.run(at(1), "submit");
    const run = r.rows("AgentRuns").at(-1);
    assert.equal(run.trigger, "submit");
    assert.equal(run.submissions, before);
    assert.equal(run.searches + run.docs_read + run.docs_created + run.mail_calls, 0);
    const ops = r.rows("Logs").filter((l) => l.run_id === run.run_id).map((l) => l.operation);
    assert.ok(!ops.some((o) => ["job_search", "mail_search", "mail_draft", "file_read"].includes(o)), ops.join());
    assert.ok(run.log_rows <= before + 2);
    assert.equal(r.rows("Jobs").filter((j) => j.stage === "ready").length, 0);
    const again = s.run(at(2), "submit");
    assert.equal(again.rows("AgentRuns").at(-1).submissions, 0, "once");
  } finally { s.cleanup(); }
});

test("auto_approve sends a ready package only with score >= min_auto_approve_score and no open question; FALSE leaves it", () => {
  const off = sim();
  try {
    off.run(at(0));
    assert.ok(!off.run(at(1), "submit").rows("Jobs").some((j) => j.stage === "submitted"), "auto_approve=FALSE (default)");
  } finally { off.cleanup(); }
  const s = sim({ tweak: (st) => setting(st, "auto_approve", true) });
  try {
    s.run(at(0));
    const first = s.run(at(1), "submit");
    const submitted = first.rows("Jobs").filter((j) => j.stage === "submitted");
    const ready = first.rows("Jobs").filter((j) => j.stage === "ready");
    assert.ok(submitted.length > 0 && ready.length > 0, "both above and below the score");
    assert.ok(submitted.every((j) => j.match_score >= 85 && j.vacancy_status === "Open"));
    assert.ok(ready.every((j) => j.match_score < 85 || j.vacancy_status !== "Open"));
    const second = s.run(at(2), "submit");
    assert.equal(second.rows("AgentRuns").at(-1).submissions, 0, "once");
    s.edit((st) => setting(st, "min_auto_approve_score", 101));
    assert.equal(s.run(at(3), "submit").rows("AgentRuns").at(-1).submissions, 0);
  } finally { s.cleanup(); }
});

test("an open question (unconfirmed vacancy) blocks sending, not the stage", () => {
  const s = sim({ tweak: (st) => { setting(st, "discovery_enabled", false); st.sheets.Jobs.rows.push({ job_id: "OFF-901", company_name: "Company A", job_title: "Java developer",
    vacancy_status: "Unknown", fit: "Good", match_score: 95, source_url: "https://example.com/jobs/901", application_url: "https://example.com/apply/901" }); } });
  try {
    let r = s.run(at(0));
    const job = r.rows("Jobs").find((j) => j.job_id === "OFF-901");
    assert.equal(job.stage, "ready");
    assert.ok(r.rows("ToDo").find((t) => t.job_id === "OFF-901").questions);
    s.edit(approve);
    r = s.run(at(1), "submit");
    assert.equal(r.rows("Jobs").find((j) => j.job_id === "OFF-901").stage, "ready");
    assert.equal(r.rows("AgentRuns").at(-1).submissions, 0);
  } finally { s.cleanup(); }
});

test("decision=Apply is prepared first even below min_auto_prepare_score; Skip gets nothing; user-added URL is completed", () => {
  const job = (id, extra) => ({ job_id: id, company_name: `Company ${id}`, job_title: "Java developer", vacancy_status: "Open",
    source_url: `https://example.com/jobs/${id}`, application_url: `https://example.com/apply/${id}`, ...extra });
  const s = sim({ tweak: (st) => {
    setting(st, "discovery_enabled", false); setting(st, "max_applications_per_run", 1);
    st.sheets.Jobs.rows.push(job("OFF-901", { fit: "Good", match_score: 95 }), job("OFF-902", { fit: "Unclear", match_score: 40, decision: "Apply" }),
      job("OFF-903", { fit: "Good", match_score: 99, decision: "Skip" }), { job_id: "OFF-998", source_url: "https://example.com/jobs/custom-user-job" });
  } });
  try {
    const staged = (r) => r.rows("Jobs").filter((j) => j.stage).map((j) => j.job_id);
    assert.deepEqual(staged(s.run(at(0))), ["OFF-902"]);
    const r = s.run(at(1));
    assert.ok(staged(r).includes("OFF-901") && !staged(r).includes("OFF-903"));
    const u = r.rows("Jobs").find((j) => j.job_id === "OFF-998");
    assert.ok(u.company_name && u.job_title && u.fit && u.vacancy_status === "Open");
  } finally { s.cleanup(); }
});

test("interview mail: reply draft and ToDo, never sent; one brief; rejection moves the stage", () => {
  const s = sim();
  try {
    let r = s.run(at(0));
    const job = r.rows("Jobs").find((j) => j.stage === "ready");
    const domain = job.company_name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const mail = (id, subject) => writeFileSync(join(s.p.inbox, `${id}.eml`), [`From: Recruiting <hr@${domain}.example.com>`, `Subject: ${subject}`,
      `Message-ID: <${id}@sim.example.com>`, "Date: Tue, 06 Jan 2026 09:00:00 +0000", "", "Please reply."].join("\r\n"));
    mail("invite-1", "Interview invitation");
    const drafts = readdirSync(s.p.drafts).length;
    r = s.run(at(1));
    assert.equal(readdirSync(s.p.drafts).length, drafts + 1);
    assert.ok(r.rows("ToDo").some((t) => t.job_id === job.job_id && t.task_type === "interview"));
    assert.ok(r.rows("Jobs").find((j) => j.job_id === job.job_id).brief_url);
    assert.deepEqual(readdirSync(s.p.sent), []);
    const created = r.rows("AgentRuns").at(-1).docs_created;
    r = s.run(at(2));
    assert.equal(readdirSync(s.p.drafts).length, drafts + 1, "no duplicate draft");
    assert.equal(r.rows("AgentRuns").at(-1).docs_created, 0, `brief once (${created})`);
    mail("reject-1", "Your application: unfortunately we chose other candidates");
    assert.equal(s.run(at(3)).rows("Jobs").find((j) => j.job_id === job.job_id).stage, "rejected");
  } finally { s.cleanup(); }
});

test("ToDo reminders: one headline for the oldest task, repeated only after todo_reminder_hours", () => {
  const s = sim();
  try {
    let r = s.run(at(0));
    assert.match(r.headline.split("\n").at(-1), /^To do: \d+ waiting in ToDo/);
    assert.ok(!r.rows("AgentRuns").at(-1).report.includes("Reminder: "));
    assert.ok(!s.run(at(2)).rows("AgentRuns").at(-1).report.includes("Reminder: "));
    assert.equal(s.run(at(25)).rows("AgentRuns").at(-1).report.split("\n").filter((l) => l.startsWith("Reminder: ")).length, 1);
    assert.ok(!s.run(at(26)).rows("AgentRuns").at(-1).report.includes("Reminder: "));
  } finally { s.cleanup(); }
});

test("preflight stops the run: empty tables, no usable identity or evidence, unverified or disallowed identity in prod", () => {
  const cases = {
    "Occupations": [{ prod: false, tweak: (st) => st.sheets.Occupations.rows.forEach((o) => { o.enabled = false; }) }, /^Setup incomplete: Occupations/],
    "Candidate identity, Candidate evidence": [{ prod: false, tweak: (st) => { st.sheets.Candidate.rows = [{ key: "pronouns", section: "profile", value: "they/them" }]; st.sheets.CandidateExperience.rows = []; } }, /Candidate identity, Candidate evidence/],
    "unverified": [{ tweak: (st) => st.sheets.Candidate.rows.forEach((r) => { if (r.key === "full_name") r.verified = false; }) }, /Candidate identity/],
    "email not allowed": [{ tweak: (st) => st.sheets.Candidate.rows.forEach((r) => { if (r.key === "email") r.allowed_in_applications = false; }) }, /Candidate identity/],
  };
  for (const [name, [opts, re]] of Object.entries(cases)) {
    const s = sim(opts);
    try {
      const r = s.run(at(0));
      assert.equal(r.status, "failed", name);
      assert.match(r.rows("AgentRuns")[0].error_summary, re);
      assert.ok(r.rows("Logs").some((l) => l.level === "error" && /^preflight: Setup incomplete/.test(l.message)));
      assert.deepEqual(r.rows("Jobs"), []);
    } finally { s.cleanup(); }
  }
  const ok = sim();
  try { assert.equal(ok.run(at(0)).status, "success"); } finally { ok.cleanup(); }
});

test("disabled mail, discovery or role rows do no such work; AG-00 disabled stops the run", () => {
  const s = sim({ prod: false, tweak: (st) => { setting(st, "email_monitor_enabled", false); setting(st, "discovery_enabled", false); } });
  try {
    const r = s.run(at(0));
    const ops = r.rows("Logs").map((l) => l.operation);
    assert.ok(!ops.some((o) => ["job_search", "mail_search", "mail_draft"].includes(o)));
    assert.deepEqual(r.rows("Jobs"), []);
    assert.match(r.rows("AgentRuns")[0].report, /Mail work skipped.*\n.*|Discovery skipped/s);
    s.edit((st) => { st.sheets.Agents.rows.find((a) => a.agent_id === "AG-00").enabled = false; });
    const x = s.run(at(1));
    assert.equal(x.status, "failed");
    assert.match(x.rows("AgentRuns").at(-1).error_summary, /AG-00/);
  } finally { s.cleanup(); }
  const t = sim({ prod: false, tweak: (st) => { st.sheets.Agents.rows.find((a) => a.agent_role === "finder").enabled = false; } });
  try { assert.deepEqual(t.run(at(0)).rows("Jobs"), []); } finally { t.cleanup(); }
});

test("shared * queries run per enabled occupation; web sources are reported as not simulated", () => {
  const s = sim({ prod: false });
  try {
    const r = s.run(at(0));
    assert.match(r.rows("AgentRuns")[0].report, /Not simulated \(web sources\): QRY-/);
    assert.ok(r.rows("Logs").some((l) => l.level === "warning" && /not simulated/.test(l.message)));
  } finally { s.cleanup(); }
});

test("seed moves fixture dates to the run day and refuses a folder that is not a simulation folder", () => {
  const dir = mkdtempSync(join(tmpdir(), "sim-"));
  try {
    const { days } = seed({ dir, now: at(24 * 10) });
    assert.equal(days, 10);
    const other = mkdtempSync(join(tmpdir(), "other-"));
    writeFileSync(join(other, "keep.txt"), "x");
    try { assert.throws(() => seed({ dir: other, now: at(0) }), /refusing to reset/); } finally { rmSync(other, { recursive: true, force: true }); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
