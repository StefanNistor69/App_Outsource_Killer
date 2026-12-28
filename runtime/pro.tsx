// The professional half of the kit: whole-app structure, tables, forms, boards and charts.
// Everything adapts by itself: a sidebar and tables on a computer, a bottom bar and cards on a phone.
import * as React from "react";
import { createRoot } from "react-dom/client";
import shapes from "./icons.json";
import { compare, dateTime, fromCsv, money, number, timeAgo, toCsv } from "./tools";
const { createContext, useContext, useEffect, useMemo, useRef, useState } = React;
type Node = React.ReactNode;
type Row = Record<string, any>;

/* Set by the runtime, which owns the only way out of the page. */
export const bridge = { say: (_: object) => {}, ask: (_op: string, _a: object): Promise<any> => Promise.reject(new Error("Not ready")), me: () => ({ id: "", name: "", role: "manager" }), screenFailed: (_: string, __: unknown) => {}, dead: (_: string) => {}, Button: null as any, fields: {} as any };
const toast = (text: string) => bridge.say({ op: "toast", text });

export function Icon({ name, size = 20, color, label }: { name: string; size?: number; color?: string; label?: string }) {
  const parts = (shapes as any)[name] ?? (shapes as any)["circle"];
  return <svg className="k-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? "currentColor"} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" role={label ? "img" : undefined} aria-label={label} aria-hidden={!label}>{parts.map(([t, a]: any, i: number) => React.createElement(t, { key: i, ...a }))}</svg>;
}

/* ---- The app itself: screens and moving between them ---- */
interface Nav { path: string; params: Record<string, string>; query: Record<string, string>; go(path: string, replace?: boolean): void; back(): void }
const NavContext = createContext<Nav>({ path: "/", params: {}, query: {}, go: () => {}, back: () => {} });
/** { path, params, query, go(path), back() } */
export const useNav = () => useContext(NavContext);
interface PageDef { path: string; title: string; icon?: string; page: Node | (() => Node); nav?: boolean; group?: string; badge?: Node; managersOnly?: boolean }
export interface Theme { accent?: string; mode?: "light" | "dark" | "auto"; font?: "system" | "rounded" | "serif" | "mono"; corners?: "square" | "soft" | "round" }

function match(pattern: string, path: string) {
  const a = pattern.split("/").filter(Boolean), b = path.split("/").filter(Boolean), p: Record<string, string> = {};
  if (a.length !== b.length) return null;
  for (let i = 0; i < a.length; i++) if (a[i][0] === ":") p[a[i].slice(1)] = decodeURIComponent(b[i]); else if (a[i] !== b[i]) return null;
  return p;
}
export function applyTheme(t: Theme = {}) {
  const r = document.documentElement, hex = /^#[0-9a-f]{6}$/i.test(t.accent ?? "") ? t.accent! : null;
  if (hex) {
    const [R, G, B] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }), L = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    r.style.setProperty("--accent", hex); r.style.setProperty("--on-accent", 1.05 / (L + 0.05) >= 3.6 ? "#fff" : "#111827");
  }
  r.dataset.mode = t.mode === "dark" || (t.mode === "auto" && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  r.dataset.font = t.font ?? "system"; r.dataset.corners = t.corners ?? "soft";
}
class ScreenGuard extends React.Component<{ at: string; children: Node }, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError() { return { bad: true }; }
  componentDidCatch(e: Error) { bridge.screenFailed(this.props.at, e); }
  render() { return this.state.bad ? <div className="k-page"><Banner tone="bad" title="This screen hit a problem">The error was recorded. Ask Claude to fix it. The other screens still work.</Banner></div> : this.props.children; }
}
export const tour: { pages: PageDef[]; go: ((p: string) => void) | null; at: () => string } = { pages: [], go: null, at: () => "/" };

/** The whole app: name, icon, screens and look. Screens with nav false, or with :id in the path, open from inside others. */
export function AppShell({ name, icon, pages, theme, header, start }: { name: string; icon?: string; pages: PageDef[]; theme?: Theme; header?: Node; start?: string }) {
  const boss = bridge.me().role === "manager", open = pages.filter((p) => boss || !p.managersOnly), first = start ?? open.find((p) => p.nav !== false && !p.path.includes(":"))?.path ?? "/";
  const [stack, setStack] = useState<string[]>([first]), [more, setMore] = useState(false), full = stack[stack.length - 1], [path, q = ""] = full.split("?"), main = useRef<HTMLDivElement>(null);
  const go = (to: string, replace = false) => { setMore(false); setStack((s) => { if (s[s.length - 1] === to) return s; if (replace) return [...s.slice(0, -1), to]; try { history.pushState({ k: 1 }, ""); } catch {} return [...s.slice(-40), to]; }); };
  const back = () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : [parent(s[0])]));
  const parent = (p: string) => { const up = p.split("?")[0].split("/").slice(0, -1).join("/") || first; return open.some((x) => match(x.path, up)) ? up : first; };
  useEffect(() => { applyTheme(theme); }, [JSON.stringify(theme)]);
  useEffect(() => { const f = () => { setMore(false); setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)); }; addEventListener("popstate", f); return () => removeEventListener("popstate", f); }, []);
  useEffect(() => { main.current?.scrollTo(0, 0); }, [full]);
  let params: Record<string, string> = {}; const here = open.find((p) => { const m = match(p.path, path); if (m) params = m; return !!m; }), menu = open.filter((p) => p.nav !== false && !p.path.includes(":")), on = (p: PageDef) => p === here || (p.path !== "/" && path.startsWith(p.path + "/"));
  tour.pages = open; tour.go = (p) => go(p); tour.at = () => path;
  const query = Object.fromEntries(new URLSearchParams(q)), item = (p: PageDef) => <button key={p.path} className="k-nav" aria-current={on(p) ? "page" : undefined} onClick={() => go(p.path)}><Icon name={p.icon ?? "circle"} size={22} /><span>{p.title}</span>{p.badge ? <em>{p.badge}</em> : null}</button>;
  const groups = [...new Set(menu.map((p) => p.group ?? ""))], bar = menu.length > 5 ? menu.slice(0, 4) : menu, Body = here?.page;
  return <NavContext.Provider value={{ path, params, query, go, back }}><div className={menu.length > 1 ? "k-app" : "k-app k-solo"}>
    {menu.length > 1 && <aside className="k-side"><div className="k-brand">{icon && <i><Icon name={icon} size={20} /></i>}<b>{name}</b></div><nav>{groups.map((g) => <React.Fragment key={g}>{g && <small>{g}</small>}{menu.filter((p) => (p.group ?? "") === g).map(item)}</React.Fragment>)}</nav>{header}</aside>}
    <div className="k-main" ref={main}><ScreenGuard key={path} at={here?.path ?? path}>{!here ? <div className="k-page"><h1>This screen does not exist</h1><p>{path}</p><bridge.Button onClick={() => go(first, true)}>Go to the start</bridge.Button></div> : typeof Body === "function" ? React.createElement(Body as any) : Body}</ScreenGuard></div>
    {menu.length > 1 && <nav className="k-bar">{bar.map(item)}{menu.length > 5 && <button className="k-nav" aria-expanded={more} aria-current={!bar.some(on) && menu.some(on) ? "page" : undefined} onClick={() => setMore(!more)}><Icon name="ellipsis" size={22} /><span>More</span></button>}</nav>}
    {more && <div className="k-more" onClick={() => setMore(false)}><div>{menu.slice(4).map(item)}</div></div>}
  </div></NavContext.Provider>;
}

