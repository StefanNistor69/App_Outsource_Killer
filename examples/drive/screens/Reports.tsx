import React from "react";
import { DataTable, Page, confirmAction, distanceKm, useLocation, useNav, useRecords } from "home";
import { KINDS, isFresh, km, kindOf, seenAt } from "../lib/road";
import { useTrip } from "../lib/trip";

export default function Reports() {
  const nav = useNav(), trip = useTrip(), here = useLocation(), places = useRecords("place"), all = places.items.filter((p) => KINDS.some((k) => k.value === p.kind));
  return (
    <Page title="Reports" subtitle="What people here saw on the road">
      <DataTable rows={all} loading={places.loading} error={places.error} search={["name", "address"]} tabs={[{ label: "Now", test: isFresh }, { label: "Earlier", test: (r) => !isFresh(r) }]} filters={[{ key: "kind", label: "Kind", options: KINDS }]} sort={{ key: "created_at", dir: "desc" }}
        onRow={(r) => { trip.setGoal({ lat: r.lat, lng: r.lng, name: kindOf(r.kind).label, address: r.address }); nav.go("/routes"); }}
        columns={[{ key: "kind", title: "What", phone: "title", value: (r) => kindOf(r.kind).label }, { key: "address", title: "Where", phone: "subtitle" }, { key: "created_at", title: "Seen", type: "ago", value: seenAt, phone: "subtitle" }, { key: "still", title: "Confirmed", type: "number", phone: "hide" }, { key: "far", title: "Distance", phone: "right", value: (r) => (here.place ? distanceKm(here.place, r) : null), render: (r) => (here.place ? km(distanceKm(here.place, r)) : "") }]}
        actions={(r) => [{ label: "Still there", icon: "thumbs-up", onClick: () => places.update(r.id, { still: (r.still ?? 0) + 1, confirmed_at: Date.now() }) }, { label: "Delete", icon: "trash-2", danger: true, onClick: async () => { if (await confirmAction({ title: "Delete this report?", confirm: "Delete", danger: true })) await places.remove(r.id); } }]}
        empty={{ title: "The road is clear", hint: "Report something from the map and everyone here sees it." }} />
    </Page>
  );
}
