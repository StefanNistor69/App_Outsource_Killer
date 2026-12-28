import React, { useState } from "react";
import { Banner, Button, DataTable, Form, Page, Sheet, askService, confirmAction, toast, useNav, useRecords } from "home";
import { useTrip } from "../lib/trip";

export default function Places() {
  const nav = useNav(), trip = useTrip(), places = useRecords("place"), [edit, setEdit] = useState<any>(null), [problem, setProblem] = useState("");
  const saved = places.items.filter((p) => p.kind === "saved");
  async function save(v: any) {
    let spot = { lat: edit.lat, lng: edit.lng };
    if (v.address !== edit.address || !edit.lat) { const hit = ((await askService("places", "search", { q: v.address })) as any[])?.[0]; if (!hit) { setProblem("That address was not found. Add the town, or check the spelling."); throw new Error("not found"); } spot = { lat: hit.lat, lng: hit.lng }; }
    const d = { name: v.name, address: v.address, notes: v.notes, kind: "saved", ...spot }; edit.id ? await places.update(edit.id, d) : await places.create(d); toast("Saved"); setEdit(null);
  }
  return (
    <Page title="Places" subtitle="One tap away" actions={<Button icon="plus" onClick={() => { setProblem(""); setEdit({}); }}>Add place</Button>}>
      <DataTable rows={saved} loading={places.loading} search={["name", "address"]} onRow={(p) => { trip.setGoal(p); nav.go("/routes"); }} columns={[{ key: "name", title: "Name", phone: "title" }, { key: "address", title: "Address", phone: "subtitle" }, { key: "notes", title: "Notes", phone: "subtitle" }]}
        actions={(p) => [{ label: "Change", icon: "pencil", onClick: () => { setProblem(""); setEdit(p); } }, { label: "Delete", icon: "trash-2", danger: true, onClick: async () => { if (await confirmAction({ title: `Delete ${p.name}?`, confirm: "Delete", danger: true })) await places.remove(p.id); } }]}
        empty={{ title: "No places yet", hint: "Start with home and work.", action: <Button onClick={() => setEdit({ name: "Home" })}>Add home</Button> }} />
      <Sheet open={!!edit} title={edit?.id ? "Change place" : "Add place"} onClose={() => setEdit(null)}>{edit && <>{problem && <Banner tone="warn">{problem}</Banner>}<Form initial={edit} onCancel={() => setEdit(null)} onSubmit={save} fields={[{ name: "name", label: "Name", required: true, placeholder: "Home" }, { name: "address", label: "Address", required: true, placeholder: "Street and town" }, { name: "notes", label: "Notes", kind: "multiline" }]} /></>}</Sheet>
    </Page>
  );
}
