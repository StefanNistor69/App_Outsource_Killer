import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError, attempt, go, here, onToast, toast } from "./api";
import { finishIcons } from "./icons";
import { Frame } from "./Frame";
import type { Manifest } from "../shared/model";

interface AppInfo { id: string; name: string; icon: string; live: string | null; draft: string | null; draft_n: number | null; icon_rev: number | null; icon_svg: string | null; draft_svg: string | null }
interface Conn { id: string; from_app: string; to_app: string; event: string; action: string; mapping: string; description: string; status: "pending" | "active" | "paused"; reason: string | null; last_run: number | null }
interface Home { me: { id: string; name: string; role: "manager" | "worker" }; workspace: string; apps: AppInfo[]; connections: Conn[]; cursor: number }
const CORDS = ["#2747d8", "#e09600", "#c2327a", "#00857c", "#7a4fd0", "#c9502b"];
const cord = (i: number) => CORDS[i % CORDS.length];
const ready = (a: AppInfo) => !!a.icon_rev && a.icon_svg === null;
const iconUrl = (a: AppInfo) => `/icon/${a.id}.png?v=${a.icon_rev}`;
const Icon = ({ a, size = 56 }: { a: AppInfo; size?: number }) => ready(a) ? <img className="appicon" src={iconUrl(a)} alt="" width={size} height={size} /> : a.draft_svg && !a.live ? <img className="appicon" src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(a.draft_svg)} alt="" width={size} height={size} /> : <span className="icon">{a.icon}</span>;
const standalone = () => matchMedia("(display-mode: standalone)").matches || !!(navigator as any).standalone;
const isIos = () => /iphone|ipad/i.test(navigator.userAgent) || (/mac/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isAndroid = () => /android/i.test(navigator.userAgent);
const ago = (t: number) => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" }); };

function Btn({ kind = "", onClick, children, disabled, type = "button" }: { kind?: string; onClick?: () => unknown; children: ReactNode; disabled?: boolean; type?: "button" | "submit" }) {
  const [busy, set] = useState(false);
  return <button type={type} className={`btn ${kind}`} disabled={disabled || busy} onClick={async () => { const r = onClick?.(); if (r instanceof Promise) { set(true); await r.finally(() => set(false)); } }}>{children}</button>;
}
const Page = ({ title, back = "/", children, end }: { title: string; back?: string | null; children: ReactNode; end?: ReactNode }) => <div className="page"><header className="top">{back && <button className="back" onClick={() => go(back)}>Back</button>}{end}</header><h1>{title}</h1>{children}</div>;

export function App() {
  const [path, setPath] = useState(here()), [home, setHome] = useState<Home | null | "out">(null), [note, setNote] = useState<{ t: string; bad: boolean; n: number } | null>(null), [offline, setOffline] = useState(false);
  useEffect(() => { const f = () => { setPath(here()); scrollTo(0, 0); }; addEventListener("popstate", f); return () => removeEventListener("popstate", f); }, []);
  useEffect(() => onToast((t, bad = false) => setNote({ t, bad, n: Date.now() })), []);
  useEffect(() => { if (!note) return; const k = setTimeout(() => setNote(null), note.bad ? 6000 : 2800); return () => clearTimeout(k); }, [note]);
  const refresh = useCallback(async () => {
    try { setHome(await api<Home>("home")); setOffline(false); } catch (e) { const s = (e as ApiError).status; if (s === 401) setHome("out"); else setOffline(true); }
  }, []);
  useEffect(() => { refresh(); const k = setInterval(() => document.visibilityState === "visible" && refresh(), 3000); const v = () => document.visibilityState === "visible" && refresh(); addEventListener("visibilitychange", v); return () => { clearInterval(k); removeEventListener("visibilitychange", v); }; }, [refresh]);
  useEffect(() => { if (home && home !== "out") { const next = new URLSearchParams(location.search).get("next"); if (next?.startsWith("/authorize?")) location.href = next; } }, [home]);

  useEffect(() => { if (home && home !== "out" && home.me.role === "manager") finishIcons(home.apps).then((did) => { if (did) refresh(); }); }, [home, refresh]);

  const pinned = /^\/a\/([^/]+)/.exec(location.pathname)?.[1];
  const parts = path.split("/").filter(Boolean);
  let view: ReactNode;
  if (!home) view = <div className="page">{offline && <><h1>You are offline</h1><p>Your apps need a connection. This page will continue when you are back.</p></>}</div>;
  else if (home === "out") view = <Door invite={parts[0] === "join" ? parts[1] : undefined} done={refresh} />;
  else if (pinned) view = <Pinned home={home} id={pinned} />;
  else {
    const h = home, app = parts[0] === "app" ? h.apps.find((a) => a.id === parts[1]) : undefined, boss = h.me.role === "manager";
    if (app && parts[2] === "preview" && boss) view = app.draft ? <Preview key={app.draft} home={h} app={app} refresh={refresh} /> : <Page title="Nothing to preview"><p>This version has already been kept or discarded.</p></Page>;
    else if (app && parts[2] === "settings" && boss) view = <Settings home={h} app={app} refresh={refresh} />;
    else if (app?.live && parts[2] === "pin") view = <Pin app={app} />;
    else if (app?.live) view = <div className="run"><header><button className="back" onClick={() => go("/")}>Home</button><span>{app.name}</span>{boss ? <button className="back" onClick={() => go(`/app/${app.id}/settings`)}>Details</button> : <button className="back" onClick={() => go(`/app/${app.id}/pin`)}>Add to phone</button>}</header><Frame key={app.live} version={app.live} app={app.id} me={h.me} name={app.name} cursor={h.cursor} /></div>;
    else if (path === "/create" && boss) view = <Create home={h} />;
    else if (path === "/connections" && boss) view = <Connections home={h} refresh={refresh} />;
    else if (path === "/activity" && boss) view = <Activity />;
    else if (path === "/team" && boss) view = <Team me={h.me.id} />;
    else if (path === "/install") view = <Page title="Add to your home screen"><InstallSteps /></Page>;
    else view = <Board home={h} refresh={refresh} />;
  }
  return <>{view}{offline && home && <div className="offline" role="status">Offline. Changes cannot be saved right now.</div>}<div className="toasts" aria-live="polite">{note && <div key={note.n} className={note.bad ? "toast bad" : "toast"}>{note.t}</div>}</div></>;
}

/* The board: apps as sockets, connections as cords between them. */
function Board({ home, refresh }: { home: Home; refresh(): void }) {
  const box = useRef<HTMLDivElement>(null), [lines, setLines] = useState<{ d: string; ends: number[][]; c: Conn; i: number }[]>([]), [size, setSize] = useState(0), [menu, setMenu] = useState(false);
  const boss = home.me.role === "manager", shown = home.connections.filter((c) => c.status !== "pending"), sig = JSON.stringify([home.apps.map((a) => a.id), shown.map((c) => [c.id, c.status, c.last_run])]);
  const installed = standalone();
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem("no-install") === "1"; } catch { return false; } });
  useEffect(() => { const f = () => setSize(innerWidth); addEventListener("resize", f); document.fonts?.ready.then(f); return () => removeEventListener("resize", f); }, []);
  useLayoutEffect(() => {
    const o = box.current?.getBoundingClientRect(); if (!o) return;
    const at = (id: string) => box.current!.querySelector(`[data-app="${id}"]`)?.getBoundingClientRect(), mid = (r: DOMRect) => r.left + r.width / 2;
    // Each cord end gets its own socket on the tile edge, ordered by where the cord goes, so cords cross as little as possible.
    const ends: { key: string; r: DOMRect; other: number; n: number; side: 0 | 1 }[] = [], plan: { c: Conn; i: number; level: boolean; down: boolean }[] = [];
    shown.forEach((c, i) => {
      const a = at(c.from_app), b = at(c.to_app); if (!a || !b) return;
      const level = Math.abs(a.top - b.top) < 10, down = level || a.top < b.top, n = plan.push({ c, i, level, down }) - 1;
      ends.push({ key: c.from_app + (down ? "b" : "t"), r: a, other: mid(b), n, side: 0 }, { key: c.to_app + (level || !down ? "b" : "t"), r: b, other: mid(a), n, side: 1 });
    });
    const spot = (n: number, side: 0 | 1) => { const e = ends.find((x) => x.n === n && x.side === side)!, row = ends.filter((x) => x.key === e.key).sort((x, y) => x.other - y.other || x.n - y.n); return [e.r.left - o.left + (e.r.width * (row.indexOf(e) + 1)) / (row.length + 1), (e.key.endsWith("b") ? e.r.bottom : e.r.top) - o.top]; };
    setLines(plan.map((p, n) => { const [x1, y1] = spot(n, 0), [x2, y2] = spot(n, 1), s = p.level ? 46 : Math.max(34, Math.abs(y2 - y1) * 0.6), q1 = p.down ? s : -s, q2 = p.level || !p.down ? s : -s; return { c: p.c, i: p.i, ends: [[x1, y1], [x2, y2]], d: `M${x1} ${y1}C${x1} ${y1 + q1} ${x2} ${y2 + q2} ${x2} ${y2}` }; }));
  }, [sig, size]);
  const waiting = home.connections.filter((c) => c.status === "pending"), stuck = home.connections.filter((c) => c.status === "paused" && c.reason), drafts = home.apps.filter((a) => a.draft);
  return <div className="page board">
    <header className="top"><h1>{home.workspace}</h1><button className="back" aria-expanded={menu} onClick={() => setMenu(!menu)}>Menu</button></header>
    {menu && <nav className="menu">{boss && <><button onClick={() => go("/connections")}>Connections</button><button onClick={() => go("/activity")}>Activity</button><button onClick={() => go("/team")}>Team</button><button onClick={() => go("/create")}>Connect Claude</button></>}<button onClick={() => go("/install")}>Add to home screen</button><button onClick={() => attempt(async () => { await api("logout", {}); location.href = "/h/"; })}>Sign out</button></nav>}
    {!installed && !hidden && <section className="notice"><p><b>Add this to your home screen</b>It opens like any other app on your phone.</p><div><Btn onClick={() => go("/install")}>Show me how</Btn><Btn kind="quiet" onClick={() => { setHidden(true); try { localStorage.setItem("no-install", "1"); } catch {} }}>Not now</Btn></div></section>}
    {drafts.map((a) => <section className="notice" key={a.id}><p><b>{a.name} is ready to try</b>{a.live ? "Claude made a new version. Yours stays as it is until you choose." : "Claude built this app. Look at it before you keep it."}</p><div><Btn onClick={() => go(`/app/${a.id}/preview`)}>Open preview</Btn></div></section>)}
    {waiting.map((c) => <Ask key={c.id} c={c} home={home} refresh={refresh} />)}
    {stuck.map((c) => <section className="notice warn" key={c.id}><p><b>A connection is paused</b>{c.description}. {c.reason}</p><div><Btn kind="quiet" onClick={() => go("/connections")}>Look at it</Btn></div></section>)}
    {home.apps.length === 0 ? <section className="blank">{boss ? <><h2>Describe an app. Use it a minute later.</h2><p>Claude builds the app, you try it, and it appears here. Apps you connect show a cord between them.</p></> : <><h2>No apps for you yet</h2><p>Your manager chooses which apps workers can open. They will appear here.</p></>}</section>
      : <div className="sockets" ref={box}>
        <svg className="cords" aria-hidden="true">{lines.map((l) => <g key={l.c.id} style={{ color: cord(l.i) }} className={l.c.status}><path className="shade" d={l.d} /><path className="cord" d={l.d} />{l.c.last_run && Date.now() - l.c.last_run < 6000 && <path key={l.c.last_run} className="pulse" d={l.d} pathLength={100} />}{l.ends.map(([x, y], k) => <circle key={k} cx={x} cy={y} r="7" />)}</g>)}</svg>
        {home.apps.map((a) => <button key={a.id} data-app={a.id} className={a.live ? "socket" : "socket new"} onClick={() => go(a.live ? `/app/${a.id}` : `/app/${a.id}/preview`)}><Icon a={a} /><span className="name">{a.name}</span>{!a.live && <small>Preview</small>}</button>)}
      </div>}
    {boss && <div className="dock"><Btn onClick={() => go("/create")}>Create an app</Btn></div>}
  </div>;
}