/** One screen. back shows a return arrow; actions go to the top right. */
export function Page({ title, subtitle, actions, back, children, wide }: { title: Node; subtitle?: Node; actions?: Node; back?: boolean | string; children?: Node; wide?: boolean }) {
  const nav = useNav();
  return <main className={wide ? "k-page wide" : "k-page"}><header className="k-top">{back && <button className="k-back-to" aria-label="Back" onClick={() => (typeof back === "string" ? nav.go(back, true) : nav.back())}><Icon name="arrow-left" size={22} /></button>}<div className="k-title"><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{actions && <div className="k-actions">{actions}</div>}</header>{children}</main>;
}
export const Section = ({ title, action, hint, children }: { title?: Node; action?: Node; hint?: Node; children?: Node }) => <section className="k-section">{(title || action) && <header><div>{title && <h2>{title}</h2>}{hint && <p>{hint}</p>}</div>{action}</header>}{children}</section>;
/** Equal boxes that wrap by themselves. min is the narrowest a box may get. */
export const Grid = ({ min = 240, gap = 16, children }: { min?: number; gap?: number; children?: Node }) => <div className="k-grid" style={{ gridTemplateColumns: `repeat(auto-fit,minmax(min(${min}px,100%),1fr))`, gap }}>{children}</div>;
/** A wide part and a narrow part beside it. Stacked on a phone. */
export const Split = ({ side, children, sideFirst }: { side: Node; children?: Node; sideFirst?: boolean }) => <div className={sideFirst ? "k-split first" : "k-split"}><div>{children}</div><aside>{side}</aside></div>;
export const Inline = ({ children, gap = 10, end }: { children?: Node; gap?: number; end?: boolean }) => <div className="k-inline" style={{ gap, justifyContent: end ? "flex-end" : undefined }}>{children}</div>;
export const Panel = ({ title, action, children, flush }: { title?: Node; action?: Node; children?: Node; flush?: boolean }) => <div className={flush ? "k-panel flush" : "k-panel"}>{(title || action) && <header><h2>{title}</h2>{action}</header>}{children}</div>;

