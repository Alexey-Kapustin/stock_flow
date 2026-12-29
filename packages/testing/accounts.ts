import { type Role, warehouseId } from "@contracts/access";

export type Tenant = "M-01" | "M-02";

export function demoAccount(merchant: Tenant, role: Role, warehouse = warehouseId) {
  const suffix = role === "merchant" || warehouse === warehouseId ? "" : `-${warehouse.toLowerCase()}`;
  const actor = `${role}-${merchant}${suffix}`;
  const clientId = `demo-${actor.toLowerCase()}`;
  return { actor, clientId, secret: `${clientId}-local` };
}