function Ask({ c, home, refresh }: { c: Conn; home: Home; refresh(): void }) {
  const f = home.apps.find((a) => a.id === c.from_app), t = home.apps.find((a) => a.id === c.to_app);
  const act = (v: string, m: string) => attempt(async () => { await api(`connections/${c.id}/${v}`, {}); await refresh(); }, m);
  return <section className="notice ask"><p><b>{f?.icon} {f?.name} wants to update {t?.icon} {t?.name}</b>{c.description}. Allow?</p><div><Btn onClick={() => act("allow", "Allowed")}>Allow</Btn><Btn kind="quiet" onClick={() => act("remove", "Not allowed")}>Don't allow</Btn></div></section>;
}

function Preview({ home, app, refresh }: { home: Home; app: AppInfo; refresh(): Promise<void> }) {
  const [d, set] = useState<any>(null), [state, setState] = useState<{ ok: boolean; error?: string } | null>(null), [sheet, setSheet] = useState(false), sent = useRef(false);
  useEffect(() => { attempt(async () => set(await api(`apps/${app.id}`))); }, [app.id]);
  const v = d?.versions.find((x: any) => x.id === app.draft), m: Manifest | undefined = v?.manifest;
  const opened = (ok: boolean, error?: string) => { if (sent.current && ok) return; sent.current = true; attempt(async () => { await api(`versions/${app.draft}/opened`, { ok, error }); setState({ ok, error }); }); };
  const discard = () => attempt(async () => { await api(`versions/${app.draft}/discard`, {}); await refresh(); go("/"); }, "Discarded");
  const keep = () => attempt(async () => { const r = await api(`versions/${app.draft}/keep`, {}); await refresh(); go("/"); toast(r.paused.length ? r.paused.length === 1 ? "Kept. One connection is paused because it no longer fits." : `Kept. ${r.paused.length} connections are paused because they no longer fit.` : `${v.name} is ready`); });
  return <div className="run">
    <header className="try"><button className="back" onClick={() => go("/")}>Home</button><span>Trying {v?.name ?? app.name} with sample data</span></header>
    {m && <Frame version={app.draft!} app={app.id} me={home.me} name={v.name} preview={m} onOpened={opened} />}
    <footer>{state && !state.ok ? <p className="err">This version has an error: {state.error} Tell Claude "check the {v.name} app" and it can fix it.</p> : null}
      <Btn kind="quiet" onClick={discard}>Discard</Btn><Btn disabled={!state?.ok} onClick={() => setSheet(true)}>{state ? "Keep this app" : "Testing…"}</Btn></footer>
    {sheet && m && <div className="back-drop" onClick={(e) => e.target === e.currentTarget && setSheet(false)}><div className="sheet" role="dialog" aria-modal="true" aria-label="What this app may do">{app.draft_svg && <img className="appicon" src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(app.draft_svg)} alt={`${v.name} icon`} width={72} height={72} />}<h2>{v.name} will be able to</h2><Perms m={m} types={d.types} /><div className="pair"><Btn kind="quiet" onClick={() => setSheet(false)}>Back</Btn><Btn onClick={keep}>Allow and keep</Btn></div></div></div>}
  </div>;
}
const label = (m: Manifest, types: Record<string, string>, t: string) => m.custom_types.find((c) => c.name === t)?.label ?? types[t] ?? t;
const Perms = ({ m, types }: { m: Manifest; types: Record<string, string> }) => <><ul className="perms">{m.data.map((p) => <li key={p.type}><b>{p.access === "write" ? "See and change" : "See"} {label(m, types, p.type)}</b>{p.why}.{p.worker !== "none" && <em> Workers can {p.worker === "write" ? "see and change" : "see"} this too.</em>}</li>)}{!m.data.length && <li><b>No shared data</b>It works on its own.</li>}</ul>{m.data.every((p) => p.worker === "none") && <p className="fine">Only managers will see this app.</p>}</>;

