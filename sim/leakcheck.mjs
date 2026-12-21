/**
 * Privacy check for the committed simulation fixtures (sim/fixtures/).
 *
 * Mapping check: every original value recorded in the gitignored mapping (var/anon/mapping.json,
 * written by sim/anonymize.mjs: companies, URLs, domains, candidate identifiers, job titles, tech_stack
 * strings, occupation names, filter values) must be absent from the fixtures, compared
 * case-insensitively and also in normalized form (letters and digits only). Only the kind of the
 * value and the file are reported, never the value. Without the mapping this check is skipped.
 *
 * Generic checks (always): e-mail addresses and URL hosts only on example.com / example.test,
 * phone-like numbers only in the fictional range (first digit after the country code is 0), and no
 * token-like strings.
 *
 *   npm run sim -- leakcheck
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { FIXTURES, MAPPING } from "./workbook.mjs";

const ALLOWED_DOMAIN = /(^|\.)example\.(test|com)$/i;
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const URL_HOST = /https?:\/\/([A-Za-z0-9.-]+)/gi;
const PHONE = /\+\d{1,3}[ -]?(\d[\d -]{5,}\d)/g;
const TOKEN = /\b(sk-[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16}|xox[abpr]-[A-Za-z0-9-]{10,}|ya29\.[A-Za-z0-9_-]{20,}|(?=[A-Za-z0-9_]*\d)(?=[A-Za-z0-9_]*[A-Za-z])[A-Za-z0-9_]{32,})\b/g;

const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "");
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** [{where, text}] for every fixture file. */
export function fixtureTexts(root = FIXTURES) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push({ where: relative(root, path), text: readFileSync(path, "utf8") });
    }
  };
  if (existsSync(root)) walk(root);
  return out;
}

export function genericProblems(texts) {
  const problems = [];
  for (const { where, text } of texts) {
    for (const m of text.matchAll(EMAIL)) if (!ALLOWED_DOMAIN.test(m[1])) problems.push(`${where}: e-mail domain not example.com/.test`);
    for (const m of text.matchAll(URL_HOST)) if (!ALLOWED_DOMAIN.test(m[1])) problems.push(`${where}: URL host not example.com/.test`);
    for (const m of text.matchAll(PHONE)) if (!m[1].startsWith("0")) problems.push(`${where}: phone-like number outside the fictional range`);
    for (const m of text.matchAll(TOKEN)) problems.push(`${where}: token-like string (${m[0].length} chars)`);
  }
  return problems;
}

/** [{kind, value}] originals from the mapping: keys of its replacement maps (companies, URLs, domains) and its
 * lists of originals (candidate identifiers, companies, job titles, tech_stack strings, occupation names, filter values). */
function originals(mapping) {
  const out = [];
  for (const [kind, map] of Object.entries(mapping.maps ?? {})) for (const value of Object.keys(map)) out.push({ kind, value });
  for (const [kind, values] of Object.entries(mapping.lists ?? {})) for (const value of values) out.push({ kind, value });
  return out.filter((o) => norm(o.value).length >= 3);
}

export function mappingProblems(texts, mapping) {
  const problems = [];
  const prepared = originals(mapping).map((o) => {
    const n = norm(o.value);
    return { ...o, n, re: n.length < 6 ? new RegExp(`(^|[^\\p{L}\\p{N}])${escape(o.value.trim())}($|[^\\p{L}\\p{N}])`, "iu") : null };
  });
  for (const { where, text } of texts) {
    const low = norm(text);
    for (const o of prepared) {
      const hit = o.re ? o.re.test(text) : low.includes(o.n);
      if (hit) problems.push(`${where}: contains an original ${o.kind} value`);
    }
  }
  return problems;
}

export function check({ root = FIXTURES, mappingPath = MAPPING } = {}) {
  const texts = fixtureTexts(root);
  const problems = genericProblems(texts);
  const haveMapping = existsSync(mappingPath);
  if (haveMapping) problems.push(...mappingProblems(texts, JSON.parse(readFileSync(mappingPath, "utf8"))));
  return { files: texts.length, haveMapping, problems };
}
