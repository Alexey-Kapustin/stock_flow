import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import { type Db, identifier, json, lock, once, type Tx } from "../../../packages/configuration/database";
import { DATABASE } from "../../../packages/configuration/tokens";
import { publish } from "../../../packages/messaging";
import type { Detail, Job, Orders, OrderTransaction, ProjectOrder, Row } from "../services/types";

function orderTransaction(tx: Tx): OrderTransaction {
  return {
    once: (merchant, kind, key, payload, run) => once(tx, merchant, kind, key, payload, run),
    async external(merchant, id) {
      await lock(tx, "external-order", [merchant, id]);
      return (
        await sql<{ id: string; fingerprint: string }>`
        select id, fingerprint from orders where merchant = ${merchant} and external_id = ${id}`.execute(tx)
      ).rows[0];
    },
    async create(merchant, hash, payload) {
      const orderId = identifier("ORD");
      await sql`insert into orders (id, merchant, external_id, warehouse, fingerprint, status, ship_by, request)
        values (${orderId}, ${merchant}, ${payload.externalOrderId}, ${payload.warehouseId ?? null}, ${hash},
          'PENDING', ${payload.shipBy ?? null}, ${json(payload)})`.execute(tx);
      for (const item of payload.items) {
        await sql`insert into order_lines values (${orderId}, ${item.sku}, ${item.quantity})`.execute(tx);
      }
      return orderId;
    },
    ...orderProjection(tx),
    identify: identifier,
    async nextJob() {
      return (
        await sql<Job>`select j.order_id as "orderId", j.payload, j.progress, j.headers, j.attempts, o.merchant
        from reserve_jobs j join orders o on o.id = j.order_id
        where j.next_attempt <= clock_timestamp() order by j.next_attempt, j.order_id limit 1 for update of j skip locked
      `.execute(tx)
      ).rows[0];
    },
    async progress(id, plan, outcome = plan.phase) {
      await sql`insert into allocation_attempts values (${plan.planId},${id},${plan.attempt},${json(plan)},${outcome})
        on conflict (plan_id) do update set plan=excluded.plan,outcome=excluded.outcome`.execute(tx);
      await sql`update reserve_jobs set progress=${json(plan)}, attempts=0, next_attempt=now() where order_id=${id}`.execute(
        tx,
      );
    },
    async finish(id) {
      await sql`delete from reserve_jobs where order_id = ${id}`.execute(tx);
    },
    async retry(id, seconds) {
      await sql`update reserve_jobs set attempts = attempts + 1, next_attempt = now() + ${seconds} * interval '1 second'
        where order_id = ${id}`.execute(tx);
    },
  };
}
@Injectable()
export class OrdersRepository implements Orders {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  transaction<T>(work: (tx: OrderTransaction) => Promise<T>) {
    return this.db.transaction().execute((tx) => work(orderTransaction(tx)));
  }
  async review(merchant: string) {
    return (
      await sql<{ orderId: string; reason: string }>`select id as "orderId", reason from orders
        where merchant=${merchant} and status='MANUAL_REVIEW' order by created_at`.execute(this.db)
    ).rows;
  }
  async detail(merchant: string, id: string) {
    return (
      await sql<Detail>`select allocation, request->'destination' as destination, id as "orderId", external_id as "externalOrderId", warehouse as "warehouseId", status, reason,
        created_at as "createdAt", ship_by as "shipBy",
        (select jsonb_agg(jsonb_build_object('sku', sku, 'quantity', quantity) order by sku)
          from order_lines where order_id = orders.id) as items,
        case when shipment_id is null then '[]'::jsonb else
          jsonb_build_array(jsonb_build_object('shipmentId', shipment_id, 'carrier', carrier)) end as shipments
        from orders where merchant = ${merchant} and id = ${id}`.execute(this.db)
    ).rows[0];
  }
}

export function orderProjection(tx: Tx): ProjectOrder {
  return {
    async lock(merchant, id) {
      return (
        await sql<Row>`
        select projection_version as version, created_at, status, warehouse, allocation, request from orders
        where id = ${id} and merchant = ${merchant} for update`.execute(tx)
      ).rows[0];
    },
    async schedule(orderId, payload, headers, progress) {
      await sql`insert into reserve_jobs (order_id, payload, headers, progress)
        values (${orderId}, ${json(payload)}, ${json(headers)}, ${progress ? json(progress) : null})`.execute(tx);
    },
    async save(id, status, allocation, reason) {
      const result = await sql<{ version: number }>`update orders set status = ${status}, reason=${reason ?? null},
        projection_version = projection_version + 1, allocation=${allocation ? json(allocation) : null}
        where id=${id} returning projection_version as version`.execute(tx);
      return result.rows[0].version;
    },
    publish: (event) => publish(tx, event),
  };
}
