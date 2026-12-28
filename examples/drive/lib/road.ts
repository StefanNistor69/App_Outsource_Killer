import { alongRoute, distanceKm, number, timeAgo } from "home";
export interface P { lat: number; lng: number }

export const KINDS = [
  { value: "traffic", label: "Traffic", icon: "car", color: "#d9480f", minutes: 60 },
  { value: "police", label: "Police", icon: "shield", color: "#1c57b8", minutes: 90 },
  { value: "accident", label: "Accident", icon: "siren", color: "#b42318", minutes: 180 },
  { value: "hazard", label: "Hazard", icon: "triangle-alert", color: "#a16207", minutes: 240 },
  { value: "works", label: "Roadworks", icon: "construction", color: "#c2410c", minutes: 60 * 24 * 7 },
  { value: "closed", label: "Closed road", icon: "circle-x", color: "#7a271a", minutes: 60 * 24 },
  { value: "camera", label: "Speed camera", icon: "camera", color: "#5b3fa8", minutes: 60 * 24 * 365 },
];
export const kindOf = (k: string) => KINDS.find((x) => x.value === k) ?? KINDS[3];
export const seenAt = (r: any) => r.confirmed_at ?? r.created_at;
/** A report disappears when it is old, or when two more people said it is gone than still there. */
export const isFresh = (r: any) => kindOf(r.kind) && KINDS.some((k) => k.value === r.kind) && Date.now() - seenAt(r) < kindOf(r.kind).minutes * 60_000 && (r.gone ?? 0) - (r.still ?? 0) < 2;
export const reportPins = (list: any[]) => list.filter(isFresh).map((r) => ({ id: r.id, lat: r.lat, lng: r.lng, icon: kindOf(r.kind).icon, color: kindOf(r.kind).color, title: `${kindOf(r.kind).label}, ${timeAgo(seenAt(r))}` }));

export const km = (n: number) => (n < 1 ? `${Math.max(10, Math.round(n * 100) * 10)} m` : `${number(n, n < 10 ? 1 : 0)} km`);
export const minutes = (m: number) => (m < 60 ? `${Math.max(1, Math.round(m))} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`);
export const arrival = (m: number) => new Date(Date.now() + m * 60_000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

export interface Step { text: string; road: string; turn: string; at: P; km: number }
export interface Route { points: P[]; km: number; minutes: number; via: string; steps: Step[] }
const word: Record<string, string> = { left: "Turn left", right: "Turn right", "slight left": "Keep left", "slight right": "Keep right", "sharp left": "Turn sharp left", "sharp right": "Turn sharp right", straight: "Go straight on", uturn: "Turn around" };
/** Turns one answer of the routing service into something the screens can use. */
export function readRoute(r: any): Route {
  const steps = (r.legs ?? []).flatMap((l: any) => l.steps ?? []).map((s: any) => {
    const m = s.maneuver ?? {}, base = m.type === "arrive" ? "You have arrived" : m.type === "depart" ? "Start" : /roundabout|rotary/.test(m.type) ? `At the roundabout, take exit ${m.exit ?? 1}` : word[m.modifier] ?? "Go straight on";
    return { text: base + (s.name && m.type !== "arrive" ? ` onto ${s.name}` : ""), road: s.name ?? "", turn: m.type === "arrive" ? "arrive" : /roundabout/.test(m.type) ? "round" : m.modifier ?? "straight", at: { lat: m.location?.[1], lng: m.location?.[0] }, km: (s.distance ?? 0) / 1000 };
  });
  return { points: (r.geometry?.coordinates ?? []).map(([lng, lat]: number[]) => ({ lat, lng })), km: r.distance / 1000, minutes: r.duration / 60, via: (r.legs ?? []).map((l: any) => l.summary).filter(Boolean).join(", "), steps };
}
export const turnIcon = (t: string) => (t === "arrive" ? "flag" : t === "round" ? "rotate-ccw" : t.includes("left") ? "arrow-left" : t.includes("right") ? "arrow-right" : t === "uturn" ? "undo-2" : "arrow-up");

/** Where the driver is on the route, what comes next, and what lies ahead. */
export function follow(route: Route, at: P, reports: any[]) {
  const on = alongRoute(route.points, at), left = (p: P) => alongRoute(route.points, p).left_km;
  const next = route.steps.slice(1).find((s) => on.left_km - left(s.at) > 0.015) ?? route.steps[route.steps.length - 1];
  const ahead = reports.filter(isFresh).map((r) => ({ r, spot: alongRoute(route.points, r) })).filter((x) => x.spot.off_km < 0.08 && on.left_km - x.spot.left_km > 0).map((x) => ({ report: x.r, km: on.left_km - x.spot.left_km })).sort((a, b) => a.km - b.km);
  return { on, next, nextKm: next ? Math.max(0, on.left_km - left(next.at)) : 0, left: route.minutes * (on.left_km / Math.max(0.001, route.km)), ahead, arrived: distanceKm(at, route.points[route.points.length - 1]) < 0.04 };
}
