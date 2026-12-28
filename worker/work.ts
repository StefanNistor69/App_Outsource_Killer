// The workbench: the files Claude is writing, before they become a version the person can try.
import { type AppRow, type Env, type VersionRow, Problem, all, id, one, run } from "./db";
import { type Files, type Info, MAIN, MAX_FILES, compileFile, goodPath } from "./check";

interface Work { app_id: string; workspace_id: string; name: string | null; manifest: string | null; base: string | null; dirty: number; updated: number }
interface FileRow { path: string; source: string; compiled: string; info: string }
const newest = (env: Env, app: string) => one<VersionRow>(env, `SELECT * FROM versions WHERE app_id=? ORDER BY status IN ('draft','live') DESC, n DESC`, app);
export async function filesOf(env: Env, v: VersionRow): Promise<Record<string, string>> {
  const rows = await all<{ path: string; source: string }>(env, `SELECT path, source FROM version_files WHERE version_id=? ORDER BY path`, v.id);
  return rows.length ? Object.fromEntries(rows.map((r) => [r.path, r.source])) : { [MAIN]: v.source };
}
const put = (env: Env, app: string, path: string, source: string) => { const c = compileFile(path, source); return { c, sql: env.DB.prepare(`INSERT INTO work_files VALUES (?,?,?,?,?) ON CONFLICT(app_id, path) DO UPDATE SET source=excluded.source, compiled=excluded.compiled, info=excluded.info`).bind(app, path, source, c.compiled, JSON.stringify(c.info)) }; };

/** The open workbench of an app. An existing app starts from its newest version. */
export async function openWork(env: Env, ws: string, app?: string, name?: string): Promise<Work> {
  if (app) {
    const w = await one<Work>(env, `SELECT * FROM work WHERE app_id=? AND workspace_id=?`, app, ws), a = await one<AppRow>(env, `SELECT * FROM apps WHERE id=? AND workspace_id=?`, app, ws);
    if (!a) { if (w) return w; throw new Problem("There is no app with that id. Leave app_id out to start a new app."); }
    const v = (await newest(env, app))!; if (w && (w.dirty || w.base === v.id)) return w;
    const files = await filesOf(env, v), now = Date.now();
    await env.DB.batch([env.DB.prepare(`DELETE FROM work_files WHERE app_id=?`).bind(app), ...Object.entries(files).map(([p, s]) => put(env, app, p, s).sql), env.DB.prepare(`INSERT INTO work VALUES (?,?,?,?,?,0,?) ON CONFLICT(app_id) DO UPDATE SET manifest=excluded.manifest, base=excluded.base, dirty=0, updated=excluded.updated`).bind(app, ws, a.name, v.manifest, v.id, now)]);
    return { app_id: app, workspace_id: ws, name: a.name, manifest: v.manifest, base: v.id, dirty: 0, updated: now };
  }
  const now = Date.now(), old = await all<{ app_id: string }>(env, `SELECT app_id FROM work WHERE workspace_id=? AND base IS NULL ORDER BY updated DESC LIMIT -1 OFFSET 20`, ws);
  const w: Work = { app_id: id(), workspace_id: ws, name: name ?? null, manifest: null, base: null, dirty: 1, updated: now };
  await env.DB.batch([...old.flatMap((o) => ["work", "work_files"].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE app_id=?`).bind(o.app_id))), env.DB.prepare(`INSERT INTO work VALUES (?,?,?,NULL,NULL,1,?)`).bind(w.app_id, ws, w.name, now)]);
  return w;
}
export async function workFiles(env: Env, app: string): Promise<Files> {
  return Object.fromEntries((await all<FileRow>(env, `SELECT path, source, compiled, info FROM work_files WHERE app_id=? ORDER BY path`, app)).map((r) => [r.path, { source: r.source, compiled: r.compiled, info: JSON.parse(r.info) as Info }]));
}
const summary = async (env: Env, app: string) => (await all<{ path: string; n: number }>(env, `SELECT path, LENGTH(source) AS n FROM work_files WHERE app_id=? ORDER BY path`, app)).map((f) => `${f.path} (${(f.n / 1000).toFixed(1)} KB)`);

export async function writeFiles(env: Env, ws: string, a: { app_id?: string; name?: string; files?: { path: string; content: string }[]; remove?: string[] }) {
  const files = a.files ?? [], bad = files.map((f) => f.path).filter((p) => !goodPath(p)); if (bad.length) throw new Problem(`Use file names such as App.tsx or screens/Orders.tsx, not ${bad.join(", ")}.`);
  const w = await openWork(env, ws, a.app_id, a.name), made = files.map((f) => put(env, w.app_id, f.path, f.content));
  await env.DB.batch([...(a.remove ?? []).map((p) => env.DB.prepare(`DELETE FROM work_files WHERE app_id=? AND path=?`).bind(w.app_id, p)), ...made.map((m) => m.sql), env.DB.prepare(`UPDATE work SET dirty=1, updated=? WHERE app_id=?`).bind(Date.now(), w.app_id)]);
  const list = await summary(env, w.app_id); if (list.length > MAX_FILES) throw new Problem(`An app can have at most ${MAX_FILES} files.`);
  const problems = made.flatMap((m) => m.c.info.problems);
  return { app_id: w.app_id, files: list, ...(problems.length ? { fix_these: problems } : {}), next: "Keep writing until every screen in your plan exists, then call save_app with this app_id. Nothing is shown to the person before that." };
}
export async function editFile(env: Env, ws: string, a: { app_id: string; path: string; changes: { old: string; new: string }[] }) {
  const w = await openWork(env, ws, a.app_id), f = await one<{ source: string }>(env, `SELECT source FROM work_files WHERE app_id=? AND path=?`, w.app_id, a.path); if (!f) throw new Problem(`There is no file called ${a.path}.`);
  let s = f.source;
  for (const [i, c] of a.changes.entries()) { const n = c.old ? s.split(c.old).length - 1 : 0; if (n !== 1) throw new Problem(`Change ${i + 1}: that text appears ${n} times in ${a.path}. It must appear exactly once. Nothing was changed.`); const at = s.indexOf(c.old); s = s.slice(0, at) + c.new + s.slice(at + c.old.length); }
  return writeFiles(env, ws, { app_id: w.app_id, files: [{ path: a.path, content: s }] });
}
export async function readWork(env: Env, ws: string, app: string, want?: string[]) {
  const w = await openWork(env, ws, app), files = await workFiles(env, app), total = Object.values(files).reduce((n, f) => n + f.source.length, 0), pick = want ?? (total <= 60_000 ? Object.keys(files) : [MAIN]);
  for (const p of pick) if (!files[p]) throw new Problem(`There is no file called ${p}.`);
  return { unsaved_changes: !!w.dirty, description_file: w.manifest ? JSON.parse(w.manifest) : undefined, all_files: await summary(env, app), files: Object.fromEntries(pick.map((p) => [p, files[p].source])), note: pick.length < Object.keys(files).length ? "Ask for the other files you need by name." : undefined };
}
/** After a version is saved, the workbench is clean and starts from it. */
export const settle = (env: Env, ws: string, app: string, name: string, version: string, manifest: string, files: Files) => [
  env.DB.prepare(`INSERT INTO work VALUES (?1,?2,?3,?4,?5,0,?6) ON CONFLICT(app_id) DO UPDATE SET name=?3, manifest=?4, base=?5, dirty=0, updated=?6`).bind(app, ws, name, manifest, version, Date.now()),
  ...Object.entries(files).map(([p, f]) => env.DB.prepare(`INSERT INTO version_files VALUES (?,?,?)`).bind(version, p, f.source)),
];
