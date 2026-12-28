import { OAuthProvider, AuthorizationError, CimdFetchError, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { type Env, type Who, Problem, all, id, logStatement, one, prepare, run } from "./db";
import { checkPassword, endSession, makeUser, startSession, token, whoIs } from "./auth";
import { cursor, deleteApp, details, home, publish } from "./apps";
import { gate, problemWith } from "./gate";
import { handleMcp } from "./mcp";
import { act, directory, keyHelp, manageService, picture, signedIn, startFromDirectory, useService } from "./services";
import { clientDocument } from "./accounts";
import { iconFile, pinLink, pinnedPage, savePng } from "./icons";
import type { ConnRow, VersionRow } from "./db";

type FullEnv = Env & { OAUTH_PROVIDER: OAuthHelpers };
const SCOPE = "apps";
const json = (v: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(v, { status, headers: { "Cache-Control": "no-store", ...headers } });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.slice(5), secure = url.protocol === "https:", post = req.method === "POST";
  if (post) {
    // Sandboxed apps have the origin "null", so nothing they send can pass this line.
    if (req.headers.get("origin") !== url.origin) throw new Problem("Request refused.", 403);
    if (!req.headers.get("content-type")?.startsWith("application/json")) throw new Problem("Request refused.", 415);
    if (Number(req.headers.get("content-length") ?? 0) > 900_000) throw new Problem("That is too large.", 413);
  }
  const body: any = post ? await req.json() : {};

  if (post && path === "signup") {
    if (env.SIGNUP_CODE && body.code !== env.SIGNUP_CODE) throw new Problem("That sign-up code is not right.", 403);
    if (!String(body.workspace ?? "").trim()) throw new Problem("Give your home a name.");
    const u = await makeUser(env, String(body.email), String(body.name), String(body.password)), ws = id();
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO workspaces VALUES (?,?,?)`).bind(ws, String(body.workspace).trim().slice(0, 40), Date.now()),
      env.DB.prepare(`INSERT INTO members VALUES (?,?,'manager')`).bind(ws, u),
      personFor(env, ws, u, String(body.name).trim(), "Manager"),
    ]);
    return json({}, 200, { "Set-Cookie": await startSession(env, u, ws, secure) });
  }
  if (post && path === "login") {
    const u = await checkPassword(env, String(body.email), String(body.password), req.headers.get("cf-connecting-ip") ?? "local");
    const m = await one<{ workspace_id: string }>(env, `SELECT workspace_id FROM members WHERE user_id=?`, u);
    if (!m) throw new Problem("You are no longer part of a home. Ask for a new invite.", 403);
    return json({}, 200, { "Set-Cookie": await startSession(env, u, m.workspace_id, secure) });
  }
  if (post && path === "join") {
    const inv = await one<{ workspace_id: string; role: string }>(env, `SELECT * FROM invites WHERE code=? AND expires>?`, String(body.invite), Date.now());
    if (!inv) throw new Problem("This invite has been used or has expired. Ask for a new one.");
    const u = await makeUser(env, String(body.email), String(body.name), String(body.password));
    const used = await run(env, `DELETE FROM invites WHERE code=?`, String(body.invite));
    if (!used.meta.changes) { await run(env, `DELETE FROM users WHERE id=?`, u); throw new Problem("This invite has already been used."); }
    await env.DB.batch([env.DB.prepare(`INSERT INTO members VALUES (?,?,?)`).bind(inv.workspace_id, u, inv.role), personFor(env, inv.workspace_id, u, String(body.name).trim(), inv.role === "manager" ? "Manager" : "Worker")]);
    return json({}, 200, { "Set-Cookie": await startSession(env, u, inv.workspace_id, secure) });
  }
  if (/^key\/[a-f0-9]{48}$/.test(path)) return json(await keyHelp(env, path.slice(4), post ? body : null, url.origin));
  if (path === "setup") return json({ needs_code: !!env.SIGNUP_CODE });
  if (post && path === "logout") { await endSession(env, req); return json({}, 200, { "Set-Cookie": "session=; Path=/; Max-Age=0" }); }

  const who = await whoIs(env, req);
  if (!who) throw new Problem("Sign in first.", 401);
  if (path === "home") return json(await home(env, who));
  if (path === "cursor") return json({ cursor: await cursor(env, who.workspaceId) });
  if (post && path === "gate" && body.op === "service") return json(await useService(env, who, body, url.origin));
  if (post && path === "gate" && body.op === "act") return json(await act(env, who, body, url.origin));
  if (path === "picture") return picture(env, who, url);
  if (post && path === "gate") return json(await gate(env, who, body, url.origin));

  if (post && /^apps\/[a-z0-9]+\/link$/.test(path)) return json({ url: await pinLink(env, who, path.split("/")[1], url.origin) });

  if (who.role !== "manager") throw new Problem("Only managers can do that.", 403);
  const ws = who.workspaceId, [area, key, verb] = path.split("/");
  if (area === "apps" && key && !verb) return json(await details(env, ws, key));
  if (post && area === "apps" && verb === "delete") { await deleteApp(env, who, key); return json({}); }
  if (post && area === "apps" && verb === "icon") { await savePng(env, ws, key, body); return json({}); }
  if (post && area === "apps" && verb === "permission") {
    const r = await run(env, `UPDATE grants SET revoked=? WHERE type=? AND app_id=(SELECT id FROM apps WHERE id=? AND workspace_id=?)`, body.allow ? 0 : 1, String(body.type), key, ws);
    if (!r.meta.changes) throw new Problem("That permission was not found.", 404);
    return json({});
  }
  if (post && area === "apps" && verb === "service") {
    const r = await run(env, `UPDATE service_grants SET revoked=? WHERE service=? AND app_id=(SELECT id FROM apps WHERE id=? AND workspace_id=?)`, body.allow ? 0 : 1, String(body.service), key, ws);
    if (!r.meta.changes) throw new Problem("That permission was not found.", 404);
    return json({});
  }
  if (path === "directory") return json({ list: await directory(env) });
  if (post && path === "connect") return json(await startFromDirectory(env, who, body, url.origin));
  if (post && area === "apps" && verb === "ask-again") { await run(env, `DELETE FROM trusted WHERE app_id=(SELECT id FROM apps WHERE id=? AND workspace_id=?) AND service=? AND request=?`, key, ws, String(body.service), String(body.request)); return json({}); }
  if (post && area === "services" && verb) return json(await manageService(env, who, key, verb, body, url.origin));
  if (post && area === "versions") {
    const v = await one<VersionRow>(env, `SELECT v.* FROM versions v JOIN apps a ON a.id=v.app_id WHERE v.id=? AND a.workspace_id=?`, key, ws);
    if (!v) throw new Problem("That version was not found.", 404);
    if (verb === "opened") { await run(env, `UPDATE versions SET opened=?, error=? WHERE id=?`, body.ok ? "ok" : "failed", body.ok ? null : String(body.error).slice(0, 1000), v.id); return json({}); }
    if (verb === "looked") { await run(env, `INSERT INTO version_reports VALUES (?,?) ON CONFLICT(version_id) DO UPDATE SET report=excluded.report`, v.id, JSON.stringify(Array.isArray(body.screens) ? body.screens.slice(0, 80) : []).slice(0, 20_000)); return json({}); }
    if (verb === "keep") {
      if (v.opened !== "ok") throw new Problem("Open the preview first, so it can be tested.");
      return json(await publish(env, who, v.id, body.seen && typeof body.seen === "object" ? body.seen : {}));
    }
    if (verb === "discard" && v.status === "draft") { await run(env, `UPDATE versions SET status='old' WHERE id=?`, v.id); return json({}); }
  }
  if (post && area === "connections") {
    const c = await one<ConnRow>(env, `SELECT * FROM connections WHERE id=? AND workspace_id=? AND status<>'removed'`, key, ws);
    if (!c) throw new Problem("That connection was not found.", 404);
    const next = { allow: "active", pause: "paused", resume: "active", remove: "removed" }[verb];
    if (!next) throw new Problem("Unknown request.", 404);
    if (next === "active") { const p = await problemWith(env, ws, c); if (p) throw new Problem(`This connection does not work yet: ${p}`); }
    await env.DB.batch([env.DB.prepare(`UPDATE connections SET status=?, reason=NULL WHERE id=?`).bind(next, c.id), logStatement(env, ws, who.name, "Connections", `${{ allow: "Allowed", pause: "Paused", resume: "Resumed", remove: "Removed" }[verb]}: ${c.description}`)]);
    return json({});
  }
  if (path === "log") return json({ log: await all(env, `SELECT id, ts, who, app, text, allowed FROM log WHERE workspace_id=? ORDER BY id DESC LIMIT 100`, ws) });
  if (path === "team") return json({ team: await all(env, `SELECT u.id, u.name, u.email, m.role FROM members m JOIN users u ON u.id=m.user_id WHERE m.workspace_id=? ORDER BY u.name`, ws) });
  if (post && path === "invite") { const code = token(); await run(env, `INSERT INTO invites VALUES (?,?,?,?)`, code, ws, body.role === "manager" ? "manager" : "worker", Date.now() + 7 * 864e5); return json({ link: `${url.origin}/h/join/${code}` }); }
  if (post && area === "team" && verb === "remove") {
    if (key === who.userId) throw new Problem("You cannot remove yourself.");
    await env.DB.batch([env.DB.prepare(`DELETE FROM members WHERE workspace_id=? AND user_id=?`).bind(ws, key), env.DB.prepare(`DELETE FROM sessions WHERE workspace_id=? AND user_id=?`).bind(ws, key)]);
    return json({});
  }
  throw new Problem("Not found.", 404);
}
const personFor = (env: Env, ws: string, user: string, name: string, role: string) =>
  env.DB.prepare(`INSERT INTO records (id, workspace_id, type, data, created, updated) VALUES (?,?,'person',?,?,?)`).bind(id(), ws, JSON.stringify({ name, role, user_id: user }), Date.now(), Date.now());

/** The locked page one app runs in. The CSP header gives it an origin of its own and no network. */
async function sandbox(req: Request, env: Env, url: URL) {
  const who = await whoIs(env, req);
  const v = who && (await one<VersionRow & { live: string }>(env, `SELECT v.*, a.live FROM versions v JOIN apps a ON a.id=v.app_id WHERE v.id=? AND a.workspace_id=?`, url.pathname.slice(5), who.workspaceId));
  if (!v || (who!.role !== "manager" && v.id !== v.live)) return new Response("Not found", { status: 404 });
  const nonce = token(), code = v.compiled.replace(/<(?=\/script|!--)/gi, "\\x3C");
  const csp = [`sandbox allow-scripts allow-forms`, `default-src 'none'`, `script-src 'nonce-${nonce}'`, `style-src 'unsafe-inline'`, `img-src data: blob:`, `connect-src 'none'`, `frame-src 'none'`, `form-action 'none'`, `base-uri 'none'`, `frame-ancestors ${url.origin}`].join("; ");
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${esc(v.name)}</title></head><body><div id="root"></div><script nonce="${nonce}" src="${url.origin}/runtime.js"></script><script nonce="${nonce}">__home.start(function(require,module,exports){${code}\n})</script></body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": csp, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-DNS-Prefetch-Control": "off", "X-Content-Type-Options": "nosniff", "Permissions-Policy": "camera=(), microphone=(), geolocation=()" } });
}

/** Where Claude asks to be let in. */
async function authorize(req: Request, env: FullEnv, url: URL) {
  const page = (title: string, inner: string, headers = new Headers(), status = 200) => {
    headers.set("Content-Type", "text/html; charset=utf-8"); headers.set("Cache-Control", "no-store");
    return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font:17px/1.5 system-ui,sans-serif;color:#17233b;background:#eaf0f6;margin:0;padding:12vh 24px}main{max-width:400px;margin:auto}h1{font-size:28px;line-height:1.15;letter-spacing:-.02em}button,a.b{font:600 17px system-ui;padding:14px 20px;border-radius:10px;border:0;background:#2747d8;color:#fff;margin:8px 8px 0 0;text-decoration:none;display:inline-block}button.q{background:#d3deea;color:#17233b}li{margin:6px 0}</style><main><h1>${title}</h1>${inner}</main></html>`, { status, headers });
  };
  const oauth = env.OAUTH_PROVIDER;
  try {
    const who = await whoIs(env, req);
    if (req.method === "POST") {
      const form = await req.formData(), handle = String(form.get("handle"));
      if (form.get("decision") !== "allow") { const d = await oauth.denyConsent(req, handle); return new Response(null, { status: 302, headers: d.headers }); }
      if (who?.role !== "manager") throw new Problem("Only managers can connect Claude.", 403);
      const ok = await oauth.approveConsent(req, handle, { scope: [SCOPE] });
      const { redirectTo } = await oauth.completeAuthorization({ request: ok.request, userId: who.userId, metadata: {}, scope: [SCOPE], props: { userId: who.userId, workspaceId: who.workspaceId } });
      await logStatement(env, who.workspaceId, who.name, "Claude", "Connected to build apps").run();
      ok.headers.set("Location", redirectTo);
      return new Response(null, { status: 302, headers: ok.headers });
    }
    const request = await oauth.parseAuthRequest(req);
    if (!who) return Response.redirect(`${url.origin}/h/?next=${encodeURIComponent(url.pathname + url.search)}`, 302);
    if (who.role !== "manager") return page("Ask your manager", "<p>Only managers can connect Claude to this home.</p>", undefined, 403);
    const d = await oauth.describeConsent(request), c = await oauth.beginConsent(request);
    return page(`Let ${esc(d.clientName)} build apps for you?`, `<p>${d.clientDomain ? `Published by ${esc(d.clientDomain)}.` : "This name was supplied by the app itself."} Access will be sent to <strong>${esc(d.redirectHost)}</strong>.</p>${d.redirectIsLoopback ? "<p><strong>That is a program on this computer.</strong> Continue only if you just started this yourself.</p>" : ""}<ul><li>It can read your apps' code and save new versions.</li><li>It can suggest connections and other software to connect.</li><li>It cannot see your records, keys or accounts, or approve anything.</li></ul><form method="post"><input type="hidden" name="handle" value="${esc(c.handle)}"><button name="decision" value="allow">Allow</button><button class="q" name="decision" value="deny">Don't allow</button></form>`, c.headers);
  } catch (e) {
    if (e instanceof AuthorizationError && e.redirectTo) return Response.redirect(e.redirectTo, 302);
    if (e instanceof AuthorizationError || e instanceof CimdFetchError || e instanceof Problem) return page("That did not work", `<p>${esc(e instanceof AuthorizationError ? e.description ?? e.message : e.message)}</p><p>Start again from Claude.</p>`, undefined, 400);
    throw e;
  }
}

