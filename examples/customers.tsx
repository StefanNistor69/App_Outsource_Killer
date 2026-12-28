import React, { useState } from "react";
import { Screen, List, Row, Button, Sheet, TextField, Empty, useRecords, formatDate } from "home";

export default function Customers() {
  const customers = useRecords("customer");
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<any>(null);
  const c = customers.items.find((x) => x.id === open);
  async function save() { await customers.create(draft); setDraft(null); }
  return (
    <Screen title="Customers" action={<Button onClick={() => setDraft({})}>Add customer</Button>}>
      {!customers.loading && customers.items.length === 0 && <Empty title="No customers yet" hint="Add the first one." />}
      <List>{customers.items.map((x) => <Row key={x.id} title={x.name} subtitle={x.address} right={x.history?.length ? `${x.history.length} ${x.history.length === 1 ? "visit" : "visits"}` : ""} onClick={() => setOpen(x.id)} />)}</List>
      <Sheet open={!!c} title={c?.name} onClose={() => setOpen(null)}>
        <p>{[c?.address, c?.phone].filter(Boolean).join(", ")}</p>
        <List>{(c?.history ?? []).slice().reverse().map((h: any, i: number) => <Row key={i} title={h.text} subtitle={formatDate(h.date)} right={h.hours ? `${h.hours} h` : ""} />)}</List>
        {!c?.history?.length && <p>No visits yet.</p>}
      </Sheet>
      <Sheet open={!!draft} title="Add customer" onClose={() => setDraft(null)}>
        <TextField label="Name" value={draft?.name} onChange={(name) => setDraft({ ...draft, name })} />
        <TextField label="Address" value={draft?.address} onChange={(address) => setDraft({ ...draft, address })} />
        <TextField label="Phone" value={draft?.phone} onChange={(phone) => setDraft({ ...draft, phone })} />
        <Button onClick={save} disabled={!draft?.name}>Save customer</Button>
      </Sheet>
    </Screen>
  );
}