function Settings({ home, app, refresh }: { home: Home; app: AppInfo; refresh(): Promise<void> }) {
  const [d, set] = useState<any>(null), load = useCallback(() => attempt(async () => set(await api(`apps/${app.id}`))), [app.id]), [sure, setSure] = useState(false);
  useEffect(() => { load(); }, [load, app.live]);
  if (!d) return <Page title={app.name} back={`/app/${app.id}`}><i /></Page>;
  const live = d.versions.find((v: any) => v.id === app.live), m: Manifest | undefined = live?.manifest;
  return <Page title={app.name} back={app.live ? `/app/${app.id}` : "/"}>
    <div className="ident"><Icon a={app} size={84} /><p>{m?.summary}</p></div>
    {app.live && <Btn onClick={() => go(`/app/${app.id}/pin`)}>Add to home screen</Btn>}
    <h2>What it may use</h2>
    <ul className="switches">{d.grants.map((g: any) => <li key={g.type}><label><span><b>{m ? label(m, d.types, g.type) : g.type}</b>{g.access === "write" ? "See and change" : "See only"}{g.worker !== "none" && ", workers included"}</span><input type="checkbox" role="switch" checked={!g.revoked} onChange={(e) => attempt(async () => { await api(`apps/${app.id}/permission`, { type: g.type, allow: e.target.checked }); await load(); }, e.target.checked ? "Allowed" : "Turned off")} /></label></li>)}</ul>
    {m && (m.rules.length > 0) && <><h2>How it works</h2><ul className="plain">{m.rules.map((r) => <li key={r}>{r}</li>)}</ul></>}
    <h2>Change it</h2><p>In Claude, say what you want, such as <q>In my Patchbay home, add a field for materials used to {app.name}</q>. You can also ask for a new icon.</p>
    <h2>Versions</h2>
    <ul className="rows">{d.versions.map((v: any) => <li key={v.id}><span><b>Version {v.n}{v.id === app.live && ", in use"}</b>{v.note}<small>{ago(v.created)}</small></span>{v.id !== app.live && v.status === "old" && v.opened === "ok" && <Btn kind="quiet" onClick={() => attempt(async () => { await api(`versions/${v.id}/keep`, {}); await refresh(); await load(); }, `Went back to version ${v.n}`)}>Use this</Btn>}</li>)}</ul>
    {!sure ? <Btn kind="danger" onClick={() => setSure(true)}>Delete app</Btn> : <section className="notice warn"><p><b>Delete {app.name}?</b>Its versions and connections are removed. Shared records, such as customers, stay for your other apps.</p><div><Btn kind="danger" onClick={() => attempt(async () => { await api(`apps/${app.id}/delete`, {}); await refresh(); go("/"); }, "Deleted")}>Delete app</Btn><Btn kind="quiet" onClick={() => setSure(false)}>Keep it</Btn></div></section>}
  </Page>;
}

