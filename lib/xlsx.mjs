/**
 * Minimal read-only .xlsx reader on Node built-ins (node:zlib), for tests and the simulator.
 * Reads sheet names, shared strings and cell values (strings, numbers, booleans; formulas are
 * returned as their cached value or null). No styles, validations or comments.
 */
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

/** {path: Buffer} for every file in a zip archive. */
function unzip(buf) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("not a zip file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("bad zip central directory");
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    files[name] = method === 8 ? inflateRawSync(data) : method === 0 ? data : null;
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decodeXml(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e] ?? m;
  });
}

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const texts = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t\s*\/>/g)].map((m) => decodeXml(m[1] ?? "")).join("");

function colIndex(ref) {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

export class Xlsx {
  /** @param {string|Buffer} source path or buffer */
  constructor(source) {
    this.files = unzip(Buffer.isBuffer(source) ? source : readFileSync(source));
    const text = (p) => this.files[p]?.toString("utf8") ?? "";
    this.shared = [...text("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
    const rels = Object.fromEntries([...text("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)]
      .map((m) => [attr(m[0], "Id"), attr(m[0], "Target")]));
    this.sheetPaths = {};
    for (const m of text("xl/workbook.xml").matchAll(/<sheet\b[^>]*>/g)) {
      const target = rels[attr(m[0], "r:id")].replace(/^\/?(xl\/)?/, "");
      this.sheetPaths[decodeXml(attr(m[0], "name"))] = `xl/${target}`;
    }
    this.cache = {};
  }

  get sheetNames() {
    return Object.keys(this.sheetPaths);
  }

  /** Rows as arrays of cell values (row index 0 = sheet row 1). Missing cells are null. */
  rows(name) {
    if (this.cache[name]) return this.cache[name];
    const xml = this.files[this.sheetPaths[name]]?.toString("utf8");
    if (xml === undefined) throw new Error(`no sheet ${name}`);
    const out = [];
    for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const rAttr = attr(`<row ${r[1]}>`, "r");
      const ri = rAttr ? Number(rAttr) - 1 : out.length;
      const row = [];
      for (const c of (r[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tag = `<c ${c[1]}>`;
        const t = attr(tag, "t");
        const body = c[2] ?? "";
        const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let value = null;
        if (t === "s") value = this.shared[Number(v)];
        else if (t === "inlineStr") value = texts(body);
        else if (t === "b") value = v === "1";
        else if (t === "str" || t === "e") value = v === undefined ? null : decodeXml(v);
        else if (v !== undefined) value = Number(v);
        const ref = attr(tag, "r");
        row[ref ? colIndex(ref) : row.length] = value;
      }
      out[ri] = Array.from(row, (x) => (x === undefined ? null : x));
    }
    this.cache[name] = Array.from(out, (x) => x ?? []);
    return this.cache[name];
  }

  /** Header names of row 1. */
  header(name) {
    return (this.rows(name)[0] ?? []).map((h) => (h === null ? "" : String(h).trim()));
  }

  /** Data rows as objects keyed by header name; rows without a key in column A are skipped. */
  records(name) {
    const [, ...data] = this.rows(name);
    const head = this.header(name);
    return data.filter((r) => r[0] !== null && r[0] !== undefined && String(r[0]).trim() !== "")
      .map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? null])));
  }
}
