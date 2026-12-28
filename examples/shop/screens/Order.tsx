import React, { useState } from "react";
import { Banner, Button, DataTable, Details, Form, Loading, Menu, Page, Panel, Sheet, Split, Status, Timeline, dateTime, money, openLink, runAction, toast, useNav, useRecords, useService } from "home";
import { long, orderState, short } from "../lib/shop";

export default function Order() {
  const nav = useNav();
  const { data: o, loading, error, refresh } = useService("shopify", "order", { id: long("Order", nav.params.id) });
  const tasks = useRecords("task");
  const [open, setOpen] = useState<"" | "send" | "cancel" | "note" | "task">("");
  const close = () => setOpen("");
  if (loading && !o) return <Page title="Order" back="/orders"><Loading /></Page>;
  if (!o) return <Page title="Order" back="/orders"><Banner tone="bad" title="This order could not be loaded" action={<Button kind="quiet" onClick={refresh}>Try again</Button>}>{error}</Banner></Page>;

  const cash = (v: any) => money(v, o.currency);
  const parcels = (o.to_send ?? []).filter((f: any) => ["OPEN", "IN_PROGRESS"].includes(f.status) && f.lineItems.nodes.some((l: any) => l.remainingQuantity > 0));
  const canSend = parcels.length > 0 && !o.cancelled, canPay = !o.cancelled && ["PENDING", "PARTIALLY_PAID", "AUTHORIZED"].includes(o.payment);

  async function send(v: any) {
    for (const p of parcels) await runAction("shopify", "send_order", { fulfillment_order_id: p.id, tracking_number: v.number, tracking_company: v.company, tracking_url: v.url, notify: !!v.notify });
    toast("Marked as sent"); close();
  }
  return (
    <Page
      back="/orders" title={`Order ${o.number}`} subtitle={dateTime(o.created)}
      actions={<>
        {canSend && <Button icon="truck" onClick={() => setOpen("send")}>Mark as sent</Button>}
        {canPay && <Button kind={canSend ? "quiet" : "main"} onClick={() => runAction("shopify", "mark_paid", { id: o.id }).then(() => toast("Marked as paid"))}>Mark as paid</Button>}
        <Menu items={[{ label: "Edit note and tags", icon: "pencil", onClick: () => setOpen("note") }, { label: "Add a to-do", icon: "list-checks", onClick: () => setOpen("task") }, !o.cancelled && { label: "Cancel order", icon: "circle-x", danger: true, onClick: () => setOpen("cancel") }]} />
      </>}
    >
      {o.cancelled && <Banner tone="bad" title="This order is cancelled">{dateTime(o.cancelled)}</Banner>}
      <Split side={<>
        <Panel title="Customer"><Details items={[
          { label: "Name", value: o.customer_id ? <a href="#" onClick={(e) => { e.preventDefault(); nav.go(`/customers/${short(o.customer_id)}`); }}>{o.customer}</a> : o.ship_to ?? "Guest" },
          { label: "Email", value: o.email && <a href="#" onClick={(e) => { e.preventDefault(); openLink(`mailto:${o.email}`); }}>{o.email}</a> },
          { label: "Phone", value: (o.phone ?? o.ship_phone) && <a href="#" onClick={(e) => { e.preventDefault(); openLink(`tel:${o.phone ?? o.ship_phone}`); }}>{o.phone ?? o.ship_phone}</a> },
          { label: "Send to", value: (o.address ?? []).map((l: string) => <div key={l}>{l}</div>) },
        ]} /></Panel>
        <Panel title="Note and tags" action={<Button kind="quiet" onClick={() => setOpen("note")}>Edit</Button>}><Details items={[{ label: "Note", value: o.note }, { label: "Tags", value: (o.tags ?? []).join(", ") }]} /></Panel>
        <Panel title="History"><Timeline items={(o.history ?? []).map((h: any) => ({ title: String(h.message).replace(/<[^>]+>/g, ""), at: h.createdAt }))} /></Panel>
      </>}>
        <Panel title="Items" action={<Status value={orderState(o)} />} flush>
          <DataTable rows={o.lines} columns={[
            { key: "image", title: "", type: "image", value: (l) => l.image?.url },
            { key: "title", title: "Product", phone: "title" }, { key: "variantTitle", title: "Kind", phone: "subtitle" }, { key: "sku", title: "Code", phone: "subtitle" },
            { key: "currentQuantity", title: "Number", type: "number", phone: "right" },
            { key: "sum", title: "Price", type: "money", currency: o.currency, value: (l) => l.discountedTotalSet?.shopMoney?.amount, phone: "right" },
          ]} />
        </Panel>
        <Panel title="Payment" action={<Status value={o.payment} />}><Details items={[
          { label: "Items", value: cash(o.subtotal) }, Number(o.discount) > 0 && { label: "Discount", value: `−${cash(o.discount)}` }, { label: `Delivery${o.method ? `, ${o.method}` : ""}`, value: cash(o.shipping) }, { label: "Tax", value: cash(o.tax) },
          { label: "Total", value: <b>{cash(o.total)}</b> }, Number(o.refunded) > 0 && { label: "Given back", value: cash(o.refunded) }, { label: "Paid with", value: (o.gateways ?? []).join(", ") },
        ]} columns={2} /></Panel>
        {(o.sent ?? []).map((f: any) => <Panel key={f.id} title={`Sent ${dateTime(f.createdAt)}`}>{f.trackingInfo?.length ? f.trackingInfo.map((t: any) => <Details key={t.number} columns={2} items={[{ label: "Company", value: t.company }, { label: "Tracking number", value: t.url ? <a href="#" onClick={(e) => { e.preventDefault(); openLink(t.url); }}>{t.number}</a> : t.number }]} />) : <p>No tracking number.</p>}</Panel>)}
      </Split>

      <Sheet open={open === "send"} title="Mark as sent" onClose={close}><Form onCancel={close} submitLabel="Mark as sent" initial={{ notify: true }} onSubmit={send} fields={[
        { name: "company", label: "Delivery company", half: true }, { name: "number", label: "Tracking number", half: true },
        { name: "url", label: "Tracking page", check: (v) => v && !/^https:\/\//.test(v) && "Start with https://" },
        { name: "notify", label: "Email the customer", kind: "toggle" },
      ]} /></Sheet>
      <Sheet open={open === "cancel"} title={`Cancel order ${o.number}`} onClose={close}><Form onCancel={close} submitLabel="Cancel this order" initial={{ reason: "CUSTOMER", restock: true, refund: true, notify: true }} fields={[
        { name: "reason", label: "Why", kind: "select", required: true, options: [{ value: "CUSTOMER", label: "The customer asked" }, { value: "INVENTORY", label: "Out of stock" }, { value: "DECLINED", label: "Payment failed" }, { value: "FRAUD", label: "Looks like fraud" }, { value: "OTHER", label: "Other" }] },
        { name: "refund", label: `Give back ${cash(o.total)}`, kind: "toggle" }, { name: "restock", label: "Put the items back in stock", kind: "toggle" }, { name: "notify", label: "Email the customer", kind: "toggle" }, { name: "note", label: "Note for your team", kind: "multiline" },
      ]} onSubmit={async (v) => { await runAction("shopify", "cancel_order", { id: o.id, reason: v.reason, restock: !!v.restock, refund: !!v.refund, notify: !!v.notify, note: v.note }); toast("Shopify is cancelling it"); close(); }} /></Sheet>
      <Sheet open={open === "note"} title="Note and tags" onClose={close}><Form onCancel={close} initial={{ note: o.note, tags: o.tags ?? [] }} fields={[{ name: "note", label: "Note", kind: "multiline" }, { name: "tags", label: "Tags", kind: "tags" }]} onSubmit={async (v) => { await runAction("shopify", "note_order", { id: o.id, note: v.note, tags: v.tags }); toast("Saved"); close(); }} /></Sheet>
      <Sheet open={open === "task"} title="Add a to-do" onClose={close}><Form onCancel={close} fields={[{ name: "title", label: "What needs doing", required: true }, { name: "due", label: "By when", kind: "date" }]} onSubmit={async (v) => { await tasks.create({ title: v.title as string, due: v.due, status: "open", order_id: o.id, order_number: o.number }); toast("Added to your to-do list"); close(); }} /></Sheet>
    </Page>
  );
}
