// A service: one outside source of data, described in a file instead of code.
// Claude writes the description, a manager allows it, and the gatekeeper does the fetching.
import { z } from "zod";
import type { Data } from "./model";

const word = z.string().regex(/^[a-z][a-z0-9_]{1,30}$/, "use lowercase letters, digits and _");
const path = z.string().max(120).regex(/^[\w@:$ .\-\/#]*$/, "use a path like data.items");
const scalar = z.union([z.string().max(300), z.number(), z.boolean()]);

const Param = z.object({
  kind: z.enum(["text", "number", "date", "boolean"]).default("text"),
  about: z.string().min(3).max(120).describe("Plain words, shown to the person when it is sent out"),
  optional: z.boolean().default(false),
  options: z.array(z.string().max(60)).max(60).optional().describe("The only values allowed, if there is a fixed set"),
  example: scalar.describe("A real value that returns data. Used to test the service"),
});
const Pick = z.object({
  list: path.optional().describe('Where the list is, e.g. "data.items". Leave out for a list at the top. An object is turned into a list, with each key as _key'),
  one: path.optional().describe("Use instead of list when the answer is a single thing"),
  fields: z.record(word, path).optional().describe("Output field to path inside each item. Keep only what apps need"),
  where: z.array(z.object({ field: word, equals: scalar })).max(5).default([]).describe('Keep only matching items. equals may be "{param}"'),
  near: z.object({ lat: word, lng: word, to_lat: z.string(), to_lng: z.string(), km: z.number().positive().max(500) }).optional().describe('Keep items within km of "{lat}", "{lng}", nearest first, with the distance as _km'),
  limit: z.number().int().min(1).max(2000).default(500),
}).default({ where: [], limit: 500 });

export const Service = z.object({
  name: word,
  title: z.string().min(2).max(40),
  about: z.string().min(5).max(200).describe("What it provides, in plain words"),
  base_url: z.string().url(),
  website: z.string().url().optional().describe("Where a person can read about it and its terms"),
  auth: z.union([
    z.object({ type: z.literal("none") }),
    z.object({ type: z.literal("header"), name: z.string().regex(/^[A-Za-z][A-Za-z0-9-]{1,60}$/), prefix: z.string().max(20).default(""), help: z.string().min(5).max(300).describe("One plain sentence: what the key is for and what it costs"), steps: z.array(z.string().min(3).max(160)).max(6).default([]).describe("How to get the key, for someone who has never done it: one action each, naming the exact buttons on the site"), key_url: z.string().url().refine((u) => u.startsWith("https://")).optional().describe("The page where the key is made") }),
    z.object({ type: z.literal("query"), name: z.string().regex(/^[\w.-]{1,40}$/), help: z.string().min(5).max(300), steps: z.array(z.string().min(3).max(160)).max(6).default([]).describe("How to get the key, for someone who has never done it: one action each, naming the exact buttons on the site"), key_url: z.string().url().refine((u) => u.startsWith("https://")).optional().describe("The page where the key is made") }),
  ]).default({ type: "none" }),
  headers: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9-]{1,60}$/), z.string().max(200)).default({}),
  daily_limit: z.number().int().min(1).max(20000).default(2000),
  requests: z.array(z.object({
    name: word,
    about: z.string().min(5).max(200),
    path: z.string().max(400).regex(/^\/[^\s?#\\]*$/, "start with / and put the query under query").default("/"),
    query: z.record(z.string().regex(/^[\w.\[\]:$-]{1,60}$/), scalar).default({}),
    params: z.record(word, Param).default({}),
    format: z.enum(["json", "csv", "xml", "text"]).default("json"),
    refresh_seconds: z.number().int().min(5).max(86400).default(300),
    pick: Pick,
  })).min(1).max(15),
});
export type Service = z.infer<typeof Service>;
export type Req = Service["requests"][number];

const holes = (s: unknown) => (typeof s === "string" ? [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]) : []);
/** Parameters that leave the home. The rest are only used to filter what came back. */
export const sent = (r: Req) => new Set([...holes(r.path), ...Object.values(r.query).flatMap(holes)]);

