import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { Availability } from "@contracts";
import type { Operation } from "@contracts/responses";
import { StockBalanceEntity } from "@inventory/entities/stock-balance.entity";
import { StockDisputeEntity } from "@inventory/entities/stock-dispute.entity";
import { auditStock } from "@inventory/repositories/stock-audit";
import type { Balance, Difference, Movement, Recount } from "@inventory/services/types";
import { Inject, Injectable } from "@nestjs/common";
import { IsNull, MoreThan } from "typeorm";

@Injectable()
export class LedgerRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  balances(merchant: string, warehouseId?: string, sku?: string): Promise<Balance[]> {
    return this.db.getRepository(StockBalanceEntity).find({
      select: { warehouseId: true, sku: true, lot: true, location: true, state: true, quantity: true },
      where: { merchant, quantity: MoreThan(0), ...(warehouseId && { warehouseId }), ...(sku && { sku }) },
      order: { warehouseId: "ASC", sku: "ASC", lot: "ASC", location: "ASC", state: "ASC" },
    });
  }

  async movements(merchant: string, orderId?: string, warehouse?: string) {
    const rows = await this.db.sql<Movement[]>`
      select id::text, operation_id as "operationId", kind, warehouse as "warehouseId", sku, lot, quantity,
        source, source_state as "sourceState", destination, destination_state as "destinationState",
        coalesce(r.parent_id, order_id) as "orderId", case when r.plan_id is not null then order_id end as "partId", r.plan_id as "planId", receipt_id as "receiptId", actor, occurred_at as "occurredAt"
      from stock_movements left join (select merchant, order_id, parent_id, plan_id from reservations) r
        using (merchant,order_id) where merchant = ${merchant}
        and (${orderId ?? null}::text is null or coalesce(r.parent_id,order_id) = ${orderId ?? null})
        and (${warehouse ?? null}::text is null or warehouse = ${warehouse ?? null})
      order by stock_movements.id
    `;
    return rows;
  }

  audit() {
    return auditStock(this.db);
  }

  async reconcile(merchant: string, warehouse: string) {
    const differences = await this.db.sql<Difference[]>`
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
    `;
    return { warehouseId: warehouse, consistent: differences.length === 0, differences };
  }

  async operations(merchant: string, order: string) {
    return this.db.sql<Operation[]>`select operation_id as "operationId", kind, sum(quantity)::float8 as quantity
        from stock_movements m where m.merchant=${merchant} and kind in ('SHIP','RESTOCK','WRITE_OFF')
        and (kind <> 'WRITE_OFF' or source_state='QUARANTINE')
        and (order_id=${order} or order_id in (select order_id from reservations where merchant=${merchant} and parent_id=${order}))
        group by operation_id,kind`;
  }
  async availability(merchant: string) {
    return this.db.sql<Availability[]>`select warehouse as "warehouseId", sku, sum(quantity)::float8 as quantity
        from reservable where merchant = ${merchant} group by warehouse, sku`;
  }
  recounts(merchant: string, warehouse: string): Promise<Recount[]> {
    return this.db.getRepository(StockDisputeEntity).find({
      select: { id: true, warehouse: true, sku: true, lot: true, location: true, quantity: true, orderId: true },
      where: { merchant, warehouse, resolvedAt: IsNull() },
      order: { id: "ASC" },
    });
  }
}
