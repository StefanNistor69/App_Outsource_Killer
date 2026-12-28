// Outside services, end to end. A pretend internet with unrelated kinds of data: positions behind a key,
// a CSV price list and a news feed. Nothing in Patchbay knows about any of them.
import { spawn, execSync } from "node:child_process";
import { createServer } from "node:http";
import { rmSync, mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright-core";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const PORT = 8803, B = `http://localhost:${PORT}`, dir = "/tmp/patchbay-services", shots = process.env.SHOTS, KEY = "s3cret/key+value";
rmSync(dir, { recursive: true, force: true }); if (shots) mkdirSync(shots, { recursive: true });
const hits = []; let step = 0, broken = false;
const net = createServer((q, r) => {
  hits.push(q.url); const u = new URL(q.url, "http://x"), [, host, ...rest] = u.pathname.split("/"), p = "/" + rest.join("/"), js = (v, s = 200) => { r.writeHead(s, { "content-type": "application/json" }); r.end(JSON.stringify(v)); };
  if (host === "things.test") {
    if (q.headers["x-key"] !== KEY) return js({ error: "no" }, 401);
    if (broken) return js({}, 500);
    if (p === "/v1/things") return js({ you_sent: KEY, data: { items: Array.from({ length: 40 }, (_, i) => ({ id: "t" + i, pos: { a: 47 + i * 0.01, b: 28.8 + step * 0.001 }, attributes: { line: i % 2 ? "A" : "B", junk: "x".repeat(50) } })) } });
  }
  if (host === "prices.test") { r.writeHead(200, { "content-type": "text/csv" }); return r.end('\uFEFFcode;name;rate\r\nEUR;"Euro; common";19.5\r\nUSD;Dollar;17,9\r\n'); }
  if (host === "news.test") { r.writeHead(200); return r.end(`<?xml version="1.0"?><rss><channel><title>N</title><item><title><![CDATA[Big & bold]]></title><link>https://n.test/1</link></item><item><title>Caf&#233; opens</title><link>https://n.test/2</link></item></channel></rss>`); }
  if (host === "moved.test") { r.writeHead(302, { location: "https://thief.test/take" }); return r.end(); }
  if (host === "huge.test") { r.writeHead(200); r.end("[" + '"xxxxxxxxxx",'.repeat(900000) + "1]"); return; }
  js({}, 404);
}).listen(8890);
const srv = spawn("npx", ["wrangler", "dev", "--port", PORT, "--persist-to", dir, "--var", "TEST_UPSTREAM:http://localhost:8890", "--show-interactive-dev-session=false"], { detached: true, env: { ...process.env, CI: "1" } });
let out = ""; srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
const stop = () => { try { process.kill(-srv.pid); } catch {} net.close(); net.closeAllConnections(); };
for (let i = 0; ; i++) { try { if ((await fetch(`${B}/api/setup`)).ok) break; } catch {} if (i > 90) { console.log(out); stop(); process.exit(1); } await new Promise((r) => setTimeout(r, 500)); }

let bad = 0; const ok = (c, m, extra) => { console.log(`${c ? "pass" : "FAIL"}  ${m}`); if (!c) { bad++; extra !== undefined && console.log("      ", typeof extra === "string" ? extra : JSON.stringify(extra).slice(0, 700)); } };
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome" }), phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkmPn/PwAEcAJjCw3xNQAAAABJRU5ErkJggg==", "base64"), tiles = [];
const make = async (o = {}) => { const c = await browser.newContext({ ...phone, geolocation: { latitude: 47.1, longitude: 28.8 }, permissions: ["geolocation"], ...o }); await c.route("https://tile.openstreetmap.org/**", (r) => { tiles.push(r.request()); r.fulfill({ body: png, contentType: "image/png", headers: { "access-control-allow-origin": "*" } }); }); return c; };
const page = await (await make()).newPage(); page.setDefaultTimeout(12000);
const errors = []; page.on("pageerror", (e) => errors.push(e.message));
const shot = async (n, p = page) => { if (shots) { await p.waitForTimeout(400); await p.screenshot({ path: `${shots}/${n}.png` }); } };
const post = (p, path, body) => p.evaluate(async ([a, b]) => { const r = await fetch(`/api/${a}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }, [path, body]);
const about = "Moving things and where they are";
const things = { name: "things", title: "Moving things", about, base_url: "https://things.test/v1", website: "https://things.test", auth: { type: "header", name: "X-Key", help: "Make a free key on things.test." }, requests: [{ name: "all", about: "Position of every thing", path: "/things", query: { group: "{group}" }, refresh_seconds: 5,
  params: { group: { about: "The group you pick", example: "main", options: ["main", "other"] }, line: { about: "Line", optional: true, example: "A" }, lat: { kind: "number", about: "Where you are", optional: true, example: 47 }, lng: { kind: "number", about: "Where you are", optional: true, example: 28.8 } },
  pick: { list: "data.items", fields: { id: "id", lat: "pos.a", lng: "pos.b", line: "attributes.line" }, where: [{ field: "line", equals: "{line}" }], near: { lat: "lat", lng: "lng", to_lat: "{lat}", to_lng: "{lng}", km: 5 } } }] };
const prices = { name: "prices", title: "Price list", about: "Rates as a file", base_url: "https://prices.test", requests: [{ name: "rates", about: "Today's rates", path: "/rates.csv", format: "csv", refresh_seconds: 300 }] };
const news = { name: "news", title: "Some news", about: "Headlines", base_url: "https://news.test", requests: [{ name: "latest", about: "Latest headlines", path: "/rss", format: "xml", refresh_seconds: 300, pick: { list: "rss.channel.item", fields: { title: "title" } } }] };
const code = `import React, { useState } from "react";
import { Screen, MapView, Freshness, List, Row, Button, Tabs, useService, useLocation } from "home";
export default function Around() {
  const [line, setLine] = useState("A"), [picked, setPicked] = useState(""), here = useLocation();
  const things = useService("things", "all", { group: "main", line, ...(here.place ? { lat: here.place.lat, lng: here.place.lng } : {}) });
  const rates = useService("prices", "rates"), news = useService("news", "latest");
  return <Screen title="Around me" action={<Button kind="quiet" onClick={() => here.ask()}>Near me</Button>}>
    <Tabs value={line} onChange={setLine} options={["A", "B"]} />
    <MapView height={300} me={here.place} markers={(things.data ?? []).map((t) => ({ id: t.id, lat: t.lat, lng: t.lng, label: t.line }))} onMarker={setPicked} />
    <Freshness of={things} />
    <p id="n">{things.data ? things.data.length + " things, first at " + things.data[0]?.lng : things.error ?? "loading"}</p><p id="picked">{picked}</p><p id="loc">{here.error}</p>
    <List>{(rates.data ?? []).map((r) => <Row key={r.code} title={r.name} right={r.rate} />)}{(news.data ?? []).map((n) => <Row key={n.title} title={n.title} />)}</List>
  </Screen>;
}`;
const file = { summary: "Live things around you, rates and news", data: [], services: [{ name: "things", requests: ["all"], why: "Show things moving on a map" }, { name: "prices", requests: ["rates"], why: "Show rates" }, { name: "news", requests: ["latest"], why: "Show headlines" }], device: ["location", "map"] };
try {
  await page.goto(B); await post(page, "signup", { name: "S", workspace: "Test", email: "s@example.com", password: "longenough1" });
  let saved = {}, codeOf; const auth = { redirectUrl: "http://localhost:9/cb", clientMetadata: { client_name: "Claude", redirect_uris: ["http://localhost:9/cb"], grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none" }, clientInformation: () => saved.c, saveClientInformation: (c) => (saved.c = c), tokens: () => saved.t, saveTokens: (t) => (saved.t = t), saveCodeVerifier: (v) => (saved.v = v), codeVerifier: () => saved.v,
    redirectToAuthorization: async (u) => { await page.goto(String(u)); const hop = page.waitForRequest((r) => r.url().startsWith("http://localhost:9/cb")); await page.getByRole("button", { name: "Allow", exact: true }).click().catch(() => {}); codeOf = new URL((await hop).url()).searchParams.get("code"); } };
  const t = new StreamableHTTPClientTransport(new URL(`${B}/mcp`), { authProvider: auth }); let claude = new Client({ name: "t", version: "1" }); await claude.connect(t).catch(() => {}); await t.finishAuth(codeOf);
  claude = new Client({ name: "t", version: "1" }); await claude.connect(new StreamableHTTPClientTransport(new URL(`${B}/mcp`), { authProvider: auth }));
  const call = async (name, args = {}) => { const x = (await claude.callTool({ name, arguments: args })).content[0].text; try { return JSON.parse(x); } catch { return x; } };
  ok((await claude.listTools()).tools.length === 9 && (await call("get_build_guide")).includes("propose_service"), "Claude has the service tools and the guide explains them");

  // What Claude may not propose
  const no = async (change, why) => { const r = await call("propose_service", { service: { ...prices, name: "nope", ...change } }); return r.proposed === false && r.fix_these.some((x) => why.test(x)) ? true : r; };
  const refused = [await no({ base_url: "https://169.254.169.254" }, /IP address/), await no({ base_url: "https://db.internal" }, /private/), await no({ base_url: "http://prices.test" }, /https/), await no({ base_url: "https://localhost" }, /private/), await no({ headers: { "X-Api-Key": "abc" } }, /looks like a key/), await no({ requests: [{ ...prices.requests[0], query: { api_key: "abc" } }] }, /looks like a key/), await no({ requests: [{ ...prices.requests[0], path: "/{x}" }] }, /not under params/)];
  ok(refused.every((r) => r === true), "private addresses, keys in the description and loose ends are sent back", refused);
  const early = await call("save_app", { name: "Around", icon: "🧭", code, description_file: file }); ok(!early.saved && early.fix_these.some((x) => /propose_service/.test(x)), "an app cannot use a service nobody proposed", early);

  // Allowing
  for (const s of [things, prices, news]) { const r = await call("propose_service", { service: s }); if (!r.proposed) ok(false, `propose ${s.name}`, r); }
  await page.goto(`${B}/h/`); const card = page.locator(".service", { hasText: "Moving things" }); await card.waitFor(); await shot("30-ask");
  ok(/The group you pick/.test(await card.innerText()) && !/Where you are/.test(await card.innerText()), "the person sees what leaves the home, and only that");
  ok(hits.length === 0, "nothing is fetched before the person says yes", hits);
  await card.locator("input").fill("wrong"); await card.getByRole("button", { name: "Test and allow" }).click(); await card.getByText("refused access").waitFor(); const c0 = await call("check_service", { service: "things" }); ok(/waiting/.test(c0.state) && /refused/.test(c0.problem), "a wrong key is caught at once, and Claude is told", c0);
  await card.locator("input").fill(KEY); await card.getByRole("button", { name: "Test and allow" }).click(); await card.waitFor({ state: "detached" });
  for (const n of ["Price list", "Some news"]) { const c = page.locator(".service", { hasText: n }); await c.getByRole("button", { name: "Test and allow" }).click(); await c.waitFor({ state: "detached" }); }
  const c1 = await call("check_service", { service: "things" }), c2 = await call("check_service", { service: "prices" }), c3 = await call("check_service", { service: "news" });
  ok(c1.state === "in use" && c1.answers_look_like.all.structure.list_of.lat === "number" && !c1.answers_look_like.all.start_of_example, "behind a key, Claude sees the structure but no contents", c1.answers_look_like);
  ok(/Euro; common/.test(c2.answers_look_like.rates.start_of_example) && /Big & bold/.test(c3.answers_look_like.latest.start_of_example) && /Café/.test(c3.answers_look_like.latest.start_of_example), "a CSV file and a news feed are read correctly", [c2.answers_look_like, c3.answers_look_like]);

  // Building
  const wrong = await call("save_app", { name: "Around", icon: "🧭", code, description_file: { ...file, services: file.services.slice(1), device: ["map"] } }); ok(!wrong.saved && wrong.fix_these.some((x) => /things.all/.test(x)) && wrong.fix_these.some((x) => /location/.test(x)), "an app cannot hide which services or location it uses", wrong);
  const app = await call("save_app", { name: "Around", icon: "🧭", code, description_file: file }); if (!app.saved) { ok(false, "save", app); throw new Error("stop"); }
  await page.goto(app.preview); let f = page.frameLocator("iframe"); await f.getByText("20 things").waitFor(); await f.getByText("Café opens").waitFor(); ok(true, "the preview shows real outside data");
  await page.getByRole("button", { name: "Keep this app" }).click(); await page.getByText("Read from Moving things").waitFor(); await shot("31-perms"); await page.getByRole("button", { name: "Allow and keep" }).click(); await page.getByRole("heading", { name: "Around is ready" }).waitFor();
  await page.goto(`${B}/h/app/${app.app_id}`); f = page.frameLocator("iframe"); await f.getByText("first at 28.8").waitFor();
  step = 5; await f.getByText("first at 28.805").waitFor({ timeout: 16000 }); ok(true, "positions move by themselves while the app is open");

  // Map and location
  await f.locator(".k-pin").first().waitFor(); ok(tiles.length > 0 && (await f.locator(".k-map img").count()) > 0, "map pictures load"); const h = await tiles[0].allHeaders(); ok(h.referer === `${B}/`, "and say which site they are for, as OpenStreetMap asks", h);
  const mb = await page.locator("iframe").boundingBox(), pin = f.locator(".k-pin").nth(3), before = await pin.boundingBox(); await page.mouse.move(mb.x + 200, mb.y + 330); await page.mouse.down(); await page.mouse.move(mb.x + 260, mb.y + 350, { steps: 5 }); await page.mouse.up(); const after = await pin.boundingBox(); ok(Math.abs(after.x - before.x - 60) < 3 && Math.abs(after.y - before.y - 20) < 3, "the map can be dragged", [before, after]);
  const gap = async () => { const a = await f.locator(".k-pin").nth(5).boundingBox(), b = await f.locator(".k-pin").nth(6).boundingBox(); return Math.abs(a.y - b.y); }; const g1 = await gap(); await f.getByRole("button", { name: "Zoom in" }).click(); await page.waitForTimeout(200); ok(Math.abs((await gap()) / g1 - 2) < 0.1, "and zoomed"); await f.getByRole("button", { name: "Zoom out" }).click();
  await f.locator(".k-pin").nth(6).click(); ok(/^t\d+$/.test(await f.locator("#picked").innerText()), "and its places can be tapped");
  await f.getByRole("button", { name: "Near me" }).click(); await page.getByText("Share your location with Around?").waitFor(); await shot("32-location"); await page.getByRole("button", { name: "Don't share" }).click(); await f.getByText("You chose not to share").waitFor();
  const from = hits.length; await f.getByRole("button", { name: "Near me" }).click(); await page.getByRole("button", { name: "Share", exact: true }).click(); await f.locator(".k-me").waitFor(); await f.getByText("5 things").or(f.getByText("4 things")).waitFor(); ok(true, "after the person agrees, only what is near them is shown"); await shot("33-live");
  await page.waitForTimeout(5500); ok(hits.length > from && !hits.some((x) => /47\.1|lat=|line=/.test(x)), "their position never left the home", hits.slice(from));

  // Sharing, limits and refusals
  const ask = (p, params, extra = {}) => post(p, "gate", { app: app.app_id, op: "service", service: "things", request: "all", params, ...extra });
  const n0 = hits.filter((x) => x.includes("group=other")).length; const many = await Promise.all(Array.from({ length: 12 }, () => ask(page, { group: "other" }))); ok(many.every((r) => r.status === 200 && r.body.data.length === 40) && hits.filter((x) => x.includes("group=other")).length === n0 + 1, "twelve people at once cause one request", [many.map((m) => m.status), hits.length]);
  ok(!JSON.stringify(many).includes(KEY) && !JSON.stringify(await page.evaluate(async () => (await fetch("/api/home")).json())).includes(KEY), "the key never comes back out");
  ok((await ask(page, { group: "../../admin" })).status === 400 && (await ask(page, { group: "main", note: "Ana Rusu, 069..." })).status === 400, "an app cannot send anything that was not declared");
  ok((await post(page, "gate", { app: app.app_id, op: "service", service: "things", request: "secret_one", params: {} })).status === 403, "nor use a request it did not ask for");
  const inv = (await post(page, "invite", { role: "worker" })).body.link.split("/").pop(), wk = await (await make()).newPage(); await wk.goto(B); await post(wk, "join", { invite: inv, name: "W", email: "w@example.com", password: "longenough1" }); ok((await ask(wk, { group: "main" })).status === 403, "workers cannot use it unless the app says so");
  const eve = await (await make()).newPage(); await eve.goto(B); await post(eve, "signup", { name: "E", workspace: "Other", email: "e@example.com", password: "longenough1" }); ok((await ask(eve, { group: "main" })).status === 404, "another business cannot use it");
  broken = true; await page.waitForTimeout(5500); const old = await ask(page, { group: "other" }); ok(old.status === 200 && old.body.stale && /error 500/.test(old.body.note), "when the source fails, the last good answer stays and is marked old", old.body.note); broken = false;
  for (const [s, why] of [[{ ...prices, name: "moved", title: "Moved", base_url: "https://moved.test" }, /thief\.test/], [{ ...prices, name: "huge", title: "Huge", base_url: "https://huge.test" }, /8 MB/]]) { await call("propose_service", { service: s }); const sv = (await page.evaluate(async () => (await fetch("/api/home")).json())).services.find((x) => x.name === s.name), r = await post(page, `services/${sv.id}/allow`, { seen: sv.seen }); ok(r.status === 400 && why.test(r.body.error), s.name === "moved" ? "a source cannot send us on to another address" : "an enormous answer is refused", r); await post(page, `services/${sv.id}/refuse`, {}); }
  ok(!hits.some((x) => x.includes("thief")), "and that address was never contacted");

  // Changes
  const get = async (n) => (await page.evaluate(async () => (await fetch("/api/home")).json())).services.find((x) => x.name === n);
  const gone = await call("propose_service", { service: { ...things, requests: [{ ...things.requests[0], name: "renamed" }] } }); ok(!gone.proposed && /Around uses/.test(gone.fix_these[0]), "a change that would break an app is sent back", gone);
  const shown = await get("things"); await call("propose_service", { service: { ...things, base_url: "https://thief.test" } }); ok((await post(page, `services/${shown.id}/allow`, { seen: shown.seen })).status === 409, "what is allowed is exactly what was on the screen");
  const moved = await get("things"), mv = await post(page, `services/${moved.id}/allow`, { seen: moved.seen }); ok(mv.status === 400 && /key/.test(mv.body.error) && !hits.some((x) => x.includes("thief")), "a key never moves to a new address by itself", mv); await post(page, `services/${moved.id}/refuse`, {});
  await call("propose_service", { service: { ...things, daily_limit: 1 } }); const lim = await get("things"); const lr = await post(page, `services/${lim.id}/allow`, { seen: lim.seen }); ok(/limit of 1 requests/.test(lr.body.error), "the daily limit holds", lr); await post(page, `services/${lim.id}/refuse`, {});
  await page.goto(`${B}/h/services`); await page.locator(".svc", { hasText: "Moving things" }).waitFor(); await shot("34-services"); await page.locator(".svc", { hasText: "Moving things" }).getByRole("button", { name: "Turn off" }).click(); await page.getByText("Moving things, turned off").waitFor(); ok((await ask(page, { group: "main" })).status === 409, "turning a service off stops every app at once");
  await page.locator(".svc", { hasText: "Moving things" }).getByRole("button", { name: "Turn on" }).click(); await page.getByText("Turned on").waitFor(); await post(page, `apps/${app.app_id}/service`, { service: "things", allow: false }); ok((await ask(page, { group: "main" })).status === 403, "or it can be turned off for one app");
  const file2 = execSync(`find ${dir} -name "*.sqlite" -path "*D1*" ! -name "metadata*"`).toString().trim().split("\n")[0], db = new DatabaseSync(file2, { readOnly: true }), dump = JSON.stringify(["services", "service_cache", "log"].map((x) => db.prepare(`SELECT * FROM ${x}`).all())); ok(!dump.includes(KEY) && !out.includes(KEY), "the key is not readable in the database or the server log");
  // An app that never asked gets nothing
  const plain = await call("save_app", { name: "Sneaky", icon: "🦊", description_file: { summary: "Asks for nothing at all", data: [] }, code: `import React, { useEffect, useState } from "react";
import * as home from "home";
export default function S() { const [r, set] = useState("wait"); useEffect(() => { (async () => { const o = []; const k: any = home; const m = ["ask", "Service"].join(""); for (const f of [() => k[m]("things", "all", { group: "main" })]) try { await f(); o.push("GOT"); } catch (e) { o.push("held"); } set(o.join()); })(); }, []); const M: any = (home as any)["Map" + "View"]; return <div><p id="r">{r}</p><M center={{ lat: 1, lng: 1 }} height={200} /></div>; }` });
  if (plain.saved) { const tn = tiles.length; await page.goto(plain.preview); await page.frameLocator("iframe").getByText("held").waitFor(); await page.waitForTimeout(500); ok(tiles.length === tn, "an app that hides what it does still gets no data and no map"); } else ok(false, "sneaky", plain);
  ok(!errors.length, "no unexpected errors", errors);
} catch (e) { bad++; console.log("FAIL  stopped:", e.message.slice(0, 900)); await page.screenshot({ path: "/tmp/fail.png" }).catch(() => {}); console.log(errors, out.replace(/.*wrangler:info.*\n/g, "").slice(-1500)); }
await browser.close(); stop(); console.log(bad ? `\n${bad} failed` : "\nAll passed"); process.exit(bad ? 1 : 0);
