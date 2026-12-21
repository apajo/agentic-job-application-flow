#!/usr/bin/env node
// Deterministic simulation CLI (no LLM, no network): `npm run sim -- --help`. See docs/PLAN.md.
import { existsSync, readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import { ROOT, SIM_DIR, load, paths, save, seed } from "./workbook.mjs";
import { TRIGGERS, runOnce } from "./roles.mjs";

const USAGE = `Usage: npm run sim -- [seed|run|dump|anonymize|leakcheck] [--dir DIR] [--now ISO-8601]
  seed        fresh simulation folder: template.xlsx structure + sim/fixtures (dates moved to --now)
  run         one simulated run, seeding first when the folder is empty (default)
  dump        summary of the simulation folder
  anonymize   rebuild sim/fixtures from local real data in var/ (gitignored)
  leakcheck   privacy check of sim/fixtures
  --dir DIR   simulation folder (default var/simulation)
  --now ISO   clock for the run (default: now)
  --trigger T run trigger: manual (default) or schedule (search runs), submit or review (approved sends only)`;

function option(argv, name, fallback) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : fallback;
}

function summary(dir) {
  const p = paths(dir);
  const state = load(dir);
  const files = (d) => (existsSync(d) ? readdirSync(d).filter((f) => !f.startsWith(".")) : []);
  const count = (s) => state?.sheets[s]?.rows.length ?? 0;
  return { dir: relative(ROOT, dir) || dir, state: Boolean(state), jobs: count("Jobs"), todo: count("ToDo"), runs: count("AgentRuns"), logs: count("Logs"), inbox: files(p.inbox).length,
    drafts: files(p.drafts).length, sent_by_user: files(p.sent).length, documents: files(p.documents).length };
}

async function main(argv = process.argv.slice(2)) {
  if (argv.includes("--help") || argv.includes("-h") || argv[0] === "help") {
    console.log(USAGE);
    return 0;
  }
  const cmd = argv[0] && !argv[0].startsWith("--") ? argv[0] : "run";
  const dir = resolve(option(argv, "--dir", SIM_DIR));
  const now = new Date(option(argv, "--now", new Date().toISOString()));
  if (Number.isNaN(now.getTime())) throw new Error("--now must be an ISO-8601 date/time");
  if (cmd === "seed") {
    const { days } = seed({ dir, now });
    console.log(`seeded ${relative(ROOT, dir) || dir} from template.xlsx + sim/fixtures (dates moved ${days >= 0 ? "+" : ""}${days} days)`);
  } else if (cmd === "run") {
    if (!load(dir)) seed({ dir, now });
    const state = load(dir);
    const trigger = option(argv, "--trigger", "manual");
    if (!TRIGGERS.includes(trigger)) throw new Error(`--trigger must be one of ${TRIGGERS.join(", ")}`);
    const r = runOnce(state, { dir, now, trigger });
    save(state, dir);
    console.log(`${r.runId}: ${r.status}\n${r.report}`);
    return r.status === "success" ? 0 : 1;
  } else if (cmd === "dump") {
    console.log(JSON.stringify(summary(dir), null, 2));
  } else if (cmd === "anonymize") {
    const { anonymize } = await import("./anonymize.mjs");
    const r = anonymize();
    console.log(`wrote sim/fixtures: ${r.jobs} jobs (${r.companies} anonymized companies), ${r.mail} emails; mapping in var/anon/mapping.json`);
  } else if (cmd === "leakcheck") {
    const { check } = await import("./leakcheck.mjs");
    const r = check();
    if (!r.haveMapping) console.log("mapping check skipped: no var/anon/mapping.json");
    for (const p of r.problems) console.error(`  FAIL ${p}`);
    console.log(`${r.files} fixture files checked, ${r.problems.length} problems`);
    return r.problems.length ? 1 : 0;
  } else {
    console.error(`unknown command: ${cmd}`);
    return 2;
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]).endsWith("sim/run.mjs")) {
  process.exitCode = await main();
}
