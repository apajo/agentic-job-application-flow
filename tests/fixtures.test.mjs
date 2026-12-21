// sim/fixtures: anonymized, small, and free of original values (mapping check needs the local var/anon/mapping.json).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { check, fixtureTexts, genericProblems, mappingProblems } from "../sim/leakcheck.mjs";
import { FIXTURES, MAPPING } from "../sim/workbook.mjs";

test("only the expected fixture files, small counts", () => {
  const files = fixtureTexts().map((f) => f.where);
  assert.ok(files.includes("jobs.json") && files.includes("workbook.json"));
  assert.ok(files.every((f) => ["jobs.json", "workbook.json"].includes(f) || /^mail\/inbox\/[^/]+\.eml$/.test(f)), files.join(","));
  const jobs = JSON.parse(readFileSync(`${FIXTURES}/jobs.json`, "utf8")).jobs;
  assert.ok(jobs.length <= 40);
  assert.ok(files.filter((f) => f.endsWith(".eml")).length <= 15);
});

test("generic privacy checks pass", () => {
  assert.deepEqual(genericProblems(fixtureTexts()), []);
});

test("generic detectors catch real-looking data", () => {
  const bad = [{ where: "x", text: "mail someone@realmail.org, see https://realsite.org/me, call +372 5123 4567, key a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8" }];
  assert.equal(genericProblems(bad).length, 4);
  assert.deepEqual(genericProblems([{ where: "x", text: "robin@example.com https://example.com/jobs/1 +372 0000 0100" }]), []);
});

test("mapping check finds originals (normalized) without printing them", () => {
  const mapping = { maps: { companies: { "Zebra Quixote OÜ": "Company A" }, locations: { Narnia: "City A" } },
    lists: { candidate: ["Zebulon Quixotewright"] } };
  const problems = mappingProblems([{ where: "f", text: "ZEBRA-QUIXOTE oü is hiring in narnia" }, { where: "g", text: "dear zebulon quixotewright" },
    { where: "h", text: "Company A in City A" }], mapping);
  assert.equal(problems.length, 3);
  assert.ok(problems.every((p) => !/zebra|narnia|zebulon/i.test(p)));
});

test("fixtures contain no original value from the local mapping", (t) => {
  if (!existsSync(MAPPING)) {
    t.skip("no var/anon/mapping.json: run the anonymizer locally to enable this check");
    return;
  }
  const r = check();
  assert.ok(r.haveMapping);
  assert.deepEqual(r.problems, []);
});
