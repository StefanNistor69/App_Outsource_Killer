// What Claude can do. Note what is missing: Claude cannot approve anything,
// and cannot read the records people store.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { Manifest, checkConnection, type Manifest as M } from "../shared/model";
import { type AppRow, type ConnRow, type Env, type VersionRow, type Who, Problem, all, id, logStatement, one, run, typesFor } from "./db";
import { live, saveDraft } from "./apps";
import { guide } from "./guide";
import { member } from "./auth";
import { proposeService, serviceState, servicesFor } from "./services";
import { Service } from "../shared/service";
import { cleanIcon, iconStatement } from "./icons";

const text = (v: unknown, isError = false) => ({ content: [{ type: "text" as const, text: typeof v === "string" ? v : JSON.stringify(v, null, 1) }], isError });

function server(env: Env, who: Who, origin: string) {
  const s = new McpServer({ name: "Patchbay", version: "0.1.0" }, {
    instructions: "Patchbay is the person's home for small apps that work together. Use it when they want to build, change or connect an app, including apps that need data from the internet. Always call get_build_guide first. The person approves every app and connection in their home; tell them where to look.",
  });
  const ws = who.workspaceId;
  const safe = <A>(fn: (a: A) => Promise<unknown>) => async (a: A) => {
    try { return text(await fn(a)); } catch (e) { if (e instanceof Problem) return text(e.message, true); console.error(e); return text("Something went wrong on the server. Try again.", true); }
  };
  const ro = { readOnlyHint: true, openWorldHint: false }, rw = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

  s.registerTool("get_build_guide", { title: "Read the build guide", description: "How to write an app for this home: components, shared record types, the description file and a full example. Call this before the first save_app.", inputSchema: {}, annotations: ro },
    safe(async () => guide(await typesFor(env, ws), origin)));

  s.registerTool("list_apps", { title: "List apps", description: "All apps with their description files (data, events, actions), and all connections. Shows structure only, never people's records.", inputSchema: {}, annotations: ro },
    safe(async () => {
      const apps = await all<AppRow>(env, `SELECT * FROM apps WHERE workspace_id=? ORDER BY created`, ws);
      const out = [];
      for (const a of apps) {
        const v = await one<VersionRow>(env, `SELECT * FROM versions WHERE app_id=? ORDER BY status='live' DESC, n DESC`, a.id);
        const m = v && (JSON.parse(v.manifest) as M);
        out.push({ app_id: a.id, name: a.name, state: a.live ? "in use" : "waiting for the person to keep it", summary: m?.summary, data: m?.data, events: m?.events, services: m?.services, actions: m?.actions.map(({ name, description, input }) => ({ name, description, input })) });
      }
      const conns = await all<ConnRow>(env, `SELECT * FROM connections WHERE workspace_id=? AND status<>'removed'`, ws);
      const services = await servicesFor(env, ws), offers = [];
      for (const x of services) { const st = await serviceState(env, ws, x.name); offers.push({ service: x.name, title: st.description.title, about: st.description.about, state: st.state, requests: st.description.requests.map((r: any) => ({ name: r.name, about: r.about, params: r.params })) }); }
      return { apps: out, services: offers, connections: conns.map((c) => ({ from_app: c.from_app, event: c.event, to_app: c.to_app, action: c.action, description: c.description, status: c.status, problem: c.reason ?? undefined })) };
    }));

  s.registerTool("get_app", { title: "Read an app", description: "The newest code and description file of one app. Call this before changing it.", inputSchema: { app_id: z.string() }, annotations: ro },
    safe(async ({ app_id }: { app_id: string }) => {
      const v = await one<VersionRow>(env, `SELECT v.* FROM versions v JOIN apps a ON a.id=v.app_id WHERE a.id=? AND a.workspace_id=? ORDER BY v.status IN ('draft','live') DESC, v.n DESC`, app_id, ws);
      if (!v) throw new Problem("There is no app with that id.");
      return { app_id, name: v.name, icon: v.icon, version: v.n, state: v.status, code: v.source, description_file: JSON.parse(v.manifest) };
    }));

  s.registerTool("save_app", {
    title: "Save an app",
    description: "Checks the code and description file and saves them as a new version for the person to preview. Nothing goes into use until they choose to keep it. Returns a list of problems if something needs fixing.",
    inputSchema: {
      app_id: z.string().optional().describe("Only when changing an existing app"),
      name: z.string().min(1).max(24).describe("Short name under the icon"),
      icon: z.string().min(1).max(16).describe("One emoji, used until the drawn icon is ready"),
      icon_svg: z.string().max(40000).optional().describe("The app icon you draw, as SVG. Always include it for a new app; see the build guide. Leave it out to keep the current icon."),
      code: z.string().describe("The complete TypeScript React file"),
      description_file: Manifest,
      note: z.string().max(200).optional().describe("What changed, in one plain sentence"),
    }, annotations: rw,
  }, safe(async (a: any) => {
    const r = await saveDraft(env, ws, a);
    if (!r.ok) return { saved: false, fix_these: r.problems, notes: r.notes };
    await logStatement(env, ws, `${who.name} with Claude`, a.name, `Saved a version to preview: ${a.note ?? "new app"}`).run();
    return { saved: true, app_id: r.app_id, preview: `${origin}/h/app/${r.app_id}/preview`, next: "Ask the person to open the preview and choose Keep. Then call check_app.", notes: r.notes };
  }));

  s.registerTool("check_app", { title: "Check an app", description: "Whether the newest version opened without errors on the person's device, and whether they kept it.", inputSchema: { app_id: z.string() }, annotations: ro },
    safe(async ({ app_id }: { app_id: string }) => {
      const v = await one<VersionRow>(env, `SELECT v.* FROM versions v JOIN apps a ON a.id=v.app_id WHERE a.id=? AND a.workspace_id=? ORDER BY v.n DESC`, app_id, ws);
      if (!v) throw new Problem("There is no app with that id.");
      return { version: v.n, state: v.status === "live" ? "in use" : v.status === "draft" ? "waiting for the person" : "not kept", opened: { ok: "opened without errors", failed: "failed", untested: "not opened yet" }[v.opened], error: v.error ?? undefined, icon: (await one<{ failed: number }>(env, `SELECT failed FROM app_icons WHERE app_id=?`, app_id))?.failed ? "The drawn icon was not valid SVG, so the emoji is used. Send a new one with draw_icon." : undefined };
    }));

  s.registerTool("propose_service", {
    title: "Propose an outside service",
    description: "Lets apps in this home read live or outside data (weather, transport, prices, news, sports, open data and so on). You describe the web address and its answers. Sources without a key are tested at once and need nothing from the person until they keep the app, so always prefer them. Read the build guide's section on services first. Sending an existing name proposes a change to it.",
    inputSchema: { service: Service }, annotations: rw,
  }, safe(async ({ service }: { service: unknown }) => proposeService(env, who, service, origin)));

  s.registerTool("check_service", { title: "Check a service", description: "Whether a service is ready and the structure of its answers. Call this before writing an app that uses a service you did not just propose.", inputSchema: { service: z.string() }, annotations: ro },
    safe(async ({ service }: { service: string }) => serviceState(env, ws, service)));

  s.registerTool("draw_icon", { title: "Draw an app icon", description: "Replaces the icon of an app that is already in use with one you draw as SVG. Follow the icon rules in the build guide.", inputSchema: { app_id: z.string(), icon_svg: z.string().max(40000) }, annotations: rw },
    safe(async ({ app_id, icon_svg }: { app_id: string; icon_svg: string }) => {
      const a = await live(env, ws, app_id); if (!a) throw new Problem("That app is not in use yet. Put the icon in save_app instead.");
      const c = cleanIcon(icon_svg); if (c.problem) return { saved: false, fix_this: c.problem };
      await env.DB.batch([iconStatement(env, app_id, c.svg!), logStatement(env, ws, `${who.name} with Claude`, a.app.name, "New icon")]);
      return { saved: true, next: "The icon appears the next time the person opens their home. Icons already on a phone's home screen change only when they are added again." };
    }));

  s.registerTool("propose_connection", {
    title: "Propose a connection",
    description: "Suggests that when one app announces an event, another app runs one of its actions. It is checked with sample data and then waits for the person's approval. Both apps must be in use.",
    inputSchema: {
      from_app: z.string().describe("app_id"), event: z.string(), to_app: z.string().describe("app_id"), action: z.string(),
      mapping: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).describe('Action input to value. "$hours" takes the event field hours; anything else is a fixed value.'),
      description: z.string().min(5).max(160).describe('Plain words the person will approve, such as "When a job is done, add its hours to Staff"'),
    }, annotations: rw,
  }, safe(async (a: any) => {
    const f = await live(env, ws, a.from_app), t = await live(env, ws, a.to_app);
    if (!f || !t) throw new Problem("Both apps must be in use first. Ask the person to keep them in their home.");
    if (a.from_app === a.to_app) throw new Problem("Connect two different apps.");
    const c = checkConnection(a, f.manifest, t.manifest, await typesFor(env, ws));
    if (c.problem) return { proposed: false, fix_this: c.problem };
    if (await one(env, `SELECT 1 FROM connections WHERE workspace_id=? AND from_app=? AND event=? AND to_app=? AND action=? AND status IN ('pending','active','paused')`, ws, a.from_app, a.event, a.to_app, a.action)) throw new Problem("That connection already exists.");
    await run(env, `INSERT INTO connections (id, workspace_id, from_app, event, to_app, action, mapping, description, status, created) VALUES (?,?,?,?,?,?,?,?,'pending',?)`, id(), ws, a.from_app, a.event, a.to_app, a.action, JSON.stringify(a.mapping), a.description, Date.now());
    return { proposed: true, tested_with_sample_data: c.example, next: `Ask the person to allow it on their home screen: ${origin}/h/connections` };
  }));
  return s;
}

export async function handleMcp(req: Request, env: Env, props: { userId: string; workspaceId: string }) {
  const who = await member(env, props.userId, props.workspaceId);
  if (who?.role !== "manager") return new Response("Only managers can build apps.", { status: 403 });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const s = server(env, who, new URL(req.url).origin);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await s.connect(transport);
  return transport.handleRequest(req);
}
