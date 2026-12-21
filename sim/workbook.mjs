/**
 * Simulated workbook (revision 22 tabs): the structure of template.xlsx (headers and seed rows) held as JSON,
 * one table per sheet, rows keyed by header name. State lives in the gitignored var/simulation/.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Xlsx } from "../lib/xlsx.mjs";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEMPLATE = join(ROOT, "template.xlsx");
export const FIXTURES = join(ROOT, "sim", "fixtures");
export const MAPPING = join(ROOT, "var", "anon", "mapping.json");
export const SIM_DIR = join(ROOT, "var", "simulation");
export const FIXTURE_NOW = new Date("2026-01-05T09:00:00Z");
const DAY = 86400000;

/**
 * Revision 22 data tabs and the columns the simulation needs (docs/PRD.md). The template's headers win when they
 * contain all of these; otherwise (an older template.xlsx) these headers are used, plus any extra template columns,
 * so the simulation keeps working while the template is upgraded. Dashboard and Config are views and lists.
 */
export const SCHEMA = {
  ToDo: ["task_id", "status", "task", "questions", "answers", "task_type", "priority", "due_at", "completed_at", "job_id", "link",
    "for", "created_at", "run_id", "notified_at"],
  Jobs: ["job_id", "company_name", "job_title", "decision", "match_score", "stage", "vacancy_status", "deadline", "next_action",
    "next_action_at", "location", "work_mode", "salary_min", "salary_max", "currency", "salary_period", "source_url",
    "application_url", "open_questions", "fit", "occupation_id", "seniority", "employment_type", "tech_stack",
    "application_requirements", "source", "posted_at", "discovered_at", "last_verified_at", "apply_via", "apply_to",
    "prepared_at", "submitted_at", "confirmation_reference", "last_response_at", "cv_url", "letter_url", "cv_pdf_url",
    "letter_pdf_url", "brief_url", "docs_verified_at", "draft_url", "sent_at", "message_id", "thread_id", "notes", "updated_at"],
  Candidate: ["key", "value", "section", "verified", "allowed_in_applications", "source", "notes", "updated_at"],
  CandidateExperience: ["experience_id", "kind", "organization", "position", "field", "start_date", "end_date", "responsibilities",
    "achievements", "technologies", "url", "evidence_source", "verified", "allowed_in_applications"],
  Occupations: ["occupation_id", "occupation_name", "enabled", "priority", "required_skills", "seniority", "locations", "work_modes",
    "excluded_roles", "min_salary_gross_monthly_eur", "instructions", "updated_at"],
  SearchQueries: ["query_id", "occupation_id", "enabled", "source", "query", "last_searched_at", "notes"],
  Settings: ["key", "value", "default", "allowed_values"],
  Agents: ["agent_id", "enabled", "run_order", "triggers", "agent_role", "title", "instructions", "updated_at"],
  AgentRuns: ["run_id", "started_at", "trigger", "status", "report", "error_summary", "records_created", "records_updated",
    "completed_at", "config_revision", "run_seconds", "tokens_in", "tokens_out", "step_times", "searches", "pages_opened",
    "docs_read", "docs_created", "submissions", "browser_timeouts", "browser_turns", "mail_calls", "log_rows"],
  Logs: ["log_id", "logged_at", "run_id", "level", "operation", "target", "query", "result_count", "elapsed_s", "message",
    "agent_role", "record_type", "record_id", "field", "old_value", "new_value"],
};
/** Tabs whose rows only runs create (never seeded from the template); retired Settings keys are dropped when seeding. */
const RUN_DATA = new Set(["ToDo", "Jobs", "AgentRuns", "Logs"]);
export const RETIRED_SETTINGS = new Set(["first_run_all_offers", "min_match_score"]);

export const paths = (dir = SIM_DIR) => ({
  dir, state: join(dir, "state.json"), jobs: join(dir, "jobs.json"), inbox: join(dir, "mail", "inbox"),
  drafts: join(dir, "mail", "drafts"), sent: join(dir, "mail", "sent"), documents: join(dir, "documents"),
  runs: join(dir, "runs"),
});

/** Workbook structure and seed rows from template.xlsx, tolerant of an older template (see SCHEMA). */
function fromTemplate(path = TEMPLATE) {
  const x = new Xlsx(path);
  const sheets = {};
  for (const [name, needed] of Object.entries(SCHEMA)) {
    const have = x.sheetNames.includes(name) ? x.header(name).filter(Boolean) : [];
    const header = needed.every((h) => have.includes(h)) ? have : [...needed, ...have.filter((h) => !needed.includes(h))];
    const seedRows = have.length && !RUN_DATA.has(name) ? x.records(name) : [];
    const rows = seedRows.filter((r) => name !== "Settings" || !RETIRED_SETTINGS.has(r.key))
      .map((r) => Object.fromEntries(header.map((h) => [h, r[h] ?? null])));
    sheets[name] = { header, rows };
  }
  return { sheets };
}

