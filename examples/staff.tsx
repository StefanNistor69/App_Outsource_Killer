import React, { useState } from "react";
import { Screen, List, Row, Button, Sheet, TextField, NumberField, BarChart, Empty, useRecords, formatDate } from "home";

export default function Staff() {
  const people = useRecords("person"), time = useRecords("time_entry");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [rate, setRate] = useState<number | undefined>();
  const hours = (id: string) => time.items.filter((t) => t.person_id === id).reduce((a, t) => a + t.hours, 0);
  const person = people.items.find((p) => p.id === open);
  async function add() { await people.create({ name, rate, role: "Worker" }); setAdding(false); setName(""); setRate(undefined); }
  return (
    <Screen title="Staff" action={<Button onClick={() => setAdding(true)}>Add person</Button>}>
      {!people.loading && people.items.length === 0 && <Empty title="No staff yet" hint="Add the people who work with you." />}
      {time.items.length > 0 && <BarChart unit=" h" data={people.items.filter((p) => hours(p.id)).map((p) => ({ label: p.name.split(" ")[0], value: hours(p.id) }))} />}
      <List>{people.items.map((p) => <Row key={p.id} title={p.name} subtitle={p.role} right={`${hours(p.id)} h`} onClick={() => setOpen(p.id)} />)}</List>
      <Sheet open={!!person} title={person?.name} onClose={() => setOpen(null)}>
        <List>{time.items.filter((t) => t.person_id === open).map((t) => <Row key={t.id} title={t.note || "Work"} subtitle={formatDate(t.date)} right={`${t.hours} h`} />)}</List>
        {hours(open ?? "") === 0 && <p>No hours recorded yet.</p>}
      </Sheet>
      <Sheet open={adding} title="Add person" onClose={() => setAdding(false)}>
        <TextField label="Name" value={name} onChange={setName} />
        <NumberField label="Pay per hour" value={rate} onChange={setRate} />
        <Button onClick={add} disabled={!name}>Save person</Button>
      </Sheet>
    </Screen>
  );
}