/* ---- Showing things ---- */
export type Tone = "plain" | "good" | "warn" | "bad" | "info";
export const Banner = ({ tone = "info", title, children, action }: { tone?: Tone; title?: Node; children?: Node; action?: Node }) => <div className={`k-banner ${tone}`} role={tone === "bad" ? "alert" : "status"}><Icon name={{ good: "circle-check", warn: "triangle-alert", bad: "circle-alert", info: "info", plain: "info" }[tone]} /><div>{title && <b>{title}</b>}{children && <p>{children}</p>}</div>{action}</div>;
export const Loading = ({ rows = 4 }: { rows?: number }) => <div className="k-skel" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <i key={i} />)}</div>;
/** A number that matters. change is a fraction, such as 0.12 for 12% up. */
export function Metric({ label, value, change, hint, icon, trend, onClick, goodWhen = "up" }: { label: Node; value: Node; change?: number | null; hint?: Node; icon?: string; trend?: number[]; onClick?: () => void; goodWhen?: "up" | "down" }) {
  const T: any = onClick ? "button" : "div", up = (change ?? 0) >= 0, good = up === (goodWhen === "up");
  return <T className="k-metric" onClick={onClick}><span>{icon && <Icon name={icon} size={18} />}{label}</span><b>{value}</b>{(change !== undefined && change !== null || hint) && <small>{change !== undefined && change !== null && Number.isFinite(change) && <em className={Math.abs(change) < 0.0005 ? "" : good ? "good" : "bad"}><Icon name={up ? "arrow-up" : "arrow-down"} size={14} />{number(Math.abs(change) * 100, Math.abs(change) < 0.1 ? 1 : 0)}%</em>}{hint}</small>}{trend && trend.length > 1 && <Spark data={trend} />}</T>;
}
function Spark({ data }: { data: number[] }) { const a = Math.min(...data), b = Math.max(...data), p = data.map((v, i) => `${((i / (data.length - 1)) * 100).toFixed(1)},${(26 - ((v - a) / (b - a || 1)) * 22).toFixed(1)}`).join(" "); return <svg className="k-spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><polygon points={`0,28 ${p} 100,28`} /><polyline points={p} /></svg>; }
export const Details = ({ items, columns = 1 }: { items: ({ label: Node; value: Node } | null | false)[]; columns?: number }) => <dl className="k-details" style={{ gridTemplateColumns: columns > 1 ? `repeat(auto-fit,minmax(min(220px,100%),1fr))` : undefined }}>{items.filter(Boolean).map((x: any, i) => <div key={i}><dt>{x.label}</dt><dd>{x.value === undefined || x.value === null || x.value === "" ? <span className="k-none">Not set</span> : x.value}</dd></div>)}</dl>;
export const Avatar = ({ name = "", image, size = 40 }: { name?: string; image?: string; size?: number }) => { const h = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7); return image ? <img className="k-avatar" src={image} alt="" style={{ width: size, height: size }} /> : <span className="k-avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.4, background: `hsl(${h} 55% 88%)`, color: `hsl(${h} 60% 26%)` }}>{name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?"}</span>; };
/** A picture, or a quiet placeholder with an icon. */
export const Thumb = ({ src, icon = "image", size = 48, alt = "" }: { src?: string | null; icon?: string; size?: number; alt?: string }) => { const url = usePicture(src); return <span className="k-thumb" style={{ width: size, height: size }}>{url ? <img src={url} alt={alt} /> : <Icon name={icon} size={size * 0.45} />}</span>; };
const pictures = new Map<string, Promise<string | null>>();
/** Pictures from connected software come through the home, because the app's page has no network. */
export function usePicture(src?: string | null) {
  const inside = !src || /^(data|blob):/.test(src), [url, set] = useState<string | null>(inside ? src ?? null : null);
  useEffect(() => { if (inside) return set(src ?? null); let on = true; let p = pictures.get(src!); if (!p) pictures.set(src!, (p = bridge.ask("picture", { url: src }).then((b: Blob) => URL.createObjectURL(b), () => null))); p.then((u) => on && set(u)); return () => void (on = false); }, [src]);
  return url;
}
export function Picture({ src, alt = "", height = 260, fit = "cover" }: { src?: string | null; alt?: string; height?: number; fit?: "cover" | "contain" }) { const u = usePicture(src); return <div className="k-picture" style={{ height }}>{u ? <img src={u} alt={alt} style={{ objectFit: fit }} /> : <Icon name="image" size={36} />}</div>; }
export const Progress = ({ value, max = 1, label, tone }: { value: number; max?: number; label?: Node; tone?: Tone }) => <div className="k-progress">{label && <span>{label}</span>}<div role="progressbar" aria-valuenow={value} aria-valuemax={max}><i className={tone} style={{ width: `${Math.max(0, Math.min(100, (value / (max || 1)) * 100))}%` }} /></div></div>;
export const Timeline = ({ items }: { items: { title: Node; text?: Node; at?: any; icon?: string; tone?: Tone }[] }) => <ol className="k-timeline">{items.map((x, i) => <li key={i}><i className={x.tone ?? "plain"}><Icon name={x.icon ?? "circle-dot"} size={16} /></i><div><b>{x.title}</b>{x.text && <p>{x.text}</p>}{x.at && <small title={dateTime(x.at)}>{timeAgo(x.at)}</small>}</div></li>)}</ol>;
export const Steps = ({ steps, current }: { steps: string[]; current: number }) => <ol className="k-steps">{steps.map((s, i) => <li key={s} className={i < current ? "done" : i === current ? "now" : ""} aria-current={i === current ? "step" : undefined}><i>{i < current ? <Icon name="check" size={16} /> : i + 1}</i><span>{s}</span></li>)}</ol>;
export const SearchField = ({ value, onChange, placeholder = "Search" }: { value: string; onChange(v: string): void; placeholder?: string }) => <label className="k-search"><Icon name="search" size={18} /><input type="search" value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} />{value && <button type="button" aria-label="Clear" onClick={() => onChange("")}><Icon name="x" size={16} /></button>}</label>;
export const Chips = ({ options, value, onChange, multiple }: { options: any[]; value: any; onChange(v: any): void; multiple?: boolean }) => <div className="k-chips">{options.map((o) => { const v = o.value ?? o, on = multiple ? (value ?? []).includes(v) : value === v; return <button type="button" key={String(v)} aria-pressed={on} onClick={() => onChange(multiple ? (on ? value.filter((x: any) => x !== v) : [...(value ?? []), v]) : on ? undefined : v)}>{o.icon && <Icon name={o.icon} size={16} />}{o.label ?? o}{o.count !== undefined && <em>{o.count}</em>}</button>; })}</div>;
/** Big picture buttons, for quick choices such as reporting something on the road. */
export const Tiles = ({ options, onPick, size = 104 }: { options: { value: string; label: string; icon?: string; color?: string }[]; onPick(v: string): void; size?: number }) => <div className="k-tiles" style={{ gridTemplateColumns: `repeat(auto-fill,minmax(${size}px,1fr))` }}>{options.map((o) => <button type="button" key={o.value} onClick={() => onPick(o.value)}><i style={{ background: o.color ?? "var(--accent)" }}><Icon name={o.icon ?? "circle"} size={26} color="#fff" /></i>{o.label}</button>)}</div>;