function Connections({ home, refresh }: { home: Home; refresh(): Promise<void> }) {
  const act = (c: Conn, v: string, m: string) => attempt(async () => { await api(`connections/${c.id}/${v}`, {}); await refresh(); }, m);
  const shown = home.connections.filter((c) => c.status !== "pending"), nm = (id: string) => home.apps.find((a) => a.id === id)?.name;
  return <Page title="Connections">
    {home.connections.filter((c) => c.status === "pending").map((c) => <Ask key={c.id} c={c} home={home} refresh={refresh} />)}
    {!home.connections.length && <p>Nothing is connected yet. Keep two apps, then ask Claude: <q>Connect the apps in my Patchbay home</q>.</p>}
    <ul className="rows cords-list">{shown.map((c, i) => <li key={c.id} style={{ borderColor: cord(i) }}><span><b>{c.description}</b>{nm(c.from_app)} updates {nm(c.to_app)}<small>{c.status === "paused" ? `Paused. ${c.reason ?? ""}` : c.reason ?? (c.last_run ? `Last ran ${ago(c.last_run)}` : "Has not run yet")}</small></span><div>{c.status === "active" ? <Btn kind="quiet" onClick={() => act(c, "pause", "Paused")}>Pause</Btn> : <Btn onClick={() => act(c, "resume", "Resumed")}>Resume</Btn>}<Btn kind="quiet" onClick={() => act(c, "remove", "Removed")}>Remove</Btn></div></li>)}</ul>
  </Page>;
}

