// Plain helpers for apps: numbers, dates, lists, files and geography.
const num = (v: unknown) => { const n = typeof v === "string" ? Number(v.replace(/[^\d.,-]/g, "").replace(",", ".")) : Number(v); return Number.isFinite(n) ? n : 0; };
export const number = (v: unknown, digits = 0) => num(v).toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const percent = (v: unknown, digits = 0) => `${number(num(v) * 100, digits)}%`;
export function money(v: unknown, currency = "EUR", short = false) {
  const n = num(v);
  try { return n.toLocaleString(undefined, { style: "currency", currency, ...(short && Math.abs(n) >= 10000 ? { notation: "compact", maximumFractionDigits: 1 } : Number.isInteger(n) && (short || Math.abs(n) >= 1000) ? { maximumFractionDigits: 0, minimumFractionDigits: 0 } : {}) }); } catch { return `${number(n, 2)} ${currency}`; }
}
const when = (v: any) => (typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) ? new Date(v + "T12:00:00") : new Date(v));
export const dateTime = (v: any) => { const d = when(v); return !v || isNaN(+d) ? "" : d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
export const time = (v: any) => { const d = when(v); return !v || isNaN(+d) ? "" : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }); };
export function timeAgo(v: any) {
  const d = when(v); if (!v || isNaN(+d)) return "";
  const m = Math.round((Date.now() - +d) / 6e4), a = Math.abs(m), say = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (a < 1) return "just now";
  const t = a < 60 ? `${a} min` : a < 1440 ? say(Math.round(a / 60), "hour") : a < 43200 ? say(Math.round(a / 1440), "day") : say(Math.round(a / 43200), "month");
  return m > 0 ? `${t} ago` : `in ${t}`;
}
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const dayOf = (v: any) => { const d = when(v); return isNaN(+d) ? "" : iso(d); };
export const addDays = (date: string, n: number) => { const d = when(date); d.setDate(d.getDate() + n); return iso(d); };
export const daysBetween = (a: string, b: string) => Math.round((+when(b) - +when(a)) / 864e5);
/** The last n days, oldest first. */
export const lastDays = (n: number) => Array.from({ length: n }, (_, i) => addDays(iso(new Date()), i - n + 1));

type Get<T, R> = keyof T | ((x: T) => R);
const pick = (g: any) => (typeof g === "function" ? g : (x: any) => x?.[g]);
export const sumBy = <T,>(l: T[] = [], g: Get<T, unknown>) => (l ?? []).reduce((a, x) => a + num(pick(g)(x)), 0);
export const groupBy = <T,>(l: T[] = [], g: Get<T, unknown>): Record<string, T[]> => { const o: Record<string, T[]> = {}; for (const x of l ?? []) (o[String(pick(g)(x) ?? "")] ??= []).push(x); return o; };
export const countBy = <T,>(l: T[] = [], g: Get<T, unknown>) => Object.fromEntries(Object.entries(groupBy(l, g)).map(([k, v]) => [k, v.length]));
export const sortBy = <T,>(l: T[] = [], g: Get<T, unknown>, dir: "asc" | "desc" = "asc") => { const f = pick(g), s = dir === "asc" ? 1 : -1; return [...(l ?? [])].sort((a, b) => compare(f(a), f(b)) * s); };
export function compare(a: any, b: any): number { const x = a ?? "", y = b ?? ""; if (x === "" || y === "") return x === y ? 0 : x === "" ? 1 : -1; if (typeof x === "number" && typeof y === "number") return x - y; return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" }); }

const cell = (v: any) => { let s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = "'" + s; return /[",\n;]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
export function toCsv(rows: any[], columns?: { key: string; title?: string }[]) {
  const c = columns ?? Object.keys(rows[0] ?? {}).map((key) => ({ key, title: key }));
  return "\uFEFF" + [c.map((x) => cell(x.title ?? x.key)), ...rows.map((r) => c.map((x) => cell(r[x.key])))].map((r) => r.join(",")).join("\r\n");
}
export function fromCsv(src: string): Record<string, string>[] {
  const text = src.replace(/^\uFEFF/, ""), head = text.split("\n", 1)[0], sep = [",", ";", "\t"].sort((a, b) => head.split(b).length - head.split(a).length)[0], rows: string[][] = [[]]; let c = "", q = false;
  for (let i = 0; i < text.length; i++) { const k = text[i]; if (q) { if (k === '"') { if (text[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += k; } else if (k === '"' && !c) q = true; else if (k === sep) { rows.at(-1)!.push(c); c = ""; } else if (k === "\n") { rows.at(-1)!.push(c.replace(/\r$/, "")); c = ""; rows.push([]); } else c += k; }
  if (c || rows.at(-1)!.length) rows.at(-1)!.push(c);
  const names = (rows.shift() ?? []).map((n) => n.trim()); return rows.filter((r) => r.some((x) => x.trim())).map((r) => Object.fromEntries(names.map((n, i) => [n, (r[i] ?? "").trim()])));
}

/* Geography */
export interface P { lat: number; lng: number }
const R = Math.PI / 180;
export const distanceKm = (a: P, b: P) => { const h = Math.sin(((b.lat - a.lat) * R) / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin(((b.lng - a.lng) * R) / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(h))); };
export const bearing = (a: P, b: P) => { const y = Math.sin((b.lng - a.lng) * R) * Math.cos(b.lat * R), x = Math.cos(a.lat * R) * Math.sin(b.lat * R) - Math.sin(a.lat * R) * Math.cos(b.lat * R) * Math.cos((b.lng - a.lng) * R); return (Math.atan2(y, x) / R + 360) % 360; };
/** Routing services often send a line as one encoded text. precision is 5 for most, 6 for some. */
export function decodeLine(s: string, precision = 5): P[] {
  const out: P[] = [], f = 10 ** precision; let i = 0, lat = 0, lng = 0;
  const next = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32 && i < s.length); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < s.length) { lat += next(); lng += next(); out.push({ lat: lat / f, lng: lng / f }); } return out;
}
/** Where on a route someone is: the closest point, how far off the route, and what is left. */
export function alongRoute(route: P[], at: P) {
  let best = { index: 0, off_km: Infinity, point: route[0] };
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i], b = route[i + 1], k = Math.cos(at.lat * R), ax = (a.lng - at.lng) * k, ay = a.lat - at.lat, dx = (b.lng - a.lng) * k, dy = b.lat - a.lat, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0, p = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }, d = distanceKm(p, at);
    if (d < best.off_km) best = { index: i, off_km: d, point: p };
  }
  const rest = route.length > 1 ? [best.point, ...route.slice(best.index + 1)] : []; let left_km = 0; for (let i = 1; i < rest.length; i++) left_km += distanceKm(rest[i - 1], rest[i]);
  return { ...best, left_km, rest };
}
