import { Inject, Injectable } from "@nestjs/common";
import { DATABASE } from "../../../packages/configuration/tokens";
import { sql } from "kysely";
import type { StockState } from "../../../packages/contracts";
import { lock, type Db, type Tx } from "../../../packages/configuration/database";
import { conflict } from "../../../packages/configuration/errors";

import type { MoveContext, Point, Scope } from "../services/types";
export const stockLock = (tx: Tx, scope: Scope) => lock(tx, "stock", [scope.merchant, scope.warehouse]);

export async function move(
  tx: Tx,
  ctx: MoveContext,
  kind: string,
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

export async function balances(db: Db, merchant: string, warehouse?: string, sku?: string) {
  const { rows } = await sql<{
    warehouseId: string;
    sku: string;
    lot: string;
    location: string;
    state: StockState;
    quantity: number;
  }>`
    select warehouse as "warehouseId", sku, lot, location, state, quantity from stock_balances
    where merchant = ${merchant} and quantity > 0
      and (${warehouse ?? null}::text is null or warehouse = ${warehouse ?? null})
      and (${sku ?? null}::text is null or sku = ${sku ?? null})
    order by warehouse, sku, lot, location, state
  `.execute(db);
  return rows;
}

export async function movements(db: Db, merchant: string, orderId?: string, warehouse?: string) {
  const { rows } = await sql<{
    id: string;
    operationId: string;
    kind: string;
    sku: string;
    lot: string;
    quantity: number;
    source: string;
    sourceState: StockState | null;
    destination: string;
    destinationState: StockState | null;
  }>`
    select id::text, operation_id as "operationId", kind, warehouse as "warehouseId", sku, lot, quantity,
      source, source_state as "sourceState", destination, destination_state as "destinationState",
      coalesce(r.parent_id, order_id) as "orderId", case when r.plan_id is not null then order_id end as "partId", r.plan_id as "planId", receipt_id as "receiptId", actor, occurred_at as "occurredAt"
    from stock_movements left join (select merchant, order_id, parent_id, plan_id from reservations) r
      using (merchant,order_id) where merchant = ${merchant}
      and (${orderId ?? null}::text is null or coalesce(r.parent_id,order_id) = ${orderId ?? null})
      and (${warehouse ?? null}::text is null or warehouse = ${warehouse ?? null})
    order by stock_movements.id
  `.execute(db);
  return rows;
}

export async function reconcile(db: Db, merchant: string, warehouse: string) {
  const { rows: differences } = await sql`
    with movements as (
      select * from stock_movements where merchant = ${merchant} and warehouse = ${warehouse}
    ), changes as (
      select sku, lot, source as location, source_state as state, -quantity as delta from movements where source_state is not null
      union all
      select sku, lot, destination, destination_state, quantity from movements where destination_state is not null
    ), replayed as (
      select sku, lot, location, state, sum(delta) as quantity from changes group by sku, lot, location, state
    ), actual as (
      select sku, lot, location, state, quantity from stock_balances where merchant = ${merchant} and warehouse = ${warehouse}
    )
    select sku, lot, location, state, coalesce(replayed.quantity, 0)::text as expected,
      coalesce(actual.quantity, 0)::text as actual
    from replayed full join actual using (sku, lot, location, state)
    where coalesce(replayed.quantity, 0) <> coalesce(actual.quantity, 0)
    order by sku, lot, location, state
  `.execute(db);
  return { warehouseId: warehouse, consistent: differences.length === 0, differences };
}

@Injectable()
export class LedgerRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}
  balances(merchant: string, warehouse?: string, sku?: string) {
    return balances(this.db, merchant, warehouse, sku);
  }
  movements(merchant: string, order?: string, warehouse?: string) {
    return movements(this.db, merchant, order, warehouse);
  }
  reconcile(merchant: string, warehouse: string) {
    return reconcile(this.db, merchant, warehouse);
  }
  async operations(merchant: string, order: string) {
    return (
      await sql`select operation_id as "operationId", kind, sum(quantity)::float8 as quantity
        from stock_movements m where m.merchant=${merchant} and kind in ('SHIP','RESTOCK','WRITE_OFF')
        and (kind <> 'WRITE_OFF' or source_state='QUARANTINE')
        and (order_id=${order} or order_id in (select order_id from reservations where merchant=${merchant} and parent_id=${order}))
        group by operation_id,kind`.execute(this.db)
    ).rows;
  }
  async availability(merchant: string) {
    return (
      await sql`select warehouse as "warehouseId", sku, sum(quantity)::float8 as quantity
        from reservable where merchant = ${merchant} group by warehouse, sku`.execute(this.db)
    ).rows;
  }
  async recounts(merchant: string, warehouse: string) {
    return (
      await sql`select id, warehouse, sku, lot, location, quantity, order_id as "orderId"
        from stock_disputes where merchant = ${merchant} and warehouse = ${warehouse} and resolved_at is null order by id`.execute(
        this.db,
      )
    ).rows;
  }
}
