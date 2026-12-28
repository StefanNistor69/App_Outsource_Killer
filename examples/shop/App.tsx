import React from "react";
import { AppShell, useRecords, useService } from "home";
import { isWaiting } from "./lib/shop";
import Overview from "./screens/Overview";
import Orders from "./screens/Orders";
import Order from "./screens/Order";
import Products from "./screens/Products";
import Product from "./screens/Product";
import Stock from "./screens/Stock";
import Customers from "./screens/Customers";
import Customer from "./screens/Customer";
import Discounts from "./screens/Discounts";
import Tasks from "./screens/Tasks";

export default function ShopManager() {
  const waiting = useService("shopify", "orders", { search: "fulfillment_status:unfulfilled status:open" });
  const tasks = useRecords("task");
  const open = tasks.items.filter((t) => t.status !== "done").length;
  return (
    <AppShell
      name="Shop" icon="store"
      theme={{ accent: "#0b6e4f", corners: "soft" }}
      pages={[
        { path: "/", title: "Overview", icon: "layout-dashboard", page: Overview },
        { path: "/orders", title: "Orders", icon: "shopping-bag", page: Orders, badge: (waiting.data?.items ?? []).filter(isWaiting).length || undefined },
        { path: "/orders/:id", title: "Order", page: Order },
        { path: "/products", title: "Products", icon: "package", page: Products },
        { path: "/products/:id", title: "Product", page: Product },
        { path: "/stock", title: "Stock", icon: "warehouse", page: Stock },
        { path: "/customers", title: "Customers", icon: "users", page: Customers },
        { path: "/customers/:id", title: "Customer", page: Customer },
        { path: "/discounts", title: "Discounts", icon: "tag", page: Discounts },
        { path: "/tasks", title: "To do", icon: "list-checks", page: Tasks, badge: open || undefined },
      ]}
    />
  );
}
