import React, { useState } from "react";
import { Button, DataTable, Form, Page, Progress, Sheet, runAction, toast, today, useServicePages } from "home";

export default function Discounts() {
  const discounts = useServicePages("shopify", "discounts", {}), [adding, setAdding] = useState(false);
  return (
    <Page title="Discounts" subtitle="Codes customers can type" actions={<Button icon="plus" onClick={() => setAdding(true)}>Create code</Button>}>
      <DataTable
        rows={discounts.items.filter((d) => d.code)} loading={discounts.loading} error={discounts.error} search hasMore={discounts.hasMore} more={discounts.loadMore}
        tabs={[{ label: "All" }, { label: "Active", test: (d) => d.status === "ACTIVE" }, { label: "Planned", test: (d) => d.status === "SCHEDULED" }, { label: "Ended", test: (d) => d.status === "EXPIRED" }]}
        columns={[
          { key: "code", title: "Code", phone: "title", render: (d) => <b>{d.code}</b> }, { key: "summary", title: "What it does", phone: "subtitle" }, { key: "status", title: "Status", type: "status", phone: "right" }, { key: "ends", title: "Ends", type: "date", phone: "hide" },
          { key: "used", title: "Used", type: "number", phone: "right", width: 160, render: (d) => (d.limit ? <Progress value={d.used} max={d.limit} label={`${d.used} of ${d.limit}`} tone={d.used >= d.limit ? "bad" : undefined} /> : d.used ?? 0) },
        ]}
        empty={{ title: "No codes yet", hint: "A code is an easy way to bring people back.", action: <Button onClick={() => setAdding(true)}>Create code</Button> }}
      />
      <Sheet open={adding} title="Create code" onClose={() => setAdding(false)}><Form onCancel={() => setAdding(false)} submitLabel="Create code" initial={{ starts: today(), once: true }} fields={[
        { name: "code", label: "Code", required: true, half: true, placeholder: "WINTER10", check: (v) => v && !/^[A-Za-z0-9_-]{3,30}$/.test(v) && "Use 3 to 30 letters and numbers." }, { name: "percent", label: "Discount", kind: "percent", required: true, min: 1, max: 100, half: true },
        { name: "starts", label: "From", kind: "date", required: true, half: true }, { name: "ends", label: "Until", kind: "date", half: true, check: (v, all) => v && v < all.starts && "Must be after the start." },
        { name: "limit", label: "How many times in total", kind: "number", min: 1 }, { name: "once", label: "Once for each customer", kind: "toggle" },
      ]} onSubmit={async (v) => { const code = String(v.code).toUpperCase(); await runAction("shopify", "create_discount", { title: code, code, percent: Number(v.percent) / 100, starts: `${v.starts}T00:00:00Z`, ends: v.ends ? `${v.ends}T23:59:59Z` : undefined, limit: v.limit, once: !!v.once }); toast(`${code} is ready`); setAdding(false); }} /></Sheet>
    </Page>
  );
}
