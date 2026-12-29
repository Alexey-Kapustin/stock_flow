import { missing } from "@configuration/errors";

const routes = {
  me: "auth",
  auth: "auth",
  products: "catalog",
  warehouses: "warehouse",
  transfers: "warehouse",
  receipts: "receiving",
  orders: "orders",
  inventory: "inventory",
  movements: "inventory",
  recounts: "inventory",
  tasks: "fulfillment",
  shipments: "shipping",
  returns: "returns",
  invoices: "billing",
  analytics: "analytics",
} as const;
export function route(path: string) {
  const segments = path.split("?")[0]?.split("/") ?? [];
  const resource = segments[2];
  if (
    !resource ||
    !Object.hasOwn(routes, resource) ||
    segments.slice(2).some((p) => !/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(p))
  ) {
    throw missing("NOT_FOUND");
  }
  if (resource === "shipments" && segments[4] === "pack") return "packing";
  return routes[resource as keyof typeof routes];
}
