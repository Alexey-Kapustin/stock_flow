import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { Availability } from "@contracts";
import type { Operation } from "@contracts/responses";
import { auditStock } from "@inventory/repositories/stock-audit";
import type { Balance, Difference, Movement, Recount } from "@inventory/services/types";
import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
@Injectable()
export class LedgerRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  async balances(merchant: string, warehouse?: string, sku?: string) {
    const { rows } = await sql<Balance>`
      select warehouse as "warehouseId", sku, lot, location, state, quantity from stock_balances
      where merchant = ${merchant} and quantity > 0
        and (${warehouse ?? null}::text is null or warehouse = ${warehouse ?? null})
        and (${sku ?? null}::text is null or sku = ${sku ?? null})
      order by warehouse, sku, lot, location, state
    `.execute(this.db);
    return rows;
  }

  async movements(merchant: string, orderId?: string, warehouse?: string) {
    const { rows } = await sql<Movement>`
      select id::text, operation_id as "operationId", kind, warehouse as "warehouseId", sku, lot, quantity,
        source, source_state as "sourceState", destination, destination_state as "destinationState",
        coalesce(r.parent_id, order_id) as "orderId", case when r.plan_id is not null then order_id end as "partId", r.plan_id as "planId", receipt_id as "receiptId", actor, occurred_at as "occurredAt"
      from stock_movements left join (select merchant, order_id, parent_id, plan_id from reservations) r
        using (merchant,order_id) where merchant = ${merchant}
        and (${orderId ?? null}::text is null or coalesce(r.parent_id,order_id) = ${orderId ?? null})
        and (${warehouse ?? null}::text is null or warehouse = ${warehouse ?? null})
      order by stock_movements.id
    `.execute(this.db);
    return rows;
  }

  audit() {
    return auditStock(this.db);
  }

  async reconcile(merchant: string, warehouse: string) {
    const { rows: differences } = await sql<Difference>`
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
    `.execute(this.db);
    return { warehouseId: warehouse, consistent: differences.length === 0, differences };
  }

  async operations(merchant: string, order: string) {
    return (
      await sql<Operation>`select operation_id as "operationId", kind, sum(quantity)::float8 as quantity
        from stock_movements m where m.merchant=${merchant} and kind in ('SHIP','RESTOCK','WRITE_OFF')
        and (kind <> 'WRITE_OFF' or source_state='QUARANTINE')
        and (order_id=${order} or order_id in (select order_id from reservations where merchant=${merchant} and parent_id=${order}))
        group by operation_id,kind`.execute(this.db)
    ).rows;
  }
  async availability(merchant: string) {
    return (
      await sql<Availability>`select warehouse as "warehouseId", sku, sum(quantity)::float8 as quantity
        from reservable where merchant = ${merchant} group by warehouse, sku`.execute(this.db)
    ).rows;
  }
  async recounts(merchant: string, warehouse: string) {
    return (
      await sql<Recount>`select id, warehouse, sku, lot, location, quantity, order_id as "orderId"
        from stock_disputes where merchant = ${merchant} and warehouse = ${warehouse} and resolved_at is null order by id`.execute(
        this.db,
      )
    ).rows;
  }
}
