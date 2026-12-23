import { type Db, identifier, json, lock, once, type Tx } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import { publish } from "@messaging";
import { Inject, Injectable } from "@nestjs/common";
import { allowedFrom } from "@order/models/transitions";
import type { ClaimedJob, Detail, Orders, OrderTransaction, ProjectOrder, Row } from "@order/services/types";
import { sql } from "kysely";

function orderTransaction(tx: Tx): OrderTransaction {
  return {
    once: (merchant, kind, key, payload, run) => once(tx, merchant, kind, key, payload, run),
    async external(merchant, id) {
      await lock(tx, "external-order", [merchant, id]);
      return (
        await sql<{ id: string; fingerprint: string }>`
        select id, fingerprint from orders where merchant = ${merchant} and external_id = ${id}`.execute(tx)
      ).rows.at(0);
    },
    async create(merchant, hash, payload) {
      const orderId = identifier("ORD");
      await sql`
        with created as (
          insert into orders (id, merchant, external_id, warehouse, fingerprint, status, ship_by, request)
          values (${orderId}, ${merchant}, ${payload.externalOrderId}, ${payload.warehouseId ?? null}, ${hash},
            'PENDING', ${payload.shipBy ?? null}, ${json(payload)})
          returning id, request
        )
        insert into order_lines (order_id, sku, quantity)
        select created.id, item.sku, item.quantity from created
        cross join lateral jsonb_to_recordset(created.request->'items') as item(sku text, quantity integer)
      `.execute(tx);
      return orderId;
    },
    ...orderProjection(tx),
    identify: identifier,
    async owns(id, lease) {
      return (
        (await sql`select order_id from reserve_jobs where order_id=${id} and lease=${lease} for update`.execute(tx))
          .rows.length === 1
      );
    },
    async progress(id, plan, outcome = plan.phase) {
      await sql`insert into allocation_attempts values (${plan.planId},${id},${plan.attempt},${json(plan)},${outcome})
        on conflict (plan_id) do update set plan=excluded.plan,outcome=excluded.outcome`.execute(tx);
      await sql`update reserve_jobs set progress=${json(plan)}, attempts=0,last_error=null,lease=null,next_attempt=now() where order_id=${id}`.execute(
        tx,
      );
    },
    async finish(id) {
      await sql`delete from reserve_jobs where order_id = ${id}`.execute(tx);
    },
    async retry(id, seconds, error) {
      await sql`update reserve_jobs set attempts = attempts + 1,lease=null,last_error=${error},
        next_attempt = coalesce(clock_timestamp() + ${seconds} * interval '1 second','infinity'::timestamptz)
        where order_id = ${id}`.execute(tx);
    },
  };
}
@Injectable()
export class OrdersRepository implements Orders {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  async atWarehouse(merchant: string, id: string, warehouse: string) {
    const { rows } = await sql`
      select 1 from orders where merchant = ${merchant} and id = ${id} and warehouse = ${warehouse}
    `.execute(this.db);
    return rows.length === 1;
  }

  async claimJobs(limit: number) {
    const { rows } = await sql<ClaimedJob>`
      with due as (
        select order_id from reserve_jobs
        where next_attempt <= now()
        order by next_attempt, order_id
        limit ${limit} for update skip locked
      )
      update reserve_jobs j
      set lease = gen_random_uuid()::text, next_attempt = clock_timestamp() + interval '30 seconds'
      from due join orders o on o.id = due.order_id
      where j.order_id = due.order_id
      returning j.order_id as "orderId", j.payload, j.progress, j.headers, j.attempts, j.lease, o.merchant
    `.execute(this.db);
    return rows;
  }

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
    ).rows.at(0);
  }
}

export function orderProjection(tx: Tx): ProjectOrder {
  return {
    async cancellationPending(merchant, orderId) {
      const { rows } = await sql`
        select 1 from operation_jobs where merchant = ${merchant} and resource = ${orderId} and kind = 'cancel'
      `.execute(tx);
      return rows.length === 1;
    },
    async lock(merchant, id) {
      return (
        await sql<Row>`
        select projection_version as version, created_at, status, warehouse, allocation, request from orders
        where id = ${id} and merchant = ${merchant} for update`.execute(tx)
      ).rows.at(0);
    },
    async schedule(orderId, payload, headers, progress) {
      await sql`insert into reserve_jobs (order_id, payload, headers, progress)
        values (${orderId}, ${json(payload)}, ${json(headers)}, ${progress ? json(progress) : null})`.execute(tx);
    },
    async save(id, status, allocation, reason) {
      const result = await sql<{ version: number }>`update orders set status = ${status}, reason=${reason ?? null},
        projection_version = projection_version + 1, allocation=${allocation ? json(allocation) : null}
        where id=${id} and status=any(${allowedFrom[status]}::text[]) returning projection_version as version`.execute(
        tx,
      );
      if (!result.rows[0]) throw Error(`Invalid order transition for ${id} to ${status}`);
      return result.rows[0].version;
    },
    publish: (event) => publish(tx, event),
  };
}
