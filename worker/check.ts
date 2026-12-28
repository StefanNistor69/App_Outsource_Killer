// Checks run on every version Claude saves, before a person ever sees it.
// Each file is compiled when it is written, so saving a large app stays quick.
import { transform } from "sucrase";
import { Manifest, VOCABULARY, checkRecord, type TypeDef } from "../shared/model";
import { HOME_NAMES } from "../shared/kit-names";
import { ICONS } from "../shared/icon-names";

export interface Info { imports: { from: string; names: string[] }[]; exports: string[]; records: string[]; events: string[]; reads: string[]; changes: string[]; device: string[]; paths: string[]; goes: string[]; shell: boolean; does: string[]; problems: string[]; notes: string[] }
export interface Compiled { compiled: string; info: Info }
export type Files = Record<string, Compiled & { source: string }>;
export const MAIN = "App.tsx", MAX_FILE = 80_000, MAX_FILES = 120, MAX_ALL = 1_000_000;
const HOOKS = ["useState", "useEffect", "useMemo", "useRef", "useCallback", "useReducer", "useContext", "useLayoutEffect", "useId"], home = new Set(HOME_NAMES), icons = new Set(ICONS), CALLS = new RegExp(`(?<![.\\w$])(${[...HOME_NAMES.filter((x) => /^[a-z]/.test(x)), ...HOOKS].join("|")})\\s*\\(`, "g");
export const goodPath = (p: string) => /^(?:[\w-]+\/){0,4}[\w-]+\.(tsx|ts)$/.test(p) && p.length <= 100;

