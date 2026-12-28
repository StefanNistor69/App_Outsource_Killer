// Accounts in other software: signing in, keeping the short-lived pass fresh, and talking to software that speaks MCP.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { discoverOAuthServerInfo, exchangeAuthorization, extractWWWAuthenticateParams, refreshAuthorization, registerClient, startAuthorization } from "@modelcontextprotocol/sdk/client/auth.js";
import { CallToolResultSchema, ListToolsResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { type Env, type Who, Problem, one, run } from "./db";
import { sha, token } from "./auth";
import { type Req, type Service, filled, publicHost } from "../shared/service";

/** Only the automatic tests set TEST_UPSTREAM. Names ending in .test never exist on the real internet. */
export const target = (env: Env, u: URL) => (env.TEST_UPSTREAM && u.hostname.endsWith(".test") ? `${env.TEST_UPSTREAM}/${u.hostname}${u.pathname}${u.search}` : u.href);
/** Every address that other software tells us about is checked again before we go there. */
const careful = (env: Env, hops = 0) => async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const u = new URL(input instanceof Request ? input.url : String(input)); if (u.protocol !== "https:" || u.port || !publicHost(u.hostname)) throw new Problem("That software pointed us to an address that is not allowed.", 502);
  const r = await fetch(target(env, u), { ...init, redirect: "manual", signal: init?.signal ?? AbortSignal.timeout(20_000) } as any);
  const to = r.status > 300 && r.status < 400 && r.headers.get("location"); if (!to) return r;
  const next = new URL(to, u); if (next.origin !== u.origin || hops > 2) throw new Problem("That software sent us to a different address, which has not been allowed.", 502);
  return careful(env, hops + 1)(next, init);
};

const b64 = (u: Uint8Array) => { let s = ""; for (const c of u) s += String.fromCharCode(c); return btoa(s); }, unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
/** Locks a text with a key kept in the other store. `fits` ties it to one use, so it opens nowhere else. */
export async function lock(env: Env, kid: string, fits: string, text: string) {
  let raw = await env.OAUTH_KV.get(`service-key:${kid}`); if (!raw) await env.OAUTH_KV.put(`service-key:${kid}`, (raw = b64(crypto.getRandomValues(new Uint8Array(32)))));
  const iv = crypto.getRandomValues(new Uint8Array(12)), k = await crypto.subtle.importKey("raw", unb64(raw), "AES-GCM", false, ["encrypt"]);
  return `${b64(iv)}.${b64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(fits) }, k, new TextEncoder().encode(text))))}`;
}
export async function unlock(env: Env, kid: string, fits: string, cipher: string) {
  const raw = await env.OAUTH_KV.get(`service-key:${kid}`); if (!raw) throw new Problem("This connection is not ready yet. Try again in a minute.", 503);
  const [iv, c] = cipher.split("."), k = await crypto.subtle.importKey("raw", unb64(raw), "AES-GCM", false, ["decrypt"]);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: new TextEncoder().encode(fits) }, k, unb64(c)));
}

export interface Holder { id: string; key_id: string | null; cipher: string | null }
interface Pass { access: string; refresh?: string }
interface Known { client: any; server: string; metadata: any; resource?: string } // what a sign-in needs to stay alive
const fits = (h: Holder, s: Service) => `pass|${h.id}|${new URL(filled(s).base_url).hostname}`;
async function keep(env: Env, h: Holder, s: Service, p: Pass, seconds?: number) {
  await run(env, `INSERT INTO accounts VALUES (?,?,?,0) ON CONFLICT(service_id) DO UPDATE SET tokens=excluded.tokens, expires=excluded.expires, lease=0`, h.id, await lock(env, h.key_id!, fits(h, s), JSON.stringify(p)), seconds ? Date.now() + Math.max(30, seconds - 90) * 1000 : 9e15);
  return p.access;
}
/** Client ID and secret for a pass that lasts a while. */
export async function exchange(env: Env, s: Service, pair: [string, string]): Promise<{ access: string; seconds?: number; scope?: string }> {
  const a = filled(s).auth; if (a.type !== "exchange") throw new Error("not an exchange");
  const r = await careful(env)(a.token_url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ grant_type: "client_credentials", client_id: pair[0], client_secret: pair[1], ...(a.scope ? { scope: a.scope } : {}) }) }).catch((e) => { throw e instanceof Problem ? e : new Problem(`${s.title} could not be reached. Check the address.`, 502); });
  const text = await r.text(); let j: any = {}; try { j = JSON.parse(text); } catch {}
  if (!r.ok || !j.access_token) {
    const why = String(j.error ?? /\b(shop_not_permitted|application_cannot_be_found|app_not_installed)\b/.exec(text)?.[0] ?? "");
    throw new Refused(r.status === 404 ? `${s.title} was not found at that address. Check it for typing mistakes.` : why === "app_not_installed" ? "The app is not installed on your store yet. Open it again, choose Install app, then try here once more." : why === "shop_not_permitted" ? "This app and your store belong to different accounts. Make the app while signed in as the owner of this store." : why === "application_cannot_be_found" ? "That client ID was not found. Copy it from the app's Settings page." : `${s.title} did not accept these. Copy both values again, and check that you finished every step.`);
  }
  return { access: String(j.access_token), seconds: Number(j.expires_in) || undefined, scope: j.scope };
}
export class Refused extends Problem { constructor(m: string) { super(m, 400); } }

