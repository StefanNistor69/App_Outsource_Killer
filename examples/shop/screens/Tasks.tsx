import React, { useState } from "react";
import { Board, Button, Form, Page, Sheet, confirmAction, formatDate, toast, today, useNav, useRecords } from "home";
import { short } from "../lib/shop";

export default function Tasks() {
  const nav = useNav(), tasks = useRecords("task"), [edit, setEdit] = useState<any>(null);
  const save = async (v: any) => { const d = { title: v.title, due: v.due, priority: v.priority, notes: v.notes, status: v.status ?? "open" }; edit.id ? await tasks.update(edit.id, d) : await tasks.create(d); toast("Saved"); setEdit(null); };
  return (
    <Page title="To do" subtitle="Things to follow up" actions={<Button icon="plus" onClick={() => setEdit({})}>Add to-do</Button>}>
      <Board items={tasks.items} column="status" columns={[{ value: "open", label: "To do" }, { value: "doing", label: "Working on it" }, { value: "done", label: "Done" }]} onMove={(t, status) => tasks.update(t.id, { status })} onOpen={setEdit}
        card={(t) => <><b>{t.title}</b>{t.order_number && <div style={{ color: "var(--soft)" }}>Order {t.order_number}</div>}{t.due && <small style={{ color: t.due < today() && t.status !== "done" ? "var(--bad)" : "var(--soft)" }}>{formatDate(t.due)}</small>}</>} />
      <Sheet open={!!edit} title={edit?.id ? "Edit to-do" : "Add to-do"} onClose={() => setEdit(null)}>{edit && <><Form key={edit.id ?? "new"} initial={edit} onCancel={() => setEdit(null)} onSubmit={save} fields={[
        { name: "title", label: "What needs doing", required: true }, { name: "due", label: "By when", kind: "date", half: true }, { name: "priority", label: "How urgent", kind: "select", half: true, options: ["Low", "Normal", "Urgent"] }, { name: "notes", label: "Notes", kind: "multiline" },
      ]} />{edit.id && <div style={{ display: "flex", gap: 8, marginTop: 14 }}>{edit.order_id && <Button kind="quiet" onClick={() => nav.go(`/orders/${short(edit.order_id)}`)}>Open the order</Button>}<Button kind="danger" onClick={async () => { if (await confirmAction({ title: "Delete this to-do?", confirm: "Delete", danger: true })) { await tasks.remove(edit.id); setEdit(null); } }}>Delete</Button></div>}</>}</Sheet>
    </Page>
  );
}
