import React, { useEffect, useState } from "react";
import { Banner, Empty, List, Loading, Page, Row, SearchField, Section, distanceKm, sortBy, useLocation, useNav, useRecords, useService } from "home";
import { km } from "../lib/road";
import { useTrip } from "../lib/trip";

export default function Search() {
  const nav = useNav(), trip = useTrip(), here = useLocation(), places = useRecords("place"), trips = useRecords("trip");
  const [text, setText] = useState(""), [q, setQ] = useState("");
  useEffect(() => { const k = setTimeout(() => setQ(text.trim()), 500); return () => clearTimeout(k); }, [text]); // ask only when typing stops
  const found = useService("places", "search", q.length > 2 ? { q, ...(here.place ? { lat: here.place.lat, lng: here.place.lng } : {}) } : null);
  const far = (p: any) => (here.place ? distanceKm(here.place, p) : 0), choose = (p: any) => { trip.setGoal({ name: p.name, address: p.address, lat: p.lat, lng: p.lng }); nav.go("/routes"); };
  const saved = places.items.filter((p) => p.kind === "saved"), recent = trips.items.filter((t, i, l) => l.findIndex((x) => x.to_name === t.to_name) === i).slice(0, 5);
  return (
    <Page title="Where to?" back="/">
      <SearchField value={text} onChange={setText} placeholder="Street, place or town" />
      <div style={{ height: 18 }} />
      {q.length > 2 ? <>
        {found.error && <Banner tone="warn">{found.error}</Banner>}
        {found.loading && !found.data ? <Loading /> : (found.data ?? []).length ? <List>{sortBy(found.data as any[], far).map((p: any, i: number) => <Row key={i} title={p.name} subtitle={[p.street, p.city, p.country].filter(Boolean).join(", ")} right={here.place ? km(far(p)) : ""} onClick={() => choose({ ...p, address: [p.street, p.city].filter(Boolean).join(", ") })} />)}</List> : <Empty title="Nothing found" hint="Try the street and the town, or fewer words." />}
      </> : <>
        <Section title="Saved">{saved.length ? <List>{saved.map((p) => <Row key={p.id} title={p.name} subtitle={p.address} right={here.place ? km(far(p)) : ""} onClick={() => choose(p)} />)}</List> : <p>Save home and work under Places, to reach them with one tap.</p>}</Section>
        {recent.length > 0 && <Section title="Recent"><List>{recent.map((t) => <Row key={t.id} title={t.to_name} subtitle={t.to_address} onClick={() => choose({ name: t.to_name, address: t.to_address, lat: t.lat, lng: t.lng })} />)}</List></Section>}
      </>}
    </Page>
  );
}
