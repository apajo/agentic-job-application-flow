// template.xlsx (the deliverable) against the PRD (revision 22): structure, Config, Settings, Dashboard and the Agents
// contract by rule ID. The Agents wording is free; the tests check the [R-xx] markers, not sentences (PRD Agents contract).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Xlsx } from "../lib/xlsx.mjs";
import { RETIRED_COLUMNS, RETIRED_NAMES_REV22, RETIRED_SETTINGS, RETIRED_TABS, retiredIn, retiredTabsIn } from "./retired.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const x = new Xlsx(root + "template.xlsx");
const prd = readFileSync(root + "docs/PRD.md", "utf8");
const xml = (s) => x.files[x.sheetPaths[s]].toString("utf8");
const dec = (t) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const ticks = (s) => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const colNum = (c) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

// PRD tables: the body rows of the first table under a heading, as arrays of trimmed cells.
const table = (heading) => {
  const sec = prd.split(new RegExp(`^#{2,3} ${heading}\\n`, "m"))[1].split(/^#{2,3} /m)[0];
  return sec.split("\n").filter((l) => l.startsWith("|")).slice(2).map((l) => l.slice(1, -1).split("|").map((c) => c.trim()));
};
const PRD_LISTS = Object.fromEntries(table("Config").map(([c, v]) => [ticks(c)[0], v.split(",").map((s) => s.trim())]));
const PRD_TABS = PRD_LISTS.sheet_name;
const PRD_COLUMNS = Object.fromEntries(table("Columns").map(([tab, cols]) => [tab, ticks(cols)]));
const PRD_ROWS = table("Agents contract").map(([id, role, triggers]) => ({ id, role, triggers }));
const PRD_RULES = table("Rule catalogue").map(([id, row]) => ({ id, row }));
const PRD_SETTINGS = table("Settings").flatMap(([keys, def]) => {
  const ks = ticks(keys), ds = def.split(",").map((s) => s.trim().replace(/`/g, ""));
  return ks.map((k, i) => [k, ds[Math.min(i, ds.length - 1)]]);
});
const shown = (v) => (v === null || v === "" ? "blank" : v === true ? "TRUE" : v === false ? "FALSE" : String(v));

// Config columns by header: the lists, stage_name/next_stages and the manifest (tab, headers).
const config = (() => {
  const [head = [], ...data] = x.sheetNames.includes("Config") ? x.rows("Config") : [];
  return Object.fromEntries(head.filter(Boolean).map((h) => [h, data.map((r) => r[head.indexOf(h)] ?? null)]));
})();
const listOf = (h) => (config[h] ?? []).filter((v) => v !== null && v !== "");
const agents = () => x.records("Agents");
const ALL_TRIGGERS = ["schedule", "manual", "review", "submit", "setup"];
const triggersOf = (t) => (String(t ?? "").trim() === "all" ? ALL_TRIGGERS : String(t ?? "").split(",").map((s) => s.trim()).filter(Boolean));

// Data validations of a sheet: {column index: formula1, or the validation type when there is none}.
const validations = (s) => {
  const out = {};
  for (const m of xml(s).matchAll(/<dataValidation\b([^>]*)>([\s\S]*?)<\/dataValidation>/g)) {
    const f = dec(m[2].match(/<formula1>([^<]*)<\/formula1>/)?.[1] ?? "");
    for (const r of (m[1].match(/sqref="([^"]*)"/)?.[1] ?? "").split(" ")) {
      const c = r.match(/^[A-Z]+/)?.[0];
      if (c) out[colNum(c)] = f || m[1].match(/type="(\w+)"/)?.[1] || "any";
    }
  }
  return out;
};

// End-user files are edited on master and merged into dev, never the reverse: on dev they must equal master byte for byte.
test("template.xlsx, README.md and LICENSE are identical to master", (t) => {
  const git = (...args) => execFileSync("git", args, { cwd: root, maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] });
  let branch, ref;
  try {
    branch = git("rev-parse", "--abbrev-ref", "HEAD").toString().trim();
    ref = ["master", "origin/master"].find((r) => { try { git("rev-parse", "--verify", "--quiet", r); return true; } catch { return false; } });
  } catch {
    return t.skip("not a git checkout");
  }
  if (!ref) return t.skip("no master branch to compare with");
  if (branch === "master") return t.skip("on master");
  for (const f of ["template.xlsx", "README.md", "LICENSE"]) {
    assert.ok(readFileSync(root + f).equals(git("show", `${ref}:${f}`)), `${f} differs from ${ref}: edit it on master and merge master into this branch`);
  }
});

test("12 tabs in PRD order; Config hidden; no retired tab", () => {
  assert.equal(PRD_TABS.length, 12, "PRD sheet_name list");
  assert.deepEqual(x.sheetNames, PRD_TABS);
  assert.deepEqual(listOf("sheet_name"), PRD_TABS, "Config sheet_name");
  for (const m of x.files["xl/workbook.xml"].toString("utf8").matchAll(/<sheet\b[^>]*>/g)) {
    assert.equal(/state="(hidden|veryHidden)"/.test(m[0]), /name="Config"/.test(m[0]), `hidden: ${m[0]}`);
  }
  for (const t of RETIRED_TABS) assert.ok(!x.sheetNames.includes(t), t);
});

test("headers match the PRD columns; no retired column", () => {
  for (const [tab, cols] of Object.entries(PRD_COLUMNS)) assert.deepEqual(x.header(tab), cols, tab);
  assert.deepEqual(x.header("Agents"), ["agent_id", "enabled", "run_order", "triggers", "agent_role", "title", "instructions", "updated_at"]);
  for (const s of x.sheetNames.filter((n) => n !== "Dashboard")) {
    for (const c of RETIRED_COLUMNS) assert.ok(!x.header(s).includes(c), `${s}.${c}`);
  }
});

test("Config: lists equal the PRD; stage transitions valid; manifest matches the actual headers", () => {
  for (const [name, values] of Object.entries(PRD_LISTS)) assert.deepEqual(listOf(name), values, `Config ${name}`);
  const stages = listOf("stage");
  for (const col of ["stage_name", "next_stages", "tab", "headers"]) assert.ok(col in config, `Config ${col}`);
  stages.forEach((s, i) => {
    assert.ok(config.stage_name[i], `${s}: stage_name`);
    const next = String(config.next_stages[i] ?? "").split(",").map((v) => v.trim()).filter((v) => v && v !== "none");
    for (const n of next) assert.ok(stages.includes(n), `${s} -> ${n}`);
    if (s !== "closed") assert.ok(next.includes("closed"), `${s} -> closed`);
  });
  const tabs = listOf("tab");
  assert.deepEqual(tabs.filter((t) => t !== "Dashboard"), x.sheetNames.filter((t) => t !== "Dashboard"), "manifest lists every tab");
  tabs.forEach((t, i) => {
    const h = String(config.headers[i] ?? "").split(",").map((v) => v.trim()).filter(Boolean);
    assert.deepEqual(h, x.header(t).filter(Boolean), `manifest ${t}`);
  });
  for (const r of agents()) assert.ok(listOf("agent_role").includes(r.agent_role), r.agent_id);
});

test("Settings: keys, defaults and the default column as in the PRD; revision 22", () => {
  assert.deepEqual(x.header("Settings"), ["key", "value", "default", "allowed_values"]);
  const rows = x.records("Settings");
  const get = (k) => rows.find((r) => r.key === k);
  assert.equal(rows[0]?.key, "qualification_emphasis_pct", "first row");
  assert.deepEqual(rows.map((r) => r.key).sort(), PRD_SETTINGS.map(([k]) => k).sort());
  for (const [k, d] of PRD_SETTINGS) {
    assert.equal(shown(get(k).default), d, `${k} default`);
    assert.ok(get(k).value === null || shown(get(k).value) === d, `${k}: template value is blank or the default`);
  }
  assert.equal(get("configuration_revision").default, 22);
  assert.equal(get("auto_approve").default, false, "auto_approve defaults to FALSE");
  assert.equal(get("min_auto_prepare_score").default, 65);
  assert.equal(get("min_auto_approve_score").default, 85);
  for (const k of RETIRED_SETTINGS) assert.ok(!get(k), `retired Settings key ${k}`);
});

test("validations: every Config list feeds a dropdown; booleans are checkboxes; nothing on free-text columns", () => {
  const used = new Set();
  const boolCols = ["enabled", "verified", "allowed_in_applications"];
  const free = ["company_name", "job_title", "notes", "task", "questions", "answers", "instructions", "report", "message", "query"];
  for (const s of x.sheetNames.filter((n) => !["Dashboard", "Config"].includes(n))) {
    const v = validations(s);
    x.header(s).forEach((h, i) => {
      if (boolCols.includes(h)) assert.ok(v[i], `${s}.${h}: checkbox`);
      if (free.includes(h)) assert.ok(!v[i], `${s}.${h}: free text has no validation`);
      const m = String(v[i] ?? "").match(/^'?Config'?!\$?([A-Z]+)\$?\d+/);
      if (m) used.add(x.header("Config")[colNum(m[1])]);
    });
  }
  for (const l of Object.keys(PRD_LISTS).filter((l) => l !== "sheet_name")) assert.ok(used.has(l), `Config ${l} feeds no dropdown`);
});

test("conditional formats: no duplicate rules; Jobs stages coloured; Dashboard protected", () => {
  for (const s of x.sheetNames) {
    const seen = new Set();
    for (const m of xml(s).matchAll(/<conditionalFormatting\b[^>]*sqref="([^"]*)"[^>]*>([\s\S]*?)<\/conditionalFormatting>/g)) {
      for (const f of m[2].matchAll(/<formula>([^<]*)<\/formula>/g)) {
        const key = `${m[1]}|${f[1]}`;
        assert.ok(!seen.has(key), `${s}: duplicate rule ${key}`);
        seen.add(key);
      }
    }
  }
  const jobs = dec(xml("Jobs"));
  for (const v of listOf("stage")) assert.ok(jobs.includes(`"${v}"`), `Jobs.stage: no colour for ${v}`);
  assert.match(xml("Dashboard"), /<sheetProtection\b[^>]*\bsheet="(1|true)"/);
});

test("Dashboard: read-only Settings block linking to Settings; My applications from Jobs; run performance", () => {
  const d = dec(xml("Dashboard"));
  const formulas = [...d.matchAll(/<f[^>]*>([^<]*)<\/f>/g)].map((m) => m[1]);
  assert.ok(formulas.some((f) => /Settings!/.test(f)), "Settings values read by formula");
  assert.ok(/HYPERLINK\([^)]*(Settings|#gid=)/.test(d) || /location="'?Settings'?!/.test(d), "link to the Settings tab");
  assert.ok(formulas.some((f) => /SORT\(FILTER\(.*Jobs!/.test(f)), "My applications: one SORT(FILTER()) over Jobs");
  assert.ok(formulas.some((f) => /AgentRuns!/.test(f)), "run figures from AgentRuns");
  for (const f of formulas) {
    assert.doesNotMatch(f, /COUNTIFS?\([^)]*,\s*TRUE\s*[,)]/, `${f}: a TRUE criterion misses text "TRUE"`);
    assert.deepEqual(retiredTabsIn(f), [], `${f}: retired tab`);
  }
});

test("Agents: AG-00 first; rows, roles and triggers as in the PRD; enabled and non-empty", () => {
  const rows = agents();
  assert.deepEqual(rows.map((r) => r.agent_id), PRD_ROWS.map((r) => r.id));
  assert.equal(rows.reduce((a, b) => (b.run_order < a.run_order ? b : a)).agent_id, "AG-00");
  assert.equal(new Set(rows.map((r) => r.run_order)).size, rows.length, "unique run_order");
  for (const r of rows) {
    const p = PRD_ROWS.find((q) => q.id === r.agent_id);
    assert.equal(r.agent_role, p.role, r.agent_id);
    assert.equal(r.enabled, true, r.agent_id);
    const got = triggersOf(r.triggers);
    for (const t of got) assert.ok(listOf("run_trigger").includes(t), `${r.agent_id}: trigger ${t}`);
    assert.deepEqual([...got].sort(), [...triggersOf(p.triggers)].sort(), `${r.agent_id}: triggers`);
    assert.ok(String(r.instructions ?? "").trim(), r.agent_id);
    assert.ok(String(r.instructions).length < 32000, `${r.agent_id}: cell under 32,000 characters`);
  }
});

test("Agents: every catalogue rule has its [R-xx] marker once, in the row the PRD assigns", () => {
  assert.equal(PRD_RULES.length, 42, "R-01 to R-42");
  const rows = agents();
  for (const { id, row } of PRD_RULES) {
    const owners = rows.filter((r) => String(r.instructions).includes(`[${id}]`)).map((r) => r.agent_id);
    assert.deepEqual(owners, [row], `${id}: marker in ${owners.join(", ") || "no row"}, PRD says ${row}`);
    assert.equal(String(rows.find((r) => r.agent_id === row).instructions).split(`[${id}]`).length, 2, `${id}: stated once`);
  }
  const text = rows.map((r) => r.instructions).join("\n");
  for (const m of text.matchAll(/\bR-(\d{2})\b/g)) assert.ok(PRD_RULES.some((r) => r.id === `R-${m[1]}`), `unknown rule R-${m[1]}`);
});

test("Agents: at most 22,000 characters; agent-neutral; no revisions, docs or retired names", () => {
  const rows = agents();
  const total = rows.reduce((n, r) => n + String(r.instructions).length, 0);
  assert.ok(total <= 22000, `Agents tab is ${total} characters`);
  for (const r of rows) {
    const t = String(r.instructions);
    for (const bad of ["raw.githubusercontent", "npm run", "var/sim", "Codex", "ChatGPT", "claude.ai", "Claude", "Gemini", ".env", "Estonia"]) {
      assert.ok(!t.includes(bad), `${r.agent_id}: ${bad}`);
    }
    assert.doesNotMatch(t, /\brevision \d+|Formerly|\.md\b/i, `${r.agent_id}: revision or doc reference`);
    assert.deepEqual(retiredTabsIn(t), [], `${r.agent_id}: retired tab`);
    assert.deepEqual(retiredIn(t, [...RETIRED_NAMES_REV22, ...RETIRED_SETTINGS]), [], `${r.agent_id}: retired name`);
  }
});

// Safety-critical rules keep a recognisable phrase next to their marker (BRD, NFR-1); the rest is free wording.
test("Agents: the send, draft, data and approval-threshold rules say what they must", () => {
  const ag = Object.fromEntries(agents().map((r) => [r.agent_id, String(r.instructions)]));
  assert.match(ag["AG-00"], /\[R-01\][^[]*approv/i);
  assert.match(ag["AG-00"], /\[R-02\][^[]*draft/i);
  assert.match(ag["AG-00"], /\[R-03\][^[]*Agents/);
  assert.match(ag["AG-00"], /\[R-06\][^[]*subagent/i);
  assert.match(ag["AG-14"], /\[R-40\][^[]*min_auto_approve_score/, "auto_approve only at match_score >= min_auto_approve_score");
});

test("no personal or pipeline data in the template; retired names nowhere in cells, notes or names", () => {
  for (const s of ["Jobs", "ToDo", "CandidateExperience", "Occupations", "AgentRuns", "Logs"]) assert.deepEqual(x.records(s), [], s);
  for (const r of x.records("Candidate")) {
    if (r.section !== "instruction") assert.equal(r.value, null, r.key);
    assert.equal(r.verified, null, r.key);
  }
  const strings = x.sheetNames.flatMap((s) => x.rows(s).flat()).filter((v) => typeof v === "string");
  for (const m of strings.join("\n").matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) assert.match(m[1], /example\.(com|test)$/);
  const comments = Object.entries(x.files).filter(([p]) => /^xl\/comments/.test(p)).map(([, b]) => b.toString("utf8"));
  const names = [...x.files["xl/workbook.xml"].toString("utf8").matchAll(/<definedName name="([^"]+)"[^>]*>([^<]*)/g)].map((m) => `${m[1]} ${m[2]}`);
  for (const [where, text] of [["cells", strings.join("\n")], ["notes", comments.join("\n")], ["defined names", names.join("\n")]]) {
    assert.deepEqual(retiredIn(text), [], `${where}: retired names`);
    assert.deepEqual(retiredIn(text, RETIRED_NAMES_REV22), [], `${where}: revision 22 retired names`);
    assert.deepEqual(retiredTabsIn(text), [], `${where}: retired tabs`);
  }
});

test("SearchQueries: shared default searches; LinkedIn, Indeed, web search and Facebook enabled", () => {
  const rows = x.records("SearchQueries");
  assert.ok(rows.length > 0);
  assert.equal(new Set(rows.map((r) => r.query_id)).size, rows.length, "unique query_id");
  for (const r of rows) {
    assert.equal(r.occupation_id, "*", r.query_id);
    assert.ok(listOf("query_source").includes(r.source), `${r.query_id}: ${r.source}`);
    assert.match(r.query, /\{occupation\}/, r.query_id);
    assert.equal(r.last_searched_at, null, r.query_id);
  }
  assert.deepEqual(rows.filter((r) => r.enabled === true).map((r) => r.source).sort(), ["facebook", "google", "indeed", "linkedin"]);
});

test("filters: ToDo hides Done and Cancelled by default; Jobs hides closed and blocked", () => {
  const f = xml("ToDo").match(new RegExp(`<filterColumn colId="${x.header("ToDo").indexOf("status")}">([\\s\\S]*?)</filterColumn>`));
  assert.ok(f, "ToDo status filter");
  assert.match(f[1], /val="Pending"/);
  assert.doesNotMatch(f[1], /val="(Done|Cancelled)"/);
  const j = xml("Jobs").match(new RegExp(`<filterColumn colId="${x.header("Jobs").indexOf("stage")}">([\\s\\S]*?)</filterColumn>`));
  assert.ok(j, "Jobs stage filter");
  assert.match(j[1], /blank="1"/);
  assert.match(j[1], /val="ready"/);
  assert.doesNotMatch(j[1], /val="(closed|blocked)"/);
});