export function checkService(input: unknown, ownHost: string): { service?: Service; problems: string[] } {
  const p = Service.safeParse(input);
  if (!p.success) return { problems: p.error.issues.map((i) => `${i.path.join(".") || "service"}: ${i.message}`) };
  const s = p.data, problems: string[] = [], u = new URL(s.base_url), h = u.hostname.toLowerCase();
  if (u.protocol !== "https:") problems.push("base_url must start with https://");
  if (u.port || u.username || u.password || u.search || u.hash) problems.push("base_url can hold only a host and a path.");
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(h) || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa|onion|invalid)$/.test(h)) problems.push("base_url must be a public internet address with a name, not an IP address or a private one.");
  if (h === ownHost) problems.push("A service cannot point back at this home. Use shared records instead.");
  for (const [k, v] of Object.entries(s.headers)) {
    if (/^(host|cookie|origin|referer|content-length|connection|transfer-encoding|cf-.*|x-forwarded-.*)$/i.test(k)) problems.push(`The header "${k}" is not allowed.`);
    if (/auth|key|token|secret|password/i.test(k)) problems.push(`"${k}" looks like a key. Never put keys in the description. Use auth, and the person will enter the key privately.`);
    if (/[\r\n]/.test(v)) problems.push(`The header "${k}" has a line break.`);
  }
  if (s.auth.type === "header" && /^(host|cookie|origin|content-length|connection)$/i.test(s.auth.name)) problems.push(`The key cannot go in "${s.auth.name}".`);
  if (new Set(s.requests.map((r) => r.name)).size !== s.requests.length) problems.push("Each request needs its own name.");
  for (const r of s.requests) {
    const used = new Set([...sent(r), ...r.pick.where.flatMap((w) => holes(w.equals)), ...holes(r.pick.near?.to_lat), ...holes(r.pick.near?.to_lng)]);
    for (const n of used) if (!r.params[n]) problems.push(`Request "${r.name}" uses {${n}}, which is not under params.`);
    for (const n of Object.keys(r.params)) if (!used.has(n)) problems.push(`Request "${r.name}" lists the parameter "${n}" but never uses it.`);
    for (const [k, v] of Object.entries(r.query)) {
      if (/^(api_?key|key|token|access_token|appid|secret|password)$/i.test(k) && !holes(v).length) problems.push(`"${k}" looks like a key. Use auth instead, and the person will enter it privately.`);
      if (s.auth.type === "query" && k === s.auth.name) problems.push(`"${k}" is where the key goes, so it cannot also be under query.`);
    }
    if (r.pick.list !== undefined && r.pick.one !== undefined) problems.push(`Request "${r.name}": use list or one, not both.`);
    const out = r.pick.fields;
    if (out) for (const f of [...r.pick.where.map((w) => w.field), ...(r.pick.near ? [r.pick.near.lat, r.pick.near.lng] : [])]) if (!out[f]) problems.push(`Request "${r.name}" filters on "${f}", which is not one of its output fields.`);
    const e = checkParams(r, Object.fromEntries(Object.entries(r.params).map(([k, v]) => [k, v.example])));
    if (e.problem) problems.push(`Request "${r.name}", examples: ${e.problem}`);
  }
  return problems.length ? { problems } : { service: s, problems };
}

export function checkParams(r: Req, given: Data): { values: Record<string, string>; problem?: string } {
  const values: Record<string, string> = {}, bad = (problem: string) => ({ values, problem });
  for (const k of Object.keys(given)) if (!r.params[k]) return bad(`"${k}" is not a parameter of this request.`);
  for (const [k, p] of Object.entries(r.params)) {
    const v = given[k];
    if (v === undefined || v === null || v === "") { if (!p.optional) return bad(`"${k}" is needed.`); continue; }
    if (!["string", "number", "boolean"].includes(typeof v)) return bad(`"${k}" must be a simple value.`);
    const s = String(v);
    if (p.kind === "number" && !(typeof v !== "boolean" && s.trim() && Number.isFinite(Number(s)))) return bad(`"${k}" must be a number.`);
    if (p.kind === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(s)) return bad(`"${k}" must be a date like 2026-12-28.`);
    if (p.kind === "boolean" && !/^(true|false)$/.test(s)) return bad(`"${k}" must be true or false.`);
    if (s.length > 200) return bad(`"${k}" is too long.`);
    if (p.options && !p.options.includes(s)) return bad(`"${k}" must be one of: ${p.options.join(", ")}.`);
    values[k] = s;
  }
  return { values };
}

