// The gatekeeper. Every read and write by every app goes through here.
// An app can only ask; what it may touch was approved by a manager.
import { type Env, type Who, type ConnRow, type VersionRow, type AppRow, Problem, all, id, logStatement, one, run, typesFor } from "./db";
import { actFor, changeOf } from "./services";
import { checkConnection, checkRecord, resolve, type Connection, type Data, type Manifest, type TypeDef } from "../shared/model";

interface Grant { type: string; access: string; worker: string; revoked: number }
interface Rec { id: string; type: string; data: string; created: number; updated: number }
const show = (r: Rec) => ({ ...JSON.parse(r.data), id: r.id, created_at: r.created });

export async function live(env: Env, ws: string, appId: string) {
  const app = await one<AppRow>(env, `SELECT * FROM apps WHERE id=? AND workspace_id=?`, appId, ws);
  const v = app?.live ? await one<VersionRow>(env, `SELECT * FROM versions WHERE id=?`, app.live) : null;
  return app && v ? { app, version: v, manifest: JSON.parse(v.manifest) as Manifest } : null;
}

export async function gate(env: Env, who: Who, body: any, origin = "") {
  const a = await live(env, who.workspaceId, String(body.app));
  if (!a) throw new Problem("This app is not in use.", 404);
  const types = await typesFor(env, who.workspaceId), type = String(body.type ?? "");
  const refuse = async (why: string) => {
    await logStatement(env, who.workspaceId, who.name, a.app.name, `Blocked: ${why}`, false).run();
    throw new Problem(why, 403);
  };
  if (body.op === "announce") return announce(env, who, a, body, types, refuse, origin);

  const g = await one<Grant>(env, `SELECT type, access, worker, revoked FROM grants WHERE app_id=? AND type=?`, a.app.id, type);
  const need = body.op === "list" ? "read" : "write", label = types[type]?.label ?? type;
  if (!g || g.revoked || (need === "write" && g.access !== "write")) return refuse(`${a.app.name} does not have permission to ${need === "read" ? "see" : "change"} ${label}`);
  if (who.role === "worker" && (g.worker === "none" || (need === "write" && g.worker !== "write"))) return refuse(`Workers cannot ${need === "read" ? "see" : "change"} ${label} in ${a.app.name}`);

  const ws = who.workspaceId, now = Date.now();
  if (body.op === "list") {
    const before = /^(\d+)\.([a-z0-9]+)$/.exec(String(body.before ?? ""));
    const rows = await all<Rec>(env, `SELECT id, type, data, created, updated FROM records WHERE workspace_id=?1 AND type=?2 AND deleted=0 AND (?3 IS NULL OR created<?3 OR (created=?3 AND id<?4)) ORDER BY created DESC, id DESC LIMIT 1000`, ws, type, before ? Number(before[1]) : null, before?.[2] ?? "");
    const last = rows.length === 1000 ? rows[999] : null;
    return { items: rows.map(show), next: last ? `${last.created}.${last.id}` : undefined };
  }
  if (body.op === "create") {
    const data = clean(body.data), p = checkRecord(types[type], type, data);
    if (p) throw new Problem(p);
    const r = { id: id(), type, data: JSON.stringify(data), created: now, updated: now };
    await env.DB.batch([insert(env, ws, r), logStatement(env, ws, who.name, a.app.name, `Added to ${label}`)]);
    return { item: show(r) };
  }
  if (body.op === "create_many") {
    if (!Array.isArray(body.rows) || !body.rows.length || body.rows.length > 50) throw new Problem("Send between 1 and 50 records at a time.");
    const rows = body.rows.map((d: unknown, i: number) => { const data = clean(d), p = checkRecord(types[type], type, data); if (p) throw new Problem(`Row ${i + 1}: ${p}`); return insert(env, ws, { id: id(), type, data: JSON.stringify(data), created: now - i, updated: now }); });
    await env.DB.batch([...rows, logStatement(env, ws, who.name, a.app.name, `Added ${rows.length} to ${label}`)]); return {};
  }
  const r = await one<Rec>(env, `SELECT id, type, data, created, updated FROM records WHERE id=? AND workspace_id=? AND type=? AND deleted=0`, String(body.id), ws, type);
  if (!r) throw new Problem("That record no longer exists.", 404);
  if (body.op === "update") {
    const data = { ...JSON.parse(r.data), ...clean(body.data) }, p = checkRecord(types[type], type, data);
    if (p) throw new Problem(p);
    r.data = JSON.stringify(data);
    await env.DB.batch([save(env, ws, r, now), logStatement(env, ws, who.name, a.app.name, `Changed ${label}`)]);
    return { item: show(r) };
  }
  if (body.op === "remove") {
    await env.DB.batch([env.DB.prepare(`UPDATE records SET deleted=1, updated=? WHERE id=? AND workspace_id=?`).bind(now, r.id, ws), logStatement(env, ws, who.name, a.app.name, `Removed from ${label}`)]);
    return {};
  }
  throw new Problem("Unknown request.");
}