/** Everything that can be learned from one file alone. */
export function compileFile(path: string, source: string): Compiled {
  const problems: string[] = [], notes: string[] = [], info: Info = { imports: [], exports: [], records: [], events: [], reads: [], changes: [], device: [], paths: [], goes: [], shell: false, does: [], problems, notes }, bad = (m: string) => void problems.push(`${path}: ${m}`);
  if (source.length > MAX_FILE) { bad(`this file is over ${MAX_FILE / 1000} KB. Split it.`); return { compiled: "", info }; }
  let plain = "", compiled = "";
  try {
    plain = transform(source, { transforms: ["typescript", "jsx"], jsxRuntime: "classic", production: true, disableESTransforms: true, filePath: path }).code;
    compiled = transform(source, { transforms: ["typescript", "jsx", "imports"], jsxRuntime: "classic", production: true, filePath: path }).code;
  } catch (e) { bad(`does not compile: ${(e as Error).message.replace(/^Error transforming [^:]+: /, "")}`); return { compiled: "", info }; }
  // Words inside text and comments must not count as code.
  const bare = compiled.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|(^|[^:\\])\/\/[^\n]*/g, (m, a) => (m[0] === '"' || m[0] === "'" ? '""' : a ?? " "));

  for (const m of plain.matchAll(/^\s*import\s+(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\}|\*\s+as\s+([\w$]+))?\s*(?:from\s*)?["']([^"']+)["']/gm)) info.imports.push({ from: m[4], names: [...(m[1] ? ["default"] : []), ...(m[2] ?? "").split(",").map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)] });
  for (const m of plain.matchAll(/^\s*export\s+(?:\*|\{[^}]*\})\s*from\s*["']([^"']+)["']/gm)) info.imports.push({ from: m[1], names: [] });
  for (const m of compiled.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) if (!info.imports.some((i) => i.from === m[1])) info.imports.push({ from: m[1], names: [] });
  if (/\bimport\s*\(/.test(plain)) bad("load files with import at the top, not import().");
  info.exports = [...new Set([...compiled.matchAll(/\bexports\.\s*([\w$]+)\s*=/g)].map((m) => m[1]))]; if (/_createStarExport|exports\[/.test(compiled)) info.exports.push("*");
  for (const i of info.imports) {
    if (i.from === "home") { for (const n of i.names) if (n !== "default" && !home.has(n)) bad(`"home" has no ${n}. Read the components part of the guide.`); }
    else if (i.from !== "react" && !/^\.\.?\//.test(i.from)) bad(`apps can only import from "react", "home" and their own files, not "${i.from}".`);
  }
  if (/createElement/.test(compiled) && !/import\s+(?:\*\s+as\s+)?React\b/.test(source)) bad('add: import React from "react"');

  const named = (fn: string) => { const found = new Set<string>(); let open = false; for (const m of plain.matchAll(new RegExp(`\\b${fn}\\s*\\(\\s*(?:(["'\`])([\\w.]+)\\1|([^\\s)]))`, "g"))) m[2] ? found.add(m[2]) : (open = true); return { found: [...found], open }; };
  const rec = named("useRecords"), said = named("announce"); info.records = rec.found; info.events = said.found;
  if (rec.open) bad('useRecords needs the record type written out, for example useRecords("job").');
  if (said.open) bad('announce needs the event name written out, for example announce("job.completed", ...).');
  for (const c of plain.matchAll(/(?<!function )\b(useService|askService|useServicePages|runAction)\s*\(\s*(?:(["'`])(\w+)\2\s*,\s*(["'`])(\w+)\4)?/g)) c[3] ? (c[1] === "runAction" ? info.changes : info.reads).push(`${c[3]}.${c[5]}`) : bad(`${c[1]} needs the service and request written out, for example ${c[1]}("weather", "forecast", { city }).`);
  if (/\bMapView\b/.test(plain)) info.device.push("map"); if (/\buseLocation\s*\(/.test(plain)) info.device.push("location");
  info.shell = /\bAppShell\b/.test(plain);
  info.paths = [...plain.matchAll(/\bpath:\s*(["'`])(\/[^"'`]*)\1/g)].map((m) => m[2]);
  info.goes = [...plain.matchAll(/(?:\bgo\(|\bback:\s*)\s*(["'`])(\/[^"'`]*)\1/g)].map((m) => m[2].replace(/\$\{[^}]*\}/g, ":x").split("?")[0]);
  for (const [word, re] of [["create", /\.create(Many)?\b/], ["update", /\.update\b/], ["remove", /\.remove\b/], ["opens", /\bonRow\b|\bonMarker\b|\bonOpen\b/], ["search", /\bsearch\b|SearchField/], ["empty", /\bempty\b|\bEmpty\b/], ["loading", /\bloading\b/], ["chart", /\bChart\b|\bMetric\b|BarChart|LineChart/], ["form", /\bForm\b|TextField/]] as const) if (re.test(plain)) info.does.push(word);

  for (const m of new Set([...bare.matchAll(/createElement\(\s*([A-Z][\w$]*)\s*[,)]/g)].map((m) => m[1]))) { const all = bare.match(new RegExp(`(?<![.\\w$])${m}(?![\\w$])`, "g"))?.length ?? 0, uses = bare.match(new RegExp(`createElement\\(\\s*${m}(?![\\w$])`, "g"))!.length; if (all <= uses) bad(`<${m}> is used but never imported or defined.`); }
  for (const n of new Set([...bare.matchAll(CALLS)].map((m) => m[1]))) if (!new RegExp(`(function|const|let|var)\\s+${n}\\b|[{,(]\\s*${n}\\s*[,})=:]|:\\s*${n}\\s*[,}]`).test(bare)) bad(`${n} is used but not imported from ${HOOKS.includes(n) ? '"react"' : '"home"'}.`);
  for (const m of plain.matchAll(/\bicon:\s*["']([^"']+)["']/g)) if (/^[a-z][a-z0-9-]*$/.test(m[1]) && !icons.has(m[1])) bad(`there is no icon called "${m[1]}". The guide lists them.`);
  for (const m of plain.matchAll(/createElement\(\s*Icon\s*,\s*\{\s*name:\s*["']([^"']+)["']/g)) if (!icons.has(m[1])) bad(`there is no icon called "${m[1]}". The guide lists them.`);
  const lazy = /\b(TODO|FIXME|lorem ipsum|coming soon|not implemented|placeholder screen|under construction|rest of the code|same as before)\b/i.exec(plain.replace(/placeholder:/g, "")); if (lazy) bad(`contains "${lazy[0]}". Finish that part: the person gets a complete app.`);
  if (/\b(fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB)\s*[(.]/.test(bare)) bad("direct network and browser storage are blocked inside apps. Use useRecords to save data, and useService or runAction for other software.");
  if (/\b(alert|confirm|prompt)\s*\(/.test(bare) && !/function (alert|confirm|prompt)\b|const (alert|confirm|prompt)\b/.test(bare)) bad("alert, confirm and prompt do not work here. Use toast, confirmAction or a Sheet.");
  return { compiled, info };
}

function resolvePath(from: string, to: string, files: Files) {
  const parts = [...from.split("/").slice(0, -1), ...to.split("/")], out: string[] = [];
  for (const p of parts) if (p === "..") { if (!out.length) return null; out.pop(); } else if (p && p !== ".") out.push(p);
  const base = out.join("/"); return [base, `${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`].find((p) => files[p]) ?? null;
}
/** One script out of many files. Each file runs once, when something first needs it. */
export function bundle(files: Files): string {
  const names = Object.keys(files); if (names.length === 1) return files[names[0]].compiled;
  const mods = names.map((n) => `${JSON.stringify(n)}:[${JSON.stringify(Object.fromEntries(files[n].info.imports.filter((i) => i.from[0] === ".").map((i) => [i.from, resolvePath(n, i.from, files)])))},function(require,module,exports){${files[n].compiled}\n}]`);
  return `var __f={${mods.join(",\n")}},__d={};function __load(n){if(__d[n])return __d[n].exports;var m=__d[n]={exports:{}};__f[n][1](function(x){return __f[n][0][x]?__load(__f[n][0][x]):require(x)},m,m.exports);return m.exports}module.exports=__load(${JSON.stringify(MAIN)});`;
}

export interface Offer { reads: string[]; changes: string[] }
export function checkApp(files: Files, input: unknown, known: Record<string, TypeDef>, ownCustom: Set<string>, services: Record<string, Offer> = {}, full = false) {
  const problems: string[] = [], notes: string[] = [];
  const parsed = Manifest.safeParse(input);
  if (!parsed.success) return { problems: parsed.error.issues.map((i) => `description file, ${i.path.join(".") || "top level"}: ${i.message}`), notes, thin: [], manifest: null, compiled: "" };
  const m = parsed.data;

  const types = { ...known };
  for (const t of m.custom_types) {
    if (VOCABULARY[t.name] && !ownCustom.has(t.name)) problems.push(`"${t.name}" is already in the shared vocabulary. Use it directly instead of redefining it.`);
    else if (known[t.name] && !ownCustom.has(t.name)) problems.push(`Another app already defines "${t.name}". Use it without redefining it, or choose another name.`);
    else {
      for (const [f, k] of Object.entries(known[t.name]?.fields ?? {})) if (t.fields[f] !== k) problems.push(`"${t.name}.${f}" is already in use as ${k}. Existing fields cannot change or disappear.`);
      if (known[t.name]) for (const [f, k] of Object.entries(t.fields)) if (!known[t.name].fields[f] && !k.endsWith("?")) problems.push(`New field "${t.name}.${f}" must be optional, because records already exist.`);
      types[t.name] = { label: t.label, fields: t.fields };
    }
  }
  const declared = new Map(m.data.map((d) => [d.type, d]));
  if (declared.size !== m.data.length) problems.push("Each record type may appear only once under data.");
  for (const d of m.data) {
    if (!types[d.type]) problems.push(`"${d.type}" does not exist. Use the vocabulary or define it under custom_types.`);
    if (d.worker === "write" && d.access !== "write") problems.push(`Workers cannot have more access to "${d.type}" than the app itself.`);
  }
  for (const [t, rows] of Object.entries(m.samples)) {
    if (!declared.has(t)) problems.push(`Sample data uses "${t}", which is not listed under data.`);
    rows.forEach((r, i) => { const p = checkRecord(types[t], t, r); if (p) problems.push(`Sample ${t} ${i + 1}: ${p}`); });
  }
  for (const a of m.actions) {
    const refs = [a.effect.id, ...Object.values(a.effect.values), ...Object.values(a.effect.append?.item ?? {})].filter((v): v is string => typeof v === "string" && v.startsWith("$"));
    for (const r of refs) if (!a.input[r.slice(1)]) problems.push(`Action "${a.name}" uses ${r}, which is not one of its inputs.`);
    if (declared.get(a.effect.type)?.access !== "write") problems.push(`Action "${a.name}" changes "${a.effect.type}", so data must list it with write access.`);
    if (a.effect.append && types[a.effect.type]?.fields[a.effect.append.field]?.replace("?", "") !== "list") problems.push(`Action "${a.name}" appends to "${a.effect.append.field}", which is not a list field.`);
    if (a.effect.op === "update" && !a.effect.id) problems.push(`Action "${a.name}" updates a record, so its effect needs an id.`);
  }
  for (const s of m.services) {
    const o = services[s.name];
    if (!o) problems.push(`There is no service called "${s.name}". Set it up first with connect_software or propose_service.`);
    else for (const r of s.requests) if (!o.reads.includes(r) && !o.changes.includes(r)) problems.push(`The service "${s.name}" has no request called "${r}".`);
  }

  /* The code as a whole */
  const list = Object.entries(files), all = <K extends "records" | "events" | "reads" | "changes" | "device" | "paths" | "goes" | "does">(k: K) => new Set(list.flatMap(([, f]) => f.info[k]));
  for (const [, f] of list) { problems.push(...f.info.problems); notes.push(...f.info.notes); }
  if (!files[MAIN]) problems.push(`There must be a file called ${MAIN} with the app's main component as its default export.`);
  else if (!files[MAIN].info.exports.includes("default") && files[MAIN].compiled) problems.push(`${MAIN} must have a default export: the app's main component.`);
  const size = list.reduce((a, [, f]) => a + f.source.length, 0); if (size > MAX_ALL) problems.push("All files together are over 1 MB.");
  const reached = new Set<string>(), walk = (n: string) => { if (reached.has(n)) return; reached.add(n); for (const i of files[n]?.info.imports ?? []) { if (i.from[0] !== ".") continue; const to = resolvePath(n, i.from, files); if (!to) { problems.push(`${n}: there is no file for "${i.from}".`); continue; } const ex = files[to].info.exports; if (files[to].compiled && !ex.includes("*")) for (const x of i.names) if (!ex.includes(x)) problems.push(`${n}: ${to} does not export ${x}.`); walk(to); } };
  if (files[MAIN]) walk(MAIN);
  for (const [n] of list) if (!reached.has(n) && files[MAIN]) problems.push(`${n} is never used. Import it, or delete it with write_files.`);

  const used = all("records"), said = all("events"), ev = new Set(m.events.map((e) => e.name));
  for (const t of used) if (!declared.has(t)) problems.push(`The code uses "${t}", but the description file does not list it under data.`);
  for (const t of declared.keys()) if (!used.has(t) && !m.actions.some((a) => a.effect.type === t)) problems.push(`The description file asks for "${t}", but the code never uses it. Remove it: apps should ask only for what they need.`);
  for (const e of said) if (!ev.has(e)) problems.push(`The code announces "${e}", but the description file does not list it under events.`);
  for (const e of ev) if (!said.has(e)) problems.push(`The description file lists the event "${e}", but the code never announces it.`);
  const reads = all("reads"), changes = all("changes"), wanted = new Set(m.services.flatMap((s) => s.requests.map((r) => `${s.name}.${r}`)));
  for (const a of new Set([...reads, ...changes])) { if (!wanted.has(a)) problems.push(`The code uses the service request "${a}", but the description file does not list it under services.`); const [s, r] = a.split("."), o = services[s]; if (!o) continue; if (reads.has(a) && o.changes.includes(r)) problems.push(`"${a}" makes a change, so call it with runAction from a button, never with useService.`); if (changes.has(a) && o.reads.includes(r)) problems.push(`"${a}" only reads, so use useService or askService, not runAction.`); }
  for (const w of wanted) if (!reads.has(w) && !changes.has(w)) problems.push(`The description file asks for the service request "${w}", but the code never uses it.`);
  for (const k of Object.keys(m.service_samples)) if (!wanted.has(k)) problems.push(`service_samples has "${k}", which is not listed under services.`);
  for (const w of wanted) if (reads.has(w) && !(w in m.service_samples)) notes.push(`Add service_samples for "${w}", so the preview has something to show before the software is connected.`);
  const dev = all("device"); for (const part of ["map", "location"] as const) { if (dev.has(part) && !m.device.includes(part)) problems.push(`The code uses the ${part}, so add "${part}" under device.`); if (!dev.has(part) && m.device.includes(part)) problems.push(`"${part}" is listed under device, but the code never uses it.`); }
  const shell = list.some(([, f]) => f.info.shell), paths = [...all("paths")], same = (p: string, g: string) => { const a = p.split("/"), b = g.split("/"); return a.length === b.length && a.every((x, i) => x[0] === ":" || b[i].includes(":x") || x === b[i]); };
  if (shell) { for (const g of all("goes")) if (!paths.some((p) => same(p, g))) problems.push(`The code goes to "${g.replaceAll(":x", "…")}", but no screen has that path.`); for (const s of m.screens) if (!paths.some((p) => same(p, s.path) || p === s.path)) problems.push(`Your plan has the screen "${s.title}" at ${s.path}, but the code has no such screen. Build it.`); }

  /* Is it a whole app, or only the start of one? */
  const thin: string[] = [], does = all("does"), writes = m.data.some((d) => d.access === "write"), most = Math.max(0, ...Object.values(m.samples).map((r) => r.length), ...Object.values(m.service_samples).map((v: any) => (Array.isArray(v) ? v.length : Array.isArray(v?.items) ? v.items.length : 0)));
  if (full) {
    if (!shell || paths.length < 4) thin.push(`It has ${shell ? paths.length : 1} screen${shell && paths.length !== 1 ? "s" : ""}. Use AppShell and give each part of the work its own screen: an overview, a list and a detail screen for every main thing, and settings or reports.`);
    if (!m.screens.length) thin.push("The description file has no screens plan. Write down every screen and what a person can do there, then build all of it.");
    if (shell && !paths.some((p) => p.includes(":")) && !(does.has("opens") && paths.length > 5)) thin.push("Nothing opens. Give each main thing its own detail screen with a path such as /orders/:id, showing everything about it and what can be done with it.");
    if (writes && !(does.has("create") && does.has("update"))) thin.push("People must be able to add and change things, not only look at them.");
    if (writes && !does.has("remove")) thin.push("There is no way to delete or archive anything. Add it, with confirmAction first.");
    if (!does.has("search")) thin.push("Lists need search. DataTable has it built in.");
    if (!does.has("empty")) thin.push("Say what to do when a list is empty.");
    if (most < 8 && (m.data.length || wanted.size)) thin.push("Give at least 8 realistic, varied samples of each main thing, so the preview looks like real use.");
    if (size < 14_000) thin.push(`All the code together is only ${Math.round(size / 1000)} KB. A complete app of this kind is usually several times larger.`);
  }
  return { problems: [...new Set(problems)], notes: [...new Set(notes)], thin, manifest: m, compiled: problems.length ? "" : bundle(files) };
}