/* ---- Menus and questions ---- */
export interface MenuItem { label: string; icon?: string; onClick: () => unknown; danger?: boolean; hidden?: boolean }
export function Menu({ items, label = "More", icon = "ellipsis" }: { items: (MenuItem | false | null | undefined)[]; label?: string; icon?: string }) {
  const [at, set] = useState<{ x: number; y: number; up: boolean } | null>(null), l = items.filter((x): x is MenuItem => !!x && !x.hidden);
  useEffect(() => { if (!at) return; const off = () => set(null), k = (e: KeyboardEvent) => e.key === "Escape" && off(); addEventListener("keydown", k); addEventListener("scroll", off, true); return () => { removeEventListener("keydown", k); removeEventListener("scroll", off, true); }; }, [at]);
  if (!l.length) return null;
  return <><button type="button" className="k-dots" aria-label={label} aria-haspopup="menu" onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(), up = r.bottom + l.length * 46 + 16 > innerHeight; set({ x: innerWidth - r.right, y: up ? innerHeight - r.top + 4 : r.bottom + 4, up }); }}><Icon name={icon} size={20} /></button>
    {at && <div className="k-shade" onClick={(e) => { e.stopPropagation(); set(null); }}><div role="menu" className="k-menu" style={{ right: Math.max(8, at.x), [at.up ? "bottom" : "top"]: at.y }}>{l.map((x) => <button key={x.label} role="menuitem" className={x.danger ? "danger" : ""} onClick={(e) => { e.stopPropagation(); set(null); const r: any = x.onClick(); r?.catch?.(() => {}); }}>{x.icon && <Icon name={x.icon} size={18} />}{x.label}</button>)}</div></div>}</>;
}
/** Asks before something that cannot be undone. Resolves to true or false. */
export function confirmAction({ title, text, confirm = "Continue", cancel = "Cancel", danger }: { title: string; text?: string; confirm?: string; cancel?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((done) => {
    const el = document.createElement("div"); document.body.appendChild(el); const root = createRoot(el), end = (v: boolean) => { root.unmount(); el.remove(); done(v); };
    root.render(<div className="k-back" onClick={(e) => e.target === e.currentTarget && end(false)} onKeyDown={(e) => e.key === "Escape" && end(false)}><div className="k-sheet small" role="alertdialog" aria-modal="true" aria-label={title}><h2>{title}</h2>{text && <p>{text}</p>}<div className="k-pair"><button type="button" autoFocus className="k-btn quiet" onClick={() => end(false)}>{cancel}</button><button type="button" className={danger ? "k-btn danger" : "k-btn"} onClick={() => end(true)}>{confirm}</button></div></div></div>);
  });
}

/* ---- Tables ---- */
export interface Column { key: string; title: string; type?: "text" | "number" | "money" | "date" | "ago" | "status" | "image" | "boolean"; render?: (row: any) => Node; value?: (row: any) => any; tones?: Record<string, Tone>; labels?: Record<string, string>; currency?: string | ((row: any) => string); align?: "left" | "right"; width?: number | string; sort?: boolean; phone?: "title" | "subtitle" | "right" | "hide" }
export interface TableProps { rows: any[] | null | undefined; columns: Column[]; loading?: boolean; error?: string | null; search?: boolean | string[]; searchLabel?: string; filters?: { key: string; label: string; options?: any[]; value?: (row: any) => any }[]; tabs?: { label: string; test?: (row: any) => boolean }[]; sort?: { key: string; dir?: "asc" | "desc" }; onRow?: (row: any) => void; actions?: (row: any) => (MenuItem | false | null | undefined)[]; bulk?: { label: string; icon?: string; danger?: boolean; run: (rows: any[]) => unknown }[]; pageSize?: number; empty?: { title: string; hint?: string; action?: Node }; exportName?: string; more?: () => unknown; hasMore?: boolean; toolbar?: Node }
const pretty = (s: any) => { const t = String(s ?? "").replaceAll("_", " "); return t && (t === t.toUpperCase() || t === t.toLowerCase()) ? t[0].toUpperCase() + t.slice(1).toLowerCase() : t; };
/** A coloured word for a state. Known words get a sensible colour by themselves. */
export function Status({ value, tones, labels }: { value: any; tones?: Record<string, Tone>; labels?: Record<string, string> }) {
  if (value === undefined || value === null || value === "") return null;
  const v = String(value), k = v.toLowerCase(), tone = tones?.[v] ?? (/(^|_|\s)(paid|fulfilled|active|done|completed?|delivered|approved|in.?stock|success|won|open now|yes|ok|resolved)$/.test(k) && !/^(un|not|partial)/.test(k) ? "good" : /(cancel|fail|overdue|refund|expired|declin|reject|void|lost|out.?of|blocked|error|urgent|high)/.test(k) ? "bad" : /(pending|unpaid|unfulfilled|partial|low|wait|hold|late|review|draft|medium)/.test(k) ? "warn" : /(new|open|progress|transit|shipped|authorized|planned|scheduled|sent)/.test(k) ? "info" : "plain");
  return <span className={`k-badge ${tone}`}>{labels?.[v] ?? pretty(v)}</span>;
}
const raw = (c: { key: string; value?: (r: any) => any }, r: Row) => (c.value ? c.value(r) : r[c.key]);
function show(c: Column, r: Row): Node {
  if (c.render) return c.render(r); const v = raw(c, r);
  if (c.type === "image") return <Thumb src={v} size={44} />; if (v === undefined || v === null || v === "") return <span className="k-none">–</span>;
  switch (c.type) { case "money": return money(v, typeof c.currency === "function" ? c.currency(r) : c.currency); case "number": return number(v, Number.isInteger(Number(v)) ? 0 : 2); case "date": return String(v).length > 10 ? dateTime(v) : new Date(v + "T12:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); case "ago": return <span title={dateTime(v)}>{timeAgo(v)}</span>; case "status": return <Status value={v} tones={c.tones} labels={c.labels} />; case "boolean": return v ? "Yes" : "No"; default: return typeof v === "object" ? JSON.stringify(v) : String(v); }
}
export const exportCsv = (name: string, rows: any[], columns?: { key: string; title?: string }[]) => bridge.ask("download", { name, text: toCsv(rows, columns) });

/** Search, filters, sorting, pages, selection, row menus and export. Cards on a phone. */
export function DataTable(p: TableProps) {
  const { rows, columns, loading, error, onRow, actions, bulk, pageSize = 25, empty = { title: "Nothing here yet" }, filters = [], tabs } = p;
  const [q, setQ] = useState(""), [f, setF] = useState<Record<string, string>>({}), [tab, setTab] = useState(0), [sort, setSort] = useState(p.sort ?? null), [page, setPage] = useState(0), [sel, setSel] = useState<Set<string>>(new Set()), [showF, setShowF] = useState(false), [busy, setBusy] = useState(false);
  const all = rows ?? [], idOf = (r: Row, i = 0) => String(r.id ?? i), keys = Array.isArray(p.search) ? p.search : null, cols = columns.filter((c) => c.type !== "image");
  const found = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean); let l = all;
    if (tabs?.[tab]?.test) l = l.filter(tabs[tab].test!);
    for (const x of filters) if (f[x.key]) l = l.filter((r) => { const v = raw(x, r); return Array.isArray(v) ? v.map(String).includes(f[x.key]) : String(v ?? "") === f[x.key]; });
    if (words.length) l = l.filter((r) => { const hay = (keys ? keys.map((k) => r[k]) : cols.map((c) => raw(c, r))).map((v) => (v && typeof v === "object" ? JSON.stringify(v) : v ?? "")).join(" ").toLowerCase(); return words.every((w) => hay.includes(w)); });
    if (sort) { const c = columns.find((x) => x.key === sort.key) ?? { key: sort.key }, s = sort.dir === "desc" ? -1 : 1, n = (c as any).type === "money" || (c as any).type === "number"; l = [...l].sort((a, b) => { const x = raw(c, a), y = raw(c, b); if ((x ?? "") === "" || (y ?? "") === "") return compare(x, y); return (n ? Number(x) - Number(y) : compare(x, y)) * s; }); }
    return l;
  }, [all, q, f, tab, sort, columns]);
  const pages = Math.max(1, Math.ceil(found.length / pageSize)), at = Math.min(page, pages - 1), view = found.slice(at * pageSize, (at + 1) * pageSize), picked = all.filter((r, i) => sel.has(idOf(r, i))), narrowed = !!q || Object.values(f).some(Boolean) || !!tabs?.[tab]?.test, active = Object.values(f).filter(Boolean).length;
  useEffect(() => setPage(0), [q, f, tab]);
  const optionsOf = (x: any) => x.options ?? [...new Set(all.flatMap((r) => raw(x, r) ?? []).filter((v: any) => v !== ""))].sort(compare).slice(0, 80);
  const by = (c: Column) => c.sort !== false && c.type !== "image" && setSort((s) => (s?.key === c.key ? (s.dir === "desc" ? null : { key: c.key, dir: "desc" }) : { key: c.key, dir: "asc" }));
  const right = (c: Column) => c.align === "right" || (!c.align && (c.type === "money" || c.type === "number")), title = columns.find((c) => c.phone === "title") ?? cols[0], pic = columns.find((c) => c.type === "image" && c.phone !== "hide"), rest = cols.filter((c) => c !== title && c.phone !== "hide"), rights = rest.filter((c) => c.phone === "right" || (!c.phone && (c.type === "money" || c.type === "status"))).slice(0, 2), subs = rest.filter((c) => !rights.includes(c)).slice(0, 3);
  const toggle = (k: string) => setSel((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; }), press = (r: Row) => ({ ...(onRow ? { tabIndex: 0, "data-row": "", onClick: () => onRow(r), onKeyDown: (e: any) => e.key === "Enter" && e.target === e.currentTarget && onRow(r) } : {}) });
  const box = (r: Row, i: number) => <input type="checkbox" aria-label="Select" checked={sel.has(idOf(r, i))} onClick={(e) => e.stopPropagation()} onChange={() => toggle(idOf(r, i))} />;
  if (loading && !all.length) return <Loading rows={6} />;
  if (error && !all.length) return <Banner tone="bad" title="This could not be loaded">{error}</Banner>;
  return <div className="k-table">
    {tabs && <div className="k-line-tabs" role="tablist">{tabs.map((t, i) => <button key={t.label} role="tab" aria-selected={i === tab} onClick={() => setTab(i)}>{t.label}<em>{t.test ? all.filter(t.test).length : all.length}</em></button>)}</div>}
    {(p.search || filters.length > 0 || p.exportName || p.toolbar) && (all.length > 0 || p.toolbar) && <div className="k-tools">{p.search && <SearchField value={q} onChange={setQ} placeholder={p.searchLabel ?? "Search"} />}{filters.length > 0 && <button type="button" className="k-filter-btn" aria-expanded={showF} onClick={() => setShowF(!showF)}><Icon name="list-filter" size={18} />Filter{active > 0 && <em>{active}</em>}</button>}<div className={showF ? "k-filters open" : "k-filters"}>{filters.map((x) => <select key={x.key} aria-label={x.label} value={f[x.key] ?? ""} onChange={(e) => setF({ ...f, [x.key]: e.target.value })}><option value="">{x.label}: all</option>{optionsOf(x).map((o: any) => <option key={String(o.value ?? o)} value={String(o.value ?? o)}>{o.label ?? pretty(o)}</option>)}</select>)}</div>{p.toolbar}{p.exportName && <button type="button" className="k-dots" aria-label="Export to a spreadsheet file" title="Export" onClick={() => exportCsv(p.exportName!, found.map((r) => Object.fromEntries(cols.map((c) => [c.key, raw(c, r)]))), cols).then(() => toast("Exported"), () => {})}><Icon name="download" size={20} /></button>}</div>}
    {bulk && picked.length > 0 && <div className="k-bulk"><b>{picked.length} selected</b>{bulk.map((b) => <button type="button" key={b.label} disabled={busy} className={b.danger ? "danger" : ""} onClick={async () => { setBusy(true); try { await b.run(picked); setSel(new Set()); } catch { /* shown by the home */ } finally { setBusy(false); } }}>{b.icon && <Icon name={b.icon} size={18} />}{b.label}</button>)}<button type="button" onClick={() => setSel(new Set())}>Clear</button></div>}
    {!found.length ? <div className="k-empty"><h2>{narrowed && all.length ? "Nothing matches" : empty.title}</h2><p>{narrowed && all.length ? "Try other words or fewer filters." : empty.hint}</p>{narrowed && all.length ? <button type="button" className="k-btn quiet" onClick={() => { setQ(""); setF({}); setTab(0); }}>Show all</button> : empty.action}</div> : <>
      <div className="k-wide"><table><thead><tr>{bulk && <th className="k-check"><input type="checkbox" aria-label="Select all shown" checked={view.every((r, i) => sel.has(idOf(r, i)))} onChange={(e) => setSel((s) => { const n = new Set(s); view.forEach((r, i) => (e.target.checked ? n.add(idOf(r, i)) : n.delete(idOf(r, i)))); return n; })} /></th>}{columns.map((c) => <th key={c.key} style={{ width: c.width }} className={right(c) ? "r" : ""} aria-sort={sort?.key === c.key ? (sort.dir === "desc" ? "descending" : "ascending") : undefined}>{c.sort === false || c.type === "image" ? c.title : <button type="button" onClick={() => by(c)}>{c.title}{sort?.key === c.key && <Icon name={sort.dir === "desc" ? "arrow-down" : "arrow-up"} size={14} />}</button>}</th>)}{actions && <th aria-label="Actions" />}</tr></thead>
        <tbody>{view.map((r, i) => <tr key={idOf(r, i)} className={onRow ? "go" : ""} {...press(r)}>{bulk && <td className="k-check">{box(r, i)}</td>}{columns.map((c) => <td key={c.key} className={right(c) ? "r" : ""}>{show(c, r)}</td>)}{actions && <td className="r"><Menu items={actions(r)} /></td>}</tr>)}</tbody></table></div>
      <div className="k-narrow">{view.map((r, i) => <div key={idOf(r, i)} className={onRow ? "k-item go" : "k-item"} {...press(r)}>{bulk && box(r, i)}{pic && show(pic, r)}<div className="k-what"><b>{title && show(title, r)}</b>{subs.length > 0 && <small>{subs.filter((c) => c.render || (raw(c, r) ?? "") !== "").map((c) => <span key={c.key}>{show(c, r)}</span>)}</small>}</div>{rights.length > 0 && <div className="k-far">{rights.map((c) => <span key={c.key}>{show(c, r)}</span>)}</div>}{actions && <Menu items={actions(r)} />}</div>)}</div></>}
    {(pages > 1 || p.hasMore) && <footer className="k-pages"><span>{number(at * pageSize + 1)} to {number(Math.min(found.length, (at + 1) * pageSize))} of {number(found.length)}{p.hasMore ? "+" : ""}</span><button type="button" aria-label="Previous page" disabled={!at} onClick={() => setPage(at - 1)}><Icon name="chevron-left" /></button><button type="button" aria-label="Next page" disabled={busy || (at >= pages - 1 && !p.hasMore)} onClick={async () => { if (at >= pages - 1 && p.more) { setBusy(true); try { await p.more(); } finally { setBusy(false); } } setPage(at + 1); }}><Icon name="chevron-right" /></button></footer>}
  </div>;
}

