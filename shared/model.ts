// The shared language of the ecosystem: record types, description files, and
// the plain-code engine that runs connections. Used by the server, and by the
// home for previews, so both follow exactly the same rules.
import { z } from "zod";

/** Raise this when open copies of the home must reload, or when icons must be drawn again. */
export const CLIENT = 6;

export type Kind = string; // "text", "number?", "ref:customer", ... A trailing ? means optional.
export type Fields = Record<string, Kind>;
export interface TypeDef { label: string; fields: Fields }
export type Data = Record<string, unknown>;

export const VOCABULARY: Record<string, TypeDef> = {
  person: { label: "People", fields: { name: "text", role: "text?", phone: "text?", rate: "number?", user_id: "text?" } },
  customer: { label: "Customers", fields: { name: "text", phone: "text?", email: "text?", address: "text?", notes: "text?", history: "list?" } },
  job: { label: "Jobs", fields: { title: "text", customer_id: "ref:customer?", person_id: "ref:person?", date: "date?", status: "text?", hours: "number?", notes: "text?", photo: "image?" } },
  time_entry: { label: "Hours worked", fields: { person_id: "ref:person", date: "date", hours: "number", note: "text?", job_id: "ref:job?" } },
  meal: { label: "Meals", fields: { name: "text", date: "date", calories: "number?", protein: "number?", notes: "text?" } },
  product: { label: "Products", fields: { name: "text", sku: "text?", price: "number?", cost: "number?", stock: "number?", low_stock: "number?", category: "text?", status: "text?", description: "text?", image: "image?", image_url: "text?", supplier_id: "ref:supplier?" } },
  order: { label: "Orders", fields: { number: "text?", customer_id: "ref:customer?", customer_name: "text?", date: "date", status: "text?", payment: "text?", total: "number?", items: "list?", address: "text?", notes: "text?" } },
  supplier: { label: "Suppliers", fields: { name: "text", email: "text?", phone: "text?", address: "text?", notes: "text?" } },
  task: { label: "Tasks", fields: { title: "text", due: "date?", status: "text?", priority: "text?", person_id: "ref:person?", notes: "text?" } },
  expense: { label: "Expenses", fields: { title: "text", amount: "number", date: "date", category: "text?", notes: "text?", receipt: "image?" } },
  invoice: { label: "Invoices", fields: { number: "text", customer_id: "ref:customer?", date: "date", due: "date?", status: "text?", total: "number?", items: "list?", notes: "text?" } },
  place: { label: "Places", fields: { name: "text", lat: "number", lng: "number", kind: "text?", address: "text?", notes: "text?" } },
  workout: { label: "Workouts", fields: { name: "text", date: "date", minutes: "number?", intensity: "text?", notes: "text?" } },
};

const name = z.string().regex(/^[a-z][a-z0-9_]{1,30}$/, "use lowercase letters, digits and _");
const eventName = z.string().regex(/^[a-z][a-z0-9_]{1,30}\.[a-z][a-z0-9_]{1,30}$/, 'use the form "job.completed"');
const kind = z.string().regex(/^(text|number|boolean|date|image|list|ref:[a-z][a-z0-9_]{1,30})\??$/,
  "use text, number, boolean, date, image, list or ref:<type>, with ? at the end if optional");
const fields = z.record(name, kind);
const value = z.union([z.string().max(2000), z.number(), z.boolean()]);

export const Effect = z.object({
  op: z.enum(["create", "update"]),
  type: name,
  id: z.string().optional().describe('For update: which record, e.g. "$customer_id"'),
  values: z.record(name, value).default({}).describe('Field values. "$x" is replaced by the input named x.'),
  append: z.object({ field: name, item: z.record(name, value) }).optional().describe("For update: add an item to a list field"),
});

export const Manifest = z.object({
  summary: z.string().min(5).max(300),
  rules: z.array(z.string().max(300)).max(40).default([]),
  data: z.array(z.object({
    type: name,
    access: z.enum(["read", "write"]),
    worker: z.enum(["none", "read", "write"]).default("none"),
    why: z.string().min(3).max(200),
  })).max(40),
  custom_types: z.array(z.object({ name, label: z.string().min(1).max(40), fields })).max(30).default([]),
  events: z.array(z.object({ name: eventName, description: z.string().max(200), fields })).max(25).default([]),
  actions: z.array(z.object({ name, description: z.string().max(200), input: fields, effect: Effect })).max(25).default([]),
  services: z.array(z.object({ name, requests: z.array(z.string().regex(/^[a-z][a-z0-9_]{1,59}$/)).min(1).max(60), worker: z.boolean().default(false).describe("Workers may read"), worker_changes: z.boolean().default(false).describe("Workers may also make changes"), why: z.string().min(3).max(200) })).max(10).default([]),
  device: z.array(z.enum(["location", "map"])).max(2).default([]),
  samples: z.record(name, z.array(z.record(z.string(), z.unknown())).max(80)).default({}),
  service_samples: z.record(z.string().regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/, "use service.request"), z.unknown()).default({}).describe("What a request answers, in the same shape the app gets it. Shown in the preview while the software is not connected"),
  screens: z.array(z.object({ path: z.string().max(80), title: z.string().max(60), does: z.string().max(300) })).max(60).default([]).describe("Your plan: every screen and what a person can do there"),
});
export type Manifest = z.infer<typeof Manifest>;

const base = (k: Kind) => k.replace(/\?$/, "");
const optional = (k: Kind) => k.endsWith("?");
export const MAX_RECORD = 600_000;

