import React, { useEffect, useRef, useState } from "react";
import { Button, Icon, MapView, Page, confirmAction, speak, toast, today, useAwake, useLocation, useNav, useRecords } from "home";
import { ReportSheet } from "../lib/ReportSheet";
import { arrival, follow, km, kindOf, minutes, reportPins, turnIcon, type P } from "../lib/road";
import { useTrip } from "../lib/trip";

export default function Drive() {
  const nav = useNav(), trip = useTrip(), here = useLocation({ watch: true }), places = useRecords("place"), trips = useRecords("trip");
  const [sound, setSound] = useState(true), [report, setReport] = useState<P | null>(null), said = useRef(new Set<string>()), off = useRef(0), began = useRef(Date.now()), ended = useRef(false);
  useAwake(true);
  const at = here.place ?? trip.from, route = trip.route, now = route && at ? follow(route, at, places.items) : null;
  const finish = async (arrived: boolean) => { if (ended.current) return; ended.current = true; await trips.create({ to_name: trip.goal!.name, to_address: trip.goal!.address, lat: trip.goal!.lat, lng: trip.goal!.lng, date: today(), km: Math.round(Math.max(0, route!.km - (arrived ? 0 : now!.on.left_km)) * 10) / 10, minutes: Math.max(1, Math.round((Date.now() - began.current) / 60000)), arrived }); toast(arrived ? "You have arrived" : "Trip saved"); nav.go("/trips", true); };
  useEffect(() => {
    if (!now || !here.place) return;
    const once = (key: string, text: string) => { if (said.current.has(key)) return; said.current.add(key); if (sound) speak(text); };
    if (now.arrived) { once("end", "You have arrived"); finish(true); return; }
    if (now.nextKm < 0.07) once(`${now.next.text}-now`, now.next.text); else if (now.nextKm < 0.45) once(`${now.next.text}-soon`, `In ${km(now.nextKm)}, ${now.next.text}`);
    const w = now.ahead[0]; if (w && w.km < 0.8) once(w.report.id, `${kindOf(w.report.kind).label} ahead`);
    off.current = now.on.off_km > 0.06 ? off.current + 1 : 0;
    if (off.current >= 4) { off.current = 0; if (sound) speak("Finding a new route"); nav.go("/routes", true); }
  }, [here.place?.lat, here.place?.lng]);
  if (!route || !now) return <Page title="Drive" back="/"><p>Choose where to go first, then start driving.</p><Button onClick={() => nav.go("/search", true)}>Where to?</Button></Page>;
  const warn = now.ahead[0] && now.ahead[0].km < 3 ? now.ahead[0] : null, big = { width: 60, height: 60, borderRadius: 30, border: 0, display: "grid", placeItems: "center", background: "var(--surface)", color: "var(--ink)", boxShadow: "0 3px 14px rgba(10,30,40,.3)", cursor: "pointer" } as const;
  return (
    <div className="k-layer">
      <MapView height="fill" me={at} follow headingUp zoom={17} lines={[{ points: now.on.rest, color: "#0e7c86", width: 11 }]} markers={reportPins(places.items)}>
        <div style={{ display: "grid", gap: 8 }}>
          <div role="status" style={{ display: "flex", alignItems: "center", gap: 16, background: "#0b5a62", color: "#fff", borderRadius: 20, padding: "14px 18px", boxShadow: "0 3px 14px rgba(10,30,40,.3)" }}><Icon name={turnIcon(now.next.turn)} size={52} /><div style={{ minWidth: 0 }}><b style={{ fontSize: 32, lineHeight: 1.05 }}>{km(now.nextKm)}</b><div style={{ fontSize: 19 }}>{now.next.text}</div></div></div>
          {warn && <div style={{ display: "flex", alignItems: "center", gap: 10, background: kindOf(warn.report.kind).color, color: "#fff", borderRadius: 16, padding: "10px 16px", fontWeight: 650 }}><Icon name={kindOf(warn.report.kind).icon} />{kindOf(warn.report.kind).label} in {km(warn.km)}</div>}
        </div>
        <div style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}><div style={{ ...big, width: 72, height: 72, borderRadius: 36, alignContent: "center", cursor: "default" }}><b style={{ fontSize: 26, lineHeight: 1 }}>{Math.round(here.place?.speed ?? 0)}</b><span style={{ fontSize: 13 }}>km/h</span></div><div style={{ display: "grid", gap: 10 }}><button style={big} aria-label={sound ? "Sound off" : "Sound on"} onClick={() => setSound(!sound)}><Icon name={sound ? "volume-2" : "volume-x"} size={26} /></button><button style={{ ...big, background: "#d9480f", color: "#fff" }} aria-label="Report" onClick={() => setReport(at)}><Icon name="triangle-alert" size={28} /></button></div></div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "var(--surface)", borderRadius: 20, padding: "12px 14px 12px 20px", boxShadow: "0 3px 14px rgba(10,30,40,.3)" }}><div><b style={{ fontSize: 26 }}>{arrival(now.left)}</b><div style={{ color: "var(--soft)" }}>{minutes(now.left)}, {km(now.on.left_km)}</div></div><Button kind="danger" onClick={async () => { if (await confirmAction({ title: "End this trip?", confirm: "End trip" })) finish(false); }}>End</Button></div>
        </div>
      </MapView>
      <ReportSheet at={report} onClose={() => setReport(null)} />
    </div>
  );
}
