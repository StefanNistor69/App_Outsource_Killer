import React, { useState } from "react";
import { Banner, Button, DataTable, Details, Form, Inline, Loading, Page, Panel, Picture, Sheet, Split, Status, Thumb, money, openLink, runAction, sumBy, toast, useNav, useService } from "home";
import { long } from "../lib/shop";
import { StockForm } from "./Stock";

const available = (l: any) => l.quantities.find((q: any) => q.name === "available")?.quantity ?? 0;
export default function Product() {
  const nav = useNav(), { data: p, loading, error, refresh } = useService("shopify", "product", { id: long("Product", nav.params.id) });
  const [edit, setEdit] = useState(false), [price, setPrice] = useState<any>(null), [count, setCount] = useState<any>(null), [shown, setShown] = useState(0);
  if (loading && !p) return <Page title="Product" back="/products"><Loading /></Page>;
  if (!p) return <Page title="Product" back="/products"><Banner tone="bad" title="This product could not be loaded" action={<Button kind="quiet" onClick={refresh}>Try again</Button>}>{error}</Banner></Page>;
  const pictures = (p.media ?? []).map((m: any) => m.preview?.image?.url).filter(Boolean), text = String(p.description ?? "").replace(/<[^>]+>/g, " ").trim();
  const value = sumBy(p.variants, (v: any) => Math.max(0, v.inventoryQuantity ?? 0) * Number(v.price));
  return (
    <Page back="/products" title={p.title} subtitle={p.vendor} actions={<><Button kind="quiet" icon="pencil" onClick={() => setEdit(true)}>Edit</Button>{p.status !== "ACTIVE" ? <Button onClick={() => runAction("shopify", "update_product", { id: p.id, status: "ACTIVE" }).then(() => toast("On sale"))}>Put on sale</Button> : p.url && <Button kind="quiet" icon="external-link" onClick={() => openLink(p.url)}>View in shop</Button>}</>}>
      <Split side={<>
        <Picture src={pictures[shown]} alt={p.title} fit="contain" height={280} />
        {pictures.length > 1 && <Inline>{pictures.map((u: string, i: number) => <button key={u} style={{ border: 0, background: "none", padding: 0, opacity: i === shown ? 1 : 0.55, cursor: "pointer" }} aria-label={`Picture ${i + 1}`} onClick={() => setShown(i)}><Thumb src={u} size={52} /></button>)}</Inline>}
      </>}>
        <Panel title="About" action={<Status value={p.status} />}><p style={{ marginTop: 0 }}>{text || "No description yet."}</p><Details columns={2} items={[{ label: "Kind", value: p.type }, { label: "Tags", value: (p.tags ?? []).join(", ") }, { label: "In stock", value: p.tracked ? p.stock : "Not counted" }, { label: "Value of stock", value: money(value, p.currency) }]} /></Panel>
        <Panel title="Prices and stock" flush><DataTable rows={p.variants} onRow={setPrice} columns={[
          { key: "title", title: "Kind", value: (v) => (v.title === "Default Title" ? p.title : v.title), phone: "title" }, { key: "sku", title: "Code", phone: "subtitle" }, { key: "price", title: "Price", type: "money", currency: p.currency, phone: "right" },
          { key: "cost", title: "Cost", type: "money", currency: p.currency, value: (v) => v.inventoryItem?.unitCost?.amount, phone: "hide" }, { key: "inventoryQuantity", title: "Stock", type: "number", phone: "right" },
        ]} actions={(v) => [{ label: "Change price", icon: "tag", onClick: () => setPrice(v) }, { label: "Set stock", icon: "warehouse", onClick: () => setCount(v), hidden: !v.inventoryItem?.tracked }]} /></Panel>
      </Split>
      <Sheet open={edit} title="Edit product" wide onClose={() => setEdit(false)}><Form onCancel={() => setEdit(false)} initial={{ title: p.title, description: p.description, vendor: p.vendor, type: p.type, tags: p.tags ?? [], status: p.status }} fields={[
        { name: "title", label: "Name", required: true }, { name: "description", label: "Description", kind: "multiline" }, { name: "vendor", label: "Brand", half: true }, { name: "type", label: "Kind of product", half: true }, { name: "tags", label: "Tags", kind: "tags" },
        { name: "status", label: "Status", kind: "choice", options: [{ value: "ACTIVE", label: "On sale" }, { value: "DRAFT", label: "Draft" }, { value: "ARCHIVED", label: "Archived" }] },
      ]} onSubmit={async (v) => { await runAction("shopify", "update_product", { id: p.id, ...v }); toast("Saved"); setEdit(false); }} /></Sheet>
      <Sheet open={!!price} title="Change price" onClose={() => setPrice(null)}>{price && <Form onCancel={() => setPrice(null)} initial={{ price: Number(price.price), old: price.compareAtPrice ? Number(price.compareAtPrice) : undefined, sku: price.sku }} fields={[
        { name: "price", label: "Price", kind: "money", currency: p.currency, required: true, min: 0, half: true }, { name: "old", label: "Price before the sale", kind: "money", currency: p.currency, half: true, check: (v, all) => v !== undefined && v <= all.price && "Must be higher than the price." }, { name: "sku", label: "Code (SKU)" },
      ]} onSubmit={async (v) => { await runAction("shopify", "update_variants", { product_id: p.id, variants: [{ id: price.id, price: String(v.price), compareAtPrice: v.old === undefined ? null : String(v.old), inventoryItem: { sku: v.sku ?? "" } }] }); toast("Saved"); setPrice(null); }} />}</Sheet>
      <Sheet open={!!count} title="Set stock" onClose={() => setCount(null)}>{count && <StockForm item={count.inventoryItem.id} levels={count.inventoryItem.inventoryLevels.nodes.map((l: any) => ({ id: l.location.id, name: l.location.name, now: available(l) }))} done={() => setCount(null)} />}</Sheet>
    </Page>
  );
}
