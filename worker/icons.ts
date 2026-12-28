// App icons, and the page that lets one app sit on the home screen by itself.
import { type AppRow, type Env, type Who, Problem, one, run } from "./db";
import { CLIENT } from "../shared/model";
import { member, sha, startSession, token, whoIs } from "./auth";

/** Claude draws the icon. It is only ever shown as an image, and only simple shapes are let through. */
export function cleanIcon(raw: string): { svg?: string; problem?: string } {
  const svg = raw.trim().replace(/^<\?xml[^>]*\?>\s*/, "");
  if (svg.length > 30_000) return { problem: "icon_svg is over 30 KB. Use fewer, simpler shapes." };
  if (!/^<svg[\s>][\s\S]*<\/svg>$/.test(svg)) return { problem: "icon_svg must be one complete <svg> element." };
  if (!/^<svg[^>]*viewBox="0 0 512 512"/.test(svg)) return { problem: 'icon_svg needs viewBox="0 0 512 512".' };
  const bad = /<\s*\/?\s*(script|style|foreignObject|image|text|tspan|animate\w*|set|a|iframe|filter)\b|<!|\son\w+\s*=|(?:href|src)\s*=\s*["'](?!#)|url\(\s*["']?(?!#)/i.exec(svg);
  if (bad) return { problem: `icon_svg may contain only shapes and gradients. Remove "${bad[0].trim()}".` };
  // Browsers need a namespace and a fixed size to draw an SVG onto a canvas.
  const open = svg.match(/^<svg[^>]*>/)![0].replace(/\s(width|height|xmlns)="[^"]*"/g, "").replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"');
  return { svg: open + svg.slice(svg.indexOf(">") + 1) };
}
export const iconStatement = (env: Env, appId: string, svg: string) =>
  env.DB.prepare(`INSERT INTO app_icons (app_id, svg, rev) VALUES (?,?,?) ON CONFLICT(app_id) DO UPDATE SET svg=excluded.svg, png=NULL, rev=excluded.rev, failed=0 WHERE svg<>excluded.svg`).bind(appId, svg, Date.now());

/** Phones want PNG, so a manager's browser turns the drawing into one and sends it back. */
export async function savePng(env: Env, ws: string, appId: string, body: any) {
  const app = await one<AppRow>(env, `SELECT * FROM apps WHERE id=? AND workspace_id=?`, appId, ws);
  if (!app) throw new Problem("That app was not found.", 404);
  if (body.client !== CLIENT) throw new Problem("Close Patchbay and open it again to get the new version.", 409); // an old copy would save old icons
  const png = String(body.png ?? "");
  if (!/^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(png) || png.length > 800_000) throw new Problem("That icon could not be saved.");
  if (body.rev) await run(env, `UPDATE app_icons SET png=?, failed=? WHERE app_id=? AND rev=?`, png, body.failed ? 1 : 0, appId, Number(body.rev));
  else await run(env, `INSERT INTO app_icons (app_id, svg, png, rev) VALUES (?,'',?,?) ON CONFLICT(app_id) DO NOTHING`, appId, png, Date.now()); // from the emoji
}

export async function iconFile(env: Env, url: URL) {
  // Phones fetch icons without signing in. The app id is long and random, and the icon holds no data.
  const r = await one<{ png: string | null }>(env, `SELECT png FROM app_icons WHERE app_id=?`, url.pathname.slice(6).replace(/\.png$/, ""));
  if (!r?.png) return Response.redirect(`${url.origin}/icon-512.png`, 302);
  return new Response(Uint8Array.from(atob(r.png), (c) => c.charCodeAt(0)), { headers: { "Content-Type": "image/png", "Cache-Control": url.searchParams.has("v") ? "public, max-age=31536000, immutable" : "no-cache", "X-Content-Type-Options": "nosniff" } });
}

async function newKey(env: Env, who: Who, appId: string, minutes: number) {
  const k = token();
  await env.DB.batch([env.DB.prepare(`DELETE FROM pins WHERE expires<?`).bind(Date.now()), env.DB.prepare(`INSERT INTO pins VALUES (?,?,?,?,?)`).bind(await sha(k), appId, who.userId, who.workspaceId, Date.now() + minutes * 60_000)]);
  return k;
}
/** Carries someone from the installed home, or from their computer, to their phone's browser without signing in again. */
export async function pinLink(env: Env, who: Who, appId: string, origin: string) {
  const app = await one(env, `SELECT 1 FROM apps a WHERE a.id=? AND a.workspace_id=? AND a.live IS NOT NULL AND (?='manager' OR EXISTS (SELECT 1 FROM grants g WHERE g.app_id=a.id AND g.worker<>'none' AND g.revoked=0) OR EXISTS (SELECT 1 FROM service_grants sg WHERE sg.app_id=a.id AND sg.worker=1 AND sg.revoked=0))`, appId, who.workspaceId, who.role);
  if (!app) throw new Problem("That app was not found.", 404);
  return `${origin}/a/${appId}?pin=1&k=${await newKey(env, who, appId, 10)}`;
}

export async function pinnedPage(req: Request, env: Env, url: URL) {
  const [, , appId, file] = url.pathname.split("/"), secure = url.protocol === "https:";
  const app = await one<{ name: string; rev: number | null }>(env, `SELECT a.name, i.rev FROM apps a LEFT JOIN app_icons i ON i.app_id=a.id WHERE a.id=? AND a.live IS NOT NULL`, appId ?? "");
  const icon = `/icon/${appId}.png?v=${app?.rev ?? 0}`, key = url.searchParams.get("k");

  if (file === "app.webmanifest") {
    if (!app) return new Response("Not found", { status: 404 });
    return Response.json({
      id: `/a/${appId}`, name: app.name, short_name: app.name, start_url: `/a/${appId}${key && /^[a-f0-9]{48}$/.test(key) ? `?k=${key}` : ""}`, scope: `/a/${appId}`, display: "standalone", background_color: "#f7fafd", theme_color: "#f7fafd",
      icons: ["any", "maskable"].map((purpose) => ({ src: icon, sizes: "512x512", type: "image/png", purpose })),
    }, { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-store" } });
  }

  const who = await whoIs(env, req);
  if (key) {
    // iPhone gives every home screen icon its own storage, so a new icon would start signed out.
    // This key signs in the person who asked for it: once, for a short time, and never from a link on another site.
    const headers = new Headers({ Location: `/a/${appId}${url.searchParams.has("pin") ? "?pin=1" : ""}`, "Cache-Control": "no-store" });
    const site = req.headers.get("sec-fetch-site");
    if (!who && (!site || site === "none")) {
      const pin = await one<{ id: string; user_id: string; workspace_id: string }>(env, `SELECT * FROM pins WHERE id=? AND app_id=? AND expires>?`, await sha(key), appId, Date.now());
      if (pin && (await run(env, `DELETE FROM pins WHERE id=?`, pin.id)).meta.changes && (await member(env, pin.user_id, pin.workspace_id))) headers.set("Set-Cookie", await startSession(env, pin.user_id, pin.workspace_id, secure));
    }
    return new Response(null, { status: 302, headers });
  }

  const page = await env.ASSETS.fetch(new Request(`${url.origin}/`));
  const out = new Response(page.body, page);
  out.headers.set("Cache-Control", "no-store"); out.headers.delete("ETag");
  if (!app) return out;
  let manifest = `/a/${appId}/app.webmanifest`;
  if (who && url.searchParams.has("pin") && /iPhone|iPad|Macintosh/.test(req.headers.get("user-agent") ?? "") && (await one(env, `SELECT 1 FROM apps WHERE id=? AND workspace_id=?`, appId, who.workspaceId))) {
    manifest += `?k=${await newKey(env, who, appId, 60)}`;
  }
  const set = (attr: string, v: string) => ({ element(e: Element) { e.setAttribute(attr, v); } });
  return new HTMLRewriter()
    .on("title", { element(e) { e.setInnerContent(app.name); } })
    .on('meta[name="apple-mobile-web-app-title"]', set("content", app.name))
    .on('meta[name="theme-color"]', set("content", "#f7fafd"))
    .on('link[rel="manifest"]', set("href", manifest))
    .on('link[rel="icon"]', set("href", icon))
    .on('link[rel="apple-touch-icon"]', set("href", icon))
    .transform(out);
}
