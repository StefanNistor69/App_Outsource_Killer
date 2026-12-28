// Shows one app in its locked page and passes its requests to the gatekeeper.
import { useEffect, useRef, useState } from "react";
import { api, toast } from "./api";
import { checkRecord, type Manifest, type TypeDef, VOCABULARY } from "../shared/model";

interface Props { version: string; app: string; me: { id: string; name: string; role: string }; name: string; cursor?: number; device?: string[]; preview?: Manifest; types?: Record<string, TypeDef>; look?: boolean; onOpened?(ok: boolean, error?: string): void; onLooked?(screens: Screen[]): void; onScreen?(path: string, error: string): void }
export interface Screen { path: string; title: string; problem?: string }

/** Previews use the app's own sample data in memory. Real records are never touched. */
function pretend(m: Manifest, known: Record<string, TypeDef> = {}, say = toast) {
  const types: any = { ...VOCABULARY, ...known, ...Object.fromEntries(m.custom_types.map((t) => [t.name, t])) };
  let n = 0;
  const store: Record<string, any[]> = Object.fromEntries(Object.entries(m.samples).map(([t, rows]) => [t, rows.map((r) => ({ id: `s${++n}`, created_at: Date.now() - n, ...r }))]));
  return async (q: any) => {
    if (q.op === "announce") { if (!m.events.some((e) => e.name === q.event)) throw new Error(`"${q.event}" is not in the description file.`); say("Connected apps would be told now"); return { ran: 0 }; }
    const d = m.data.find((x) => x.type === q.type), rows = (store[q.type] ??= []);
    if (!d || (q.op !== "list" && d.access !== "write")) throw new Error(`This app has not asked to ${q.op === "list" ? "see" : "change"} "${q.type}".`);
    if (q.op === "list") return { items: rows };
    if (q.op === "create_many") { for (const d of q.rows) { const p = types[q.type] && checkRecord(types[q.type], q.type, d); if (p) throw new Error(p); rows.unshift({ ...d, id: `s${++n}`, created_at: Date.now() }); } return {}; }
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
const spot = (p: GeolocationPosition) => ({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy), speed: p.coords.speed === null ? null : Math.round(p.coords.speed * 36) / 10, heading: p.coords.heading === null || Number.isNaN(p.coords.heading) ? null : p.coords.heading });
const where = () => new Promise<ReturnType<typeof spot>>((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition((p) => ok(spot(p)), (e) => no(new Error(e.code === 1 ? "Location is turned off for this page. Allow it in your browser's settings." : "Your location could not be found. Try again outdoors.")), { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 }) : no(new Error("This device cannot share its location.")));

export function Frame({ version, app, me, name, cursor, device, preview, types, look, onOpened, onLooked, onScreen }: Props) {
  const parts = useRef<string[]>([]); parts.current = preview ? preview.device ?? [] : device ?? [];
  // Each person agrees for each app, on each device, on top of the browser's own question.
  const [risky, setRisky] = useState<{ ask: any; done(v: { yes: boolean; always: boolean }): void } | null>(null), [link, setLink] = useState<{ url: string; done(yes: boolean): void } | null>(null), [always, setAlways] = useState(false);
  const watching = useRef<number | null>(null), awake = useRef<any>(null), rest = () => { if (watching.current !== null) navigator.geolocation?.clearWatch(watching.current); watching.current = null; awake.current?.release?.().catch?.(() => {}); awake.current = null; };
  useEffect(() => rest, []);
  const agreed = useRef(false), [question, setQuestion] = useState<((yes: boolean) => void) | null>(null), note = `location-${app}`;
  const place = async (quiet: boolean) => {
    if (!parts.current.includes("location")) throw new Error("This app has not asked to use your location.");
    if (!preview) try { agreed.current ||= localStorage.getItem(note) === "yes"; } catch {}
    if (!agreed.current) {
      if (quiet) return null; if (look) throw new Error("You chose not to share your location.");
      if (!(await new Promise<boolean>((f) => setQuestion(() => f)))) throw new Error("You chose not to share your location.");
      agreed.current = true; if (!preview) try { localStorage.setItem(note, "yes"); } catch {}
    }
    return where();
  };
  const frame = useRef<HTMLIFrameElement>(null), port = useRef<MessagePort | null>(null), loaded = useRef(false);
  useEffect(() => { port.current?.postMessage({ op: "refresh" }); }, [cursor]);
  useEffect(() => () => port.current?.close(), []);
  /** Everything that leaves the home. The app can ask, but only the person can say yes, on a question the app cannot touch. */
  async function reach(d: any, tell: typeof toast): Promise<unknown> {
    if (d.op === "act") {
      if (preview) { if (!(preview.services ?? []).some((s) => s.name === d.service && s.requests.includes(d.request))) throw new Error(`This app has not asked to use ${d.service}.`); setTimeout(() => tell("Only a preview. Nothing was changed for real"), 900); return { data: preview.service_samples?.[`${d.service}.${d.request}`] ?? {} }; }
      const q = { op: "act", app, service: d.service, request: d.request, params: d.params }, r = await api("gate", q); if (!r.ask) return r;
      const a = await new Promise<{ yes: boolean; always: boolean }>((done) => { setAlways(false); setRisky({ ask: r.ask, done }); }); if (!a.yes) throw new Error("Nothing was changed.");
      return api("gate", { ...q, confirmed: true, always: a.always });
    }
    if (d.op === "picture") { const u = `/api/picture?${new URLSearchParams({ app, ...(preview ? { version } : {}), url: String(d.url) })}`, r = await fetch(u); if (!r.ok) throw new Error("That picture could not be loaded."); return r.blob(); }
    if (d.op === "download") { if (look) return true; const name = `${String(d.name).replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "export"}.csv`, text = String(d.text); if (text.length > 2e7) throw new Error("That is too much for one file."); const file = new File([text], name, { type: "text/csv" }); if (isPhone() && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }).catch(() => {}); return true; } const a = document.createElement("a"), href = URL.createObjectURL(file); a.href = href; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(href), 5000); return true; }
    const url = String(d.url).trim(); if (!/^(https:\/\/|tel:|mailto:|sms:|geo:)/i.test(url) || url.length > 2000) throw new Error("That link cannot be opened."); if (look) throw new Error("Not opened.");
    if (!(await new Promise<boolean>((done) => setLink({ url, done })))) throw new Error("Not opened."); return true;
  }
  function connect() {
    if (loaded.current) { port.current?.close(); port.current = null; return onOpened?.(false, "The app tried to leave its page."); } // a second page never gets a port
    loaded.current = true;
    const ch = new MessageChannel(), answer = preview ? pretend(preview, types, look ? () => {} : toast) : null, tell: typeof toast = look ? () => {} : toast;
    port.current = ch.port1;
    ch.port1.onmessage = async ({ data }) => {
      if (data?.op === "toast") return tell(String(data.text).slice(0, 120));
      if (data?.op === "opened") return onOpened?.(true);
      if (data?.op === "failed") return onOpened ? onOpened(false, String(data.error)) : toast(`${name} hit a problem`, true);
      if (data?.op === "looked") return onLooked?.((Array.isArray(data.screens) ? data.screens : []).slice(0, 80).map((s: any) => ({ path: String(s.path).slice(0, 80), title: String(s.title).slice(0, 60), problem: s.problem ? String(s.problem).slice(0, 300) : undefined })));
      if (data?.op === "screen") return onScreen?.(String(data.path), String(data.error).slice(0, 500));
      if (data?.op === "unwatch") { if (watching.current !== null) navigator.geolocation.clearWatch(watching.current); watching.current = null; return; }
      if (data?.op === "awake") { if (look) return; if (!data.on) { awake.current?.release?.().catch?.(() => {}); awake.current = null; } else if (!awake.current) (navigator as any).wakeLock?.request("screen").then((w: any) => { awake.current = w; }, () => {}); return; }
      if (["act", "picture", "download", "open"].includes(data?.op) && typeof data.n === "number") {
        try { ch.port1.postMessage({ n: data.n, result: await reach(data, tell) }); }
        catch (e) { if (data.op === "act") tell((e as Error).message, true); ch.port1.postMessage({ n: data.n, error: (e as Error).message }); } return;
      }
      if (["service", "location", "tile"].includes(data?.op) && typeof data.n === "number") {
        try {
          const result = data.op === "location" ? await place(!!data.quiet).then((p) => { if (p && data.watch && watching.current === null) watching.current = navigator.geolocation.watchPosition((q) => ch.port1.postMessage({ op: "place", place: spot(q) }), () => {}, { enableHighAccuracy: true, maximumAge: 1000 }); return p; })
            : data.op === "tile" ? (parts.current.includes("map") ? await tile(data.z, data.x, data.y) : await Promise.reject(new Error("This app has not asked to show maps.")))
            : await api("gate", { op: "service", app, version: preview ? version : undefined, service: data.service, request: data.request, params: data.params }).catch((e) => { const k = `${data.service}.${data.request}`, x = preview?.service_samples ?? {}; if (preview && k in x) return { data: x[k], updated: Date.now(), stale: false, note: null, again: 6e5 }; throw e; });
          ch.port1.postMessage({ n: data.n, result });
        } catch (e) { ch.port1.postMessage({ n: data.n, error: (e as Error).message }); } // the app shows this in its own page
        return;
      }
      if (!["list", "create", "create_many", "update", "remove", "announce"].includes(data?.op) || typeof data.n !== "number") return;
      const { op, type, id, data: record, rows, before, event, key, payload } = data;
      try {
        // The app id comes from the home, never from the app.
        const q = { op, type, id, data: record, rows, before, event, key, payload };
        ch.port1.postMessage({ n: data.n, result: answer ? structuredClone(await answer(q)) : await api("gate", { ...q, app }) });
      } catch (e) { tell((e as Error).message, true); ch.port1.postMessage({ n: data.n, error: (e as Error).message }); }
    };
    frame.current!.contentWindow!.postMessage({ t: "init", me, look }, "*", [ch.port2]);
  }
  const choose = (yes: boolean) => { risky?.done({ yes, always }); setRisky(null); }, leave = (yes: boolean) => { link?.done(yes); setLink(null); };
  const reply = (yes: boolean) => { question?.(yes); setQuestion(null); };
  return <><iframe ref={frame} title={look ? `Checking ${name}` : name} aria-hidden={look} tabIndex={look ? -1 : undefined} src={`/run/${version}`} sandbox="allow-scripts allow-forms" onLoad={connect} />
    {question && <div className="back-drop"><div className="sheet" role="dialog" aria-modal="true" aria-label="Share your location"><h2>Share your location with {name}?</h2><p>The app can use it while it is open. If it sends your position to an outside service, that service was listed when the app was allowed.</p><div className="pair"><button className="btn quiet" onClick={() => reply(false)}>Don't share</button><button className="btn" autoFocus onClick={() => reply(true)}>Share</button></div></div></div>}
    {risky && <div className="back-drop"><div className="sheet" role="alertdialog" aria-modal="true" aria-label={risky.ask.title}><h2>{risky.ask.title}?</h2><p>{risky.ask.app} will do this in {risky.ask.service}.</p>{risky.ask.details.length > 0 && <dl className="facts">{risky.ask.details.map(([k, v]: string[]) => <div key={k}><dt>{k}</dt><dd>{v === "true" ? "Yes" : v === "false" ? "No" : v}</dd></div>)}</dl>}{risky.ask.always && <label className="check"><input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} />Do not ask again for this in {risky.ask.app}</label>}<div className="pair"><button className="btn quiet" autoFocus onClick={() => choose(false)}>Cancel</button><button className="btn" onClick={() => choose(true)}>Yes, do it</button></div></div></div>}
    {link && <div className="back-drop"><div className="sheet" role="dialog" aria-modal="true" aria-label="Open a link"><h2>Leave {name}?</h2><p>This opens {/^https/i.test(link.url) ? hostOf(link.url) : link.url.replace(/^\w+:/, "")}.</p><div className="pair"><button className="btn quiet" onClick={() => leave(false)}>Stay here</button><a className="btn aslink" href={link.url} target="_blank" rel="noreferrer noopener" onClick={() => leave(true)}>Open</a></div></div></div>}</>;
}
const isPhone = () => matchMedia("(pointer: coarse)").matches, hostOf = (u: string) => { try { return new URL(u).hostname; } catch { return u; } };