/** The address to fetch, without the key. */
export function address(s: Service, r: Req, values: Record<string, string>): URL {
  const base = new URL(s.base_url), u = new URL(base.origin);
  const filled = r.path.split("/").map((part) => {
    const out = part.replace(/\{(\w+)\}/g, (_, n) => encodeURIComponent(values[n] ?? ""));
    if (part !== out && /^(\.|%2e)*$/i.test(out)) throw new Error("A parameter in the address is empty.");
    return out;
  }).join("/");
  u.pathname = base.pathname.replace(/\/$/, "") + filled;
  if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname.replace(/\/$/, ""))) throw new Error("That address is outside the service.");
  for (const [k, v] of Object.entries(r.query)) {
    const need = holes(v);
    if (need.some((n) => values[n] === undefined)) continue; // an optional parameter that was left out
    u.searchParams.set(k, String(v).replace(/\{(\w+)\}/g, (_, n) => values[n]));
  }
  return u;
}

/* ---- Turning answers into plain data ---- */

const entity: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => { if (e[0] !== "#") return entity[e.toLowerCase()] ?? m; const n = parseInt(e[1].toLowerCase() === "x" ? e.slice(2) : e.slice(1), e[1].toLowerCase() === "x" ? 16 : 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ""; });
function fromXml(src: string) {
  type N = { o: Record<string, any>; t: string; name: string };
  const root: N = { o: {}, t: "", name: "" }, stack = [root];
  const close = () => {
    const n = stack.pop()!, up = stack[stack.length - 1], text = n.t.trim(), v = Object.keys(n.o).length ? (text ? { ...n.o, text } : n.o) : text;
    if (Object.hasOwn(up.o, n.name)) up.o[n.name] = Array.isArray(up.o[n.name]) ? [...up.o[n.name], v] : [up.o[n.name], v]; else up.o[n.name] = v;
  };
  for (const m of src.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<[!?][^>]*>|<\/([^\s>]+)\s*>|<([^\s\/>]+)((?:"[^"]*"|'[^']*'|[^"'>])*?)(\/?)>|([^<]+)/g)) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.t += m[1];
    else if (m[2]) { if (stack.length > 1 && top.name === m[2]) close(); }
    else if (m[3]) {
      if (stack.length > 60) throw new Error("The answer is nested too deeply.");
      const n: N = { o: {}, t: "", name: m[3] };
      for (const a of (m[4] ?? "").matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) n.o["@" + a[1]] = decode(a[2] ?? a[3]);
      stack.push(n); if (m[5]) close();
    } else if (m[6]) top.t += decode(m[6]);
  }
  while (stack.length > 1) close();
  return root.o;
}
function fromCsv(src: string) {
  const text = src.replace(/^\uFEFF/, ""), head = text.slice(0, text.indexOf("\n") + 1 || undefined), sep = [",", ";", "\t", "|"].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows: string[][] = [[]]; let cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { rows[rows.length - 1].push(cell); cell = ""; }
    else if (c === "\n") { rows[rows.length - 1].push(cell.replace(/\r$/, "")); cell = ""; rows.push([]); }
    else cell += c;
  }
  if (cell || rows[rows.length - 1].length) rows[rows.length - 1].push(cell);
  const names = (rows.shift() ?? []).map((n) => n.trim());
  return rows.filter((r) => r.some(Boolean)).map((r) => Object.fromEntries(names.map((n, i) => [n, r[i] ?? ""])));
}
export function parse(r: Req, text: string): unknown {
  if (r.format === "text") return text;
  if (r.format === "csv") return fromCsv(text);
  if (r.format === "xml") return fromXml(text);
  try { return JSON.parse(text); } catch { throw new Error("The service did not answer with JSON."); }
}