function Activity() {
  const [log, set] = useState<any[] | null>(null);
  useEffect(() => { attempt(async () => set((await api("log")).log)); }, []);
  return <Page title="Activity"><p>Every change apps make to shared data, and everything the gatekeeper refused.</p>{log?.length === 0 && <p>Nothing has happened yet.</p>}<ul className="rows log">{log?.map((l) => <li key={l.id} className={l.allowed ? "" : "no"}><span><b>{l.text}</b>{l.app}, {l.who}</span><small>{ago(l.ts)}</small></li>)}</ul></Page>;
}

function Team({ me }: { me: string }) {
  const [team, set] = useState<any[]>([]), [link, setLink] = useState(""), load = () => attempt(async () => set((await api("team")).team));
  useEffect(() => { load(); }, []);
  const invite = (role: string) => attempt(async () => setLink((await api("invite", { role })).link));
  return <Page title="Team"><ul className="rows">{team.map((p) => <li key={p.id}><span><b>{p.name}</b>{p.email}<small>{p.role === "manager" ? "Manager" : "Worker"}</small></span>{p.id !== me && <Btn kind="quiet" onClick={() => attempt(async () => { await api(`team/${p.id}/remove`, {}); await load(); }, `${p.name} no longer has access`)}>Remove</Btn>}</li>)}</ul>
    <h2>Invite someone</h2><p>Workers can use the apps you open to them. Managers can also build, approve and connect apps.</p><div className="pair"><Btn onClick={() => invite("worker")}>Invite a worker</Btn><Btn kind="quiet" onClick={() => invite("manager")}>Invite a manager</Btn></div>
    {link && <><p>Send this link. It works once and lasts 7 days.</p><Copy text={link} /></>}</Page>;
}
const Copy = ({ text }: { text: string }) => <div className="copy"><code>{text}</code><Btn kind="quiet" onClick={() => attempt(() => navigator.clipboard.writeText(text), "Copied")}>Copy</Btn></div>;

