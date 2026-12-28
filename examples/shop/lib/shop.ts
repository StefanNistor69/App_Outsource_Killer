import { daysBetween, today, dayOf, type Column } from "home";

/** Shopify ids are long. The last number is enough for a screen's address. */
export const short = (id: string) => String(id).split("/").pop()!;
export const long = (kind: "Order" | "Product" | "Customer", id: string) => `gid://shopify/${kind}/${id}`;

export const orderState = (o: any) => (o.cancelled ? "CANCELLED" : o.fulfilment);
export const isWaiting = (o: any) => !o.cancelled && ["UNFULFILLED", "PARTIALLY_FULFILLED", "OPEN", "IN_PROGRESS"].includes(o.fulfilment);
export const isLate = (o: any) => isWaiting(o) && o.payment === "PAID" && daysBetween(dayOf(o.created), today()) >= 3;
export const counts = (o: any) => !o.cancelled && o.payment !== "VOIDED" && o.payment !== "EXPIRED";

export const orderColumns: Column[] = [
  { key: "number", title: "Order", phone: "title", width: 100 },
  { key: "customer", title: "Customer", phone: "subtitle", value: (o) => o.customer ?? "Guest" },
  { key: "created", title: "Date", type: "ago", phone: "subtitle" },
  { key: "payment", title: "Payment", type: "status", phone: "hide" },
  { key: "fulfilment", title: "Delivery", type: "status", value: orderState, phone: "right" },
  { key: "items", title: "Items", type: "number", phone: "hide" },
  { key: "total", title: "Total", type: "money", currency: (o) => o.currency, phone: "right" },
];