export class Book {
  constructor(state) {
    this.state = state;
  }

  rows(sheet) {
    return this.state.sheets[sheet].rows;
  }

  key(sheet) {
    return this.state.sheets[sheet].header[0];
  }

  find(sheet, id) {
    return this.rows(sheet).find((r) => r[this.key(sheet)] === id);
  }

  /** Append a row (unknown columns are an error: the template's headers are the schema). */
  append(sheet, values) {
    const header = this.state.sheets[sheet].header;
    for (const k of Object.keys(values)) if (!header.includes(k)) throw new Error(`${sheet} has no column ${k}`);
    const row = Object.fromEntries(header.map((h) => [h, values[h] ?? null]));
    this.rows(sheet).push(row);
    return row;
  }

  /** Update by key, or append. */
  upsert(sheet, values) {
    const row = this.find(sheet, values[this.key(sheet)]);
    if (!row) return this.append(sheet, values);
    for (const [k, v] of Object.entries(values)) {
      if (!(k in row)) throw new Error(`${sheet} has no column ${k}`);
      row[k] = v;
    }
    return row;
  }

  /** Next sequential ID like OFF-0001 (width digits). */
  nextId(sheet, prefix, width = 4) {
    const n = Math.max(0, ...this.rows(sheet).map((r) => Number(String(r[this.key(sheet)] ?? "").match(new RegExp(`^${prefix}-(\\d+)$`))?.[1] ?? 0)));
    return `${prefix}-${String(n + 1).padStart(width, "0")}`;
  }

  /** Settings value; blank → its `default` column; then `fallback`. */
  setting(key, fallback = null) {
    const row = this.find("Settings", key);
    for (const v of [row?.value, row?.default]) if (!(v === null || v === undefined || v === "")) return v;
    return fallback;
  }
}

/** Move every ISO date (yyyy-mm-dd) in text by `days`. */
function shiftDates(text, days) {
  if (!days) return text;
  return text.replace(/(?<!\d)(\d{4}-\d{2}-\d{2})(?!\d)/g, (d) => new Date(Date.parse(`${d}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10));
}

function shiftMail(text, days) {
  if (!days) return text;
  const [head, ...body] = text.split(/\r?\n\r?\n/);
  const fixed = head.replace(/^Date: (.+)$/m, (_, d) => `Date: ${new Date(Date.parse(d) + days * DAY).toUTCString().replace("GMT", "+0000")}`);
  return [fixed, shiftDates(body.join("\r\n\r\n"), days)].join("\r\n\r\n");
}

/**
 * Fresh simulation in `dir`: workbook state from template.xlsx plus sim/fixtures/workbook.json, the
 * fixture job board and inbox with dates moved from the fixtures' reference day to `now`.
 */
export function seed({ dir = SIM_DIR, now = new Date(), fixtures = FIXTURES, template = TEMPLATE } = {}) {
  const p = paths(dir);
  if (existsSync(dir) && readdirSync(dir).length && !existsSync(p.state)) {
    throw new Error(`refusing to reset ${dir}: it is not a simulation folder (no state.json)`);
  }
  rmSync(dir, { recursive: true, force: true });
  for (const d of [p.inbox, p.drafts, p.sent, p.documents, p.runs]) mkdirSync(d, { recursive: true });
  const state = fromTemplate(template);
  const book = new Book(state);
  const fx = JSON.parse(readFileSync(join(fixtures, "workbook.json"), "utf8"));
  for (const [sheet, rows] of Object.entries(fx.sheets)) for (const r of rows) book.upsert(sheet, r);
  const days = Math.floor((Date.parse(now.toISOString().slice(0, 10)) - Date.parse(FIXTURE_NOW.toISOString().slice(0, 10))) / DAY);
  state.meta = { seeded_at: now.toISOString(), date_shift_days: days };
  writeFileSync(p.state, JSON.stringify(state, null, 1));
  writeFileSync(p.jobs, shiftDates(readFileSync(join(fixtures, "jobs.json"), "utf8"), days));
  const inbox = join(fixtures, "mail", "inbox");
  for (const name of readdirSync(inbox).filter((n) => n.endsWith(".eml")).sort()) {
    writeFileSync(join(p.inbox, name), shiftMail(readFileSync(join(inbox, name), "utf8"), days));
  }
  return { state, days };
}

export function load(dir = SIM_DIR) {
  const p = paths(dir);
  if (!existsSync(p.state)) return null;
  return JSON.parse(readFileSync(p.state, "utf8"));
}

export function save(state, dir = SIM_DIR) {
  writeFileSync(paths(dir).state, JSON.stringify(state, null, 1));
}