/** A pass that works now. Many people asking at once cause one renewal, because some vendors cancel everything if a renewal is used twice. */
export async function passFor(env: Env, h: Holder, s: Service, secret: string, stale?: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const row = await one<{ tokens: string; expires: number; lease: number }>(env, `SELECT tokens, expires, lease FROM accounts WHERE service_id=?`, h.id), p: Pass | null = row?.tokens ? JSON.parse(await unlock(env, h.key_id!, fits(h, s), row.tokens)) : null, now = Date.now();
    if (p && row!.expires > now && p.access !== stale) return p.access;
    const mine = await run(env, `INSERT INTO accounts VALUES (?,'',0,?) ON CONFLICT(service_id) DO UPDATE SET lease=excluded.lease WHERE lease<?`, h.id, now + 25_000, now);
    if (mine.meta.changes) {
      try {
        if (s.auth.type === "exchange") { const t = await exchange(env, s, JSON.parse(secret)); return await keep(env, h, s, { access: t.access }, t.seconds); }
        const k: Known = JSON.parse(secret); if (!p?.refresh) throw new Refused(`Your sign-in to ${s.title} has ended. Sign in again under Connected software.`);
        const t = await refreshAuthorization(k.server, { metadata: k.metadata, clientInformation: k.client, refreshToken: p.refresh, resource: k.resource ? new URL(k.resource) : undefined, fetchFn: careful(env) as any });
        return await keep(env, h, s, { access: t.access_token, refresh: t.refresh_token ?? p.refresh }, t.expires_in);
      } catch (e) {
        await run(env, `UPDATE accounts SET lease=0 WHERE service_id=?`, h.id); if (e instanceof Problem) throw e;
        const gone = /invalid_grant|invalid_client|unauthorized_client/.test(`${(e as any).errorCode ?? ""} ${(e as any).code ?? ""} ${(e as Error).message}`) || (e as Error).name === "InvalidGrantError"; throw gone ? new Refused(`Your sign-in to ${s.title} has ended. Sign in again under Connected software.`) : new Problem(`${s.title} could not be reached.`, 502);
      }
    }
    await new Promise((f) => setTimeout(f, 300));
  }
  throw new Problem(`${s.title} is taking too long.`, 504);
}

