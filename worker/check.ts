// Checks run on every version Claude saves, before a person ever sees it.
import { transform } from "sucrase";
import { Manifest, VOCABULARY, checkRecord, type TypeDef } from "../shared/model";

const literals = (src: string, fn: string) => {
  const found = new Set<string>(); let dynamic = false;
  for (const m of src.matchAll(new RegExp(`\\b${fn}\\s*\\(\\s*(?:(["'\`])([\\w.]+)\\1|([^\\s)]))`, "g"))) m[2] ? found.add(m[2]) : (dynamic = true);
  return { found, dynamic };
};

export function checkApp(source: string, input: unknown, known: Record<string, TypeDef>, ownCustom: Set<string>, services: Record<string, string[]> = {}) {
  const problems: string[] = [], notes: string[] = [];
  const parsed = Manifest.safeParse(input);
  if (!parsed.success) return { problems: parsed.error.issues.map((i) => `description file, ${i.path.join(".") || "top level"}: ${i.message}`), notes, manifest: null, compiled: "" };
  const m = parsed.data;

  const types = { ...known };
  for (const t of m.custom_types) {
    if (VOCABULARY[t.name]) problems.push(`"${t.name}" is already in the shared vocabulary. Use it directly instead of redefining it.`);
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
    if (!services[s.name]) problems.push(`There is no service called "${s.name}". Suggest it with propose_service first.`);
    else for (const r of s.requests) if (!services[s.name].includes(r)) problems.push(`The service "${s.name}" has no request called "${r}".`);
  }

  let compiled = "";
  if (source.length > 200_000) problems.push("The code is over 200 KB. Make the app smaller.");
  else try {
    const plain = transform(source, { transforms: ["typescript", "jsx"], jsxRuntime: "classic", production: true, disableESTransforms: true }).code;
    compiled = transform(source, { transforms: ["typescript", "jsx", "imports"], jsxRuntime: "classic", production: true }).code;
    for (const i of compiled.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) if (!["react", "home"].includes(i[1])) problems.push(`Apps can only import from "react" and "home", not "${i[1]}".`);
    if (!/exports\.\s*default\s*=/.test(compiled)) problems.push("The code must have a default export: the app's main component.");
    if (!/import\s+(?:\*\s+as\s+)?React\b/.test(source)) problems.push('Add: import React from "react"');
    const used = literals(plain, "useRecords"), said = literals(plain, "announce");
    if (used.dynamic) problems.push("useRecords needs the record type written out, for example useRecords(\"job\").");
    if (said.dynamic) problems.push("announce needs the event name written out, for example announce(\"job.completed\", ...).");
    for (const t of used.found) if (!declared.has(t)) problems.push(`The code uses "${t}", but the description file does not list it under data.`);
    for (const t of declared.keys()) if (!used.found.has(t) && !m.actions.some((a) => a.effect.type === t)) problems.push(`The description file asks for "${t}", but the code never uses it. Remove it: apps should ask only for what they need.`);
    const ev = new Set(m.events.map((e) => e.name));
    for (const e of said.found) if (!ev.has(e)) problems.push(`The code announces "${e}", but the description file does not list it under events.`);
    for (const e of ev) if (!said.found.has(e)) problems.push(`The description file lists the event "${e}", but the code never announces it.`);
    const asked = new Set<string>(), wanted = new Set(m.services.flatMap((s) => s.requests.map((r) => `${s.name}.${r}`)));
    for (const c of plain.matchAll(/\b(?:useService|askService)\s*\(\s*(?:(["'`])(\w+)\1\s*,\s*(["'`])(\w+)\3)?/g)) c[2] ? asked.add(`${c[2]}.${c[4]}`) : problems.push('useService and askService need the service and request written out, for example useService("weather", "forecast", { city }).');
    for (const a of asked) if (!wanted.has(a)) problems.push(`The code uses the service request "${a}", but the description file does not list it under services.`);
    for (const w of wanted) if (!asked.has(w)) problems.push(`The description file asks for the service request "${w}", but the code never uses it.`);
    for (const [part, word] of [["map", /\bMapView\b/], ["location", /\buseLocation\s*\(/]] as const) {
      if (word.test(plain) && !m.device.includes(part)) problems.push(`The code uses the ${part}, so add "${part}" under device.`);
      if (!word.test(plain) && m.device.includes(part)) problems.push(`"${part}" is listed under device, but the code never uses it.`);
    }
    if (/\b(fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB)\b/.test(plain)) notes.push("Network and browser storage are blocked inside apps. Use useRecords to save data and useService to read from the internet.");
  } catch (e) { problems.push(`The code does not compile: ${(e as Error).message}`); }
  return { problems, notes, manifest: m, compiled };
}
