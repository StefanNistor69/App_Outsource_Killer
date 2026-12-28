import React from "react";
import { Banner, DataTable, Freshness, Page, exportCsv, useNav, useServicePages } from "home";
import { isLate, isWaiting, orderColumns, orderState, short } from "../lib/shop";

export default function Orders() {
  const nav = useNav();
  const orders = useServicePages("shopify", "orders", {});
  const tabs = [
    { label: "All" }, { label: "To send", test: isWaiting }, { label: "Late", test: isLate },
    { label: "Not paid", test: (o: any) => !o.cancelled && ["PENDING", "PARTIALLY_PAID", "AUTHORIZED"].includes(o.payment) },
    { label: "Cancelled", test: (o: any) => !!o.cancelled },
  ];
  const wanted = { waiting: 1, late: 2 }[nav.query.tab as "waiting"] ?? 0;
  return (
    <Page title="Orders" subtitle="Everything customers bought" actions={<Freshness of={orders} />}>
      {orders.error && orders.items.length > 0 && <Banner tone="warn">{orders.error}</Banner>}
      <DataTable
        key={wanted}
        rows={orders.items} loading={orders.loading} error={orders.error} columns={orderColumns}
        tabs={wanted ? [tabs[wanted], ...tabs.filter((_, i) => i !== wanted)] : tabs}
        search={["number", "customer", "tags", "note"]} searchLabel="Order, customer or tag"
        filters={[{ key: "payment", label: "Payment" }, { key: "fulfilment", label: "Delivery", value: orderState }]}
        onRow={(o) => nav.go(`/orders/${short(o.id)}`)}
        bulk={[{ label: "Export", icon: "download", run: (rows) => exportCsv("orders", rows, [{ key: "number", title: "Order" }, { key: "created", title: "Date" }, { key: "customer", title: "Customer" }, { key: "payment", title: "Payment" }, { key: "fulfilment", title: "Delivery" }, { key: "total", title: "Total" }, { key: "currency", title: "Currency" }]) }]}
        hasMore={orders.hasMore} more={orders.loadMore}
        empty={{ title: "No orders yet", hint: "They appear here as soon as someone buys." }}
      />
    </Page>
  );
}
