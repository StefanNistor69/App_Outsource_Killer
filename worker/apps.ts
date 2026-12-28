import { type AppRow, type Env, type VersionRow, type Who, Problem, all, id, logStatement, one, run, typesFor } from "./db";
import { CLIENT, VOCABULARY, type Manifest } from "../shared/model";
import { checkApp } from "./check";
import { openWork, settle, workFiles, writeFiles } from "./work";
import { live, recheck } from "./gate";
import { cleanIcon, iconStatement } from "./icons";
import { allowWithApp, isOperator, offered, servicesFor } from "./services";

export interface Draft { app_id?: string; name: string; icon: string; code?: string; description_file?: unknown; note?: string; icon_svg?: string; small?: boolean }
export async function saveDraft(env: Env, ws: string, a: Draft) {
  let app: AppRow | null = null, workId = a.app_id;
  if (a.app_id && !(app = await one<AppRow>(env, `SELECT * FROM apps WHERE id=? AND workspace_id=?`, a.app_id, ws)) && !(await one(env, `SELECT 1 FROM work WHERE app_id=? AND workspace_id=?`, a.app_id, ws))) throw new Problem("There is no app with that id. Leave app_id out to create a new app.");
  if (a.code) { // a small app sent whole: it replaces every file there was
    const had = workId ? Object.keys(await workFiles(env, workId)).filter((p) => p !== "App.tsx") : [];
    workId = (await writeFiles(env, ws, { app_id: workId, name: a.name, files: [{ path: "App.tsx", content: a.code }], remove: had })).app_id;
  }
  if (!workId) throw new Problem("Write the files first with write_files, or send code for a small app.");
  const work = await openWork(env, ws, workId), files = await workFiles(env, workId);
  if (a.description_file) await run(env, `UPDATE work SET manifest=? WHERE app_id=?`, JSON.stringify(a.description_file), workId);
  const described = a.description_file ?? (work.manifest ? JSON.parse(work.manifest) : null); if (!described) return { ok: false as const, app_id: workId, problems: ["Send the description_file."], notes: [], thin: [] };
  const own = app ? await all<{ name: string }>(env, `SELECT name FROM types WHERE workspace_id=? AND app_id=?`, ws, app.id) : [];
  const c = checkApp(files, described, await typesFor(env, ws), new Set(own.map((o) => o.name)), await offered(env, ws), !a.small && !app?.live);
  const icon = a.icon_svg ? cleanIcon(a.icon_svg) : null;
  if (icon?.problem) c.problems.push(icon.problem);
  if (c.compiled.length > 1_700_000) c.problems.push("The finished app is too large. Remove what is not needed.");
  if (c.problems.length || c.thin.length || !c.manifest) return { ok: false as const, app_id: workId, problems: c.problems, notes: c.notes, thin: c.thin };
  const now = Date.now(), appId = workId, v = id(), manifest = JSON.stringify(c.manifest);
  if (!app) {
    const { n } = (await one<{ n: number }>(env, `SELECT COUNT(*) AS n FROM apps WHERE workspace_id=?`, ws))!;
    if (n >= 100) throw new Problem("This home already has 100 apps.");
    await run(env, `INSERT INTO apps VALUES (?,?,?,?,NULL,?)`, appId, ws, a.name, a.icon, now);
  }
  await env.DB.batch([
    env.DB.prepare(`UPDATE versions SET status='old' WHERE app_id=? AND status='draft'`).bind(appId),
    env.DB.prepare(`INSERT INTO versions (id, app_id, n, status, name, icon, source, compiled, manifest, note, created) SELECT ?,?,COALESCE(MAX(n),0)+1,'draft',?,?,'',?,?,?,? FROM versions WHERE app_id=?`)
      .bind(v, appId, a.name, a.icon, c.compiled, manifest, a.note || (app ? "Updated" : "First version"), now, appId),
    ...settle(env, ws, appId, a.name, v, manifest, files),
    ...(icon?.svg ? [env.DB.prepare(`INSERT INTO version_icons VALUES (?,?)`).bind(v, icon.svg)] : []),
  ]);
  return { ok: true as const, app_id: appId, version_id: v, notes: c.notes };
}

