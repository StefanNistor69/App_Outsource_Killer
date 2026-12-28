import { VOCABULARY, type TypeDef, type Fields } from "../shared/model";

export interface Env { DB: D1Database; OAUTH_KV: KVNamespace; ASSETS: Fetcher; SIGNUP_CODE?: string; TEST_UPSTREAM?: string }
export interface Who { userId: string; name: string; workspaceId: string; role: "manager" | "worker" }

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, salt TEXT NOT NULL, pass TEXT NOT NULL, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS members (workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY (workspace_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, workspace_id TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS invites (code TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, role TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, reset INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS apps (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL, icon TEXT NOT NULL, live TEXT, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS versions (id TEXT PRIMARY KEY, app_id TEXT NOT NULL, n INTEGER NOT NULL, status TEXT NOT NULL, name TEXT NOT NULL, icon TEXT NOT NULL, source TEXT NOT NULL, compiled TEXT NOT NULL, manifest TEXT NOT NULL, note TEXT NOT NULL, opened TEXT NOT NULL DEFAULT 'untested', error TEXT, created INTEGER NOT NULL, UNIQUE (app_id, n))`,
  `CREATE TABLE IF NOT EXISTS types (workspace_id TEXT NOT NULL, name TEXT NOT NULL, label TEXT NOT NULL, fields TEXT NOT NULL, app_id TEXT NOT NULL, PRIMARY KEY (workspace_id, name))`,
  `CREATE TABLE IF NOT EXISTS grants (app_id TEXT NOT NULL, type TEXT NOT NULL, access TEXT NOT NULL, worker TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (app_id, type))`,
  `CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS records_type ON records (workspace_id, type, created)`,
  `CREATE INDEX IF NOT EXISTS records_updated ON records (workspace_id, updated)`,
  `CREATE TABLE IF NOT EXISTS connections (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, from_app TEXT NOT NULL, event TEXT NOT NULL, to_app TEXT NOT NULL, action TEXT NOT NULL, mapping TEXT NOT NULL, description TEXT NOT NULL, status TEXT NOT NULL, reason TEXT, last_run INTEGER, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS runs (connection_id TEXT NOT NULL, key TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (connection_id, key))`,
  `CREATE TABLE IF NOT EXISTS log (id INTEGER PRIMARY KEY AUTOINCREMENT, workspace_id TEXT NOT NULL, ts INTEGER NOT NULL, who TEXT NOT NULL, app TEXT NOT NULL, text TEXT NOT NULL, allowed INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS version_icons (version_id TEXT PRIMARY KEY, svg TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS app_icons (app_id TEXT PRIMARY KEY, svg TEXT NOT NULL, png TEXT, rev INTEGER NOT NULL, failed INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS pins (id TEXT PRIMARY KEY, app_id TEXT NOT NULL, user_id TEXT NOT NULL, workspace_id TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS services (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL, rev INTEGER NOT NULL, spec TEXT, next TEXT, key_id TEXT, cipher TEXT, error TEXT, shape TEXT, created INTEGER NOT NULL, UNIQUE (workspace_id, name))`,
  `CREATE TABLE IF NOT EXISTS service_grants (app_id TEXT NOT NULL, service TEXT NOT NULL, requests TEXT NOT NULL, worker INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (app_id, service))`,
  `CREATE TABLE IF NOT EXISTS service_use (service_id TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (service_id, day))`,
  `CREATE TABLE IF NOT EXISTS service_cache (key TEXT PRIMARY KEY, service_id TEXT NOT NULL, body TEXT, fetched INTEGER NOT NULL, until INTEGER NOT NULL, lease INTEGER NOT NULL, error TEXT)`,
  `CREATE TABLE IF NOT EXISTS service_tests (service_id TEXT PRIMARY KEY, seen TEXT NOT NULL, shape TEXT NOT NULL, error TEXT)`,
  `CREATE TABLE IF NOT EXISTS library (service_id TEXT PRIMARY KEY, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS key_links (id TEXT PRIMARY KEY, service_id TEXT NOT NULL, user_id TEXT NOT NULL, seen TEXT NOT NULL, expires INTEGER NOT NULL, tries INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS work (app_id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT, manifest TEXT, base TEXT, dirty INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS work_files (app_id TEXT NOT NULL, path TEXT NOT NULL, source TEXT NOT NULL, compiled TEXT NOT NULL, info TEXT NOT NULL, PRIMARY KEY (app_id, path))`,
  `CREATE TABLE IF NOT EXISTS version_files (version_id TEXT NOT NULL, path TEXT NOT NULL, source TEXT NOT NULL, PRIMARY KEY (version_id, path))`,
  `CREATE TABLE IF NOT EXISTS version_reports (version_id TEXT PRIMARY KEY, report TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS accounts (service_id TEXT PRIMARY KEY, tokens TEXT NOT NULL, expires INTEGER NOT NULL, lease INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS signins (state TEXT PRIMARY KEY, service_id TEXT NOT NULL, user_id TEXT NOT NULL, workspace_id TEXT NOT NULL, seen TEXT NOT NULL, data TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS vendor_apps (id TEXT PRIMARY KEY, name TEXT NOT NULL, spec TEXT NOT NULL, kid TEXT NOT NULL, cipher TEXT NOT NULL, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS trusted (app_id TEXT NOT NULL, service TEXT NOT NULL, request TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (app_id, service, request))`,
  `CREATE INDEX IF NOT EXISTS service_cache_old ON service_cache (service_id, until)`,
  // Icons made before the iPhone centring fix are drawn again, once.
  `CREATE TABLE IF NOT EXISTS upgrades (name TEXT PRIMARY KEY)`,
  `UPDATE app_icons SET png=NULL, rev=rev+1 WHERE NOT EXISTS (SELECT 1 FROM upgrades WHERE name='icons-3')`,
  `INSERT OR IGNORE INTO upgrades VALUES ('icons-3')`,
  `CREATE INDEX IF NOT EXISTS log_ws ON log (workspace_id, id)`,
];
let ready: Promise<unknown> | null = null;
/* Cloudflare's free plan allows 50 database statements for each request, so the tables are only made when this version has not made them yet.
   Raise the number whenever SCHEMA changes. */
const MADE = "schema-7";
async function make(env: Env) {
  if (await env.DB.prepare(`SELECT 1 FROM upgrades WHERE name=?`).bind(MADE).first().catch(() => null)) return;
  await env.DB.batch([...SCHEMA, `INSERT OR IGNORE INTO upgrades VALUES ('${MADE}')`].map((s) => env.DB.prepare(s)));
}
export const prepare = (env: Env) => (ready ??= make(env).catch((e) => { ready = null; throw e; }));

export const id = () => crypto.randomUUID().replaceAll("-", "").slice(0, 20);
export const all = async <T>(env: Env, sql: string, ...a: unknown[]) => (await env.DB.prepare(sql).bind(...a).all<T>()).results;
export const one = <T>(env: Env, sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).first<T>();
export const run = (env: Env, sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).run();

export class Problem extends Error { constructor(message: string, public status = 400) { super(message); } }

export const logStatement = (env: Env, ws: string, who: string, app: string, text: string, allowed = true) =>
  env.DB.prepare(`INSERT INTO log (workspace_id, ts, who, app, text, allowed) VALUES (?,?,?,?,?,?)`).bind(ws, Date.now(), who, app, text.slice(0, 300), allowed ? 1 : 0);

export async function typesFor(env: Env, ws: string): Promise<Record<string, TypeDef>> {
  const custom = await all<{ name: string; label: string; fields: string }>(env, `SELECT name, label, fields FROM types WHERE workspace_id=?`, ws);
  return { ...VOCABULARY, ...Object.fromEntries(custom.map((c) => [c.name, { label: c.label, fields: JSON.parse(c.fields) as Fields }])) };
}

export interface AppRow { id: string; workspace_id: string; name: string; icon: string; live: string | null; created: number }
export interface VersionRow { id: string; app_id: string; n: number; status: string; name: string; icon: string; source: string; compiled: string; manifest: string; note: string; opened: string; error: string | null; created: number }
export interface ConnRow { id: string; workspace_id: string; from_app: string; event: string; to_app: string; action: string; mapping: string; description: string; status: string; reason: string | null; last_run: number | null; created: number }