/* ---- Forms ---- */
export interface FieldDef { name?: string; label?: string; kind?: "text" | "multiline" | "number" | "money" | "percent" | "date" | "time" | "select" | "choice" | "toggle" | "photo" | "email" | "phone" | "record" | "tags" | "items"; section?: string; required?: boolean; options?: any[]; items?: any[]; show?: (item: any) => { title: string; subtitle?: string; image?: string }; placeholder?: string; hint?: string; half?: boolean; min?: number; max?: number; currency?: string; when?: (v: Row) => boolean; check?: (value: any, v: Row) => string | null | undefined | false; fields?: FieldDef[]; total?: (row: Row) => number; add?: string }
const blank = (v: any) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
function problem(d: FieldDef, v: any, all: Row): string | null {
  if (blank(v)) return d.required && d.kind !== "toggle" ? "This is needed." : d.check?.(v, all) || null;
  if (d.kind === "email" && !/^\S+@\S+\.\S+$/.test(v)) return "Enter a full email address.";
  if (["number", "money", "percent"].includes(d.kind ?? "")) { if (d.min !== undefined && v < d.min) return `Must be at least ${d.min}.`; if (d.max !== undefined && v > d.max) return `Must be at most ${d.max}.`; }
  if (d.kind === "items") for (const [i, r] of v.entries()) for (const x of d.fields ?? []) { const p = x.name && problem(x, r[x.name], r); if (p) return `Line ${i + 1}, ${x.label?.toLowerCase()}: ${p}`; }
  return d.check?.(v, all) || null;
}
/** Fields from a list, checked before saving. onSubmit gets the values; if it fails, what was typed stays. */
export function Form({ fields, initial = {}, onSubmit, submitLabel = "Save", onCancel, onChange, children }: { fields: FieldDef[]; initial?: Row; onSubmit: (v: Row) => unknown; submitLabel?: string; onCancel?: () => void; onChange?: (v: Row) => void; children?: Node | ((v: Row) => Node) }) {
  const [v, setV] = useState<Row>(() => ({ ...initial })), [err, setErr] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), form = useRef<HTMLFormElement>(null);
  const shown = fields.filter((d) => !d.when || d.when(v)), set = (n: string, x: any) => { const next = { ...v, [n]: x }; setV(next); onChange?.(next); if (err[n]) setErr(({ [n]: _, ...r }) => r); };
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); const bad: Record<string, string> = {}; for (const d of shown) if (d.name) { const p = problem(d, v[d.name], v); if (p) bad[d.name] = p; }
    setErr(bad); if (Object.keys(bad).length) return void setTimeout(() => (form.current?.querySelector("[aria-invalid=true], .k-bad input, .k-bad select, .k-bad textarea") as HTMLElement)?.focus(), 30);
    setBusy(true); try { await onSubmit(Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== undefined && !fields.some((d) => d.name === k && d.when && !d.when(v))))); } catch { /* the home shows it */ } finally { setBusy(false); }
  };
  return <form ref={form} className="k-form" noValidate onSubmit={send}>{shown.map((d, i) => d.section ? <h3 key={"s" + i}>{d.section}</h3> : <div key={d.name} className={`${d.half ? "half" : "full"}${err[d.name!] ? " k-bad" : ""}`}><FieldFor d={d} value={v[d.name!]} set={(x) => set(d.name!, x)} />{err[d.name!] ? <p className="k-err" role="alert">{err[d.name!]}</p> : d.hint && <p className="k-hint">{d.hint}</p>}</div>)}
    {children && <div className="full">{typeof children === "function" ? children(v) : children}</div>}<div className="k-pair full">{onCancel && <button type="button" className="k-btn quiet" onClick={onCancel}>Cancel</button>}<button type="submit" className="k-btn" disabled={busy} aria-busy={busy}>{busy ? "Saving" : submitLabel}</button></div></form>;
}
const Wrap = ({ label, children }: any) => <label className="k-field"><span>{label}</span>{children}</label>;
export const MoneyField = ({ label, value, onChange, currency }: any) => <div className="k-money"><bridge.fields.NumberField label={label} value={value} onChange={onChange} /><i>{currency ?? "EUR"}</i></div>;
export const TimeField = ({ label, value, onChange }: any) => <Wrap label={label}><input type="time" value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)} /></Wrap>;
export function TagField({ label, value = [], onChange, placeholder = "Type and press Enter" }: any) {
  const [t, set] = useState(""), add = () => { const x = t.trim().replace(/,$/, ""); if (x && !value.includes(x)) onChange([...value, x]); set(""); };
  return <div className="k-field"><span>{label}</span><div className="k-tags">{value.map((x: string) => <em key={x}>{x}<button type="button" aria-label={`Remove ${x}`} onClick={() => onChange(value.filter((y: string) => y !== x))}><Icon name="x" size={14} /></button></em>)}<input aria-label={label} value={t} placeholder={value.length ? "" : placeholder} onChange={(e) => (e.target.value.endsWith(",") ? add() : set(e.target.value))} onBlur={add} onKeyDown={(e) => { if (e.key === "Enter" && t.trim()) { e.preventDefault(); add(); } }} /></div></div>;
}
/** Finds one record from a long list by typing. onChange gets its id. */
export function RecordField({ label, value, onChange, items = [], show = (x: any) => ({ title: x.name ?? x.title ?? x.id }), placeholder = "Search and choose" }: any) {
  const [open, set] = useState(false), [q, setQ] = useState(""), now = items.find((x: any) => x.id === value), hits = items.filter((x: any) => { const s = show(x); return `${s.title} ${s.subtitle ?? ""}`.toLowerCase().includes(q.toLowerCase()); });
  return <div className="k-field k-pick"><span>{label}</span><button type="button" aria-expanded={open} onClick={() => set(!open)}>{now ? <b>{show(now).title}</b> : <span className="k-none">{placeholder}</span>}<Icon name="chevrons-up-down" size={18} /></button>{open && <div className="k-found"><input autoFocus aria-label={`Search ${label}`} value={q} placeholder="Type to search" onChange={(e) => setQ(e.target.value)} />{now && <button type="button" onClick={() => { onChange(undefined); set(false); }}>Clear the choice</button>}{hits.slice(0, 40).map((x: any) => { const s = show(x); return <button type="button" key={x.id} onClick={() => { onChange(x.id); set(false); setQ(""); }}>{s.image !== undefined && <Thumb src={s.image} size={34} />}<span><b>{s.title}</b>{s.subtitle && <small>{s.subtitle}</small>}</span></button>; })}{!hits.length && <p>Nothing found.</p>}</div>}</div>;
}
function FieldFor({ d, value, set }: { d: FieldDef; value: any; set(v: any): void }): any {
  const F = bridge.fields, label = d.required || !d.label ? d.label : d.kind === "toggle" ? d.label : <>{d.label} <small>optional</small></>, base = { label, value, onChange: set, placeholder: d.placeholder };
  switch (d.kind) {
    case "multiline": return <F.TextField {...base} multiline />; case "number": return <F.NumberField {...base} />; case "percent": return <MoneyField {...base} currency="%" />; case "money": return <MoneyField {...base} currency={d.currency} />;
    case "date": return <F.DateField {...base} />; case "time": return <TimeField {...base} />; case "select": return <F.SelectField {...base} placeholder={d.placeholder ?? "Choose"} options={d.options} />; case "toggle": return <F.Toggle {...base} />; case "photo": return <F.PhotoField {...base} />; case "tags": return <TagField {...base} />;
    case "choice": return <div className="k-field"><span>{label}</span><Chips options={d.options ?? []} value={value} onChange={set} /></div>; case "record": return <RecordField {...base} items={d.items} show={d.show} />;
    case "email": case "phone": return <Wrap label={label}><input type={d.kind === "email" ? "email" : "tel"} value={value ?? ""} placeholder={d.placeholder} onChange={(e) => set(e.target.value)} /></Wrap>;
    case "items": { const l: Row[] = value ?? []; return <div className="k-field"><span>{label}</span>{l.map((r, i) => <div className="k-line" key={i}>{d.fields!.map((x) => <div key={x.name} className={x.kind === "record" || x.kind === "text" || !x.kind ? "wide" : ""}><FieldFor d={{ ...x, required: true }} value={r[x.name!]} set={(y) => set(l.map((z, j) => (j === i ? { ...z, [x.name!]: y } : z)))} /></div>)}{d.total && <b>{money(d.total(r), d.currency)}</b>}<button type="button" className="k-dots" aria-label="Remove line" onClick={() => set(l.filter((_, j) => j !== i))}><Icon name="trash-2" size={18} /></button></div>)}<button type="button" className="k-btn quiet" onClick={() => set([...l, {}])}><Icon name="plus" size={18} /> {d.add ?? "Add a line"}</button></div>; }
    default: return <F.TextField {...base} />;
  }
}
/** Reads a spreadsheet file saved as CSV, shows what was found, and hands over the rows. */
export function ImportCsv({ columns, onImport, label = "Import from a file" }: { columns: { key: string; title: string; required?: boolean; number?: boolean }[]; onImport: (rows: Row[]) => unknown; label?: string }) {
  const [rows, set] = useState<Row[] | null>(null), [skip, setSkip] = useState(0), [busy, setBusy] = useState(false), flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const read = async (f?: File) => { if (!f) return; const l = fromCsv(await f.text()), names = Object.keys(l[0] ?? {}), src = columns.map((c) => names.find((n) => [c.key, c.title].some((x) => flat(x) === flat(n)))); const good = l.map((r) => Object.fromEntries(columns.map((c, i) => { const v = src[i] ? r[src[i]!] : ""; return [c.key, v === "" ? undefined : c.number ? Number(v.replace(/[^\d.,-]/g, "").replace(",", ".")) : v]; }).filter(([, v]) => v !== undefined && !Number.isNaN(v)))).filter((r) => columns.every((c) => !c.required || r[c.key] !== undefined)); setSkip(l.length - good.length); set(good); };
  return <div className="k-import">{!rows ? <><p>Save your spreadsheet as CSV. The first row must hold these names: {columns.map((c) => c.title).join(", ")}.</p><label className="k-btn quiet"><Icon name="upload" size={18} /> {label}<input type="file" accept=".csv,text/csv" onChange={(e) => read(e.target.files?.[0])} /></label></> : <><Banner tone={rows.length ? "good" : "warn"} title={`${rows.length} rows are ready`}>{skip > 0 ? `${skip} rows are left out because something needed is missing.` : undefined}</Banner><div className="k-pair"><button type="button" className="k-btn quiet" onClick={() => set(null)}>Choose another file</button><button type="button" className="k-btn" disabled={busy || !rows.length} onClick={async () => { setBusy(true); try { await onImport(rows); } catch {} finally { setBusy(false); } }}>{busy ? "Importing" : "Import"}</button></div></>}</div>;
}