/** Puts a version into use: the manager's approval of its permissions. Also used for undo. */
export async function publish(env: Env, who: Who, versionId: string, seen: Record<string, string> = {}) {
  const ws = who.workspaceId;
  const v = await one<VersionRow>(env, `SELECT v.* FROM versions v JOIN apps a ON a.id=v.app_id WHERE v.id=? AND a.workspace_id=?`, versionId, ws);
  if (!v) throw new Problem("That version was not found.", 404);
  const m = JSON.parse(v.manifest) as Manifest, known = await typesFor(env, ws), sql = [];
  const own = new Set((await all<{ name: string }>(env, `SELECT name FROM types WHERE workspace_id=? AND app_id=?`, ws, v.app_id)).map((t) => t.name));
  if (v.status === "draft") await allowWithApp(env, who, m.services ?? [], seen);
  for (const t of m.custom_types) {
    if (VOCABULARY[t.name] && !own.has(t.name)) throw new Problem(`"${t.name}" clashes with the shared vocabulary.`);
    // Undo never drops fields that newer records may already use.
    const merged = { ...t.fields, ...Object.fromEntries(Object.entries(known[t.name]?.fields ?? {}).map(([f, k]) => [f, f in t.fields || k.endsWith("?") ? k : `${k}?`])) };
    sql.push(env.DB.prepare(`INSERT INTO types VALUES (?,?,?,?,?) ON CONFLICT(workspace_id, name) DO UPDATE SET label=excluded.label, fields=excluded.fields WHERE app_id=excluded.app_id`).bind(ws, t.name, t.label, JSON.stringify(merged), v.app_id));
  }
  sql.push(
    env.DB.prepare(`DELETE FROM grants WHERE app_id=? AND type NOT IN (SELECT value FROM json_each(?))`).bind(v.app_id, JSON.stringify(m.data.map((d) => d.type))),
    ...m.data.map((d) => env.DB.prepare(`INSERT INTO grants (app_id, type, access, worker) VALUES (?,?,?,?) ON CONFLICT(app_id, type) DO UPDATE SET access=excluded.access, worker=excluded.worker`).bind(v.app_id, d.type, d.access, d.worker)),
    env.DB.prepare(`DELETE FROM service_grants WHERE app_id=? AND service NOT IN (SELECT value FROM json_each(?))`).bind(v.app_id, JSON.stringify((m.services ?? []).map((s) => s.name))),
    ...(m.services ?? []).map((s) => env.DB.prepare(`INSERT INTO service_grants (app_id, service, requests, worker) VALUES (?,?,?,?) ON CONFLICT(app_id, service) DO UPDATE SET requests=excluded.requests, worker=excluded.worker`).bind(v.app_id, s.name, JSON.stringify(s.requests), s.worker ? 1 : 0)),
    env.DB.prepare(`DELETE FROM trusted WHERE app_id=? AND service||'.'||request NOT IN (SELECT value FROM json_each(?))`).bind(v.app_id, JSON.stringify((m.services ?? []).flatMap((s) => s.requests.map((r) => `${s.name}.${r}`)))),
    env.DB.prepare(`UPDATE versions SET status='old' WHERE app_id=? AND status IN ('live','draft') AND n<=?`).bind(v.app_id, v.n),
    env.DB.prepare(`UPDATE versions SET status='old' WHERE app_id=? AND status='live'`).bind(v.app_id),
    env.DB.prepare(`UPDATE versions SET status='live' WHERE id=?`).bind(v.id),
    env.DB.prepare(`UPDATE apps SET live=?, name=?, icon=? WHERE id=?`).bind(v.id, v.name, v.icon, v.app_id),
    logStatement(env, ws, who.name, v.name, `Version ${v.n} put into use`),
  );
  const drawn = await one<{ svg: string }>(env, `SELECT svg FROM version_icons WHERE version_id=?`, v.id);
  if (drawn) sql.push(iconStatement(env, v.app_id, drawn.svg));
  await env.DB.batch(sql);
  return { paused: await recheck(env, ws, v.app_id) };
}