const at = (v: any, p: string) => { for (const k of p ? p.split(".") : []) { if (v === null || typeof v !== "object" || !Object.hasOwn(v, k)) return undefined; v = v[k]; } return v; };
/** The part that is the same for everyone: find the list and keep the wanted fields. This is what gets stored. */
export function trim(r: Req, v: unknown): unknown {
  if (r.format === "text") return v;
  const { list, one, fields } = r.pick, slim = (x: any) => (fields ? Object.fromEntries(Object.entries(fields).map(([k, p]) => [k, at(x, p) ?? null])) : x);
  if (one !== undefined) { const x = at(v, one); if (x === undefined) throw new Error(`The answer has nothing at "${one}".`); return slim(x); }
  let l = at(v, list ?? "");
  if (list === undefined && !Array.isArray(l)) return slim(l);
  if (l === undefined || l === null || l === "") { if (r.format === "xml" || l !== undefined) return []; throw new Error(`The answer has no list at "${list}".`); }
  if (!Array.isArray(l)) l = r.format === "xml" ? [l] : typeof l === "object" ? Object.entries(l).map(([k, x]) => (x && typeof x === "object" && !Array.isArray(x) ? { _key: k, ...x } : { _key: k, value: x })) : [l];
  return l.map((x: any) => (fields ? { ...(x && Object.hasOwn(Object(x), "_key") && !("_key" in fields) ? { _key: x._key } : {}), ...slim(x) } : x));
}
/** The part that depends on who asks: filters, distance and limit. Never sent to the service. */
export function filter(r: Req, v: unknown, values: Record<string, string>): unknown {
  if (!Array.isArray(v)) return v;
  let l: any[] = v; const fill = (x: unknown) => (typeof x === "string" ? x.replace(/\{(\w+)\}/g, (_, n) => values[n] ?? "") : String(x));
  for (const w of r.pick.where) { if (holes(w.equals).some((n) => values[n] === undefined)) continue; const want = fill(w.equals); l = l.filter((x) => String(x?.[w.field]) === want); }
  const n = r.pick.near;
  if (n && ![...holes(n.to_lat), ...holes(n.to_lng)].some((k) => values[k] === undefined)) {
    const rad = Math.PI / 180, a = Number(fill(n.to_lat)), b = Number(fill(n.to_lng));
    l = l.map((x) => { const p = Number(x?.[n.lat]), q = Number(x?.[n.lng]), h = Math.sin(((p - a) * rad) / 2) ** 2 + Math.cos(a * rad) * Math.cos(p * rad) * Math.sin(((q - b) * rad) / 2) ** 2; return { ...x, _km: Math.round(12742 * Math.asin(Math.sqrt(h)) * 1000) / 1000 }; }).filter((x) => x._km <= n.km).sort((x, y) => x._km - y._km);
  }
  return l.slice(0, r.pick.limit);
}

/** The structure of an answer without its contents, so Claude can write code for it. */
export function shape(v: unknown, depth = 0): unknown {
  if (Array.isArray(v)) return v.length ? { list_of: shape(v.find((x) => x !== null) ?? null, depth + 1), count: v.length } : "empty list";
  if (v === null || v === undefined) return "empty";
  if (typeof v !== "object") return typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? "text (date and time)" : { string: "text", number: "number", boolean: "true or false" }[typeof v as "string"] ?? "text";
  if (depth > 4) return "object";
  const e = Object.entries(v as object);
  return Object.fromEntries([...e.slice(0, 60).map(([k, x]) => [k, shape(x, depth + 1)]), ...(e.length > 60 ? [["and_more", `${e.length - 60} more keys`]] : [])]);
}

/** People paste keys with quotes, spaces or the whole line around them. */
export function tidyKey(raw: string, s: Service): { key: string; problem?: string } {
  const bare = (x: string) => x.trim().replace(/^["'`\u201c\u201d]+|["'`\u201c\u201d,;]+$/g, "").trim();
  let k = bare(raw);
  if (s.auth.type !== "none") k = k.replace(new RegExp(`^${s.auth.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[:=]\\s*`, "i"), "");
  if (s.auth.type === "header" && s.auth.prefix.trim()) { const p = s.auth.prefix.trim(); if (k.toLowerCase().startsWith(p.toLowerCase() + " ")) k = k.slice(p.length).trim(); }
  k = bare(k);
  if (!k) return { key: "", problem: "Paste the key first." };
  if (/^https?:\/\//i.test(k)) return { key: "", problem: "That is a web address, not the key. The key is a long mix of letters and numbers." };
  if (/^\S+@\S+\.\S+$/.test(k)) return { key: "", problem: "That is an email address, not the key. The key is a long mix of letters and numbers." };
  if (/\s/.test(k)) return { key: "", problem: "That has spaces in it, so something extra was copied. Copy only the key and try again." };
  if (k.length > 4000) return { key: "", problem: "That is too long to be a key." };
  return { key: k };
}