/* ---- Board: cards that move between columns ---- */
export function Board({ columns, items, column, card, onMove, onOpen }: { columns: { value: string; label: string; tone?: Tone }[]; items: any[]; column: string; card: (x: any) => Node; onMove: (x: any, to: string) => unknown; onOpen?: (x: any) => void }) {
  const [drag, setDrag] = useState<any>(null), [over, setOver] = useState("");
  return <div className="k-board">{columns.map((c) => { const l = items.filter((x) => x[column] === c.value); return <section key={c.value} className={over === c.value ? "over" : ""} onDragOver={(e) => { e.preventDefault(); setOver(c.value); }} onDragLeave={() => setOver("")} onDrop={(e) => { e.preventDefault(); setOver(""); if (drag && drag[column] !== c.value) (onMove(drag, c.value) as any)?.catch?.(() => {}); setDrag(null); }}><header><b>{c.label}</b><em>{l.length}</em></header>{l.map((x) => <article key={x.id} draggable onDragStart={(e) => { e.dataTransfer.setData("text", x.id); setDrag(x); }} onClick={() => onOpen?.(x)}><div>{card(x)}</div><Menu label="Move" icon="ellipsis-vertical" items={columns.filter((y) => y.value !== c.value).map((y) => ({ label: `Move to ${y.label}`, onClick: () => onMove(x, y.value) }))} /></article>)}</section>; })}</div>;
}