function Create({ home }: { home: Home }) {
  const ideas = ["Build me an app to plan jobs, with a customer, a worker and a date. The worker marks the job done and enters the hours.", "Build me an app to track what I eat and my calories each day.", "Build me an app to check stock and see what is running low."];
  return <Page title="Create an app">
    <p>You describe the app to Claude in a normal chat. Claude builds it and sends it here for you to try.</p>
    <h2>First time: connect Claude</h2>
    <ol className="steps"><li>In Claude on the web or desktop, open the connectors settings and add a custom connector.</li><li>Paste this address.<Copy text={`${location.origin}/mcp`} /></li><li>Choose Connect, then Allow. After that it also works in Claude on your phone.</li></ol>
    <h2>Then ask for an app</h2><p>Copy one of these to start, or write your own.</p>
    {ideas.map((t) => <Copy key={t} text={`Using my Patchbay connector: ${t}`} />)}
    {home.apps.filter((a) => a.live).length > 1 && <Copy text="Using my Patchbay connector: look at my apps and suggest how to connect them." />}
  </Page>;
}

/* Adding one app. The steps must happen on the app's own page, because that page carries its name and icon. */
function Pin({ app }: { app: AppInfo }) {
  const url = `/a/${app.id}?pin=1`, inside = standalone() && (isIos() || isAndroid());
  useEffect(() => { if (!inside) location.replace(url); }, [inside, url]);
  if (inside) return <Page title={`Add ${app.name}`} back={`/app/${app.id}`}><Icon a={app} size={96} /><p>Your phone adds icons from the browser. Copy this link and open it in {isIos() ? "Safari" : "Chrome"}.</p><Copy text={location.origin + url} /></Page>;
  return null;
}
function Pinned({ home, id }: { home: Home; id: string }) {
  const [guide, setGuide] = useState(new URLSearchParams(location.search).has("pin") && !standalone()), app = home.apps.find((a) => a.id === id);
  if (!app?.live) return <div className="page"><h1>This app is not available</h1><p>It was deleted, or you no longer have access to it.</p><a className="btn aslink" href="/h/">Open your home</a></div>;
  if (guide) return <div className="page"><header className="top"><a className="back aslink" href={`/h/app/${id}`}>Back</a></header><div className="ident pinhead"><Icon a={app} size={104} /><h1>Add {app.name} to your home screen</h1></div><InstallSteps pin /><Btn kind="quiet" onClick={() => { history.replaceState({}, "", `/a/${id}`); setGuide(false); }}>Use it here instead</Btn></div>;
  return <div className="run alone"><Frame key={app.live} version={app.live} app={app.id} me={home.me} name={app.name} cursor={home.cursor} /></div>;
}

