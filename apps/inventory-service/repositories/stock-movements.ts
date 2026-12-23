import { lock, type Tx } from "@configuration/database";
import { conflict } from "@configuration/errors";
import type { MoveContext, MovementKind, Point, Scope } from "@inventory/services/types";
import { sql } from "kysely";
export const stockLock = (tx: Tx, scope: Scope) => lock(tx, "stock", [scope.merchant, scope.warehouse]);

export async function move(
  tx: Tx,
  ctx: MoveContext,
  kind: MovementKind,
  item: { sku: string; lot: string; quantity: number },
  from: Point,
  to: Point,
) {
  const { merchant, warehouse, operation, actor, orderId, receiptId } = ctx;
  const { sku, lot, quantity } = item;
  if (from.state) {
    const changed = await sql`
      update stock_balances set quantity = quantity - ${quantity}, version = version + 1
      where merchant = ${merchant} and warehouse = ${warehouse} and sku = ${sku} and lot = ${lot}
        and location = ${from.location} and state = ${from.state} and quantity >= ${quantity}
    `.execute(tx);
    if (changed.numAffectedRows !== 1n) throw conflict("STOCK_BALANCE_CHANGED");
  }
  if (to.state) {
    await sql`
      insert into stock_balances (merchant, warehouse, sku, lot, location, state, quantity)
      values (${merchant}, ${warehouse}, ${sku}, ${lot}, ${to.location}, ${to.state}, ${quantity})
      on conflict (merchant, warehouse, sku, lot, location, state) do update
      set quantity = stock_balances.quantity + excluded.quantity, version = stock_balances.version + 1
    `.execute(tx);
  }
  await sql`
    insert into stock_movements (
      operation_id, kind, merchant, warehouse, sku, lot, quantity, source, source_state,
      destination, destination_state, order_id, receipt_id, actor
    ) values (
      ${operation}, ${kind}, ${merchant}, ${warehouse}, ${sku}, ${lot}, ${quantity}, ${from.location},
      ${from.state ?? null}, ${to.location}, ${to.state ?? null}, ${orderId ?? null}, ${receiptId ?? null}, ${actor}
    )
  `.execute(tx);
}
