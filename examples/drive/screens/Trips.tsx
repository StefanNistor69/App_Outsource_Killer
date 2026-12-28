import React from "react";
import { Chart, DataTable, Grid, Metric, Page, Panel, confirmAction, dayOf, groupBy, lastDays, number, sumBy, useNav, useRecords } from "home";
import { minutes } from "../lib/road";
import { useTrip } from "../lib/trip";

export default function Trips() {
  const nav = useNav(), trip = useTrip(), trips = useRecords("trip"), days = lastDays(14), recent = trips.items.filter((t) => t.date >= days[0]), by = groupBy(recent, (t) => dayOf(t.date));
  return (
    <Page title="Trips" subtitle="Where you have been">
      <Grid min={150}><Metric label="Last 14 days" icon="route" value={`${number(sumBy(recent, "km"))} km`} /><Metric label="Time driving" icon="clock" value={minutes(sumBy(recent, "minutes"))} /><Metric label="Trips" icon="flag" value={recent.length} /></Grid>
      <Panel title="Kilometres by day"><Chart data={days.map((d) => ({ label: d.slice(8), km: sumBy(by[d] ?? [], "km") }))} series={[{ key: "km", label: "km" }]} height={200} /></Panel>
      <DataTable rows={trips.items} loading={trips.loading} search={["to_name", "to_address"]} exportName="trips" sort={{ key: "date", dir: "desc" }} onRow={(t) => { trip.setGoal({ name: t.to_name, address: t.to_address, lat: t.lat, lng: t.lng }); nav.go("/routes"); }}
        columns={[{ key: "to_name", title: "To", phone: "title" }, { key: "date", title: "Date", type: "date", phone: "subtitle" }, { key: "minutes", title: "Time", type: "number", phone: "subtitle", render: (t) => minutes(t.minutes) }, { key: "km", title: "Distance", type: "number", phone: "right", render: (t) => `${number(t.km, 1)} km` }]}
        actions={(t) => [{ label: "Delete", icon: "trash-2", danger: true, onClick: async () => { if (await confirmAction({ title: "Delete this trip?", confirm: "Delete", danger: true })) await trips.remove(t.id); } }]}
        empty={{ title: "No trips yet", hint: "They are saved when you arrive." }} />
    </Page>
  );
}
