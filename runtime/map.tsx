// A small map. Map pictures come through the home, because the app's page has no network.
import * as React from "react";
const { useEffect, useMemo, useRef, useState } = React;
interface P { lat: number; lng: number }
export interface MapProps { center?: P; zoom?: number; height?: number | string; markers?: (P & { id?: string; label?: string; color?: string; title?: string })[]; lines?: { points: P[]; color?: string }[]; me?: P | null; onMarker?: (id: string) => void; onMove?: (v: P & { zoom: number; km: number }) => void }

const T = 256, clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n)), ok = <Q extends P>(p: Q | null | undefined): p is Q => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90;
const px = (p: P, z: number) => { const s = T * 2 ** z, f = Math.sin((clamp(p.lat, -85.05, 85.05) * Math.PI) / 180); return { x: ((p.lng + 180) / 360) * s, y: (0.5 - Math.log((1 + f) / (1 - f)) / (4 * Math.PI)) * s }; };
const geo = (x: number, y: number, z: number): P => { const s = T * 2 ** z, n = Math.PI - (2 * Math.PI * y) / s; return { lng: (x / s) * 360 - 180, lat: (180 / Math.PI) * Math.atan(Math.sinh(n)) }; };

export function makeMap(tile: (z: number, x: number, y: number) => Promise<Blob>) {
  const got = new Map<string, string | Promise<void>>();
  function Tile({ z, x, y, style }: { z: number; x: number; y: number; style: React.CSSProperties }) {
    const k = `${z}/${x}/${y}`, [, redraw] = useState(0), url = got.get(k);
    useEffect(() => {
      let live = true, have = got.get(k);
      if (!have) got.set(k, (have = tile(z, x, y).then((b) => { got.set(k, URL.createObjectURL(b)); if (got.size > 400) for (const [o, u] of got) { if (got.size <= 300) break; if (typeof u === "string") { URL.revokeObjectURL(u); got.delete(o); } } }, () => void got.delete(k))));
      if (typeof have !== "string") have.then(() => live && redraw((n) => n + 1));
      return () => void (live = false);
    }, [k]);
    return typeof url === "string" ? <img src={url} alt="" draggable={false} style={style} /> : null;
  }
  return function MapView({ center, zoom, height = 380, markers = [], lines = [], me, onMarker, onMove }: MapProps) {
    const box = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 0, h: 0 }), [v, setV] = useState<(P & { zoom: number }) | null>(null), touched = useRef(false), fingers = useRef(new Map<number, { x: number; y: number }>()), moved = useRef(0);
    const pins = useMemo(() => markers.filter(ok), [markers]), paths = useMemo(() => lines.map((l) => ({ ...l, points: (l.points ?? []).filter(ok) })).filter((l) => l.points.length > 1), [lines]);
    useEffect(() => { const o = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height })); o.observe(box.current!); return () => o.disconnect(); }, []);
    const all = [...pins, ...paths.flatMap((l) => l.points)], fit = (): (P & { zoom: number }) | null => {
      if (ok(center)) return { lat: center.lat, lng: center.lng, zoom: zoom ?? 14 };
      const pts = all.length ? all : ok(me) ? [me] : []; if (!pts.length || !size.w) return null;
      const a = pts.map((p) => px(p, 0)), x0 = Math.min(...a.map((p) => p.x)), x1 = Math.max(...a.map((p) => p.x)), y0 = Math.min(...a.map((p) => p.y)), y1 = Math.max(...a.map((p) => p.y));
      const z = zoom ?? clamp(Math.log2(Math.min((size.w - 70) / Math.max(x1 - x0, 1e-6), (size.h - 70) / Math.max(y1 - y0, 1e-6))), 2, 16); return { ...geo((x0 + x1) / 2, (y0 + y1) / 2, 0), zoom: z };
    };
    // Follow what the app asks for until the person moves the map themselves.
    const want = ok(center) ? `${center.lat},${center.lng},${zoom}` : `${all.length > 0},${zoom}`, last = useRef("");
    useEffect(() => { if (!size.w || (touched.current && !ok(center)) || last.current === want) return; const f = fit(); if (f) { last.current = want; touched.current = false; setV(f); } });
    const told = v && `${v.lat.toFixed(5)},${v.lng.toFixed(5)},${v.zoom.toFixed(2)}`;
    useEffect(() => { if (!v || !onMove || !size.w) return; const k = setTimeout(() => onMove({ lat: v.lat, lng: v.lng, zoom: v.zoom, km: Math.round(((40075 * Math.cos((v.lat * Math.PI) / 180)) / 2 ** v.zoom / T) * Math.hypot(size.w, size.h) * 50) / 100 }), 400); return () => clearTimeout(k); }, [told, size.w]);

    const shift = (dx: number, dy: number, dz = 0, ax = size.w / 2, ay = size.h / 2) => setV((c) => {
      if (!c) return c; touched.current = true;
      const z = clamp(c.zoom + dz, 2, 19), m = px(c, c.zoom), k = 2 ** (z - c.zoom), fx = m.x + ax - size.w / 2, fy = m.y + ay - size.h / 2;
      const g = geo(fx * k - ax + size.w / 2 - dx, clamp(fy * k - ay + size.h / 2 - dy, 0, T * 2 ** z), z); return { lat: g.lat, lng: ((g.lng + 540) % 360) - 180, zoom: z };
    });
    const spot = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const down = (e: React.PointerEvent) => { if ((e.target as Element).closest("[data-zoom]")) return; if (!fingers.current.size) moved.current = 0; fingers.current.set(e.pointerId, spot(e)); };
    const move = (e: React.PointerEvent) => {
      const f = fingers.current, was = f.get(e.pointerId); if (!was) return; const now = spot(e), other = [...f].find(([i]) => i !== e.pointerId)?.[1];
      if (other) { const a = Math.hypot(was.x - other.x, was.y - other.y), b = Math.hypot(now.x - other.x, now.y - other.y); shift((now.x - was.x) / 2, (now.y - was.y) / 2, Math.log2(Math.max(b, 1) / Math.max(a, 1)), (now.x + other.x) / 2, (now.y + other.y) / 2); } else shift(now.x - was.x, now.y - was.y);
      moved.current += Math.abs(now.x - was.x) + Math.abs(now.y - was.y); f.set(e.pointerId, now);
      if (moved.current > 6) try { box.current!.setPointerCapture(e.pointerId); } catch {}
    };
    const up = (e: React.PointerEvent) => void fingers.current.delete(e.pointerId);
    useEffect(() => { const el = box.current!, w = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); shift(0, 0, clamp(-e.deltaY / 300, -0.6, 0.6), e.clientX - r.left, e.clientY - r.top); }; el.addEventListener("wheel", w, { passive: false }); return () => el.removeEventListener("wheel", w); });

    const tiles: React.ReactNode[] = []; let place = (_: P) => ({ x: 0, y: 0 });
    if (v && size.w) {
      const m = px(v, v.zoom), x0 = m.x - size.w / 2, y0 = m.y - size.h / 2, z = clamp(Math.round(v.zoom), 2, 19), k = 2 ** (v.zoom - z), n = 2 ** z, world = T * 2 ** v.zoom;
      place = (p) => { const q = px(p, v.zoom); let x = q.x - x0; if (x < -world / 2) x += world; else if (x > world / 2 + size.w) x -= world; return { x, y: q.y - y0 }; };
      for (let y = Math.floor(y0 / k / T); y <= (y0 + size.h) / k / T; y++) for (let x = Math.floor(x0 / k / T); x <= (x0 + size.w) / k / T; x++) if (y >= 0 && y < n)
        tiles.push(<Tile key={`${z}/${x}/${y}`} z={z} x={((x % n) + n) % n} y={y} style={{ position: "absolute", left: x * T * k - x0, top: y * T * k - y0, width: T * k + 0.5, height: T * k + 0.5, maxWidth: "none" }} />);
    }
    return <div ref={box} className="k-map" style={{ height }} role="application" aria-label={`Map with ${pins.length} places`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {tiles}
      {v && <svg className="k-lines" width={size.w} height={size.h}>{paths.map((l, i) => <polyline key={i} points={l.points.map((p) => { const q = place(p); return `${q.x.toFixed(1)},${q.y.toFixed(1)}`; }).join(" ")} stroke={l.color ?? "var(--accent)"} />)}</svg>}
      {v && pins.map((p, i) => { const q = place(p); return q.x < -40 || q.y < -40 || q.x > size.w + 40 || q.y > size.h + 40 ? null : <button key={p.id ?? i} className="k-pin" title={p.title ?? p.label} aria-label={p.title ?? p.label ?? "Place"} style={{ transform: `translate(${q.x}px,${q.y}px) translate(-50%,-50%)`, background: p.color ?? "var(--accent)" }} onClick={() => moved.current <= 6 && p.id !== undefined && onMarker?.(p.id)}>{p.label}</button>; })}
      {v && ok(me) && (() => { const q = place(me); return <i className="k-me" style={{ transform: `translate(${q.x}px,${q.y}px) translate(-50%,-50%)` }} />; })()}
      <div className="k-zoom" data-zoom><button aria-label="Zoom in" onClick={() => shift(0, 0, 1)}>+</button><button aria-label="Zoom out" onClick={() => shift(0, 0, -1)}>−</button></div>
      <span className="k-credit">© OpenStreetMap contributors</span>
    </div>;
  };
}
