// Documentation stays in step with the repository: README is end-user only; docs/ (BRD, PRD, PLAN) mirror
// the tracked files, the template's tabs, Agents rows and Settings defaults; links resolve; no stale names.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Xlsx } from "../lib/xlsx.mjs";
import { RETIRED_NAMES_REV22, RETIRED_SETTINGS, retiredIn } from "./retired.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (f) => readFileSync(root + f, "utf8");
const DOCS = ["docs/BRD.md", "docs/PRD.md", "docs/PLAN.md"];
const localLinks = (text) => [...text.replace(/```[\s\S]*?```/g, "").matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)]
  .map((m) => m[1]).filter((t) => !/^[a-z]+:/.test(t) && !t.startsWith("#"));
const tracked = () => {
  try {
    return execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" })
      .split("\n").filter((f) => f && existsSync(root + f));
  } catch {
    return null;
  }
};
const x = new Xlsx(root + "template.xlsx");

test("README holds the bootstrap prompt", () => {
  const block = read("README.md").match(/```\n(You are the Job Search Orchestrator\.[\s\S]*?)```/);
  assert.ok(block, "bootstrap prompt code block");
  assert.match(block[1], /<SHEET_ID>/);
  assert.match(block[1], /Trigger: schedule/);
  assert.match(block[1], /Agents tab now and follow it/);
  // The prompt only points to the sheet and trigger; everything else comes from the Agents tab (AG-00).
  assert.ok(block[1].length < 300, "bootstrap prompt stays short");
});

test("README links only to end-user files and names no development files", () => {
  const text = read("README.md");
  for (const l of localLinks(text)) assert.ok(["template.xlsx", "LICENSE"].includes(l.split("#")[0]), l);
  for (const bad of ["docs/", "AGENTS.md", "sim/", "tests/", "npm ", "package.json", "python"]) {
    assert.ok(!text.includes(bad), bad);
  }
});

test("BRD, PRD and PLAN exist; local Markdown links resolve", (t) => {
  for (const f of DOCS) assert.ok(existsSync(root + f), f);
  for (const f of ["README.md", "AGENTS.md", ...DOCS]) {
    const base = f.includes("/") ? f.slice(0, f.lastIndexOf("/") + 1) : "";
    for (const l of localLinks(read(f))) assert.ok(existsSync(root + base + l.split("#")[0]), `${f} -> ${l}`);
  }
});

test("README and docs are not tied to one agent", () => {
  for (const f of ["README.md", "AGENTS.md", ...DOCS]) {
    assert.doesNotMatch(read(f), /Codex (app|task|desktop|chat)|scheduled Codex|in Codex\b/, f);
  }
  assert.match(read("README.md"), /any other agent that can work with Google Sheets/);
});

test("no stale references in docs and code", () => {
  const files = ["README.md", "AGENTS.md", ...DOCS, "package.json",
    ...(tracked() ?? []).filter((f) => /\.mjs$/.test(f) && f !== "tests/docs.test.mjs")];
  for (const f of files) {
    for (const bad of ["DEVELOPMENT.md", ".nvmrc", "docs/mailer.md", "docs/oauth.md", "docs/setup.md", "excelDate"]) {
      assert.ok(!read(f).includes(bad), `${f}: ${bad}`);
    }
  }
});

test("README and docs name no retired Settings key", () => {
  for (const f of ["README.md", ...DOCS, "docs/SOURCES.md"]) {
    for (const key of RETIRED_SETTINGS) assert.ok(!read(f).includes(key), `${f}: ${key}`);
  }
});

// Revisions 12 and 22 renamed and removed columns, stages, list values and IDs. Only README "Upgrading your sheet", the
// owner's migration steps, may still name the old ones; the PLAN may name revision 22 IDs in its live-migration steps.
test("README and docs use no retired name", () => {
  for (const f of ["README.md", "AGENTS.md", ...DOCS, "docs/SOURCES.md"]) {
    let text = read(f);
    if (f === "README.md") text = text.replace(/^## Upgrading your sheet\n[\s\S]*?(?=^## )/m, "");
    assert.deepEqual(retiredIn(text), [], `${f} names retired names`);
    if (f !== "docs/PLAN.md") assert.deepEqual(retiredIn(text, RETIRED_NAMES_REV22), [], `${f} names revision 22 retired names`);
  }
});

// Dev tooling uses Node.js built-ins only (AGENTS.md).
test("package.json has no dependencies", () => {
  const pkg = JSON.parse(read("package.json"));
  for (const k of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies", "bundledDependencies"]) {
    assert.ok(!pkg[k] || Object.keys(pkg[k]).length === 0, `package.json ${k}`);
  }
});

test("PLAN layout lists every file and folder of the repository", (t) => {
  const files = tracked();
  if (!files) return t.skip("not a git checkout");
  const plan = read("docs/PLAN.md");
  const layout = [...plan.matchAll(/^\| (.+?) \|/gm)].flatMap((m) => [...m[1].matchAll(/`([^`]+)`/g)].map((c) => c[1]));
  const covered = (f) => layout.some((p) => p === f || (p.endsWith("/") && f.startsWith(p)));
  const exempt = new Set([".gitignore", "package.json"]); // named in PLAN text (Requirements)
  for (const f of files.filter((f) => !exempt.has(f))) assert.ok(covered(f), `docs/PLAN.md layout misses ${f}`);
  for (const p of layout.filter((p) => /^[\w.-]+(\/[\w.*-]+)*\/?$/.test(p) && !p.includes("*"))) {
    assert.ok(existsSync(root + p), `docs/PLAN.md layout names missing path ${p}`);
  }
  for (const s of Object.keys(JSON.parse(read("package.json")).scripts)) assert.ok(plan.includes(`npm ${s === "test" ? "test" : `run ${s}`}`), s);
});

test("PRD lists every workbook tab, Agents row and Settings default", () => {
  const prd = read("docs/PRD.md");
  for (const s of x.sheetNames) assert.match(prd, new RegExp(`^\\|[^\\n]*\\b${s}\\b[^\\n]*\\|`, "m"), `tab ${s}`);
  for (const r of x.records("Agents")) assert.ok(prd.includes(`| ${r.agent_id} | ${r.agent_role} |`), `Agents ${r.agent_id}`);
  const settingsRows = [...prd.matchAll(/^\| (`[^|]+`) \| ([^|]*) \|/gm)];
  for (const { key, value, default: def } of x.records("Settings")) {
    const row = settingsRows.find((m) => [...m[1].matchAll(/`([^`]+)`/g)].some((c) => c[1] === key));
    assert.ok(row, `PRD Settings table misses ${key}`);
    const shown = row[2].trim();
    const v = def !== undefined ? def : value; // revision 22: the default column
    const expected = v === null ? "blank" : v === true ? "TRUE" : v === false ? "FALSE" : String(v);
    assert.ok(shown.split(",").map((s) => s.trim().replace(/`/g, "")).includes(expected), `${key}: PRD says ${shown}, template ${expected}`);
  }
});
