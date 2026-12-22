import { Failure, missing } from "../../../packages/configuration/errors";

const routes = {
  me: "identity",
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
  const segments = path.split("?")[0].split("/");
  const resource = segments[2];
  if (
    !Object.hasOwn(routes, resource) ||
    segments.slice(2).some((p) => !/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(p))
  ) {
    throw missing("NOT_FOUND");
  }
  if (resource === "shipments" && segments[4] === "pack") return "packing";
  return routes[resource as keyof typeof routes];
}
export function limiter(limit: number) {
  const counts = new Map<string, number>();
  let window = 0;
  return (key: string, now: number) => {
    const second = Math.floor(now / 1000);
    if (second !== window) {
      window = second;
      counts.clear();
    }
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    if (count > limit) throw new Failure(429, "RATE_LIMITED");
  };
}
