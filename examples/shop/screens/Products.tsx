import React, { useState } from "react";
import { Button, DataTable, Form, Page, Sheet, money, runAction, toast, useNav, useServicePages } from "home";
import { short } from "../lib/shop";

export default function Products() {
  const nav = useNav(), products = useServicePages("shopify", "products", {}), [adding, setAdding] = useState(false);
  async function add(v: any) {
    const p = await runAction("shopify", "create_product", { title: v.title, description: v.description, vendor: v.vendor, type: v.type, tags: v.tags });
    if (p?.variant_id && v.price !== undefined) await runAction("shopify", "update_variants", { product_id: p.id, variants: [{ id: p.variant_id, price: String(v.price), inventoryItem: { sku: v.sku, tracked: true } }] });
    toast("Added as a draft"); setAdding(false); if (p?.id) nav.go(`/products/${short(p.id)}`);
  }
  return (
    <Page title="Products" subtitle="What you sell" actions={<Button icon="plus" onClick={() => setAdding(true)}>Add product</Button>}>
      <DataTable
        rows={products.items} loading={products.loading} error={products.error} search searchLabel="Name, brand or kind" exportName="products"
        tabs={[{ label: "All" }, { label: "On sale", test: (p) => p.status === "ACTIVE" }, { label: "Drafts", test: (p) => p.status === "DRAFT" }, { label: "Sold out", test: (p) => p.tracked && p.stock <= 0 }]}
        filters={[{ key: "vendor", label: "Brand" }, { key: "type", label: "Kind" }]}
        onRow={(p) => nav.go(`/products/${short(p.id)}`)} hasMore={products.hasMore} more={products.loadMore}
        columns={[
          { key: "image", title: "", type: "image", width: 70 }, { key: "title", title: "Product", phone: "title" }, { key: "vendor", title: "Brand", phone: "subtitle" }, { key: "type", title: "Kind", phone: "hide" },
          { key: "status", title: "Status", type: "status", phone: "right" }, { key: "stock", title: "Stock", type: "number", render: (p) => (p.tracked ? `${p.stock} in stock` : "Not counted"), phone: "subtitle" },
          { key: "price", title: "Price", type: "money", render: (p) => (Number(p.price_to) > Number(p.price) ? `from ${money(p.price, p.currency)}` : money(p.price, p.currency)), phone: "right" },
        ]}
        actions={(p) => [
          p.status !== "ACTIVE" && { label: "Put on sale", icon: "eye", onClick: () => runAction("shopify", "update_product", { id: p.id, status: "ACTIVE" }).then(() => toast("On sale")) },
          p.status === "ACTIVE" && { label: "Hide as draft", icon: "eye-off", onClick: () => runAction("shopify", "update_product", { id: p.id, status: "DRAFT" }).then(() => toast("Hidden")) },
          p.status !== "ARCHIVED" && { label: "Archive", icon: "archive", danger: true, onClick: () => runAction("shopify", "update_product", { id: p.id, status: "ARCHIVED" }).then(() => toast("Archived")) },
        ]}
        empty={{ title: "No products yet", hint: "Add the first thing you sell.", action: <Button onClick={() => setAdding(true)}>Add product</Button> }}
      />
      <Sheet open={adding} title="Add product" wide onClose={() => setAdding(false)}><Form onCancel={() => setAdding(false)} submitLabel="Add as draft" onSubmit={add} fields={[
        { name: "title", label: "Name", required: true }, { name: "description", label: "Description", kind: "multiline" }, { name: "price", label: "Price", kind: "money", currency: products.items[0]?.currency, half: true, min: 0, required: true }, { name: "sku", label: "Code (SKU)", half: true },
        { name: "vendor", label: "Brand", half: true }, { name: "type", label: "Kind of product", half: true }, { name: "tags", label: "Tags", kind: "tags" },
      ]} /></Sheet>
    </Page>
  );
}