export async function deleteApp(env: Env, who: Who, appId: string) {
  const app = await one<AppRow>(env, `SELECT * FROM apps WHERE id=? AND workspace_id=?`, appId, who.workspaceId);
  if (!app) throw new Problem("That app was not found.", 404);
  await env.DB.batch([
    env.DB.prepare(`UPDATE connections SET status='removed' WHERE workspace_id=? AND (from_app=? OR to_app=?)`).bind(who.workspaceId, appId, appId),
    ...["version_files", "version_reports"].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE version_id IN (SELECT id FROM versions WHERE app_id=?)`).bind(appId)),
    env.DB.prepare(`DELETE FROM version_icons WHERE version_id IN (SELECT id FROM versions WHERE app_id=?)`).bind(appId),
    ...["grants", "service_grants", "versions", "app_icons", "pins", "work", "work_files", "trusted"].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE app_id=?`).bind(appId)),
    env.DB.prepare(`DELETE FROM apps WHERE id=?`).bind(appId),
    logStatement(env, who.workspaceId, who.name, app.name, "App deleted. Its shared data was kept."),
  ]);
}

export async function home(env: Env, who: Who) {
  const ws = who.workspaceId, manager = who.role === "manager";
  const apps = await all<AppRow & { draft: string | null; draft_n: number | null; workers: number; icon_rev: number | null; icon_svg: string | null; draft_svg: string | null; device: string | null }>(env,
    `SELECT a.*, d.id AS draft, d.n AS draft_n, EXISTS(SELECT 1 FROM grants g WHERE g.app_id=a.id AND g.worker<>'none' AND g.revoked=0) OR EXISTS(SELECT 1 FROM service_grants sg WHERE sg.app_id=a.id AND sg.worker=1 AND sg.revoked=0) AS workers, json_extract(lv.manifest, '$.device') AS device, i.rev AS icon_rev, CASE WHEN i.png IS NULL THEN i.svg END AS icon_svg, vi.svg AS draft_svg FROM apps a LEFT JOIN versions lv ON lv.id=a.live LEFT JOIN app_icons i ON i.app_id=a.id LEFT JOIN versions d ON d.app_id=a.id AND d.status='draft' LEFT JOIN version_icons vi ON vi.version_id=d.id WHERE a.workspace_id=? ORDER BY a.created`, ws);
  const connections = manager ? await all(env, `SELECT c.id, c.from_app, c.to_app, c.event, c.action, c.mapping, c.description, c.status, c.reason, c.last_run FROM connections c WHERE c.workspace_id=? AND c.status<>'removed' ORDER BY c.created`, ws) : [];
  return {
    client: CLIENT,
    me: { id: who.userId, name: who.name, role: who.role },
    workspace: (await one<{ name: string }>(env, `SELECT name FROM workspaces WHERE id=?`, ws))!.name,
    apps: manager ? apps : apps.filter((a) => a.live && a.workers).map((a) => ({ ...a, draft: null, draft_svg: null })),
    connections,
    operator: manager && (await isOperator(env, ws)),
    services: manager ? await servicesFor(env, ws) : [],
    cursor: await cursor(env, ws),
  };
}
export const cursor = async (env: Env, ws: string) => (await one<{ c: number | null }>(env, `SELECT MAX(updated) AS c FROM records WHERE workspace_id=?`, ws))?.c ?? 0;

export async function details(env: Env, ws: string, appId: string) {
  const app = await one<AppRow>(env, `SELECT * FROM apps WHERE id=? AND workspace_id=?`, appId, ws);
  if (!app) throw new Problem("That app was not found.", 404);
  const versions = await all<VersionRow>(env, `SELECT id, app_id, n, status, name, icon, manifest, note, opened, error, created FROM versions WHERE app_id=? ORDER BY n DESC LIMIT 30`, appId);
  const types = await typesFor(env, ws);
  return { app, versions: versions.map((v) => ({ ...v, manifest: JSON.parse(v.manifest) })), grants: await all(env, `SELECT type, access, worker, revoked FROM grants WHERE app_id=?`, appId), service_grants: await all(env, `SELECT g.service, g.worker, g.revoked, s.spec, s.next FROM service_grants g LEFT JOIN services s ON s.id=(SELECT x.id FROM services x WHERE x.name=g.service AND (x.workspace_id=?1 OR x.id IN (SELECT service_id FROM library)) ORDER BY x.workspace_id=?1 DESC LIMIT 1) WHERE g.app_id=?2`, ws, appId).then((l: any[]) => l.map((g) => ({ service: g.service, worker: g.worker, revoked: g.revoked, title: g.spec || g.next ? JSON.parse(g.spec ?? g.next).title : g.service }))), types: Object.fromEntries(Object.entries(types).map(([k, t]) => [k, t.label])), defs: types, trusted: await all(env, `SELECT service, request FROM trusted WHERE app_id=?`, appId) };
}
export { live };
