import React, { useState } from "react";
import { Button, Icon, Inline, MapView, Sheet, timeAgo, toast, useLocation, useMe, useNav, useRecords } from "home";
import { ReportSheet } from "../lib/ReportSheet";
import { kindOf, reportPins, seenAt, type P } from "../lib/road";
import { useTrip } from "../lib/trip";

export default function MapScreen() {
  const nav = useNav(), me = useMe(), trip = useTrip(), here = useLocation({ watch: true }), places = useRecords("place");
  const [report, setReport] = useState<P | null>(null), [picked, setPicked] = useState<string | null>(null), [spot, setSpot] = useState<P | null>(null);
  const saved = places.items.filter((p) => p.kind === "saved"), one = places.get(picked);
  const vote = async (field: "still" | "gone") => { await places.update(one.id, { [field]: (one[field] ?? 0) + 1, ...(field === "still" ? { confirmed_at: Date.now() } : {}) }); toast("Thank you"); setPicked(null); };
  const goTo = (g: any) => { trip.setGoal(g); nav.go("/routes"); };
  return (
    <div className="k-layer">
      <MapView height="fill" me={here.place} follow={!!here.place} zoom={here.place ? 15 : undefined} markers={[...reportPins(places.items), ...saved.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, icon: p.name === "Home" ? "house" : p.name === "Work" ? "briefcase" : "star", color: "#0e7c86", title: p.name })), ...(spot ? [{ id: "spot", ...spot, icon: "map-pin", color: "#17233b", title: "Chosen spot" }] : [])]} onMarker={(id) => id !== "spot" && setPicked(id)} onPress={setSpot}>
        <div style={{ display: "grid", gap: 10 }}>
          <button onClick={() => nav.go("/search")} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 56, border: 0, borderRadius: 28, padding: "0 20px", background: "var(--surface)", color: "var(--soft)", fontSize: 18, boxShadow: "0 3px 14px rgba(10,30,40,.22)", cursor: "pointer" }}><Icon name="search" /> Where to?</button>
          {!here.place && !here.loading && <div className="k-card" style={{ margin: 0 }}><p style={{ margin: "0 0 10px" }}>{here.error ?? "Share your position to see where you are and get directions."}</p><Button icon="locate" onClick={() => here.ask()}>Share my position</Button></div>}
        </div>
        <Inline end><Button icon="triangle-alert" onClick={() => { const p = spot ?? here.place; p ? setReport(p) : here.ask(); }}>Report</Button></Inline>
      </MapView>
      <Sheet open={!!one} title={one ? (one.kind === "saved" ? one.name : kindOf(one.kind).label) : ""} onClose={() => setPicked(null)}>{one && (one.kind === "saved" ? <><p>{one.address}</p><Button icon="navigation" onClick={() => goTo(one)}>Directions</Button></> : <><p>Seen {timeAgo(seenAt(one))}. {one.still ? `${one.still} ${one.still === 1 ? "person" : "people"} confirmed it.` : "Nobody has confirmed it yet."}</p><div className="k-pair"><Button kind="quiet" onClick={() => vote("gone")}>It is gone</Button><Button onClick={() => vote("still")}>Still there</Button></div>{(me.role === "manager") && <Button kind="danger" onClick={async () => { await places.remove(one.id); setPicked(null); }}>Remove report</Button>}</>)}</Sheet>
      <Sheet open={!!spot && !report} title="This spot" onClose={() => setSpot(null)}><div className="k-pair"><Button kind="quiet" icon="triangle-alert" onClick={() => setReport(spot)}>Report here</Button><Button icon="navigation" onClick={() => goTo({ ...spot, name: "Chosen spot" })}>Directions</Button></div></Sheet>
      <ReportSheet at={report} onClose={() => { setReport(null); setSpot(null); }} />
    </div>
  );
}
