import React, { useEffect, useState } from "react";
import { Banner, Button, Icon, Loading, MapView, Page, Section, useLocation, useNav, useRecords, useService } from "home";
import { arrival, isFresh, follow, km, minutes, readRoute, reportPins } from "../lib/road";
import { useTrip } from "../lib/trip";

export default function Routes() {
  const nav = useNav(), trip = useTrip(), here = useLocation(), places = useRecords("place"), [pick, setPick] = useState(0);
  const [from, setFrom] = useState(here.place); useEffect(() => { if (!from && here.place) setFrom(here.place); }, [here.place]);
  const found = useService("routes", "drive", from && trip.goal ? { from: `${from.lng.toFixed(5)},${from.lat.toFixed(5)}`, to: `${trip.goal.lng.toFixed(5)},${trip.goal.lat.toFixed(5)}` } : null);
  const routes = ((found.data as any[]) ?? []).map(readRoute).filter((r) => r.points.length > 1), chosen = routes[pick] ?? routes[0], best = Math.min(...routes.map((r) => r.minutes));
  if (!trip.goal) return <Page title="Choose a route" back="/"><Section title="No destination yet"><p>Search for a place first.</p><Button onClick={() => nav.go("/search", true)}>Search</Button></Section></Page>;
  return (
    <Page title={trip.goal.name} subtitle={trip.goal.address} back="/">
      {!from && !here.loading && <Banner tone="info" title="Where do you start?" action={<Button onClick={() => here.ask()}>Use my position</Button>}>{here.error}</Banner>}
      {found.error && <Banner tone="warn" action={<Button kind="quiet" onClick={found.refresh}>Try again</Button>}>{found.error}</Banner>}
      <MapView height={300} me={from} markers={[{ id: "goal", ...trip.goal, icon: "flag", color: "#17233b", title: trip.goal.name }, ...reportPins(places.items)]} lines={[...routes.filter((r) => r !== chosen).map((r) => ({ points: r.points, color: "#8aa0ad", width: 6 })), ...(chosen ? [{ points: chosen.points, color: "#0e7c86", width: 9 }] : [])]} />
      {found.loading && !routes.length && from ? <Loading rows={3} /> : routes.map((r, i) => { const ahead = follow(r, r.points[0], places.items.filter(isFresh)).ahead; return (
        <button key={i} aria-pressed={r === chosen} onClick={() => setPick(i)} className="k-card" style={{ display: "flex", alignItems: "center", gap: 14, width: "100%", textAlign: "left", color: "inherit", cursor: "pointer", marginBottom: 10, borderColor: r === chosen ? "var(--accent)" : undefined, borderWidth: 2 }}>
          <div style={{ flex: 1 }}><b style={{ fontSize: 22 }}>{minutes(r.minutes)}</b><div style={{ color: "var(--soft)" }}>{r.via ? `By ${r.via}. ` : ""}{km(r.km)}, there at {arrival(r.minutes)}</div>{ahead.length > 0 && <div style={{ color: "var(--warn)" }}>{ahead.length} {ahead.length === 1 ? "report" : "reports"} on the way</div>}</div>
          {r.minutes === best && routes.length > 1 && <span className="k-badge good">Fastest</span>}{r === chosen && <Icon name="circle-check" color="var(--accent)" />}
        </button>); })}
      {chosen && <Button icon="navigation" style={{ width: "100%", minHeight: 58, fontSize: 19 }} onClick={() => { trip.setRoute(chosen, from); nav.go("/drive"); }}>Start driving</Button>}
    </Page>
  );
}