function fits(k: string, v: unknown): boolean {
  switch (base(k)) {
    case "text": return typeof v === "string";
    case "number": return typeof v === "number" && Number.isFinite(v);
    case "boolean": return typeof v === "boolean";
    case "date": return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
    case "image": return typeof v === "string" && (v === "" || /^data:image\/(jpeg|png|webp);base64,/.test(v));
    case "list": return Array.isArray(v);
    default: return typeof v === "string"; // ref
  }
}

/** Returns a problem in plain words, or null when the record is fine. */
export function checkRecord(def: TypeDef | undefined, type: string, data: Data, partial = false): string | null {
  if (!def) return `There is no record type called "${type}".`;
  if (JSON.stringify(data).length > MAX_RECORD) return "This record is too large. Use a smaller photo.";
  for (const [f, k] of Object.entries(def.fields)) {
    const v = data[f];
    if (v === undefined || v === null || (v === "" && base(k) !== "text")) {
      if (!optional(k) && !(partial && v === undefined)) return `"${type}" needs a value for "${f}".`;
      continue;
    }
    if (!fits(k, v)) return `"${f}" in "${type}" must be ${base(k) === "date" ? "a date like 2026-12-28" : base(k)}.`;
    if (!optional(k) && v === "") return `"${type}" needs a value for "${f}".`;
  }
  // Apps may add fields the vocabulary does not know about, within reason.
  for (const f of Object.keys(data)) if (!(f in def.fields) && !/^[a-z][a-z0-9_]{0,30}$/.test(f)) return `"${f}" is not a valid field name.`;
  return null;
}

export interface Connection { event: string; action: string; mapping: Record<string, string | number | boolean> }

const fill = (v: unknown, src: Data) => (typeof v === "string" && v.startsWith("$") ? src[v.slice(1)] : v);
const fillAll = (o: Data, src: Data) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fill(v, src)]).filter(([, v]) => v !== undefined && v !== null)) as Data;

export interface ReadyEffect { op: "create" | "update"; type: string; id?: string; values: Data; append?: { field: string; item: Data } }

/** Event payload -> action input -> exact change to make. Deterministic, no AI. */
export function resolve(conn: Connection, target: Manifest, payload: Data): ReadyEffect {
  const action = target.actions.find((a) => a.name === conn.action);
  if (!action) throw new Error(`The receiving app no longer has the action "${conn.action}".`);
  const input = fillAll(conn.mapping, payload);
  for (const [f, k] of Object.entries(action.input)) {
    if (input[f] === undefined) { if (!optional(k)) throw new Error(`"${f}" was missing.`); }
    else if (!fits(k, input[f])) throw new Error(`"${f}" should be ${base(k)}.`);
  }
  const e = action.effect;
  const id = e.id ? (fill(e.id, input) as string | undefined) : undefined;
  if (e.op === "update" && !id) throw new Error("It does not say which record to change.");
  return { op: e.op, type: e.type, id, values: fillAll(e.values, input), append: e.append && { field: e.append.field, item: fillAll(e.append.item, input) } };
}

export function sampleFor(f: Fields): Data {
  const s: Record<string, unknown> = { text: "Example", number: 2, boolean: true, date: "2026-01-15", list: [], image: "data:image/png;base64,AAAA" };
  return Object.fromEntries(Object.entries(f).map(([n, k]) => [n, base(k).startsWith("ref:") ? `sample-${base(k).slice(4)}` : s[base(k)]]));
}

/** Checks a connection against both description files and does a dry run. */
export function checkConnection(conn: Connection, from: Manifest | null, to: Manifest | null, types: Record<string, TypeDef>): { problem: string | null; example?: ReadyEffect } {
  if (!from || !to) return { problem: "One of the apps is not in use." };
  const ev = from.events.find((e) => e.name === conn.event);
  if (!ev) return { problem: `The sending app does not announce "${conn.event}".` };
  const act = to.actions.find((a) => a.name === conn.action);
  if (!act) return { problem: `The receiving app does not accept "${conn.action}".` };
  for (const k of Object.keys(conn.mapping)) if (!(k in act.input)) return { problem: `"${conn.action}" has no input called "${k}".` };
  for (const [f, k] of Object.entries(act.input)) {
    const m = conn.mapping[f];
    if (m === undefined) { if (!optional(k)) return { problem: `"${conn.action}" needs a value for "${f}".` }; continue; }
    if (typeof m === "string" && m.startsWith("$")) {
      const src = ev.fields[m.slice(1)];
      if (!src) return { problem: `"${conn.event}" does not include "${m.slice(1)}".` };
      if (base(src) !== base(k) && !(base(k) === "text" && base(src) === "date")) return { problem: `"${m.slice(1)}" is ${base(src)}, but "${f}" expects ${base(k)}.` };
      if (optional(src) && !optional(k)) return { problem: `"${m.slice(1)}" can be empty, but "${f}" always needs a value.` };
    } else if (!fits(k, m)) return { problem: `The fixed value for "${f}" should be ${base(k)}.` };
  }
  const grant = to.data.find((d) => d.type === act.effect.type);
  if (grant?.access !== "write") return { problem: `The receiving app may not change "${act.effect.type}".` };
  try {
    const example = resolve(conn, to, sampleFor(ev.fields));
    const problem = checkRecord(types[example.type], example.type, example.values, example.op === "update");
    return { problem, example };
  } catch (e) { return { problem: (e as Error).message }; }
}