/* ---- Signing in ---- */
const back = (origin: string) => `${origin}/oauth/back`;
const about = (origin: string) => ({ client_name: "Patchbay", client_uri: origin, redirect_uris: [back(origin)], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" });
/** Some vendors look software up at an address instead of keeping a list. */
export const clientDocument = (origin: string) => ({ client_id: `${origin}/oauth/client.json`, ...about(origin) });

export async function beginSignIn(env: Env, who: Who, h: Holder, s: Service, seen: string, origin: string, pair?: [string, string]): Promise<string> {
  const f = filled(s), a = f.auth, go = careful(env) as any; if (a.type !== "sign_in") throw new Problem("This software does not use a sign-in.");
  let k: Known, scope = a.scope;
  try {
    if (a.authorize_url) {
      if (!pair) throw new Problem("Fill in both values first.");
      k = { client: { client_id: pair[0], client_secret: pair[1] }, server: new URL(a.authorize_url).origin, metadata: { issuer: new URL(a.authorize_url).origin, authorization_endpoint: a.authorize_url, token_endpoint: a.token_url, response_types_supported: ["code"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["client_secret_post"] } };
    } else {
      const hello = await go(f.base_url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Patchbay", version: "1" } } }) }), hint = extractWWWAuthenticateParams(hello); await hello.body?.cancel();
      const info = await discoverOAuthServerInfo(f.base_url, { fetchFn: go, resourceMetadataUrl: hint.resourceMetadataUrl }), m: any = info.authorizationServerMetadata; if (!m) throw new Problem(`${s.title} does not offer a sign-in that Patchbay understands.`);
      const res: any = info.resourceMetadata; scope ??= hint.scope ?? res?.scopes_supported?.join(" "); if (m.scopes_supported?.includes("offline_access") && scope && !scope.includes("offline_access")) scope += " offline_access";
      let client: any;
      if (pair) client = { client_id: pair[0], ...(pair[1] ? { client_secret: pair[1] } : {}) };
      else if (m.registration_endpoint) client = await registerClient(info.authorizationServerUrl, { metadata: m, clientMetadata: about(origin) as any, fetchFn: go }).catch((e) => { if (!m.client_id_metadata_document_supported) { console.warn("register", (e as Error).message); throw new Problem(`${s.title} accepts only software it has approved, and Patchbay is not on its list yet. Ask Claude to connect ${s.title} with a key instead.`); } });
      if (!client && m.client_id_metadata_document_supported) client = { client_id: `${origin}/oauth/client.json` };
      if (!client) throw new Problem(`${s.title} accepts only software it has approved, and Patchbay is not on its list yet. Ask Claude to connect ${s.title} with a key instead.`);
      k = { client: { client_id: client.client_id, client_secret: client.client_secret, token_endpoint_auth_method: client.token_endpoint_auth_method }, server: info.authorizationServerUrl, metadata: m, resource: res?.resource ?? undefined };
      for (const e of ["authorization_endpoint", "token_endpoint"]) { const u = new URL(m[e]); if (u.protocol !== "https:" || !publicHost(u.hostname)) throw new Problem(`${s.title} gave an address that is not allowed.`); }
    }
    const state = token(), { authorizationUrl, codeVerifier } = await startAuthorization(k.server, { metadata: k.metadata, clientInformation: k.client, redirectUrl: back(origin), scope, state, resource: k.resource ? new URL(k.resource) : undefined }), kid = h.key_id ?? "signin", at = await sha(state);
    if (a.authorize_url) { authorizationUrl.searchParams.set("access_type", "offline"); }
    await env.DB.batch([env.DB.prepare(`DELETE FROM signins WHERE expires<? OR service_id=?`).bind(Date.now(), h.id), env.DB.prepare(`INSERT INTO signins VALUES (?,?,?,?,?,?,?)`).bind(at, h.id, who.userId, who.workspaceId, seen, await lock(env, kid === "signin" ? `signin-${who.workspaceId}` : kid, `signin|${at}`, JSON.stringify({ k, codeVerifier })), Date.now() + 9e5)]);
    return authorizationUrl.href;
  } catch (e) { if (e instanceof Problem) throw e; console.warn("sign-in", e); throw new Problem(`${s.title} could not start a sign-in. ${/fetch|timed|abort/i.test(String(e)) ? "It could not be reached." : "It may not accept new software yet."}`); }
}
export interface Back { service_id: string; seen: string; secret: string; tokens: { access: string; refresh?: string; seconds?: number } }
/** The person comes back from the vendor. Only the same person, in the same browser, can finish. */
export async function finishSignIn(env: Env, who: Who, url: URL, h: (id: string) => Promise<Holder | null>, origin: string): Promise<Back> {
  const at = await sha(url.searchParams.get("state") ?? ""), f = await one<{ service_id: string; user_id: string; workspace_id: string; seen: string; data: string }>(env, `DELETE FROM signins WHERE state=? AND expires>? RETURNING *`, at, Date.now());
  if (!f || f.user_id !== who.userId || f.workspace_id !== who.workspaceId) throw new Problem("This sign-in is too old or was started somewhere else. Go back to Patchbay and start again.");
  if (url.searchParams.get("error")) throw new Problem(url.searchParams.get("error") === "access_denied" ? "You chose not to allow it. Nothing was connected." : `The sign-in did not finish: ${(url.searchParams.get("error_description") ?? url.searchParams.get("error")!).slice(0, 200)}`);
  const row = await h(f.service_id); if (!row) throw new Problem("That connection is gone. Start again.");
  const { k, codeVerifier }: { k: Known; codeVerifier: string } = JSON.parse(await unlock(env, row.key_id ?? `signin-${who.workspaceId}`, `signin|${at}`, f.data)), iss = url.searchParams.get("iss");
  if (iss && k.metadata.issuer && iss !== k.metadata.issuer) throw new Problem("The answer came from a different place than expected. Nothing was connected.");
  const t = await exchangeAuthorization(k.server, { metadata: k.metadata, clientInformation: k.client, authorizationCode: url.searchParams.get("code") ?? "", codeVerifier, redirectUri: back(origin), resource: k.resource ? new URL(k.resource) : undefined, fetchFn: careful(env) as any }).catch((e) => { console.warn("exchange", e); throw new Problem("The sign-in could not be completed. Try once more."); });
  return { service_id: f.service_id, seen: f.seen, secret: JSON.stringify(k), tokens: { access: t.access_token, refresh: t.refresh_token, seconds: t.expires_in } };
}
export const keepSignIn = (env: Env, h: Holder, s: Service, t: Back["tokens"]) => keep(env, h, s, { access: t.access, refresh: t.refresh }, t.seconds);

/* ---- Software that speaks MCP ---- */
async function visitMcp<T>(env: Env, s: Service, auth: Record<string, string>, f: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ name: "Patchbay", version: "1.0.0" }), t = new StreamableHTTPClientTransport(new URL(filled(s).base_url), { fetch: careful(env) as any, requestInit: { headers: { ...s.headers, ...auth } }, reconnectionOptions: { maxRetries: 0, initialReconnectionDelay: 1000, maxReconnectionDelay: 1000, reconnectionDelayGrowFactor: 1 } });
  try { await c.connect(t, { timeout: 20_000 }); return await f(c); } finally { c.close().catch(() => {}); }
}
const slug = (n: string) => { const x = n.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 58); return /^[a-z]/.test(x) && x.length > 1 ? x : `do_${x}`; };
export async function listTools(env: Env, s: Service, auth: Record<string, string>): Promise<Req[]> {
  const tools: any[] = [];
  await visitMcp(env, s, auth, async (c) => { let cursor: string | undefined; do { const r: any = await c.request({ method: "tools/list", params: cursor ? { cursor } : {} }, ListToolsResultSchema, { timeout: 20_000 }); tools.push(...r.tools); cursor = r.nextCursor; } while (cursor && tools.length < 80); });
  const names = new Set<string>();
  return tools.slice(0, 80).map((t) => {
    let name = slug(t.name); while (names.has(name)) name = `${name.slice(0, 55)}_${names.size}`; names.add(name); const a = t.annotations ?? {}, change = a.readOnlyHint !== true;
    return { name, tool: t.name, about: String(a.title ?? t.title ?? t.description ?? t.name).replace(/\s+/g, " ").slice(0, 160).padEnd(3, "."), schema: { says: String(t.description ?? "").slice(0, 1200), input: JSON.stringify(t.inputSchema ?? {}).length < 12_000 ? t.inputSchema : { properties: Object.keys(t.inputSchema?.properties ?? {}), required: t.inputSchema?.required } }, method: change ? "POST" : "GET", change, serious: change && a.destructiveHint !== false, path: "/", query: {}, body_as: "json", params: {}, format: "json", refresh_seconds: 30, test: false, pick: { where: [], limit: 2000 } } as Req;
  });
}
export async function callTool(env: Env, s: Service, r: Req, args: unknown, auth: Record<string, string>): Promise<unknown> {
  const x: any = await visitMcp(env, s, auth, (c) => c.request({ method: "tools/call", params: { name: r.tool!, arguments: (args ?? {}) as any } }, CallToolResultSchema, { timeout: 60_000 }));
  const text = (x.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
  if (x.isError) throw new Refused(`${s.title}: ${text.slice(0, 300) || "it was refused"}`);
  if (x.structuredContent) return x.structuredContent; try { return JSON.parse(text); } catch { return text; }
}
