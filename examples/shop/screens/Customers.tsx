import React from "react";
import { Avatar, DataTable, Page, useNav, useServicePages } from "home";
import { short } from "../lib/shop";

export const group = (c: any) => (c.orders >= 5 ? "Regular" : c.orders >= 2 ? "Came back" : c.orders === 1 ? "New" : "No orders");
export default function Customers() {
  const nav = useNav(), customers = useServicePages("shopify", "customers", {});
  return (
    <Page title="Customers" subtitle="Who buys from you">
      <DataTable
        rows={customers.items} loading={customers.loading} error={customers.error} search searchLabel="Name, email or city" exportName="customers" sort={{ key: "spent", dir: "desc" }}
        tabs={[{ label: "All" }, { label: "Regulars", test: (c) => c.orders >= 5 }, { label: "Bought once", test: (c) => Number(c.orders) === 1 }]} filters={[{ key: "country", label: "Country" }, { key: "tags", label: "Tag" }]}
        onRow={(c) => nav.go(`/customers/${short(c.id)}`)} hasMore={customers.hasMore} more={customers.loadMore}
        columns={[
          { key: "name", title: "Name", phone: "title", render: (c) => <span style={{ display: "flex", alignItems: "center", gap: 10 }}><Avatar name={c.name} size={32} />{c.name}</span> }, { key: "email", title: "Email", phone: "subtitle" }, { key: "city", title: "City", phone: "subtitle" },
          { key: "group", title: "Group", type: "status", value: group, tones: { Regular: "good", "Came back": "info", New: "plain" }, phone: "right" }, { key: "orders", title: "Orders", type: "number", phone: "hide" }, { key: "spent", title: "Spent", type: "money", currency: (c) => c.currency, phone: "right" },
        ]}
        empty={{ title: "No customers yet", hint: "People appear here after their first order." }}
      />
    </Page>
  );
}
