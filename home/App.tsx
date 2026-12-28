import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError, attempt, go, here, onToast, toast } from "./api";
import { finishIcons } from "./icons";
import qrcode from "qrcode-generator";
import { Frame, type Screen } from "./Frame";
import { CLIENT, type Manifest } from "../shared/model";

interface AppInfo { id: string; name: string; icon: string; live: string | null; draft: string | null; draft_n: number | null; icon_rev: number | null; icon_svg: string | null; draft_svg: string | null; device: string | null }
interface Conn { id: string; from_app: string; to_app: string; event: string; action: string; mapping: string; description: string; status: "pending" | "active" | "paused"; reason: string | null; last_run: number | null }
interface Setting { name: string; label: string; hint?: string; example: string; value?: string }
interface Svc { can_offer: boolean; kind: "http" | "mcp"; inputs: string[]; settings: Setting[]; sign_in: boolean; changes: string[]; names: Record<string, { about: string; change: boolean; serious: boolean }>; id: string; name: string; status: "pending" | "active" | "off"; changed: boolean; tested: boolean; mine: boolean; offered: boolean; seen: string; title: string; about: string; host: string; website?: string; limit: number; used: number; error: string | null; key_help: string | null; steps: string[]; key_url?: string; has_key: boolean; reads: string[]; sends: string[]; apps: string[] }
interface Home { operator: boolean; services: Svc[]; client: number; me: { id: string; name: string; role: "manager" | "worker" }; workspace: string; apps: AppInfo[]; connections: Conn[]; cursor: number }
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
  const [path, setPath] = useState(here()), [home, setHome] = useState<Home | null | "out">(null), [note, setNote] = useState<{ t: string; bad: boolean; n: number } | null>(null), [offline, setOffline] = useState<false | "phone" | string>(false);
  useEffect(() => { const f = () => { setPath(here()); scrollTo(0, 0); }; addEventListener("popstate", f); return () => removeEventListener("popstate", f); }, []);
  useEffect(() => onToast((t, bad = false) => setNote({ t, bad, n: Date.now() })), []);
  useEffect(() => { if (!note) return; const k = setTimeout(() => setNote(null), note.bad ? 6000 : 2800); return () => clearTimeout(k); }, [note]);
  const refresh = useCallback(async () => {
    try {
      const h = await api<Home>("home");
      // A phone can keep an old copy open for days. Reload once when the server has moved on, but never while someone is working in an app.
      if (h.client !== CLIENT && !/^\/(a|h\/app)\//.test(location.pathname)) { let tried = true; try { tried = sessionStorage.getItem("moved") === String(h.client); sessionStorage.setItem("moved", String(h.client)); } catch {} if (!tried) return location.reload(); }
      setHome(h); setOffline(false);
    } catch (e) { const s = (e as ApiError).status; if (s === 401) setHome("out"); else setOffline(s === 0 ? "phone" : (e as Error).message); }
  }, []);
  useEffect(() => { refresh(); const k = setInterval(() => document.visibilityState === "visible" && refresh(), 3000); const v = () => document.visibilityState === "visible" && refresh(); addEventListener("visibilitychange", v); return () => { clearInterval(k); removeEventListener("visibilitychange", v); }; }, [refresh]);
  useEffect(() => { if (home && home !== "out") { const next = new URLSearchParams(location.search).get("next"); if (next?.startsWith("/authorize?")) location.href = next; } }, [home]);

  useEffect(() => { if (home && home !== "out" && home.me.role === "manager") finishIcons(home.apps).then((did) => { if (did) refresh(); }); }, [home, refresh]);

  const pinned = /^\/a\/([^/]+)/.exec(location.pathname)?.[1];
  const parts = path.split("/").filter(Boolean);
  let view: ReactNode;
  if (parts[0] === "key" && parts[1]) view = <KeyHelp link={parts[1]} />;
  else if (!home) view = <div className="page">{offline === "phone" ? <><h1>You are offline</h1><p>Your apps need a connection. This page will continue when you are back.</p></> : offline && <><h1>Patchbay has a problem</h1><p>Your connection is fine, but the server could not answer. It tries again by itself. {offline}</p></>}</div>;
  else if (home === "out") view = <Door invite={parts[0] === "join" ? parts[1] : undefined} done={refresh} />;
  else if (pinned) view = <Pinned home={home} id={pinned} />;
  else {
    const h = home, app = parts[0] === "app" ? h.apps.find((a) => a.id === parts[1]) : undefined, boss = h.me.role === "manager";
    if (app && parts[2] === "preview" && boss) view = app.draft ? <Preview key={app.draft} home={h} app={app} refresh={refresh} /> : <Page title="Nothing to preview"><p>This version has already been kept or discarded.</p></Page>;
    else if (app && parts[2] === "settings" && boss) view = <Settings home={h} app={app} refresh={refresh} />;
    else if (app?.live && (parts[2] === "pin" || parts[2] === "ready")) view = <Pin app={app} fresh={parts[2] === "ready"} />;
    else if (app?.live) view = <div className="run"><header><button className="back" onClick={() => go("/")}>Home</button><span>{app.name}</span>{boss ? <button className="back" onClick={() => go(`/app/${app.id}/settings`)}>Details</button> : <button className="back" onClick={() => go(`/app/${app.id}/pin`)}>Add to phone</button>}</header>{boss && <Offer app={app} />}<Frame key={app.live} version={app.live} app={app.id} me={h.me} name={app.name} cursor={h.cursor} device={app.device ? JSON.parse(app.device) : []} /></div>;
    else if (path === "/create" && boss) view = <Create home={h} />;
    else if (path === "/connections" && boss) view = <Connections home={h} refresh={refresh} />;
    else if (parts[0] === "connected" && boss) { const t = h.services.find((s) => s.name === parts[1])?.title ?? "The source"; view = <Page title={`${t} is connected`}><TellClaude title={t} /></Page>; }
    else if (path === "/add" && boss) view = <AddSoftware home={h} refresh={refresh} />;
    else if (parts[0] === "connect" && boss) { const t = h.services.find((s) => s.id === parts[1]); view = <Page title={t?.title ?? "Connect"} back="/add">{t ? t.status !== "pending" && !t.changed ? <><p>{t.title} is already connected.</p><Btn onClick={() => go("/services")}>See it</Btn></> : <AskService s={t} refresh={refresh} /> : <i />}</Page>; }
    else if (path.split("?")[0] === "/services" && boss) view = <Services home={h} refresh={refresh} />;
    else if (path === "/activity" && boss) view = <Activity />;
    else if (path === "/team" && boss) view = <Team me={h.me.id} />;
    else if (path === "/install") view = <Page title="Add to your home screen"><InstallSteps /></Page>;
    else view = <Board home={h} refresh={refresh} />;
  }
  return <>{view}{offline && home && <div className="offline" role="status">{offline === "phone" ? "Offline. Changes cannot be saved right now." : "The server is not answering right now. Trying again."}</div>}<div className="toasts" aria-live="polite">{note && <div key={note.n} className={note.bad ? "toast bad" : "toast"}>{note.t}</div>}</div></>;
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
    {menu && <nav className="menu">{boss && <><button onClick={() => go("/connections")}>Connections</button><button onClick={() => go("/services")}>Connected software</button><button onClick={() => go("/activity")}>Activity</button><button onClick={() => go("/team")}>Team</button><button onClick={() => go("/create")}>Connect Claude</button></>}<button onClick={() => go("/install")}>Add to home screen</button><button onClick={() => attempt(async () => { await api("logout", {}); location.href = "/h/"; })}>Sign out</button></nav>}
    {!installed && !hidden && <section className="notice"><p><b>Add this to your home screen</b>It opens like any other app on your phone.</p><div><Btn onClick={() => go("/install")}>Show me how</Btn><Btn kind="quiet" onClick={() => { setHidden(true); try { localStorage.setItem("no-install", "1"); } catch {} }}>Not now</Btn></div></section>}
    {home.services.filter((s) => s.changed && !s.tested).map((s) => <AskService key={s.id + s.seen} s={s} short refresh={refresh} />)}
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

const softOf = (home: Home, c: Conn) => (c.to_app.startsWith("software:") ? home.services.find((s) => s.name === c.to_app.slice(9)) ?? { title: c.to_app.slice(9) } : null);
function Ask({ c, home, refresh }: { c: Conn; home: Home; refresh(): void }) {
  const f = home.apps.find((a) => a.id === c.from_app), t = home.apps.find((a) => a.id === c.to_app), soft = softOf(home, c);
  const act = (v: string, m: string) => attempt(async () => { await api(`connections/${c.id}/${v}`, {}); await refresh(); }, m);
  return <section className="notice ask"><p><b>{f?.icon} {f?.name} wants to {soft ? `make changes in ${soft.title}` : <>update {t?.icon} {t?.name}</>}</b>{c.description}. {soft && "It then happens by itself, without asking each time. "}Allow?</p><div><Btn onClick={() => act("allow", "Allowed")}>Allow</Btn><Btn kind="quiet" onClick={() => act("remove", "Not allowed")}>Don't allow</Btn></div></section>;
}

/* Connecting, for someone who has never done it. The same steps are shown to a helper who was sent the link. */
const pasteable = typeof navigator !== "undefined" && !!navigator.clipboard?.readText;
interface Steps { title: string; key_help: string | null; steps: string[]; key_url?: string; inputs: string[]; settings: Setting[]; sign_in: boolean }
interface Typed { keys: string[]; settings: Record<string, string> }
const Say = ({ t }: { t: string }) => { const m = /^([\s\S]*?)\s*\[\[([\s\S]+)\]\]\s*$/.exec(t); return m ? <>{m[1]}<Copy text={m[2]} /></> : <>{t}</>; };
function KeySteps({ s, send, label = "Connect", editing = false }: { s: Steps; send(v: Typed): Promise<unknown>; label?: string; editing?: boolean }) {
  const [keys, setKeys] = useState<string[]>(s.inputs.map(() => "")), [set, setSet] = useState<Record<string, string>>(Object.fromEntries(s.settings.map((x) => [x.name, x.value ?? ""]))), [err, setErr] = useState(""), [busy, setBusy] = useState(false), one = s.inputs.length === 1 && !s.settings.length;
  const go = async (k = keys) => { setErr(""); setBusy(true); try { await send({ keys: k, settings: set }); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const type = (i: number, v: string) => { setErr(""); setKeys(keys.map((x, j) => (j === i ? v : x))); };
  const paste = async (i: number) => { try { const t = (await navigator.clipboard.readText()).trim(); if (!t) return setErr("Nothing has been copied yet. Copy it first."); type(i, t); if (one) await go([t]); } catch { setErr("Your phone did not allow pasting with the button. Press and hold in the box, then choose Paste."); } };
  const ready = keys.every(Boolean) && s.settings.every((x) => set[x.name]), where = s.settings.map((x) => <li key={x.name}><label htmlFor={`set-${x.name}`}>{x.label}</label>{x.hint && <small>{x.hint}</small>}<div className="paste"><input id={`set-${x.name}`} autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={x.example} value={set[x.name]} disabled={busy} onChange={(e) => { setErr(""); setSet({ ...set, [x.name]: e.target.value }); }} /></div></li>);
  return <div className="keysteps"><p>{s.key_help}</p><ol className="steps">{where}
    {s.key_url && <li>{one ? "Open the page and come back here when you have the key." : "Open this page. Keep Patchbay open too, and come back for each next step."}<a className="btn aslink" href={s.key_url} target="_blank" rel="noreferrer">Open {s.title}</a></li>}
    {s.steps.map((t) => <li key={t}><Say t={t} /></li>)}
    {s.inputs.length > 0 && <li>{s.inputs.length === 1 ? "Paste the key here." : "Paste both here."}{s.inputs.map((l, i) => <div key={l}>{s.inputs.length > 1 && <b className="lbl">{l}</b>}<div className="paste"><input aria-label={`${l} for ${s.title}`} type="password" autoComplete="off" spellCheck={false} value={keys[i]} disabled={busy} onChange={(e) => type(i, e.target.value)} />{one && keys[i] ? <Btn disabled={busy} onClick={() => go()}>{busy ? "Checking" : label}</Btn> : pasteable && !keys[i] && <Btn kind={one ? "" : "quiet"} disabled={busy} onClick={() => paste(i)}>Paste</Btn>}</div></div>)}</li>}</ol>
    {err && <p className="err" role="alert">{err}</p>}
    {!one && <Btn disabled={busy || (!ready && !editing)} onClick={() => go()}>{busy ? "Checking" : s.sign_in ? `Sign in to ${s.title}` : label}</Btn>}
    <p className="fine">{s.sign_in ? "Patchbay keeps only a locked pass, which you can end at any time." : "This is stored locked."} Neither Claude nor your apps can see it.</p></div>;
}

/* Software waiting for a yes. Sources without a key never get here: those are allowed together with the app. */
function AskService({ s, refresh, editing = false, done, short }: { s: Svc; refresh(): Promise<void> | void; editing?: boolean; done?(): void; short?: boolean }) {
  const steps = (s.inputs.length > 0 || s.settings.length > 0) && (!s.has_key || editing), sign = s.sign_in && !steps && (!s.has_key || editing), [link, setLink] = useState("");
  const allow = async (body: object) => { const r = await api(`services/${s.id}/allow`, { ...body, seen: s.seen }); if (r.go) { location.href = r.go; await new Promise(() => {}); } await refresh(); if (done) { done(); toast(`${s.title} is connected`); } else go(`/connected/${s.name}`); };
  const act = (v: string, m: string) => attempt(async () => { await api(`services/${s.id}/${v}`, { seen: s.seen }); await refresh(); done?.(); }, m);
  const help = () => attempt(async () => {
    const url = (await api(`services/${s.id}/helper`, { seen: s.seen })).link, text = `Can you help me connect ${s.title}? The steps are here:`;
    setLink(url); if (navigator.share && (isIos() || isAndroid())) await navigator.share({ text, url }).catch(() => {});
  });
  const few = (l: string[]) => (l.length > 4 ? `${l.slice(0, 3).join("; ")}; and ${l.length - 3} more` : l.join("; "));
  if (short && steps && s.inputs.length + s.settings.length > 1) return <section className="notice ask service"><p><b>Connect {s.title}</b>{s.about}. Patchbay shows you each step.</p><div><Btn onClick={() => go(`/connect/${s.id}`)}>Start</Btn><Btn kind="quiet" onClick={() => act("refuse", "Not connected")}>Not now</Btn></div></section>;
  const facts = <dl><dt>From</dt><dd>{s.host}</dd>{s.reads.length > 0 && <><dt>Can read</dt><dd>{few(s.reads)}</dd></>}{s.changes.length > 0 && <><dt>Can change</dt><dd>{few(s.changes)}. Each app gets only what you allow it, and Patchbay asks before anything serious.</dd></>}{s.kind === "http" && !s.changes.length && <><dt>Sends out</dt><dd>{s.sends.length ? s.sends.join("; ") : "Nothing about you or your records"}</dd></>}</dl>;
  return <section className="notice ask service"><p><b>{editing ? `Connect ${s.title} again` : s.status === "pending" ? `Connect ${s.title}` : `Change how ${s.title} works?`}</b>{!editing && s.about}</p>
    {!editing && (s.changes.length ? <details><summary>What it can do</summary>{facts}</details> : facts)}
    {s.error && !steps && <p className="err">{s.error}</p>}
    {steps ? <KeySteps s={s} editing={editing} send={allow} label={editing ? "Save" : "Connect"} /> : sign && <p>{s.key_help}</p>}
    {link && <div className="helper"><p>Send this link to someone you trust. They can do these steps for you, and see nothing else. It lasts two days.</p><Copy text={link} /></div>}
    <div>{!steps && <Btn onClick={() => attempt(() => allow({ again: sign || undefined }))}>{sign ? `Sign in to ${s.title}` : s.kind === "mcp" || s.changes.length ? "Connect" : "Allow"}</Btn>}{steps && !s.sign_in && !link && <Btn kind="quiet" onClick={help}>Ask someone to help</Btn>}<Btn kind="quiet" onClick={() => (editing ? done?.() : act("refuse", "Not connected"))}>{editing ? "Cancel" : "Not now"}</Btn></div></section>;
}
const TellClaude = ({ title }: { title: string }) => <><p>Go back to your chat with Claude and send this. Claude continues from there.</p><Copy text={`${title} is connected. Please continue.`} /><p><a className="btn aslink" href="https://claude.ai/recents" target="_blank" rel="noreferrer">Open Claude</a></p></>;

/* What a helper sees. No account needed, and nothing about the home except its name. */
function KeyHelp({ link }: { link: string }) {
  const [s, set] = useState<any>(null), [err, setErr] = useState(""), [done, setDone] = useState(false);
  useEffect(() => { api(`key/${link}`).then(set, (e) => setErr(e.message)); }, [link]);
  if (err) return <div className="page"><h1>This link does not work</h1><p>{err}</p></div>;
  if (!s) return <div className="page" />;
  if (done) return <div className="page"><h1>{s.title} is connected</h1><p>Thank you. Tell {s.from} it is ready. You can close this page.</p></div>;
  return <div className="page"><h1>Help {s.from} connect {s.title}</h1><p>{s.from} uses Patchbay for {s.home} and wants to connect {s.title}. {s.about}. You can do that here, and nothing else.</p><KeySteps s={s} send={async (v) => { await api(`key/${link}`, v); setDone(true); }} /></div>;
}

function Services({ home, refresh }: { home: Home; refresh(): Promise<void> }) {
  const problem = new URLSearchParams(location.search).get("problem"), [edit, setEdit] = useState(""), [offer, setOffer] = useState(""), act = (s: Svc, v: string, m: string) => attempt(async () => { await api(`services/${s.id}/${v}`, { seen: s.seen }); setOffer(""); await refresh(); }, m), on = home.services.filter((s) => s.mine && s.status !== "pending"), free = home.services.filter((s) => !s.mine);
  return <Page title="Connected software"><p>Connect a tool once, and any app you build can work with it. Apps never go online themselves: Patchbay does only what you allowed.</p>{problem && <p className="err" role="alert">{problem}</p>}<Btn onClick={() => go("/add")}>Connect software</Btn>
    {home.services.filter((s) => s.changed && !s.tested).map((s) => <AskService key={s.id + s.seen} s={s} short refresh={refresh} />)}
    {free.length > 0 && <><h2>Ready to use</h2><p>Nothing to set up. Just ask Claude for an app that uses them.</p><ul className="rows">{free.map((s) => <li key={s.id}><span><b>{s.title}</b>{s.about}{s.apps.length > 0 && <small>Used by {s.apps.join(", ")}</small>}</span></li>)}</ul></>}
    {free.length > 0 && on.length > 0 && <h2>Connected by you</h2>}
    {!home.services.length && <p>Nothing is connected yet. Connect the tools you already use, or ask Claude for an app that needs live information, such as weather, prices or news.</p>}
    <ul className="rows">{on.map((s) => edit === s.id ? <li key={s.id}><AskService s={s} editing refresh={refresh} done={() => setEdit("")} /></li> : <li key={s.id} className="svc"><span><b>{s.title}{s.status === "off" && ", turned off"}</b>{s.host}<small>{s.apps.length ? `Used by ${s.apps.join(", ")}` : "No app uses it yet"}. {s.used} of {s.limit} requests today.{s.changes.length > 0 && " Can make changes."}{s.offered && " Offered to every home."}</small>{s.error && <small className="err">{s.error}</small>}</span>
      <div>{s.status === "off" ? <Btn onClick={() => act(s, "allow", "Turned on")}>Turn on</Btn> : <Btn kind="quiet" onClick={() => act(s, "off", "Turned off")}>Turn off</Btn>}{(s.inputs.length > 0 || s.sign_in) && <Btn kind="quiet" onClick={() => setEdit(s.id)}>{s.sign_in ? "Sign in again" : "Change key"}</Btn>}{home.operator && s.status === "active" && s.can_offer && (s.offered ? <Btn kind="quiet" onClick={() => act(s, "withdraw", "No longer offered")}>Stop offering</Btn> : <Btn kind="quiet" onClick={() => setOffer(s.id)}>Offer to every home</Btn>)}<Btn kind="quiet" onClick={() => act(s, "remove", "Removed")}>Remove</Btn></div>
      {offer === s.id && <section className="notice ask"><p><b>Offer {s.title} to every home?</b>{s.sign_in ? "Everyone who uses your Patchbay can then connect their own account by signing in, without these steps. Your account stays yours." : "Everyone who uses your Patchbay can then build apps with it, with nothing to set up."}{!s.sign_in && s.key_help && " They all use your key, without seeing it, and what it can read becomes visible to them. Offer only public data, never a personal account."} Check that the source's terms allow it.</p><div><Btn onClick={() => act(s, "offer", "Offered to every home")}>Offer it</Btn><Btn kind="quiet" onClick={() => setOffer("")}>Cancel</Btn></div></section>}</li>)}</ul></Page>;
}

interface Ready { name: string; title: string; about: string; words: string; way: string }
/* Connecting without Claude: pick it from the list, or paste the address the software gives for AI tools. */
function AddSoftware({ home, refresh }: { home: Home; refresh(): Promise<void> }) {
  const [list, set] = useState<Ready[]>([]), [q, setQ] = useState(""), [address, setAddress] = useState(""), [other, setOther] = useState(false); useEffect(() => { attempt(async () => set((await api("directory")).list)); }, []);
  const start = (body: object) => attempt(async () => { const r = await api("connect", body); await refresh(); go(`/connect/${r.id}`); }), hits = list.filter((x) => `${x.title} ${x.about} ${x.words}`.toLowerCase().includes(q.trim().toLowerCase()));
  return <Page title="Connect software" back="/services"><label className="field"><input type="search" placeholder="Search, such as shop, invoices or tasks" aria-label="Search software" value={q} onChange={(e) => setQ(e.target.value)} /></label>
    <ul className="shelf">{hits.map((x) => { const on = home.services.find((s) => s.name === x.name && s.status !== "pending"); return <li key={x.name}><button onClick={() => (on ? go("/services") : start({ name: x.name }))}><span className="mono" aria-hidden="true">{x.title[0]}</span><span><b>{x.title}</b>{x.about}<small>{on ? "Connected" : x.way}</small></span></button></li>; })}</ul>
    {!hits.length && list.length > 0 && <p>Not on the list, but it can still work. Ask Claude:</p>}
    <h2>Anything else</h2><p>Claude can connect most software that has an API. Send this in your chat.</p><Copy text={`Using my Patchbay connector: connect ${!hits.length && q ? q : "(name of the software)"} so my apps can use it.`} />
    {!other ? <Btn kind="quiet" onClick={() => setOther(true)}>I have an MCP address</Btn> : <form onSubmit={(e) => { e.preventDefault(); start({ address }); }}><label className="field"><span>MCP address</span><input type="url" required placeholder="https://mcp.example.com/mcp" value={address} onChange={(e) => setAddress(e.target.value)} /></label><Btn type="submit">Continue</Btn></form>}</Page>;
}

function Preview({ home, app, refresh }: { home: Home; app: AppInfo; refresh(): Promise<void> }) {
  const [d, set] = useState<any>(null), [state, setState] = useState<{ ok: boolean; error?: string } | null>(null), [sheet, setSheet] = useState(false), sent = useRef(false), [screens, setScreens] = useState<Screen[] | null>(null);
  useEffect(() => { attempt(async () => set(await api(`apps/${app.id}`))); }, [app.id]);
  const v = d?.versions.find((x: any) => x.id === app.draft), m: Manifest | undefined = v?.manifest;
  const uses = (m?.services ?? []).map((n) => home.services.find((s) => s.name === n.name)), missing = uses.find((s) => s && s.mine && s.status !== "active" && !s.tested);
  // Exactly the sources that were on the screen when the person said yes.
  const shown = useRef<Record<string, string>>({}), openSheet = () => { shown.current = Object.fromEntries(uses.filter((s) => !!s).map((s) => [s!.name, s!.seen])); setSheet(true); };
  const opened = (ok: boolean, error?: string) => { if (sent.current && ok) return; sent.current = true; attempt(async () => { await api(`versions/${app.draft}/opened`, { ok, error }); setState({ ok, error }); }); };
  const looked = (l: Screen[]) => { setScreens(l); api(`versions/${app.draft}/looked`, { screens: l }).catch(() => {}); }, wrong = screens?.filter((x) => x.problem) ?? [], waits = uses.some((s) => s && s.status !== "active" && !s.tested);
  const discard = () => attempt(async () => { await api(`versions/${app.draft}/discard`, {}); await refresh(); go("/"); }, "Discarded");
  const keep = () => attempt(async () => { const first = !app.live, r = await api(`versions/${app.draft}/keep`, { seen: shown.current }); await refresh(); go(first ? `/app/${app.id}/ready` : "/"); if (!first) toast(r.paused.length ? r.paused.length === 1 ? "Kept. One connection is paused because it no longer fits." : `Kept. ${r.paused.length} connections are paused because they no longer fit.` : `${v.name} is ready`); });
  return <div className="run">
    <header className="try"><button className="back" onClick={() => go("/")}>Home</button><span>Trying {v?.name ?? app.name}</span></header>
    {m && <Frame version={app.draft!} app={app.id} me={home.me} name={v.name} preview={m} types={d.defs} onOpened={opened} onScreen={(path, error) => setScreens((l) => (l?.some((x) => x.path === path && x.problem) ? l : [...(l ?? []), { path, title: path, problem: `crashed: ${error}` }]))} />}
    {m && state?.ok && !screens && <div className="looking"><Frame version={app.draft!} app={app.id} me={home.me} name={v.name} preview={m} types={d.defs} look onLooked={looked} /></div>}
    <footer>{state && !state.ok ? <p className="err">This version has an error: {state.error} Tell Claude "check the {v.name} app" and it can fix it.</p> : wrong.length ? <p className="err">{wrong.length === 1 ? "One screen needs work" : `${wrong.length} screens need work`}: {wrong.slice(0, 2).map((x) => `${x.title || x.path || "a screen"} (${x.problem!.slice(0, 80)})`).join(", ")}. Tell Claude "check the {v.name} app".</p> : waits && state ? <p className="fine">Showing examples until {missing?.title ?? "everything"} is connected.</p> : null}
      <Btn kind="quiet" onClick={discard}>Discard</Btn>{missing ? <Btn onClick={() => go(`/connect/${missing.id}`)}>Connect {missing.title} first</Btn> : <Btn disabled={!state?.ok} onClick={openSheet}>{state ? "Keep this app" : "Testing…"}</Btn>}</footer>
    {sheet && m && <div className="back-drop" onClick={(e) => e.target === e.currentTarget && setSheet(false)}><div className="sheet" role="dialog" aria-modal="true" aria-label="What this app may do">{app.draft_svg && <img className="appicon" src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(app.draft_svg)} alt={`${v.name} icon`} width={72} height={72} />}<h2>{v.name} will be able to</h2><Perms m={m} types={d.types} services={home.services} /><div className="pair"><Btn kind="quiet" onClick={() => setSheet(false)}>Back</Btn><Btn onClick={keep}>Allow and keep</Btn></div></div></div>}
  </div>;
}
const label = (m: Manifest, types: Record<string, string>, t: string) => m.custom_types.find((c) => c.name === t)?.label ?? types[t] ?? t;
const Perms = ({ m, types, services }: { m: Manifest; types: Record<string, string>; services: Svc[] }) => <><ul className="perms">{m.data.map((p) => <li key={p.type}><b>{p.access === "write" ? "See and change" : "See"} {label(m, types, p.type)}</b>{p.why}.{p.worker !== "none" && <em> Workers can {p.worker === "write" ? "see and change" : "see"} this too.</em>}</li>)}{(m.services ?? []).map((s) => { const v = services.find((x) => x.name === s.name); return <li key={"s-" + s.name}>{(() => { const can = s.requests.map((r) => v?.names?.[r]).filter((x) => !!x), edits = can.filter((x) => x!.change); return <><b>{edits.length ? `See and change things in ${v?.title ?? s.name}` : `Get information from ${v?.title ?? s.name}`}</b>{s.why}.{edits.length > 0 && <> It can: {edits.map((x) => x!.about.replace(/\.$/, "") + (x!.serious ? " (asks you first)" : "")).join("; ")}.</>}</>; })()}{v && ` It comes from ${v.host}.`}{v && v.sends.length > 0 && !v.changes.length && ` It sends out: ${v.sends.join("; ")}.`}{s.worker && <em> Workers can {s.worker_changes ? "do" : "see"} this too.</em>}</li>; })}{(m.device ?? []).includes("location") && <li><b>Ask for your location</b>Each person is asked before it is shared.</li>}{(m.device ?? []).includes("map") && <li><b>Show maps</b>Map pictures come from OpenStreetMap, which sees the area you look at.</li>}{!m.data.length && !(m.services ?? []).length && <li><b>No shared data</b>It works on its own.</li>}</ul>{m.data.every((p) => p.worker === "none") && !(m.services ?? []).some((s) => s.worker) && <p className="fine">Only managers will see this app.</p>}</>;

function Settings({ home, app, refresh }: { home: Home; app: AppInfo; refresh(): Promise<void> }) {
  const [d, set] = useState<any>(null), load = useCallback(() => attempt(async () => set(await api(`apps/${app.id}`))), [app.id]), [sure, setSure] = useState(false);
  useEffect(() => { load(); }, [load, app.live]);
  if (!d) return <Page title={app.name} back={`/app/${app.id}`}><i /></Page>;
  const live = d.versions.find((v: any) => v.id === app.live), m: Manifest | undefined = live?.manifest;
  return <Page title={app.name} back={app.live ? `/app/${app.id}` : "/"}>
    <div className="ident"><Icon a={app} size={84} /><p>{m?.summary}</p></div>
    {app.live && <Btn onClick={() => go(`/app/${app.id}/pin`)}>Add to home screen</Btn>}
    <h2>What it may use</h2>
    <ul className="switches">{d.grants.map((g: any) => <li key={g.type}><label><span><b>{m ? label(m, d.types, g.type) : g.type}</b>{g.access === "write" ? "See and change" : "See only"}{g.worker !== "none" && ", workers included"}</span><input type="checkbox" role="switch" checked={!g.revoked} onChange={(e) => attempt(async () => { await api(`apps/${app.id}/permission`, { type: g.type, allow: e.target.checked }); await load(); }, e.target.checked ? "Allowed" : "Turned off")} /></label></li>)}{d.service_grants.map((g: any) => <li key={"s-" + g.service}><label><span><b>{g.title}</b>Connected software{g.worker ? ", workers included" : ""}</span><input type="checkbox" role="switch" checked={!g.revoked} onChange={(e) => attempt(async () => { await api(`apps/${app.id}/service`, { service: g.service, allow: e.target.checked }); await load(); }, e.target.checked ? "Allowed" : "Turned off")} /></label></li>)}</ul>
    {d.trusted.length > 0 && <><h2>Done without asking</h2><ul className="rows">{d.trusted.map((t: any) => { const v = home.services.find((x) => x.name === t.service); return <li key={t.service + t.request}><span><b>{v?.names?.[t.request]?.about ?? t.request}</b>{v?.title ?? t.service}</span><Btn kind="quiet" onClick={() => attempt(async () => { await api(`apps/${app.id}/ask-again`, t); await load(); }, "It will ask again")}>Ask again</Btn></li>; })}</ul></>}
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
    <ul className="rows cords-list">{shown.map((c, i) => <li key={c.id} style={{ borderColor: cord(i) }}><span><b>{c.description}</b>{nm(c.from_app)} updates {softOf(home, c)?.title ?? nm(c.to_app)}<small>{c.status === "paused" ? `Paused. ${c.reason ?? ""}` : c.reason ?? (c.last_run ? `Last ran ${ago(c.last_run)}` : "Has not run yet")}</small></span><div>{c.status === "active" ? <Btn kind="quiet" onClick={() => act(c, "pause", "Paused")}>Pause</Btn> : <Btn onClick={() => act(c, "resume", "Resumed")}>Resume</Btn>}<Btn kind="quiet" onClick={() => act(c, "remove", "Removed")}>Remove</Btn></div></li>)}</ul>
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
  const ideas = ["Build me an app to run my online shop: orders, products, stock, customers and a sales overview. Connect it to my Shopify store.", "Build me a driving app with a live map, directions, and reports such as traffic, police and accidents that my team can see.", "Build me an app to plan jobs, with customers, workers, dates, photos and hours.", "Build me an app to send invoices and see who still has to pay.", "Build me an app to plan meals, count calories and see my progress."], free = home.services.filter((s) => !s.mine || s.status === "active");
  return <Page title="Create an app">
    <p>You describe the app to Claude in a normal chat. Claude builds it and sends it here for you to try.</p>
    <h2>First time: connect Claude</h2>
    <ol className="steps"><li>In Claude on the web or desktop, open the connectors settings and add a custom connector.</li><li>Paste this address.<Copy text={`${location.origin}/mcp`} /></li><li>Choose Connect, then Allow. After that it also works in Claude on your phone.</li></ol>
    <h2>Then ask for an app</h2><p>Copy one of these to start, or write your own.</p>
    {ideas.map((t) => <Copy key={t} text={`Using my Patchbay connector: ${t}`} />)}
    {free.length > 0 && <><h2>With software you connected</h2>{free.map((s) => <Copy key={s.id} text={`Using my Patchbay connector: Build me an app that uses ${s.title}. Ask me what I want to see.`} />)}</>}
    {home.apps.filter((a) => a.live).length > 1 && <Copy text="Using my Patchbay connector: look at my apps and suggest how to connect them." />}
  </Page>;
}

/* Adding one app. Only the app's own page carries its name and icon, so the last step always happens there,
   in the phone's browser. Everything before that is done for the person. */
function Pin({ app, fresh = false }: { app: AppInfo; fresh?: boolean }) {
  const phone = isIos() || isAndroid(), page = `/a/${app.id}?pin=1`, [link, setLink] = useState(""), [waited, setWaited] = useState(false), ok = ready(app) || waited;
  const hop = !phone || standalone(); // from the installed home, or from a computer
  useEffect(() => { const k = setTimeout(() => setWaited(true), 5000); return () => clearTimeout(k); }, []);
  useEffect(() => {
    if (!hop) return;
    const get = () => attempt(async () => setLink((await api(`apps/${app.id}/link`, {})).url));
    get(); const k = setInterval(get, 8 * 60_000); return () => clearInterval(k); // links last ten minutes
  }, [hop, app.id]);
  useEffect(() => { if (!hop && !fresh && ok) location.replace(page); }, [hop, fresh, ok, page]);
  const bare = link.replace(/^https?:\/\//, ""), direct = isIos() ? link.replace(/^http/, "x-safari-http") : `intent://${bare}#Intent;scheme=${location.protocol.slice(0, -1)};package=com.android.chrome;end`;
  return <div className="page pin"><header className="top"><button className="back" onClick={() => go(fresh ? "/" : `/app/${app.id}`)}>{fresh ? "Home" : "Back"}</button></header>
    <div className="hero"><Icon a={app} size={120} /><h1>{fresh ? `${app.name} is ready` : `Put ${app.name} on your phone`}</h1></div>
    {phone ? <>
      {!hop ? <a className={ok ? "btn aslink big" : "btn aslink big wait"} href={ok ? page : undefined}>{ok ? "Add to home screen" : "Finishing the icon"}</a>
        : <><a className={ok && link ? "btn aslink big" : "btn aslink big wait"} href={ok && link ? direct : undefined}>Continue in {isIos() ? "Safari" : "Chrome"}</a><p className="fine">Phones add icons from the browser. You will already be signed in there.</p>{link && <details><summary>It did not open</summary><p>Copy this link and paste it into {isIos() ? "Safari" : "Chrome"}. It works once, for ten minutes.</p><Copy text={link} /></details>}</>}
    </> : <div className="scan">{ok && link ? <Qr text={link} /> : <div className="qr" />}<div><h2>Scan this with your phone</h2><p>Point your phone's camera at the code and tap the link. You will already be signed in.</p><p className="fine">The code signs in as you, once, and changes every few minutes. Scan it with your own phone only.</p><a className="textlink" href={page}>Install on this computer instead</a></div></div>}
    {fresh && <Btn kind="quiet" onClick={() => go(`/app/${app.id}`)}>Open it now</Btn>}
  </div>;
}
function Qr({ text }: { text: string }) {
  const q = qrcode(0, "M"); q.addData(text); q.make(); const n = q.getModuleCount(); let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return <svg className="qr" viewBox={`-3 -3 ${n + 6} ${n + 6}`} role="img" aria-label="QR code that opens this app on your phone" shapeRendering="crispEdges"><path d={d} fill="#17233b" /></svg>;
}

const seen = (id: string) => { try { return localStorage.getItem(`pin-${id}`) === "1"; } catch { return true; } };
const markSeen = (id: string) => { try { localStorage.setItem(`pin-${id}`, "1"); } catch {} };
function Offer({ app }: { app: AppInfo }) {
  const [gone, setGone] = useState(seen(app.id));
  return gone ? null : <div className="offer"><button onClick={() => { markSeen(app.id); go(`/app/${app.id}/pin`); }}>Put {app.name} on your {isIos() || isAndroid() ? "home screen" : "phone"}</button><button onClick={() => { markSeen(app.id); setGone(true); }}>Hide</button></div>;
}

function Pinned({ home, id }: { home: Home; id: string }) {
  const [guide, setGuide] = useState(new URLSearchParams(location.search).has("pin") && !standalone()), app = home.apps.find((a) => a.id === id);
  if (!app?.live) return <div className="page"><h1>This app is not available</h1><p>It was deleted, or you no longer have access to it.</p><a className="btn aslink" href="/h/">Open your home</a></div>;
  if (guide) return <Guide app={app} skip={() => { history.replaceState({}, "", `/a/${id}`); setGuide(false); }} />;
  return <div className="run alone"><Frame key={app.live} version={app.live} app={app.id} me={home.me} name={app.name} cursor={home.cursor} device={app.device ? JSON.parse(app.device) : []} /></div>;
}

const Dots = () => <svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>;
const Share = () => <svg viewBox="0 0 24 24" className="stroke"><path d="M12 15V3M8 6.5L12 3l4 3.5M8 10H5.5v11h13V10H16" /></svg>;
const Plus = () => <svg viewBox="0 0 24 24" className="stroke"><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="M12 8v8M8 12h8" /></svg>;
/* The page the icon is added from. It shows only the steps for the browser that is open, and points at the first button. */
function Guide({ app, skip }: { app: AppInfo; skip(): void }) {
  const ua = navigator.userAgent, ios = isIos(), otherIos = /CriOS|FxiOS|EdgiOS/.test(ua), dots = ios && !otherIos && Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0) >= 26, pad = ios && !/iphone/i.test(ua);
  const [prompt, setPrompt] = useState<any>((window as any).__install), [added, setAdded] = useState(false), [late, setLate] = useState(false);
  useEffect(() => {
    const f = (e: Event) => { e.preventDefault(); setPrompt(e); }, d = () => setAdded(true), k = setTimeout(() => setLate(true), 4000);
    addEventListener("beforeinstallprompt", f); addEventListener("appinstalled", d);
    return () => { clearTimeout(k); removeEventListener("beforeinstallprompt", f); removeEventListener("appinstalled", d); };
  }, []);
  const steps: [ReactNode, ReactNode][] = ios
    ? [...(dots ? [[<Dots />, "Tap the three dots"] as [ReactNode, ReactNode]] : []), [<Share />, "Tap Share"], [<Plus />, <>Tap Add to Home Screen<small>Scroll down if you don't see it</small></>], [<b>Add</b>, "Tap Add"]]
    : [[<Dots />, "Open the browser menu"], [<Plus />, "Tap Add to Home screen, or Install"], [<b>OK</b>, "Confirm"]];
  if (added) return <div className="page pin"><div className="hero"><Icon a={app} size={120} /><h1>{app.name} is on your home screen</h1></div><p>You can close this page and open it from there.</p></div>;
  return <div className={`page pin guide ${ios && !pad && !otherIos ? (dots ? "corner" : "middle") : ""}`}>
    <div className="hero"><Icon a={app} size={96} /><h1>{ios || (late && !prompt) ? `Last step for ${app.name}` : `Add ${app.name}`}</h1></div>
    {prompt ? <Btn onClick={async () => { await prompt.prompt(); if ((await prompt.userChoice)?.outcome === "accepted") setAdded(true); setPrompt(null); }}>Add to home screen</Btn>
      : !ios && !late ? <p>Getting it ready.</p>
      : <ol className="taps">{steps.map(([g, t], i) => <li key={i}><span className="glyph">{g}</span><span>{t}</span></li>)}</ol>}
    <button className="link" onClick={skip}>Use it here without adding</button>
    {ios && !pad && !otherIos && <div className="pointer" aria-hidden="true"><span>Start here</span><svg viewBox="0 0 24 40"><path d="M12 2v32M3 26l9 10 9-10" /></svg></div>}
  </div>;
}

function InstallSteps() {
  const ios = isIos(), android = isAndroid(), [ready, setReady] = useState<any>((window as any).__install);
  useEffect(() => { const f = (e: Event) => { e.preventDefault(); setReady(e); }; addEventListener("beforeinstallprompt", f); return () => removeEventListener("beforeinstallprompt", f); }, []);
  return <>{ready && <p><Btn onClick={async () => { await ready.prompt(); }}>Add it now</Btn></p>}
    {(ios || !android) && <><h2>iPhone</h2><ol className="steps"><li>Open this page in Safari.</li><li>Tap Share. In newer versions of Safari it is behind the button with three dots.</li><li>Scroll down and tap Add to Home Screen, then Add.</li><li>Open it from your home screen and sign in once more.</li></ol></>}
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