function InstallSteps({ pin = false }: { pin?: boolean }) {
  const ios = isIos(), android = isAndroid(), [ready, setReady] = useState<any>((window as any).__install);
  useEffect(() => { const f = (e: Event) => { e.preventDefault(); setReady(e); }; addEventListener("beforeinstallprompt", f); return () => removeEventListener("beforeinstallprompt", f); }, []);
  return <>{ready && <p><Btn onClick={async () => { await ready.prompt(); }}>Add it now</Btn></p>}
    {(ios || !android) && <><h2>iPhone</h2><ol className="steps"><li>Open this page in Safari.</li><li>Tap Share. In newer versions of Safari it is behind the button with three dots.</li><li>Scroll down and tap Add to Home Screen, then Add.</li>{!pin && <li>Open it from your home screen and sign in once more.</li>}</ol></>}
    {(android || !ios) && <><h2>Android</h2><ol className="steps"><li>Open this page in Chrome.</li><li>Tap the menu with three dots.</li><li>Tap Add to Home screen, then Install.</li></ol></>}
    {!ios && !android && <><h2>Computer</h2><ol className="steps"><li>In Chrome or Edge, choose the install icon at the end of the address bar.</li></ol></>}</>;
}

function Door({ invite, done }: { invite?: string; done(): Promise<void> }) {
  const [mode, setMode] = useState<"in" | "new">(invite ? "new" : "in"), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [code, setCode] = useState(false);
  useEffect(() => { api("setup").then((r) => setCode(r.needs_code)).catch(() => {}); }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(""); setBusy(true);
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try { await api(mode === "in" ? "login" : invite ? "join" : "signup", { ...f, invite }); if (invite) go("/", true); await done(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  const F = (p: any) => <label className="field"><span>{p.label}</span><input required {...p} label={undefined} /></label>;
  return <div className="page door"><Mark /><h1>{invite ? "Join your team" : mode === "in" ? "Your apps, working together" : "Make your home"}</h1>
    <form onSubmit={submit} key={mode}>
      {mode === "new" && F({ label: "Your name", name: "name", autoComplete: "name" })}
      {mode === "new" && !invite && F({ label: "Name of your home or business", name: "workspace", autoComplete: "organization" })}
      {F({ label: "Email", name: "email", type: "email", autoComplete: "email" })}
      {F({ label: mode === "new" ? "Password, at least 10 characters" : "Password", name: "password", type: "password", minLength: mode === "new" ? 10 : undefined, autoComplete: mode === "new" ? "new-password" : "current-password" })}
      {mode === "new" && !invite && code && F({ label: "Sign-up code", name: "code" })}
      {err && <p className="err" role="alert">{err}</p>}
      <Btn type="submit" disabled={busy}>{invite ? "Join" : mode === "in" ? "Sign in" : "Create home"}</Btn>
    </form>
    {!invite && <button className="link" onClick={() => { setErr(""); setMode(mode === "in" ? "new" : "in"); }}>{mode === "in" ? "Create a new home" : "I already have an account"}</button>}</div>;
}
const Mark = () => <svg className="mark" viewBox="0 0 120 64" aria-hidden="true"><path d="M22 20C22 70 60 66 60 20" stroke="#2747d8" /><path d="M60 20C60 74 98 60 98 20" stroke="#e09600" />{[["22", "#2747d8"], ["60", "#c2327a"], ["98", "#e09600"]].map(([x, c]) => <g key={x}><circle cx={x} cy="18" r="13" fill="#17233b" stroke="none" /><circle cx={x} cy="18" r="6" fill={c} stroke="none" /></g>)}</svg>;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); (window as any).__install = e; });