/* ---- Charts ---- */
const HUES = ["var(--accent)", "#0f9f8f", "#e08a00", "#c4407c", "#7b5bd6", "#5b7a99", "#b5532a", "#4d8f2f"];
const nice = (m: number) => { if (!(m > 0)) return 1; const p = 10 ** Math.floor(Math.log10(m)), k = m / p; return (k <= 1 ? 1 : k <= 2 ? 2 : k <= 2.5 ? 2.5 : k <= 5 ? 5 : 10) * p; };
/** Line, area, bar, stacked bar or ring, with a scale, a legend and values under the finger. */
export function Chart({ type = "bar", data, x = "label", series, height = 240, format = (n: number) => number(n, Number.isInteger(n) ? 0 : 1), onPick }: { type?: "line" | "area" | "bar" | "stacked" | "donut"; data: Row[]; x?: string; series?: { key: string; label: string; color?: string }[]; height?: number; format?: (n: number) => string; onPick?: (row: Row) => void }) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(0), [at, setAt] = useState<number | null>(null), rows = data ?? [], s = (series ?? [{ key: "value", label: "" }]).map((v, i) => ({ ...v, color: v.color ?? HUES[i % HUES.length] })), val = (r: Row, k: string) => Number(r?.[k]) || 0;
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(e.contentRect.width)); o.observe(box.current!); return () => o.disconnect(); }, []);
  if (type === "donut") {
    const k = s[0].key, sum = rows.reduce((a, r) => a + Math.max(0, val(r, k)), 0), R = 54, C = 2 * Math.PI * R; let off = 0;
    return <div className="k-chart2 donut" ref={box}><svg viewBox="0 0 140 140" role="img" aria-label={rows.map((r) => `${r[x]}: ${format(val(r, k))}`).join(", ")}><circle cx="70" cy="70" r={R} className="k-ring" />{sum > 0 && rows.map((r, i) => { const f = Math.max(0, val(r, k)) / sum, d = <circle key={i} cx="70" cy="70" r={R} fill="none" stroke={r.color ?? HUES[i % HUES.length]} strokeWidth={at === i ? 22 : 18} strokeDasharray={`${Math.max(0, f * C - (rows.length > 1 ? 2 : 0))} ${C}`} strokeDashoffset={-off * C} transform="rotate(-90 70 70)" onPointerEnter={() => setAt(i)} onPointerLeave={() => setAt(null)} onClick={() => onPick?.(r)} />; off += f; return d; })}<text x="70" y="68" className="big">{format(at === null ? sum : val(rows[at], k))}</text><text x="70" y="86">{at === null ? "Total" : String(rows[at][x]).slice(0, 14)}</text></svg><ul>{rows.map((r, i) => <li key={i}><i style={{ background: r.color ?? HUES[i % HUES.length] }} /><span>{r[x]}</span><b>{format(val(r, k))}</b></li>)}</ul></div>;
  }
  const B = 26, H = height - B - 10, stacked = type === "stacked", top = nice(Math.max(0, ...rows.map((r) => (stacked ? s.reduce((a, v) => a + Math.max(0, val(r, v.key)), 0) : Math.max(...s.map((v) => val(r, v.key))))))), low = stacked ? 0 : Math.min(0, ...rows.flatMap((r) => s.map((v) => val(r, v.key)))), min = low < 0 ? -nice(-low) : 0, L = Math.min(110, Math.max(30, ...[0, 0.25, 0.5, 0.75, 1].map((f) => format(min + (top - min) * f).length * 7.4 + 12))), inner = Math.max(10, w - L - 8), step = inner / Math.max(1, rows.length), Y = (n: number) => 8 + H - ((n - min) / (top - min)) * H, X = (i: number) => L + step * (i + 0.5), every = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor(inner / 62)))), line = type === "line" || type === "area";
  const spot = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(), i = Math.floor((e.clientX - r.left - L) / step); setAt(i >= 0 && i < rows.length ? i : null); };
  return <div className="k-chart2" ref={box}>{s.length > 1 && <ul className="k-legend">{s.map((v) => <li key={v.key}><i style={{ background: v.color }} />{v.label}</li>)}</ul>}
    <svg width={w || 1} height={height} role="img" aria-label={rows.map((r) => `${r[x]}: ${s.map((v) => `${v.label} ${format(val(r, v.key))}`).join(", ")}`).join("; ").slice(0, 600)} onPointerMove={spot} onPointerDown={spot} onPointerLeave={() => setAt(null)} onClick={() => at !== null && onPick?.(rows[at])}>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => { const n = min + (top - min) * f; return <g key={f}><line x1={L} x2={w - 8} y1={Y(n)} y2={Y(n)} className="k-gridline" /><text x={L - 8} y={Y(n) + 4} textAnchor="end">{format(n)}</text></g>; })}
      {at !== null && <rect x={L + at * step} y={8} width={step} height={H} className="k-hover" />}
      {line ? s.map((v) => { const pts = rows.map((r, i) => `${X(i).toFixed(1)},${Y(val(r, v.key)).toFixed(1)}`).join(" "); return <g key={v.key}>{type === "area" && rows.length > 1 && <polygon points={`${X(0)},${Y(min)} ${pts} ${X(rows.length - 1)},${Y(min)}`} fill={v.color} opacity={0.12} />}<polyline points={pts} fill="none" stroke={v.color} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />{rows.map((r, i) => (at === i || rows.length === 1) && <circle key={i} cx={X(i)} cy={Y(val(r, v.key))} r={4.5} fill={v.color} stroke="var(--surface)" strokeWidth={2} />)}</g>; })
        : rows.map((r, i) => { const bw = Math.min(step * 0.68, stacked ? 44 : 38 * s.length), one = stacked ? bw : bw / s.length; let base = 0; return s.map((v, j) => { const n = val(r, v.key), y0 = stacked ? Y(base) : Y(Math.max(0, min)), y1 = stacked ? Y(base + Math.max(0, n)) : Y(n); base += Math.max(0, n); return <rect key={i + v.key} x={X(i) - bw / 2 + (stacked ? 0 : j * one)} y={Math.min(y0, y1)} width={Math.max(1, one - (stacked ? 0 : 1.5))} height={Math.max(n ? 1.5 : 0, Math.abs(y0 - y1) - (stacked && j ? 1.5 : 0))} rx={Math.min(3, one / 3)} fill={v.color} />; }); })}
      {rows.map((r, i) => i % every === 0 && <text key={i} x={X(i)} y={height - 6} textAnchor="middle">{String(r[x] ?? "").slice(0, Math.max(3, Math.floor((step * every) / 7)))}</text>)}
    </svg>{at !== null && rows[at] && <div className="k-tip" style={{ left: Math.min(Math.max(X(at), 80), Math.max(80, w - 80)) }}><b>{rows[at][x]}</b>{s.map((v) => <span key={v.key}><i style={{ background: v.color }} />{v.label} {format(val(rows[at], v.key))}</span>)}</div>}</div>;
}

/* ---- The phone itself ---- */
/** Opens a phone number, an email, a map or a web page. The home asks the person first. */
export const openLink = (url: string) => bridge.ask("open", { url: String(url) }).then(() => true, () => false);
/** Says a short text aloud. Some phones allow it only after the first tap. */
export function speak(text: string, lang?: string) { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(String(text).slice(0, 300)); if (lang) u.lang = lang; speechSynthesis.speak(u); return true; } catch { return false; } }
/** Keeps the screen on while on is true, for driving, cooking or timers. */
export const useAwake = (on: boolean) => useEffect(() => { bridge.say({ op: "awake", on }); return () => bridge.say({ op: "awake", on: false }); }, [on]);
