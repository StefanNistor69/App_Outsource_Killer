import React, { useState } from "react";
import { Banner, Button, DataTable, Details, Form, Grid, Loading, Metric, Page, Panel, Section, Sheet, Split, Status, dateTime, money, openLink, runAction, timeAgo, toast, useNav, useService } from "home";
import { long, orderColumns, short } from "../lib/shop";
import { group } from "./Customers";

export default function Customer() {
  const nav = useNav(), { data: c, loading, error, refresh } = useService("shopify", "customer", { id: long("Customer", nav.params.id) }), [edit, setEdit] = useState(false);
  if (loading && !c) return <Page title="Customer" back="/customers"><Loading /></Page>;
  if (!c) return <Page title="Customer" back="/customers"><Banner tone="bad" title="This customer could not be loaded" action={<Button kind="quiet" onClick={refresh}>Try again</Button>}>{error}</Banner></Page>;
  const list = c.order_list ?? [];
  return (
    <Page back="/customers" title={c.name} subtitle={`Customer since ${dateTime(c.since)}`} actions={<>{c.email && <Button icon="mail" onClick={() => openLink(`mailto:${c.email}`)}>Write an email</Button>}<Button kind="quiet" icon="pencil" onClick={() => setEdit(true)}>Edit note</Button></>}>
      <Grid min={180}><Metric label="Spent" value={money(c.spent, c.currency)} /><Metric label="Orders" value={c.orders} /><Metric label="Average order" value={Number(c.orders) ? money(Number(c.spent) / Number(c.orders), c.currency) : "None"} /><Metric label="Last order" value={list[0] ? timeAgo(list[0].createdAt) : "None"} /></Grid>
      <Split side={<Panel title="Contact" action={<Status value={group(c)} tones={{ Regular: "good" }} />}><Details items={[{ label: "Email", value: c.email }, { label: "Phone", value: c.phone && <a href="#" onClick={(e) => { e.preventDefault(); openLink(`tel:${c.phone}`); }}>{c.phone}</a> }, { label: "Address", value: (c.address ?? []).join(", ") }, { label: "Note", value: c.note }, { label: "Tags", value: (c.tags ?? []).join(", ") }]} /></Panel>}>
        <Section title="Orders"><DataTable
          rows={list.map((o: any) => ({ id: o.id, number: o.name, created: o.createdAt, payment: o.displayFinancialStatus, fulfilment: o.displayFulfillmentStatus, cancelled: o.cancelledAt, items: o.currentSubtotalLineItemsQuantity, total: o.totalPriceSet?.shopMoney?.amount, currency: o.totalPriceSet?.shopMoney?.currencyCode }))}
          columns={orderColumns.filter((x) => x.key !== "customer")} onRow={(o) => nav.go(`/orders/${short(o.id)}`)} empty={{ title: "No orders yet" }} /></Section>
      </Split>
      <Sheet open={edit} title="Note and tags" onClose={() => setEdit(false)}><Form onCancel={() => setEdit(false)} initial={{ note: c.note, tags: c.tags ?? [] }} fields={[{ name: "note", label: "Note", kind: "multiline", hint: "Only your team sees this." }, { name: "tags", label: "Tags", kind: "tags" }]} onSubmit={async (v) => { await runAction("shopify", "update_customer", { id: c.id, note: v.note, tags: v.tags }); toast("Saved"); setEdit(false); }} /></Sheet>
    </Page>
  );
}
