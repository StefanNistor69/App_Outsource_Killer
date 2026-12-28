import React, { useState } from "react";
import { Screen, List, Row, Button, Sheet, Tabs, TextField, NumberField, DateField, SelectField, PhotoField, Badge, Empty, useRecords, useMe, announce, today, formatDate, toast } from "home";

export default function Jobs() {
  const me = useMe();
  const jobs = useRecords("job"), people = useRecords("person"), customers = useRecords("customer");
  const [tab, setTab] = useState("To do");
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<any>({});
  const [finish, setFinish] = useState<any>({});
  const manager = me.role === "manager";
  const mine = people.items.find((p) => p.user_id === me.id);
  const seen = jobs.items.filter((j) => manager || j.person_id === mine?.id);
  const shown = seen.filter((j) => (tab === "Done") === (j.status === "done"));
  const job = jobs.items.find((j) => j.id === openId);
  const name = (list: any[], id?: string) => list.find((x) => x.id === id)?.name ?? "";

  async function add() {
    await jobs.create({ ...draft, date: draft.date ?? today(), status: "planned" });
    setAdding(false); setDraft({});
  }
  async function done() {
    const c = { status: "done", hours: finish.hours, notes: finish.notes ?? "", photo: finish.photo };
    await jobs.update(job.id, c);
    await announce("job.completed", job.id, { job_id: job.id, title: job.title, customer_id: job.customer_id, person_id: job.person_id, hours: finish.hours, date: today() });
    setOpenId(null); setFinish({}); toast("Job done");
  }
  return (
    <Screen title="Jobs" action={manager && <Button onClick={() => setAdding(true)}>Add job</Button>}>
      <Tabs value={tab} onChange={setTab} options={["To do", "Done"]} />
      {!jobs.loading && shown.length === 0 && <Empty title={tab === "Done" ? "Nothing finished yet" : "No jobs to do"} hint={manager ? "Add a job and choose who does it." : "New jobs will appear here."} />}
      <List>{shown.map((j) => <Row key={j.id} title={j.title} subtitle={[name(customers.items, j.customer_id), name(people.items, j.person_id), formatDate(j.date)].filter(Boolean).join(", ")} right={j.status === "done" ? <Badge tone="good">{j.hours} h</Badge> : undefined} onClick={() => setOpenId(j.id)} />)}</List>
      <Sheet open={adding} title="Add job" onClose={() => setAdding(false)}>
        <TextField label="What needs doing?" value={draft.title} onChange={(title) => setDraft({ ...draft, title })} />
        <SelectField label="Customer" value={draft.customer_id} onChange={(customer_id) => setDraft({ ...draft, customer_id })} options={customers.items.map((c) => ({ value: c.id, label: c.name }))} />
        <SelectField label="Who does it" value={draft.person_id} onChange={(person_id) => setDraft({ ...draft, person_id })} options={people.items.map((p) => ({ value: p.id, label: p.name }))} />
        <DateField label="Date" value={draft.date ?? today()} onChange={(date) => setDraft({ ...draft, date })} />
        <Button onClick={add} disabled={!draft.title || !draft.customer_id || !draft.person_id}>Save job</Button>
      </Sheet>
      <Sheet open={!!job} title={job?.title} onClose={() => { setOpenId(null); setFinish({}); }}>
        {job && <p>{name(customers.items, job.customer_id)}. {customers.items.find((c) => c.id === job.customer_id)?.address}</p>}
        {job?.status === "done" ? <><p>Finished in {job.hours} hours. {job.notes}</p>{job.photo && <img src={job.photo} alt="" style={{ width: "100%", borderRadius: 10 }} />}</> : <>
          <NumberField label="Hours worked" value={finish.hours} onChange={(hours) => setFinish({ ...finish, hours })} />
          <TextField label="Note" multiline value={finish.notes} onChange={(notes) => setFinish({ ...finish, notes })} />
          <PhotoField label="Photo" value={finish.photo} onChange={(photo) => setFinish({ ...finish, photo })} />
          <Button onClick={done} disabled={!finish.hours}>Job done</Button></>}
      </Sheet>
    </Screen>
  );
}