const clean = (d: unknown): Data => {
  if (!d || typeof d !== "object" || Array.isArray(d)) throw new Problem("A record must be an object.");
  const { id: _i, created_at: _c, ...rest } = d as Data;
  return rest;
};
const insert = (env: Env, ws: string, r: Rec) => env.DB.prepare(`INSERT INTO records (id, workspace_id, type, data, created, updated) VALUES (?,?,?,?,?,?)`).bind(r.id, ws, r.type, r.data, r.created, r.updated);
const save = (env: Env, ws: string, r: Rec, now: number) => env.DB.prepare(`UPDATE records SET data=?, updated=? WHERE id=? AND workspace_id=?`).bind(r.data, now, r.id, ws);

async function announce(env: Env, who: Who, a: { app: AppRow; manifest: Manifest }, body: any, types: Record<string, TypeDef>, refuse: (w: string) => Promise<never>, origin: string) {
  const ev = a.manifest.events.find((e) => e.name === body.event);
  if (!ev) return refuse(`${a.app.name} announced something it never declared`);
  // A worker may only trigger connections from an app a manager opened to workers.
  if (who.role === "worker" && !(await one(env, `SELECT 1 FROM grants WHERE app_id=? AND worker='write' AND revoked=0`, a.app.id))) return refuse(`Workers cannot use ${a.app.name}`);
  const key = String(body.key ?? "");
  if (!key || key.length > 100) throw new Problem("announce needs a short key, such as the record id.");
  const ws = who.workspaceId, conns = await all<ConnRow>(env, `SELECT * FROM connections WHERE workspace_id=? AND from_app=? AND event=? AND status='active'`, ws, a.app.id, ev.name);
  let ran = 0;
  for (const c of conns.filter((x) => x.to_app.startsWith("software:"))) {
    const name = c.to_app.slice(9), key2 = [c.id, key];
    // The mark comes first: for the outside world, doing something twice is worse than trying again by hand.
    if (!(await run(env, `INSERT OR IGNORE INTO runs VALUES (?,?,?)`, ...key2, Date.now())).meta.changes) continue;
    try {
      const m = JSON.parse(c.mapping), src = clean(body.payload ?? {}), params = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v === "string" ? (/^\$\w+$/.test(v) ? src[v.slice(1)] : v.replace(/\$\{(\w+)\}/g, (_, n) => String(src[n] ?? ""))) : v]).filter(([, v]) => v !== undefined));
      await actFor(env, who, name, c.action, params, a.app.name, origin); await run(env, `UPDATE connections SET last_run=?, reason=NULL WHERE id=?`, Date.now(), c.id); ran++;
    } catch (err) {
      const why = err instanceof Problem ? err.message : "It could not be done."; if (!(err instanceof Problem)) console.error(err);
      await env.DB.batch([...(/may still have happened/.test(why) ? [] : [env.DB.prepare(`DELETE FROM runs WHERE connection_id=? AND key=?`).bind(...key2)]), env.DB.prepare(`UPDATE connections SET reason=? WHERE id=?`).bind(`Last attempt failed: ${why}`, c.id), logStatement(env, ws, who.name, `${a.app.name} to ${name}`, `Failed: ${why}`, false)]);
    }
  }
  for (const c of conns.filter((x) => !x.to_app.startsWith("software:"))) {
    const to = await live(env, ws, c.to_app), spec: Connection = { event: c.event, action: c.action, mapping: JSON.parse(c.mapping) };
    try {
      if (await one(env, `SELECT 1 FROM runs WHERE connection_id=? AND key=?`, c.id, key)) continue; // already done: never count a job twice
      if (!to) throw new Error("The receiving app is not in use.");
      const g = await one<Grant>(env, `SELECT type, access, worker, revoked FROM grants WHERE app_id=? AND type=?`, c.to_app, to.manifest.actions.find((x) => x.name === c.action)?.effect.type ?? "");
      if (!g || g.revoked || g.access !== "write") throw new Error("The receiving app no longer has permission to make this change.");
      const e = resolve(spec, to.manifest, clean(body.payload)), now = Date.now();
      let change: D1PreparedStatement;
      if (e.op === "create") {
        const p = checkRecord(types[e.type], e.type, e.values); if (p) throw new Error(p);
        change = insert(env, ws, { id: id(), type: e.type, data: JSON.stringify(e.values), created: now, updated: now });
      } else {
        const r = await one<Rec>(env, `SELECT id, type, data, created, updated FROM records WHERE id=? AND workspace_id=? AND type=? AND deleted=0`, e.id, ws, e.type);
        if (!r) throw new Error(`The ${e.type} record it should change was not found.`);
        const data = { ...JSON.parse(r.data), ...e.values };
        if (e.append) data[e.append.field] = [...(Array.isArray(data[e.append.field]) ? data[e.append.field] : []), e.append.item];
        const p = checkRecord(types[e.type], e.type, data); if (p) throw new Error(p);
        change = save(env, ws, { ...r, data: JSON.stringify(data) }, now);
      }
      // One transaction: the change and the "already done" mark succeed or fail together.
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO runs VALUES (?,?,?)`).bind(c.id, key, now), change,
        env.DB.prepare(`UPDATE connections SET last_run=?, reason=NULL WHERE id=?`).bind(now, c.id),
        logStatement(env, ws, who.name, `${a.app.name} to ${to.app.name}`, c.description),
      ]);
      ran++;
    } catch (err) {
      const why = (err as Error).message;
      if (/UNIQUE constraint/.test(why)) continue; // the same event arrived twice at once
      await env.DB.batch([
        env.DB.prepare(`UPDATE connections SET reason=? WHERE id=?`).bind(`Last attempt failed: ${why}`, c.id),
        logStatement(env, ws, who.name, `${a.app.name} to ${to?.app.name ?? "?"}`, `Failed: ${why}`, false),
      ]);
    }
  }
  return { ran };
}

/** Runs after any app changes. A connection that no longer fits is paused, never guessed at. */
export async function recheck(env: Env, ws: string, appId: string) {
  const conns = await all<ConnRow>(env, `SELECT * FROM connections WHERE workspace_id=? AND (from_app=? OR to_app=?) AND status IN ('active','pending')`, ws, appId, appId);
  if (!conns.length) return [];
  const types = await typesFor(env, ws), broken: string[] = [];
  for (const c of conns) {
    const p = await problemWith(env, ws, c, types);
    if (!p) continue;
    broken.push(c.description);
    await run(env, `UPDATE connections SET status=CASE status WHEN 'active' THEN 'paused' ELSE 'removed' END, reason=? WHERE id=?`, p, c.id);
    await logStatement(env, ws, "Gatekeeper", "Connections", `Paused "${c.description}": ${p}`, false).run();
  }
  return broken;
}
export async function problemWith(env: Env, ws: string, c: Pick<ConnRow, "from_app" | "to_app" | "event" | "action" | "mapping">, types?: Record<string, TypeDef>) {
  if (c.to_app.startsWith("software:")) {
    const f = await live(env, ws, c.from_app), ev = f?.manifest.events.find((e) => e.name === c.event), r = await changeOf(env, ws, c.to_app.slice(9), c.action), m = JSON.parse(c.mapping) as Record<string, unknown>;
    if (!ev) return "The sending app does not announce this."; if (r.problem) return r.problem;
    for (const v of Object.values(m)) for (const n of typeof v === "string" ? [...v.matchAll(/^\$(\w+)$|\$\{(\w+)\}/g)].map((x) => x[1] ?? x[2]) : []) if (!ev.fields[n]) return `"${c.event}" does not include "${n}".`;
    if (r.service!.kind === "http") { for (const k of Object.keys(m)) if (!r.request!.params[k]) return `"${c.action}" has no input called "${k}".`; for (const [k, p] of Object.entries(r.request!.params)) { const v = m[k]; if (!p.optional && (v === undefined || (typeof v === "string" && /^\$\w+$/.test(v) && ev.fields[v.slice(1)].endsWith("?")))) return `"${c.action}" always needs a value for "${k}".`; } }
    else for (const k of ((r.request!.schema as any)?.input?.required ?? []) as string[]) if (!(k in m)) return `"${c.action}" needs "${k}".`;
    return null;
  }
  const [f, t] = [await live(env, ws, c.from_app), await live(env, ws, c.to_app)];
  return checkConnection({ event: c.event, action: c.action, mapping: JSON.parse(c.mapping) }, f?.manifest ?? null, t?.manifest ?? null, types ?? (await typesFor(env, ws))).problem;
}
