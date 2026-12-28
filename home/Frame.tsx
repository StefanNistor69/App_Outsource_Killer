// Shows one app in its locked page and passes its requests to the gatekeeper.
import { useEffect, useRef } from "react";
import { api, toast } from "./api";
import { checkRecord, type Manifest, VOCABULARY } from "../shared/model";

interface Props { version: string; app: string; me: { id: string; name: string; role: string }; name: string; cursor?: number; preview?: Manifest; onOpened?(ok: boolean, error?: string): void }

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

export function Frame({ version, app, me, name, cursor, preview, onOpened }: Props) {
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
  return <iframe ref={frame} title={name} src={`/run/${version}`} sandbox="allow-scripts allow-forms" onLoad={connect} />;
}