const providers = new Map<string, OAuthProvider<FullEnv>>();
function provider(origin: string) {
  let p = providers.get(origin);
  if (!p) providers.set(origin, (p = new OAuthProvider<FullEnv>({
    apiRoute: "/mcp",
    apiHandler: { fetch: (req: Request, env: FullEnv, ctx: any) => handleMcp(req, env, ctx.props) } as any,
    defaultHandler: { fetch: (req: Request, env: FullEnv) => { const u = new URL(req.url); return u.pathname === "/authorize" ? authorize(req, env, u) : env.ASSETS.fetch(req); } } as any,
    authorizeEndpoint: "/authorize", tokenEndpoint: "/oauth/token", clientRegistrationEndpoint: "/oauth/register",
    scopesSupported: [SCOPE, "offline_access"], requiredScopes: [SCOPE],
    resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin] },
    clientIdMetadataDocumentEnabled: true,
  })));
  return p;
}

export default {
  async fetch(req: Request, env: FullEnv, ctx: ExecutionContext) {
    const url = new URL(req.url);
    try {
      await prepare(env);
      if (url.pathname.startsWith("/api/")) return await api(req, env, url);
      if (url.pathname === "/oauth/client.json") return json(clientDocument(url.origin), 200, { "Cache-Control": "public, max-age=300" });
      if (url.pathname === "/oauth/back") {
        const who = await whoIs(env, req), to = (p: string) => new Response(null, { status: 302, headers: { Location: `${url.origin}/h/${p}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
        try { if (who?.role !== "manager") throw new Problem("Sign in to Patchbay in this same browser, then connect once more."); return to(`connected/${await signedIn(env, who, url)}`); } catch (e) { if (!(e instanceof Problem)) console.error(e); return to(`services?problem=${encodeURIComponent(e instanceof Problem ? e.message : "The sign-in could not be completed. Try once more.")}`); }
      }
      if (url.pathname.startsWith("/run/")) return await sandbox(req, env, url);
      if (url.pathname.startsWith("/icon/")) return await iconFile(env, url);
      if (url.pathname.startsWith("/a/")) return await pinnedPage(req, env, url);
      return await provider(url.origin).fetch(req, env, ctx);
    } catch (e) {
      if (e instanceof Problem) return json({ error: e.message }, e.status);
      if (e instanceof SyntaxError) return json({ error: "That request was not understood." }, 400);
      console.error(e);
      return json({ error: "Something went wrong. Try again." }, 500);
    }
  },
};
