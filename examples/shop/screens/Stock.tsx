import React, { useState } from "react";
import { Banner, Button, DataTable, Form, Grid, Loading, Metric, Page, Sheet, Status, money, number, runAction, sumBy, toast, useNav, useService, useServicePages } from "home";
import { short } from "../lib/shop";

/** Shopify refuses the change if someone else changed the number first, so nothing is overwritten by accident. */
export function StockForm({ item, levels, done }: { item: string; levels: { id: string; name: string; now: number }[]; done: () => void }) {
  if (!levels.length) return <Banner tone="warn">This is not kept at any location yet.</Banner>;
  return <Form onCancel={done} submitLabel="Save stock" initial={{ location: levels[0].id, quantity: levels[0].now }} fields={[
    { name: "location", label: "Where", kind: "select", required: true, options: levels.map((l) => ({ value: l.id, label: `${l.name} (${l.now} now)` })) },
    { name: "quantity", label: "How many are there really", kind: "number", required: true, check: (v) => v !== undefined && !Number.isInteger(v) && "Use a whole number." },
  ]} onSubmit={async (v) => { await runAction("shopify", "set_stock", { item_id: item, location_id: v.location, quantity: v.quantity, was: levels.find((l) => l.id === v.location)!.now }); toast("Stock saved"); done(); }} />;
}
function Count({ row, done }: { row: any; done: () => void }) {
  const p = useService("shopify", "product", { id: row.product_id }), v = p.data?.variants?.find((x: any) => x.id === row.id);
  if (p.error && !p.data) return <Banner tone="bad">{p.error}</Banner>;
  if (!p.data) return <Loading rows={2} />;
  return <StockForm item={row.item_id} done={done} levels={(v?.inventoryItem?.inventoryLevels?.nodes ?? []).map((l: any) => ({ id: l.location.id, name: l.location.name, now: l.quantities.find((q: any) => q.name === "available")?.quantity ?? 0 }))} />;
}
const level = (v: any) => (!v.tracked ? "Not counted" : v.stock <= 0 ? "Out of stock" : v.stock <= 5 ? "Low" : "In stock");

export default function Stock() {
  const nav = useNav(), stock = useServicePages("shopify", "stock", {}), shop = useService("shopify", "shop"), [count, setCount] = useState<any>(null);
  const kept = stock.items.filter((v) => v.tracked), currency = shop.data?.currency ?? "EUR";
  return (
    <Page title="Stock" subtitle="Lowest first">
      <Grid min={200}>
        <Metric label="Out of stock" icon="circle-alert" value={kept.filter((v) => v.stock <= 0).length} />
        <Metric label="Low" icon="triangle-alert" value={kept.filter((v) => v.stock > 0 && v.stock <= 5).length} hint="5 or fewer" />
        <Metric label="Items in stock" icon="boxes" value={number(sumBy(kept, (v) => Math.max(0, v.stock)))} />
        <Metric label="Worth, at sale price" icon="coins" value={money(sumBy(kept, (v) => Math.max(0, v.stock) * Number(v.price)), currency, true)} hint={stock.hasMore ? `First ${stock.items.length} kinds` : undefined} />
      </Grid>
      <DataTable
        rows={stock.items} loading={stock.loading} error={stock.error} search={["product", "variant", "sku"]} searchLabel="Product or code" exportName="stock" sort={{ key: "stock" }}
        filters={[{ key: "level", label: "Level", value: level }, { key: "status", label: "Status" }]} hasMore={stock.hasMore} more={stock.loadMore} onRow={(v) => (v.tracked ? setCount(v) : nav.go(`/products/${short(v.product_id)}`))}
        columns={[
          { key: "image", title: "", type: "image", width: 70 }, { key: "product", title: "Product", phone: "title" }, { key: "variant", title: "Kind", phone: "subtitle", value: (v) => (v.variant === "Default Title" ? "" : v.variant) }, { key: "sku", title: "Code", phone: "subtitle" },
          { key: "level", title: "Level", value: level, render: (v) => <Status value={level(v)} />, phone: "right" }, { key: "cost", title: "Cost", type: "money", currency, phone: "hide" }, { key: "price", title: "Price", type: "money", currency, phone: "hide" }, { key: "stock", title: "Stock", type: "number", phone: "right" },
        ]}
        actions={(v) => [{ label: "Set stock", icon: "warehouse", onClick: () => setCount(v), hidden: !v.tracked }, { label: "Open product", icon: "package", onClick: () => nav.go(`/products/${short(v.product_id)}`) }]}
        empty={{ title: "No stock yet", hint: "Add products first.", action: <Button onClick={() => nav.go("/products")}>Go to products</Button> }}
      />
      <Sheet open={!!count} title={`Set stock of ${count?.product ?? ""}`} onClose={() => setCount(null)}>{count && <Count row={count} done={() => setCount(null)} />}</Sheet>
    </Page>
  );
}
