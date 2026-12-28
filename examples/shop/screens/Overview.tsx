import React, { useState } from "react";
import { Banner, Chart, DataTable, Freshness, Grid, Loading, Metric, Page, Panel, Section, Split, Tabs, addDays, dayOf, formatDate, groupBy, lastDays, money, sumBy, today, useNav, useService, useServicePages } from "home";
import { counts, isLate, isWaiting, orderColumns, short } from "../lib/shop";

export default function Overview() {
  const nav = useNav();
  const [span, setSpan] = useState(30);
  const from = addDays(today(), -2 * span + 1);
  const shop = useService("shopify", "shop");
  const orders = useServicePages("shopify", "orders", { search: `created_at:>=${from}` });
  const stock = useServicePages("shopify", "stock", {});
  const currency = shop.data?.currency ?? orders.items[0]?.currency ?? "EUR";

  const good = orders.items.filter(counts);
  const start = addDays(today(), -span + 1);
  const now = good.filter((o) => dayOf(o.created) >= start), before = good.filter((o) => dayOf(o.created) < start && dayOf(o.created) >= from);
  const change = (a: number, b: number) => (b > 0 ? (a - b) / b : null);
  const sales = sumBy(now, "total"), was = sumBy(before, "total");
  const average = now.length ? sales / now.length : 0, averageWas = before.length ? was / before.length : 0;
  const byDay = groupBy(now, (o) => dayOf(o.created));
  const days = lastDays(span).map((d) => ({ label: formatDate(d).replace(/^\w+,? /, ""), sales: sumBy(byDay[d] ?? [], "total") }));
  const waiting = orders.items.filter(isWaiting), late = orders.items.filter(isLate), low = stock.items.filter((v) => v.tracked && v.status === "ACTIVE" && v.stock <= 5);

  if (orders.loading && !orders.items.length) return <Page title="Overview"><Loading rows={6} /></Page>;
  return (
    <Page title={shop.data?.name ?? "Overview"} subtitle="How your shop is doing" actions={<Freshness of={orders} />}>
      <Tabs value={span} onChange={setSpan} options={[{ value: 7, label: "7 days" }, { value: 30, label: "30 days" }]} />
      {orders.hasMore && <Banner tone="info" action={<button className="k-btn quiet" onClick={orders.loadMore}>Load more</button>}>These figures cover the newest {orders.items.length} orders.</Banner>}
      {late.length > 0 && <Banner tone="warn" title={`${late.length} paid ${late.length === 1 ? "order has" : "orders have"} waited 3 days or more`} action={<button className="k-btn quiet" onClick={() => nav.go("/orders?tab=late")}>Show</button>}>Send them first.</Banner>}
      <Grid min={210}>
        <Metric label="Sales" icon="trending-up" value={money(sales, currency, true)} change={change(sales, was)} hint={`than the ${span} days before`} />
        <Metric label="Orders" icon="shopping-bag" value={now.length} change={change(now.length, before.length)} onClick={() => nav.go("/orders")} />
        <Metric label="Average order" icon="receipt" value={money(average, currency)} change={change(average, averageWas)} />
        <Metric label="Waiting to be sent" icon="truck" value={waiting.length} hint={waiting.length ? money(sumBy(waiting, "total"), currency, true) : "All sent"} onClick={() => nav.go("/orders?tab=waiting")} />
      </Grid>
      <Panel title="Sales by day"><Chart type="area" data={days} series={[{ key: "sales", label: "Sales" }]} format={(n) => money(n, currency, true)} /></Panel>
      <Split side={
        <Panel title="Running low" action={<button className="k-btn quiet" onClick={() => nav.go("/stock")}>All stock</button>}>
          <DataTable rows={low.slice(0, 6)} loading={stock.loading} onRow={(v) => nav.go(`/products/${short(v.product_id)}`)} empty={{ title: "Nothing is low", hint: "You have more than 5 of everything." }}
            columns={[{ key: "image", title: "", type: "image" }, { key: "product", title: "Product", phone: "title" }, { key: "variant", title: "Kind", phone: "subtitle" }, { key: "stock", title: "Left", type: "number", phone: "right" }]} />
        </Panel>}>
        <Section title="Newest orders" action={<button className="k-btn quiet" onClick={() => nav.go("/orders")}>All orders</button>}>
          <DataTable rows={orders.items.slice(0, 8)} columns={orderColumns} onRow={(o) => nav.go(`/orders/${short(o.id)}`)} empty={{ title: "No orders yet", hint: "They appear here as soon as someone buys." }} />
        </Section>
      </Split>
    </Page>
  );
}
