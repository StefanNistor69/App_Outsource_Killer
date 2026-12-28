// What Claude can do. Note what is missing: Claude cannot approve anything,
// and cannot read the records people store.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { Manifest, checkConnection, type Manifest as M } from "../shared/model";
import { type AppRow, type ConnRow, type Env, type VersionRow, type Who, Problem, all, id, logStatement, one, run, typesFor } from "./db";
import { live, saveDraft } from "./apps";
import { problemWith } from "./gate";
import { TOPICS, type Topic, guide } from "./guide";
import { editFile, readWork, writeFiles } from "./work";
import { member } from "./auth";
import { directory, proposeService, serviceState, servicesFor, startFromDirectory } from "./services";
import { Service } from "../shared/service";
import { cleanIcon, iconStatement } from "./icons";

const text = (v: unknown, isError = false) => ({ content: [{ type: "text" as const, text: typeof v === "string" ? v : JSON.stringify(v, null, 1) }], isError });

function server(env: Env, who: Who, origin: string) {
  const s = new McpServer({ name: "Patchbay", version: "0.2.0" }, {
    instructions: "Patchbay is the person's home for complete apps that work together and with other software such as Shopify, Notion or Stripe. Use it when they want to build, change or connect an app, or connect software. Always call get_build_guide first, then its topics components and data, and software or maps when they apply. Build whole products with every screen a professional tool would have, written as many files with write_files, never a sketch. The person approves every app and connection in their home; tell them where to look.",
  });
  const ws = who.workspaceId;
  const safe = <A>(fn: (a: A) => Promise<unknown>) => async (a: A) => {
    try { return text(await fn(a)); } catch (e) { if (e instanceof Problem) return text(e.message, true); console.error(e); return text("Something went wrong on the server. Try again.", true); }
  };
  const ro = { readOnlyHint: true, openWorldHint: false }, rw = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

  s.registerTool("get_build_guide", { title: "Read the build guide", description: "How to build a complete app for this home. Read start first, then components and data before writing code, software for anything outside, maps for maps and driving, and example (a full app with ten screens) before your first large app.", inputSchema: { topic: z.enum(TOPICS).default("start") }, annotations: ro },
    safe(async ({ topic }: { topic: Topic }) => guide(await typesFor(env, ws), origin, topic)));

  s.registerTool("list_apps", { title: "List apps", description: "All apps with their description files (data, events, actions), and all connections. Shows structure only, never people's records.", inputSchema: {}, annotations: ro },
    safe(async () => {
      const apps = await all<AppRow>(env, `SELECT * FROM apps WHERE workspace_id=? ORDER BY created`, ws);
      const out = [];
      for (const a of apps) {
        const v = await one<VersionRow>(env, `SELECT * FROM versions WHERE app_id=? ORDER BY status='live' DESC, n DESC`, a.id);
        const m = v && (JSON.parse(v.manifest) as M);
        out.push({ app_id: a.id, name: a.name, state: a.live ? "in use" : "waiting for the person to keep it", summary: m?.summary, screens: m?.screens?.map((x) => x.title), data: m?.data, events: m?.events, services: m?.services, actions: m?.actions.map(({ name, description, input }) => ({ name, description, input })) });
      }
      const conns = await all<ConnRow>(env, `SELECT * FROM connections WHERE workspace_id=? AND status<>'removed'`, ws);
      const services = await servicesFor(env, ws), offers = [];
      for (const x of services) { const st = await serviceState(env, ws, x.name); offers.push({ service: x.name, title: st.description.title, about: st.description.about, state: st.state, requests: st.description.requests.map((r: any) => `${r.name}: ${r.about}${r.change ? " (change)" : ""}`) }); }
      return { apps: out, services: offers, connections: conns.map((c) => ({ from_app: c.from_app, event: c.event, to_app: c.to_app, action: c.action, description: c.description, status: c.status, problem: c.reason ?? undefined })) };
    }));

  s.registerTool("get_app", { title: "Read an app", description: "The files and description file of one app, as you left them. Call this before changing it. Large apps return a list first; ask for the files you need.", inputSchema: { app_id: z.string(), files: z.array(z.string()).max(40).optional().describe("Only these files") }, annotations: ro },
    safe(async ({ app_id, files }: { app_id: string; files?: string[] }) => {
      const v = await one<VersionRow>(env, `SELECT v.* FROM versions v JOIN apps a ON a.id=v.app_id WHERE a.id=? AND a.workspace_id=? ORDER BY v.status IN ('draft','live') DESC, v.n DESC`, app_id, ws), w = await readWork(env, ws, app_id, files);
      return { app_id, name: v?.name, icon: v?.icon, version: v?.n ?? "not saved yet", state: v?.status, ...w, ...(files ? { description_file: undefined } : {}) };
    }));

  s.registerTool("write_files", { title: "Write files", description: "Creates or replaces files of an app on the workbench. Leave app_id out to start a new app; the answer has its app_id for the next calls. Send a few files at a time, up to about 40 KB together. Each file is checked at once. If the server says it ran out of resources, send one file at a time. The person sees nothing until save_app.",
    inputSchema: { app_id: z.string().optional(), name: z.string().max(24).optional(), files: z.array(z.object({ path: z.string().describe("Such as App.tsx, lib/orders.ts or screens/Orders.tsx"), content: z.string() })).max(30).default([]), remove: z.array(z.string()).max(60).optional().describe("Files to delete") }, annotations: rw },
    safe(async (a: any) => writeFiles(env, ws, a)));

  s.registerTool("edit_file", { title: "Change part of a file", description: "Replaces exact pieces of text in one file, without sending the whole file again. Each old text must appear exactly once.", inputSchema: { app_id: z.string(), path: z.string(), changes: z.array(z.object({ old: z.string(), new: z.string() })).min(1).max(40) }, annotations: rw },
    safe(async (a: any) => editFile(env, ws, a)));

  s.registerTool("save_app", {
    title: "Save an app",
    description: "Checks all files and the description file together and saves them as a new version for the person to preview. Nothing goes into use until they choose to keep it. Apps that are unfinished or too thin come back with what is missing: build that, then save again.",
    inputSchema: {
      app_id: z.string().optional().describe("From write_files or list_apps"),
      name: z.string().min(1).max(24).describe("Short name under the icon"),
      icon: z.string().min(1).max(16).describe("One emoji, used until the drawn icon is ready"),
      icon_svg: z.string().max(40000).optional().describe("The app icon you draw, as SVG. Always include it for a new app; see the build guide. Leave it out to keep the current icon."),
      code: z.string().optional().describe("Only for a tiny app in a single file, instead of write_files"),
      description_file: Manifest.optional().describe("Needed the first time and whenever it changes"),
      small: z.boolean().optional().describe("true only when the person asked for something tiny with one purpose, such as a tip calculator"),
      note: z.string().max(200).optional().describe("What changed, in one plain sentence"),
    }, annotations: rw,
  }, safe(async (a: any) => {
    const r = await saveDraft(env, ws, a);
    if (!r.ok) return { saved: false, app_id: r.app_id, ...(r.problems.length ? { fix_these: r.problems } : {}), ...(r.thin.length ? { not_finished_yet: r.thin, advice: "The person expects a complete product. Build what is missing, then save again." } : {}), notes: r.notes };
    await logStatement(env, ws, `${who.name} with Claude`, a.name, `Saved a version to preview: ${a.note ?? "new app"}`).run();
    return { saved: true, app_id: r.app_id, preview: `${origin}/h/app/${r.app_id}/preview`, next: "Ask the person to open the preview. Every screen is tested on their device at that moment. When they come back, call check_app, fix what it found, and then they can choose Keep.", notes: r.notes };
  }));

  s.registerTool("check_app", { title: "Check an app", description: "Whether the newest version and each of its screens opened without errors on the person's device, and whether they kept it.", inputSchema: { app_id: z.string() }, annotations: ro },
    safe(async ({ app_id }: { app_id: string }) => {
      const v = await one<VersionRow>(env, `SELECT v.* FROM versions v JOIN apps a ON a.id=v.app_id WHERE a.id=? AND a.workspace_id=? ORDER BY v.n DESC`, app_id, ws);
      if (!v) throw new Problem("There is no app with that id.");
      const report: any[] = JSON.parse((await one<{ report: string }>(env, `SELECT report FROM version_reports WHERE version_id=?`, v.id))?.report ?? "[]"), wrong = report.filter((x) => x.problem);
      return { version: v.n, screens_tested: report.length || undefined, screens_to_fix: wrong.length ? wrong.map((x) => `${x.title || x.path || "app"}: ${x.problem}`) : undefined, state: v.status === "live" ? "in use" : v.status === "draft" ? "waiting for the person" : "not kept", opened: { ok: "opened without errors", failed: "failed", untested: "not opened yet" }[v.opened], error: v.error ?? undefined, icon: (await one<{ failed: number }>(env, `SELECT failed FROM app_icons WHERE app_id=?`, app_id))?.failed ? "The drawn icon was not valid SVG, so the emoji is used. Send a new one with draw_icon." : undefined };
    }));

  s.registerTool("connect_software", { title: "Connect software", description: "Adds well-known software (Shopify, WooCommerce, Notion, Stripe, monday.com and more) or any software with an MCP address to the person's home, where they connect it with a sign-in or a few steps. Call it with nothing to see the list. For other APIs use propose_service.",
    inputSchema: { name: z.string().optional().describe("From the list"), address: z.string().optional().describe("An MCP address, when the software is not on the list"), title: z.string().max(40).optional(), about: z.string().max(200).optional() }, annotations: rw },
    safe(async (a: any) => {
      if (!a.name && !a.address) return { list: await directory(env), otherwise: "If the vendor has an MCP address, send it as address. If it has an API, describe it with propose_service." };
      if (a.name) await startFromDirectory(env, who, { name: a.name }, origin); else return proposeService(env, who, { name: (String(a.title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "") || "software").slice(0, 28), title: a.title ?? new URL(a.address).hostname, about: a.about ?? `Software at ${new URL(a.address).hostname}`, kind: "mcp", base_url: a.address, auth: { type: "sign_in", help: "You sign in on their own page and choose what to share." } }, origin);
      const st: any = await serviceState(env, ws, a.name); return { added: true, service: a.name, state: st.state, requests: st.description.requests, next: st.state.startsWith("in use") ? "It is connected. Build the app." : st.description.kind === "mcp" ? `Ask the person to open ${origin}/h/ and connect it. What it offers is known after that: call check_service, then build.` : `Build the app now, with service_samples for every reading request, so the person can look at it at once. Also tell them that ${origin}/h/ shows how to connect ${st.description.title} step by step.` };
    }));

  s.registerTool("propose_service", {
    title: "Describe any API or data source",
    description: "Lets apps read from, and make changes in, any software with an API, and read live data (weather, transport, prices, news, open data). You describe the addresses and answers from the vendor's real documentation. Sources without a key are tested at once and need nothing from the person until they keep the app, so prefer them for live data. Read the guide's topic software first. Sending an existing name proposes a change to it.",
    inputSchema: { service: Service }, annotations: rw,
  }, safe(async ({ service }: { service: unknown }) => proposeService(env, who, service, origin)));

  s.registerTool("check_service", { title: "Check a service", description: "Whether connected software is ready, every request with what it needs, and the structure of its answers. Call this before writing an app that uses it. Long lists come back as names; ask for the ones you need.", inputSchema: { service: z.string(), requests: z.array(z.string()).max(30).optional() }, annotations: ro },
    safe(async ({ service, requests }: { service: string; requests?: string[] }) => serviceState(env, ws, service, requests)));

  s.registerTool("draw_icon", { title: "Draw an app icon", description: "Replaces the icon of an app that is already in use with one you draw as SVG. Follow the icon rules in the build guide.", inputSchema: { app_id: z.string(), icon_svg: z.string().max(40000) }, annotations: rw },
    safe(async ({ app_id, icon_svg }: { app_id: string; icon_svg: string }) => {
      const a = await live(env, ws, app_id); if (!a) throw new Problem("That app is not in use yet. Put the icon in save_app instead.");
      const c = cleanIcon(icon_svg); if (c.problem) return { saved: false, fix_this: c.problem };
      await env.DB.batch([iconStatement(env, app_id, c.svg!), logStatement(env, ws, `${who.name} with Claude`, a.app.name, "New icon")]);
      return { saved: true, next: "The icon appears the next time the person opens their home. Icons already on a phone's home screen change only when they are added again." };
    }));

  s.registerTool("propose_connection", {
    title: "Propose a connection",
    description: "Suggests that when one app announces an event, another app runs one of its actions, or connected software makes a change (such as creating an invoice or a task there). It is checked and then waits for the person's approval. Apps must be in use and software connected.",
    inputSchema: {
      from_app: z.string().describe("app_id"), event: z.string(), to_app: z.string().optional().describe("app_id of the receiving app"), to_software: z.string().optional().describe("Name of connected software, instead of to_app"), action: z.string().describe("The app's action, or the software's request"),
      mapping: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).describe('Action input to value. "$hours" takes the event field hours; anything else is a fixed value. For software, text may also mix both: "Job ${title} is done"'),
      description: z.string().min(5).max(160).describe('Plain words the person will approve, such as "When a job is done, add its hours to Staff"'),
    }, annotations: rw,
  }, safe(async (a: any) => {
    if (a.to_software) {
      const c = { from_app: a.from_app, to_app: `software:${a.to_software}`, event: a.event, action: a.action, mapping: JSON.stringify(a.mapping) }, p = await problemWith(env, ws, c); if (p) return { proposed: false, fix_this: p };
      if (await one(env, `SELECT 1 FROM connections WHERE workspace_id=? AND from_app=? AND event=? AND to_app=? AND action=? AND status IN ('pending','active','paused')`, ws, c.from_app, c.event, c.to_app, c.action)) throw new Problem("That connection already exists.");
      await run(env, `INSERT INTO connections (id, workspace_id, from_app, event, to_app, action, mapping, description, status, created) VALUES (?,?,?,?,?,?,?,?,'pending',?)`, id(), ws, c.from_app, c.event, c.to_app, c.action, c.mapping, a.description, Date.now());
      return { proposed: true, next: "Ask the person to approve it in their home. After that it happens by itself, without a question each time." };
    }
    if (!a.to_app) throw new Problem("Say which app or software receives it.");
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
