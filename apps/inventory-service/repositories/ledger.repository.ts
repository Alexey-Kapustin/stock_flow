import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { Availability } from "@contracts";
import type { Operation } from "@contracts/responses";
import type { BalanceQuery, MovementQuery, RecountQuery } from "@contracts/warehouse-lists";
import { StockDisputeEntity } from "@inventory/entities/stock-dispute.entity";
import { auditStock } from "@inventory/repositories/stock-audit";
import type { Balance, Difference, Movement, Recount } from "@inventory/services/types";
import { Inject, Injectable } from "@nestjs/common";
import { IsNull, MoreThan } from "typeorm";

@Injectable()
export class LedgerRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  balances(merchant: string, { warehouseId, sku, lot, location, state, cursor, limit }: BalanceQuery = {}) {
    const [w, s, l, p, t] = cursor?.split("~") ?? ["", "", "", "", ""];
    return this.db.sql<Balance[]>`
      select warehouse as "warehouseId",sku,lot,location,state,quantity from stock_balances
      where merchant=${merchant} and quantity>0
        and (warehouse,sku,lot,location,state)>(${w},${s},${l},${p},${t})
        and (${warehouseId ?? null}::text is null or warehouse=${warehouseId ?? null})
        and (${sku ?? null}::text is null or sku=${sku ?? null})
        and (${lot ?? null}::text is null or lot=${lot ?? null})
        and (${location ?? null}::text is null or location=${location ?? null})
        and (${state ?? null}::text is null or state=${state ?? null})
      order by warehouse,sku,lot,location,state limit ${limit ? limit + 1 : null}`;
  }

  async movements(
    merchant: string,
    {
      orderId,
      warehouseId: warehouse,
      partId,
      operationId,
      receiptId,
      actor,
      kind,
      sku,
      lot,
      location,
      createdFrom,
      createdTo,
      cursor,
      limit,
    }: MovementQuery,
  ) {
    const rows = await this.db.sql<Movement[]>`
      select id::text, operation_id as "operationId", kind, warehouse as "warehouseId", sku, lot, quantity,
        source, source_state as "sourceState", destination, destination_state as "destinationState",
        coalesce(r.parent_id, order_id) as "orderId", case when r.plan_id is not null then order_id end as "partId", r.plan_id as "planId", receipt_id as "receiptId", actor, occurred_at as "occurredAt"
      from stock_movements left join (select merchant, order_id, parent_id, plan_id from reservations) r
        using (merchant,order_id) where merchant = ${merchant}
        and (${orderId ?? null}::text is null or coalesce(r.parent_id,order_id) = ${orderId ?? null})
        and (${warehouse ?? null}::text is null or warehouse = ${warehouse ?? null})
        and stock_movements.id>${cursor ?? "0"}::bigint
        and (${partId ?? null}::text is null or (r.plan_id is not null and order_id=${partId ?? null}))
        and (${operationId ?? null}::text is null or operation_id=${operationId ?? null})
        and (${receiptId ?? null}::text is null or receipt_id=${receiptId ?? null})
        and (${actor ?? null}::text is null or actor=${actor ?? null})
        and (${kind ?? null}::text is null or kind=${kind ?? null})
        and (${sku ?? null}::text is null or sku=${sku ?? null})
        and (${lot ?? null}::text is null or lot=${lot ?? null})
        and (${location ?? null}::text is null or source=${location ?? null} or destination=${location ?? null})
        and (${createdFrom ?? null}::timestamptz is null or occurred_at>=${createdFrom ?? null})
        and (${createdTo ?? null}::timestamptz is null or occurred_at<${createdTo ?? null})
      order by stock_movements.id limit ${limit ? limit + 1 : null}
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

  remaining(merchant: string, id: string) {
    return this.db.sql<{ sku: string; lot: string; remaining: number }[]>`
      select sku,lot,remaining from receipt_lines where merchant=${merchant} and receipt_id=${id}`;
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
  recounts(merchant: string, warehouse: string, { limit, cursor, ...filters }: RecountQuery): Promise<Recount[]> {
    return this.db.getRepository(StockDisputeEntity).find({
      select: { id: true, warehouse: true, sku: true, lot: true, location: true, quantity: true, orderId: true },
      where: { merchant, warehouse, resolvedAt: IsNull(), ...filters, ...(cursor && { id: MoreThan(cursor) }) },
      take: limit ? limit + 1 : undefined,
      order: { id: "ASC" },
    });
  }
}
