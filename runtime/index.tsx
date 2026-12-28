// Runs inside the locked page. Its only way out is one message port to the home.
import * as React from "react";
import { createRoot } from "react-dom/client";
import css from "./kit.css";
import { makeMap } from "./map";
import * as pro from "./pro";
import * as tools from "./tools";
import { HOME_NAMES } from "../shared/kit-names";
const { useState, useEffect, useRef, useCallback } = React;
type Node = React.ReactNode;

// Belt and braces next to the page's security policy.
for (const k of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel"]) try { Object.defineProperty(window, k, { value: undefined, writable: false, configurable: false }); } catch {}

let port: MessagePort, me = { id: "", name: "", role: "manager" }, seq = 0;
const waiting = new Map<number, { ok(v: any): void; no(e: Error): void }>();
const listeners = new Set<() => void>(), changed = new Set<() => void>(), places = new Set<(p: any) => void>();
const ask = (op: string, args: object) => new Promise<any>((ok, no) => { const n = ++seq; waiting.set(n, { ok, no }); port.postMessage({ n, op, ...args }); });

const PAGES = 20; // up to 20,000 records of one kind
export function useRecords(type: string) {
  const [s, set] = useState<{ items: any[]; loading: boolean; error: string | null }>({ items: [], loading: true, error: null }), run = useRef(0);
  const load = useCallback(async () => {
    const mine = ++run.current; let items: any[] = [], before: string | undefined;
    try {
      for (let i = 0; i < PAGES; i++) { const r = await ask("list", { type, before }); if (mine !== run.current) return; items = items.concat(r.items); before = r.next; if (!before) break; if (i === 0) set((x) => (x.items.length > items.length ? x : { items, loading: false, error: null })); }
      set({ items, loading: false, error: null });
    } catch (e) { if (mine === run.current) set((x) => ({ ...x, loading: false, error: (e as Error).message })); }
  }, [type]);
  useEffect(() => { load(); listeners.add(load); return () => { run.current++; listeners.delete(load); }; }, [load]);
  const change = async (op: string, a: object) => { const r = await ask(op, { type, ...a }); await load(); return r.item; };
  const get = useCallback((id?: string | null) => s.items.find((x) => x.id === id), [s.items]);
  const createMany = async (rows: object[]) => { for (let i = 0; i < rows.length; i += 50) await ask("create_many", { type, rows: rows.slice(i, i + 50) }); await load(); return rows.length; };
  return { ...s, get, create: (data: object) => change("create", { data }), createMany, update: (id: string, data: object) => change("update", { id, data }), remove: (id: string) => change("remove", { id }) };
}
/** Reads an allowed outside service and keeps the answer fresh while the app is on screen. Pass null as params to wait. */
export function useService(service: string, request: string, params: Record<string, unknown> | null = {}) {
  const [s, set] = useState<{ data: any; loading: boolean; error: string | null; updated: number | null; stale: boolean }>({ data: null, loading: params !== null, error: null, updated: null, stale: false });
  const key = params === null ? null : JSON.stringify([service, request, params]), now = useRef(key), timer = useRef<any>(0);
  now.current = key;
  const load = useCallback(async () => {
    if (key === null) return;
    clearTimeout(timer.current); let again = 20_000;
    try { const [sv, rq, p] = JSON.parse(key), r = await ask("service", { service: sv, request: rq, params: p }); again = r.again; if (now.current === key) set({ data: r.data, loading: false, error: null, updated: r.updated, stale: r.stale }); }
    catch (e) { if (now.current === key) set((x) => ({ ...x, loading: false, error: (e as Error).message, stale: x.data !== null })); }
    if (now.current === key) { clearTimeout(timer.current); timer.current = setTimeout(() => (document.visibilityState === "visible" ? load() : (timer.current = -1)), again); }
  }, [key]);
  useEffect(() => {
    if (key === null) { set((x) => ({ ...x, loading: false })); return; }
    set((x) => ({ ...x, loading: true })); load();
    const v = () => document.visibilityState === "visible" && timer.current === -1 && load(); addEventListener("visibilitychange", v);
    changed.add(load);
    return () => { changed.delete(load); removeEventListener("visibilitychange", v); clearTimeout(timer.current); if (now.current === key) now.current = null; };
  }, [key, load]);
  return { ...s, refresh: load };
}
/** One-time lookup, for searches and buttons. */
export const askService = async (service: string, request: string, params: object = {}) => (await ask("service", { service, request, params })).data;
/** Makes a change in connected software. The home asks the person first when it matters. Rejects if it did not happen. */
export async function runAction(service: string, request: string, params: object = {}) { const r = await ask("act", { service, request, params }); changed.forEach((f) => f()); return r.data; }
/** For long lists that come in parts. The request must return { items, next } and take the parameter "after". */
export function useServicePages(service: string, request: string, params: Record<string, unknown> | null = {}) {
  const first = useService(service, request, params), key = JSON.stringify([service, request, params]), [extra, set] = useState<{ key: string; of: number | null; items: any[]; next: any }>({ key: "", of: null, items: [], next: null }), mine = extra.key === key && extra.of === first.updated;
  const next = mine ? extra.next : first.data?.next ?? null, items = [...(first.data?.items ?? []), ...(mine ? extra.items : [])];
  const loadMore = async () => { if (!next) return; const r = (await ask("service", { service, request, params: { ...params, after: next } })).data; set({ key, of: first.updated, items: [...(mine ? extra.items : []), ...(r?.items ?? [])], next: r?.next ?? null }); };
  return { ...first, items, hasMore: !!next, loadMore };
}
/** The person's position. It stays null until they agree; ask() shows the question. */
export interface Place { lat: number; lng: number; accuracy: number; speed?: number | null; heading?: number | null }
/** With { watch: true } the place follows the person as they move, with speed in km/h and heading in degrees. */
export function useLocation({ watch = false }: { watch?: boolean } = {}) {
  const [s, set] = useState<{ place: Place | null; loading: boolean; error: string | null }>({ place: null, loading: true, error: null });
  const get = useCallback((quiet: boolean) => ask("location", { quiet, watch }).then((place) => { set((x) => ({ place: place ?? x.place, loading: false, error: null })); return place; }, (e) => { set((x) => ({ ...x, loading: false, error: e.message })); return null; }), [watch]);
  useEffect(() => {
    const start = get(true); if (!watch) { const k = setInterval(() => document.visibilityState === "visible" && get(true), 15_000); return () => clearInterval(k); }
    // Many phones give no direction, so it is worked out from the last few metres.
    let mark: Place | null = null, dir: number | null = null; start.then((p) => { mark ??= p; }); const f = (p: Place) => { if (p.heading == null) { if (!mark) mark = p; else if (tools.distanceKm(mark, p) > 0.008) { dir = tools.bearing(mark, p); mark = p; } } else dir = p.heading; set({ place: { ...p, heading: dir }, loading: false, error: null }); }; places.add(f); return () => { places.delete(f); if (!places.size) port.postMessage({ op: "unwatch" }); };
  }, [get, watch]);
  return { ...s, ask: () => get(false) };
}
export const MapView = makeMap((z, x, y) => ask("tile", { z, x, y }));
export function Freshness({ of }: { of: { updated: number | null; stale?: boolean; error?: string | null } }) {
  const [, tick] = useState(0); useEffect(() => { const k = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(k); }, []);
  if (!of.updated) return of.error ? <p className="k-fresh old" role="status">{of.error}</p> : null;
  const s = Math.max(0, Math.round((Date.now() - of.updated) / 1000)), t = s < 10 ? "just now" : s < 90 ? `${s} seconds ago` : s < 5400 ? `${Math.round(s / 60)} minutes ago` : `${Math.round(s / 3600)} hours ago`;
  return <p className={of.stale || of.error ? "k-fresh old" : "k-fresh"}>Updated {t}{of.error ? `. ${of.error}` : ""}</p>;
}
export const announce = (event: string, key: string, payload: object = {}) => ask("announce", { event, key, payload });
export const useMe = () => me;
export const toast = (text: string) => port.postMessage({ op: "toast", text: String(text) });
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const today = () => iso(new Date());
export function formatDate(s?: string) {
  if (!s) return "";
  if (s === today()) return "Today";
  const d = new Date(s + "T12:00:00");
  return isNaN(+d) ? s : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

export const Screen = ({ title, action, children }: { title: string; action?: Node; children?: Node }) => <main className="k-screen"><div className="k-head"><h1>{title}</h1>{action}</div>{children}</main>;
export function Button({ kind = "main", onClick, disabled, icon, children, ...rest }: any) {
  if (!onClick && rest.type !== "submit") pro.bridge.dead(typeof children === "string" ? children : "a button");
  const [busy, set] = useState(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => void (alive.current = false); }, []);
  return <button type="button" className={`k-btn ${kind}`} disabled={disabled || busy} aria-busy={busy} {...rest} onClick={async (e: any) => { const r = onClick?.(e); if (r?.then) { set(true); try { await r; } catch { /* already shown */ } finally { alive.current && set(false); } } }}>{icon && <pro.Icon name={icon} size={18} />}{children}</button>;
}
export const List = ({ children }: any) => (React.Children.toArray(children).length ? <div className="k-list">{children}</div> : null);
export const Row = ({ title, subtitle, right, onClick }: any) => { const T: any = onClick ? "button" : "div"; return <T className="k-row" onClick={onClick}><div><b>{title}</b>{subtitle && <small>{subtitle}</small>}</div>{right !== undefined && right !== "" && <div className="k-right">{right}</div>}</T>; };
export const Card = ({ children, style }: any) => <div className="k-card" style={style}>{children}</div>;
export const Badge = ({ tone = "plain", children }: any) => <span className={`k-badge ${tone}`}>{children}</span>;
export const Empty = ({ title, hint, action }: any) => <div className="k-empty"><h2>{title}</h2>{hint && <p>{hint}</p>}{action}</div>;
export const Stat = ({ label, value }: any) => <div className="k-stat"><b>{value}</b><span>{label}</span></div>;
export const Tabs = ({ value, onChange, options }: any) => <div className="k-tabs" role="tablist">{options.map((o: any) => { const v = o.value ?? o, l = o.label ?? o; return <button key={v} role="tab" aria-selected={v === value} onClick={() => onChange(v)}>{l}</button>; })}</div>;
export function Sheet({ open, title, onClose, children, wide }: any) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === "Escape" && onClose?.(); addEventListener("keydown", k); box.current?.focus(); return () => removeEventListener("keydown", k); }, [open]);
  return open ? <div className="k-back" onClick={(e) => e.target === e.currentTarget && onClose?.()}><div className={wide ? "k-sheet wide" : "k-sheet"} ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} style={{ outline: "none" }}><header><h2>{title}</h2><button className="k-x" onClick={onClose}>Close</button></header>{children}</div></div> : null;
}
const Field = ({ label, children }: any) => <label className="k-field"><span>{label}</span>{children}</label>;
export const TextField = ({ label, value, onChange, multiline, placeholder }: any) => <Field label={label}>{multiline ? <textarea value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} /> : <input value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}</Field>;
export function NumberField({ label, value, onChange, placeholder }: any) {
  const [t, set] = useState(value === undefined || value === null ? "" : String(value));
  const parse = (s: string) => { const n = Number(s.replace(",", ".")); return s.trim() === "" || !isFinite(n) ? undefined : n; };
  useEffect(() => { if (parse(t) !== (value ?? undefined)) set(value === undefined || value === null ? "" : String(value)); }, [value]);
  return <Field label={label}><input inputMode="decimal" value={t} placeholder={placeholder} onChange={(e) => { set(e.target.value); onChange(parse(e.target.value)); }} /></Field>;
}
export const DateField = ({ label, value, onChange }: any) => <Field label={label}><input type="date" value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)} /></Field>;
export const SelectField = ({ label, value, onChange, options = [], placeholder = "Choose" }: any) => <Field label={label}><select value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}><option value="">{placeholder}</option>{options.map((o: any) => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>)}</select></Field>;
export const Toggle = ({ label, value, onChange }: any) => <label className="k-toggle"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
export function PhotoField({ label, value, onChange }: any) {
  async function pick(f?: File) {
    if (!f) return;
    const url = URL.createObjectURL(f), img = new Image();
    try {
      await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
      const k = Math.min(1, 1200 / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      let q = 0.75, out = c.toDataURL("image/jpeg", q);
      while (out.length > 450_000 && q > 0.2) out = c.toDataURL("image/jpeg", (q -= 0.15));
      onChange(out);
    } catch { toast("That photo could not be read. Try another one."); } finally { URL.revokeObjectURL(url); }
  }
  return <div className="k-field k-photo"><span>{label}</span>{value && <img src={value} alt="" />}<input type="file" accept="image/*" aria-label={label} onChange={(e) => pick(e.target.files?.[0])} /></div>;
}
export function Month({ value, onChange, marks = [] }: any) {
  const [m, set] = useState((value ?? today()).slice(0, 7)), [y, mo] = m.split("-").map(Number);
  const first = (new Date(y, mo - 1, 1).getDay() + 6) % 7, n = new Date(y, mo, 0).getDate(), go = (d: number) => set(iso(new Date(y, mo - 1 + d, 1)).slice(0, 7));
  return <div className="k-month"><header><button onClick={() => go(-1)} aria-label="Previous month">‹</button>{new Date(y, mo - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" })}<button onClick={() => go(1)} aria-label="Next month">›</button></header>
    <div className="k-days">{[1, 2, 3, 4, 5, 6, 7].map((d) => <span key={d}>{new Date(2024, 0, d).toLocaleDateString(undefined, { weekday: "short" }).slice(0, 2)}</span>)}{Array.from({ length: first }, (_, i) => <i key={"e" + i} />)}{Array.from({ length: n }, (_, i) => { const d = `${m}-${String(i + 1).padStart(2, "0")}`; return <button key={d} aria-pressed={d === value} className={marks.includes(d) ? "m" : ""} onClick={() => onChange?.(d)}>{i + 1}</button>; })}</div></div>;
}
const chart = (data: any[]) => ({ max: Math.max(1e-9, ...data.map((d) => Number(d.value) || 0)), w: 340 / Math.max(1, data.length) });
export const BarChart = ({ data = [], unit = "" }: any) => { const { max, w } = chart(data); return <svg className="k-chart" viewBox="0 0 340 170" role="img" aria-label={data.map((d: any) => `${d.label} ${d.value}${unit}`).join(", ")}>{data.map((d: any, i: number) => { const h = ((Number(d.value) || 0) / max) * 110; const b = Math.min(w * 0.7, 56); return <g key={i}><rect x={i * w + (w - b) / 2} y={140 - h} width={b} height={h} rx="3" fill="var(--accent)" /><text x={i * w + w / 2} y={133 - h} textAnchor="middle">{d.value}{unit}</text><text x={i * w + w / 2} y="158" textAnchor="middle">{String(d.label).slice(0, Math.max(3, Math.floor(w / 7)))}</text></g>; })}</svg>; };
export const LineChart = ({ data = [], unit = "" }: any) => { const { max, w } = chart(data); const p = data.map((d: any, i: number) => [i * w + w / 2, 140 - ((Number(d.value) || 0) / max) * 110]); return <svg className="k-chart" viewBox="0 0 340 170" role="img" aria-label={data.map((d: any) => `${d.label} ${d.value}${unit}`).join(", ")}><polyline points={p.map((q: any) => q.join()).join(" ")} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" />{data.map((d: any, i: number) => <g key={i}><circle cx={p[i][0]} cy={p[i][1]} r="4" fill="var(--accent)" />{(data.length < 9 || i === data.length - 1) && <text x={p[i][0]} y={p[i][1] - 9} textAnchor="middle">{d.value}{unit}</text>}{(data.length < 9 || i % Math.ceil(data.length / 6) === 0) && <text x={p[i][0]} y="158" textAnchor="middle">{String(d.label).slice(0, 6)}</text>}</g>)}</svg>; };

const mine = { useService, askService, useServicePages, runAction, useLocation, MapView, Freshness, useRecords, announce, useMe, toast, today, formatDate, Screen, Button, List, Row, Card, Badge, Empty, Stat, Tabs, Sheet, TextField, NumberField, DateField, SelectField, Toggle, PhotoField, Month, BarChart, LineChart };
const everything: Record<string, unknown> = { ...tools, ...pro, ...mine }, kit = Object.fromEntries(HOME_NAMES.map((n) => [n, everything[n]]));
for (const n of HOME_NAMES) if (!everything[n]) throw new Error(`The kit has no ${n}`);

/* Before the person looks, every screen of a new version is opened once in a hidden copy: does it crash, stay empty, keep loading or run off the side? */
interface Seen { path: string; title: string; problem?: string }
const pause = (ms: number) => new Promise((f) => setTimeout(f, ms)), crashed = new Map<string, string>(), lifeless = new Set<string>();
async function lookAround(): Promise<Seen[]> {
  const seen: Seen[] = [], root = document.querySelector(".k-main") ?? document.getElementById("root")!, title = () => (root.querySelector("h1") as HTMLElement)?.innerText ?? "";
  const judge = async (path: string, name: string) => {
    for (let i = 0; i < 12 && root.querySelector("[aria-busy=true].k-skel"); i++) await pause(300);
    const text = (root as HTMLElement).innerText.trim(), wide = Math.max(document.documentElement.scrollWidth - innerWidth, root.scrollWidth - (root as HTMLElement).clientWidth);
    const problem = crashed.get(path) ? `crashed: ${crashed.get(path)}` : root.querySelector(".k-skel") ? "still loading after several seconds" : text.replace(title(), "").trim().length < 8 && !root.querySelector("svg,img,.k-map") ? "almost nothing on it" : wide > 6 ? `wider than a phone by ${wide} pixels` : /\b(undefined|NaN|\[object Object\]|Invalid Date)\b/.test(text) ? `shows "${/\b(undefined|NaN|\[object Object\]|Invalid Date)\b/.exec(text)![0]}" to the person` : undefined;
    seen.push({ path, title: title() || name, problem });
  };
  if (!pro.tour.go) { await judge("/", ""); return seen; }
  for (const p of pro.tour.pages.filter((p) => !p.path.includes(":"))) {
    pro.tour.go(p.path); await pause(350); await judge(p.path, p.title);
    const row = root.querySelector("[data-row]") as HTMLElement | null, before = pro.tour.at();
    if (row && !crashed.get(p.path)) { row.click(); await pause(350); if (pro.tour.at() !== before) { const to = pro.tour.at(), of = pro.tour.pages.find((x) => x.path.includes(":") && to.split("/").length === x.path.split("/").length && to.startsWith(x.path.split(":")[0])); if (!seen.some((s) => s.path === (of?.path ?? to))) { if (crashed.has(to)) crashed.set(of?.path ?? to, crashed.get(to)!); await judge(of?.path ?? to, of?.title ?? ""); } } }
    pro.tour.go(p.path); await pause(150);
    // Open each button in the screen's header, because forms are where mistakes hide.
    for (let i = 0; i < Math.min(3, root.querySelectorAll(".k-actions .k-btn, .k-head .k-btn").length); i++) { (root.querySelectorAll(".k-actions .k-btn, .k-head .k-btn")[i] as HTMLElement)?.click(); await pause(250); const at = pro.tour.at(); if (crashed.get(at) && !seen.some((s) => s.problem && s.path === at)) seen.push({ path: at, title: title(), problem: `crashed after pressing a button: ${crashed.get(at)}` }); (document.querySelector(".k-x") as HTMLElement)?.click(); if (pro.tour.at() !== p.path) pro.tour.go(p.path); await pause(80); }
  }
  for (const p of pro.tour.pages) if (p.path.includes(":") && !seen.some((s) => s.path === p.path)) seen.push({ path: p.path, title: p.title, problem: undefined });
  for (const b of lifeless) seen.push({ path: "", title: "", problem: `the button "${b}" does nothing` });
  return seen;
}

class Guard extends React.Component<any, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError() { return { bad: true }; }
  componentDidCatch(e: Error) { fail(e); }
  render() { return this.state.bad ? <Screen title="This app hit a problem"><p>The error was recorded. Ask Claude to fix it.</p></Screen> : this.props.children; }
}
let failed = false;
function fail(e: unknown) { if (failed) return; failed = true; port?.postMessage({ op: "failed", error: String((e as Error)?.message ?? e) }); }

(window as any).__home = {
  start(factory: (r: (n: string) => unknown, m: any, e: any) => void) {
    addEventListener("message", function init(ev) {
      if (ev.source !== parent || ev.data?.t !== "init" || !ev.ports[0]) return;
      removeEventListener("message", init);
      port = ev.ports[0]; me = ev.data.me; const looking = !!ev.data.look;
      Object.assign(pro.bridge, { say: (m: object) => port.postMessage(m), ask, me: () => me, Button, fields: { TextField, NumberField, DateField, SelectField, Toggle, PhotoField }, dead: (t: string) => lifeless.add(t),
        screenFailed: (path: string, e: unknown) => { const at = pro.tour.at(); crashed.set(at, String((e as Error)?.message ?? e)); port.postMessage({ op: "screen", path, error: crashed.get(at) }); } });
      port.onmessage = ({ data }) => {
        if (data.op === "refresh") return listeners.forEach((f) => f());
        if (data.op === "place") return places.forEach((f) => f(data.place));
        const w = waiting.get(data.n); waiting.delete(data.n);
        data.error ? w?.no(Object.assign(new Error(data.error), { shown: true })) : w?.ok(data.result);
      };
      addEventListener("error", (e) => fail(e.error ?? e.message));
      // Refused requests are shown by the home, so they are not app crashes.
      addEventListener("unhandledrejection", (e: any) => { if (e.reason?.shown) e.preventDefault(); else fail(e.reason); });
      const style = document.createElement("style"); style.textContent = css; document.head.appendChild(style);
      try {
        const module = { exports: {} as any };
        factory((n) => { if (n === "react") return React; if (n === "home") return kit; throw new Error(`Cannot import "${n}"`); }, module, module.exports);
        const App = module.exports.default;
        createRoot(document.getElementById("root")!).render(<Guard><App /></Guard>);
        setTimeout(() => { if (failed) return; if (!document.getElementById("root")!.innerText.trim()) fail("The app opened to an empty screen."); else { port.postMessage({ op: "opened" }); if (looking) lookAround().then((screens) => port.postMessage({ op: "looked", screens }), () => port.postMessage({ op: "looked", screens: [] })); } }, 900);
      } catch (e) { fail(e); }
    });
  },
};
