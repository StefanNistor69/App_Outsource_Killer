// Shows one app in its locked page and passes its requests to the gatekeeper.
import { useEffect, useRef, useState } from "react";
import { api, toast } from "./api";
import { checkRecord, type Manifest, VOCABULARY } from "../shared/model";

interface Props { version: string; app: string; me: { id: string; name: string; role: string }; name: string; cursor?: number; device?: string[]; preview?: Manifest; onOpened?(ok: boolean, error?: string): void }

/** Previews use the app's own sample data in memory. Real records are never touched. */
function pretend(m: Manifest) {
  const types: any = { ...VOCABULARY, ...Object.fromEntries(m.custom_types.map((t) => [t.name, t])) };
  let n = 0;
  const store: Record<string, any[]> = Object.fromEntries(Object.entries(m.samples).map(([t, rows]) => [t, rows.map((r) => ({ id: `s${++n}`, created_at: Date.now() - n, ...r }))]));
  return async (q: any) => {
    if (q.op === "announce") { if (!m.events.some((e) => e.name === q.event)) throw new Error(`"${q.event}" is not in the description file.`); toast("Connected apps would be told now"); return { ran: 0 }; }
    const d = m.data.find((x) => x.type === q.type), rows = (store[q.type] ??= []);
    if (!d || (q.op !== "list" && d.access !== "write")) throw new Error(`This app has not asked to ${q.op === "list" ? "see" : "change"} "${q.type}".`);
    if (q.op === "list") return { items: rows };
    if (q.op === "create") { const p = types[q.type] && checkRecord(types[q.type], q.type, q.data); if (p) throw new Error(p); const item = { ...q.data, id: `s${++n}`, created_at: Date.now() }; rows.unshift(item); return { item }; }
    const i = rows.findIndex((r) => r.id === q.id); if (i < 0) throw new Error("That record no longer exists.");
    if (q.op === "remove") { rows.splice(i, 1); return {}; }
    const next = { ...rows[i], ...q.data }, { id: _a, created_at: _b, ...bare } = next, p = types[q.type] && checkRecord(types[q.type], q.type, bare);
    if (p) throw new Error(p);
    return { item: (rows[i] = next) };
  };
}

/* Map pictures are loaded by the person's own browser, straight from OpenStreetMap, as its rules ask.
   For heavy commercial use, change this address and connect-src in public/_headers to a paid provider. */
const TILES = (z: number, x: number, y: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
async function tile(z: unknown, x: unknown, y: unknown) {
  const n = 2 ** Number(z);
  if (![z, x, y].every(Number.isInteger) || (z as number) < 0 || (z as number) > 19 || (x as number) < 0 || (y as number) < 0 || (x as number) >= n || (y as number) >= n) throw new Error("That map piece does not exist.");
  const r = await fetch(TILES(z as number, x as number, y as number), { referrerPolicy: "strict-origin-when-cross-origin", credentials: "omit" });
  if (!r.ok) throw new Error("The map could not be loaded."); return r.blob();
}
const where = () => new Promise<{ lat: number; lng: number; accuracy: number }>((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }), (e) => no(new Error(e.code === 1 ? "Location is turned off for this page. Allow it in your browser's settings." : "Your location could not be found. Try again outdoors.")), { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 }) : no(new Error("This device cannot share its location.")));

export function Frame({ version, app, me, name, cursor, device, preview, onOpened }: Props) {
  const parts = useRef<string[]>([]); parts.current = preview ? preview.device ?? [] : device ?? [];
  // Each person agrees for each app, on each device, on top of the browser's own question.
  const agreed = useRef(false), [question, setQuestion] = useState<((yes: boolean) => void) | null>(null), note = `location-${app}`;
  const place = async (quiet: boolean) => {
    if (!parts.current.includes("location")) throw new Error("This app has not asked to use your location.");
    if (!preview) try { agreed.current ||= localStorage.getItem(note) === "yes"; } catch {}
    if (!agreed.current) {
      if (quiet) return null;
      if (!(await new Promise<boolean>((f) => setQuestion(() => f)))) throw new Error("You chose not to share your location.");
      agreed.current = true; if (!preview) try { localStorage.setItem(note, "yes"); } catch {}
    }
    return where();
  };
  const frame = useRef<HTMLIFrameElement>(null), port = useRef<MessagePort | null>(null), loaded = useRef(false);
  useEffect(() => { port.current?.postMessage({ op: "refresh" }); }, [cursor]);
  useEffect(() => () => port.current?.close(), []);
  function connect() {
    if (loaded.current) { port.current?.close(); port.current = null; return onOpened?.(false, "The app tried to leave its page."); } // a second page never gets a port
    loaded.current = true;
    const ch = new MessageChannel(), answer = preview ? pretend(preview) : null;
    port.current = ch.port1;
    ch.port1.onmessage = async ({ data }) => {
      if (data?.op === "toast") return toast(String(data.text).slice(0, 120));
      if (data?.op === "opened") return onOpened?.(true);
      if (data?.op === "failed") return onOpened ? onOpened(false, String(data.error)) : toast(`${name} hit a problem`, true);
      if (["service", "location", "tile"].includes(data?.op) && typeof data.n === "number") {
        try {
          const result = data.op === "location" ? await place(!!data.quiet)
            : data.op === "tile" ? (parts.current.includes("map") ? await tile(data.z, data.x, data.y) : await Promise.reject(new Error("This app has not asked to show maps.")))
            : await api("gate", { op: "service", app, version: preview ? version : undefined, service: data.service, request: data.request, params: data.params });
          ch.port1.postMessage({ n: data.n, result });
        } catch (e) { ch.port1.postMessage({ n: data.n, error: (e as Error).message }); } // the app shows this in its own page
        return;
      }
      if (!["list", "create", "update", "remove", "announce"].includes(data?.op) || typeof data.n !== "number") return;
      const { op, type, id, data: record, event, key, payload } = data;
      try {
        // The app id comes from the home, never from the app.
        const q = { op, type, id, data: record, event, key, payload };
        ch.port1.postMessage({ n: data.n, result: answer ? structuredClone(await answer(q)) : await api("gate", { ...q, app }) });
      } catch (e) { toast((e as Error).message, true); ch.port1.postMessage({ n: data.n, error: (e as Error).message }); }
    };
    frame.current!.contentWindow!.postMessage({ t: "init", me }, "*", [ch.port2]);
  }
  const reply = (yes: boolean) => { question?.(yes); setQuestion(null); };
  return <><iframe ref={frame} title={name} src={`/run/${version}`} sandbox="allow-scripts allow-forms" onLoad={connect} />
    {question && <div className="back-drop"><div className="sheet" role="dialog" aria-modal="true" aria-label="Share your location"><h2>Share your location with {name}?</h2><p>The app can use it while it is open. If it sends your position to an outside service, that service was listed when the app was allowed.</p><div className="pair"><button className="btn quiet" onClick={() => reply(false)}>Don't share</button><button className="btn" autoFocus onClick={() => reply(true)}>Share</button></div></div></div>}</>;
}
