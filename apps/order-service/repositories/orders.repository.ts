import { type Db, identifier, lock, once, type PgMutation, type Tx } from "@configuration/database";
import { listPage } from "@configuration/lists";
import { DATABASE } from "@configuration/tokens";
import type { OrderStatus } from "@contracts";
import type { RecipientDetails } from "@contracts/delivery";
import type { OrderQuery } from "@contracts/order-list";
import { publish } from "@messaging";
import { Inject, Injectable } from "@nestjs/common";
import { OrderEntity } from "@order/entities/order.entity";
import { OrderLineEntity } from "@order/entities/order-line.entity";
import { deliveryEstimate } from "@order/models/delivery";
import type { Shipment } from "@order/models/plan";
import { allowedFrom } from "@order/models/transitions";
import type { ClaimedJob, Detail, Orders, OrderTransaction, ProjectOrder, Row } from "@order/services/types";

function orderTransaction(tx: Tx): OrderTransaction {
  return {
    once: (merchant, kind, key, payload, run) => once(tx, merchant, kind, key, payload, run),
    async external(merchant, id) {
      await lock(tx, "external-order", [merchant, id]);
      return (
        (await tx.findOne(OrderEntity, {
          select: { id: true, fingerprint: true },
          where: { merchant, externalId: id },
        })) ?? undefined
      );
    },
    async create(merchant, hash, payload, details) {
      const orderId = identifier("ORD");
      await tx.insert(OrderEntity, {
        id: orderId,
        merchant,
        externalId: payload.externalOrderId,
        warehouse: payload.warehouseId ?? null,
        fingerprint: hash,
        status: "PENDING",
        shipBy: payload.shipBy ? new Date(payload.shipBy) : null,
        request: payload,
      });
      await tx.insert(
        OrderLineEntity,
        payload.items.map(({ sku, quantity }) => ({ orderId, sku, quantity })),
      );
      if (details) {
        const { customerId, customer, delivery, estimatedDeliveryAt } = details;
        await tx.sql`insert into order_recipients (order_id,customer_id,recipient,next_sync)
          values (${orderId},${customerId},${JSON.stringify(customer)}::jsonb,case when ${customerId}::text is null then null else now() end)`;
        await tx.sql`insert into order_delivery (order_id,delivery,estimated_delivery_at)
          values (${orderId},${JSON.stringify(delivery)}::jsonb,${estimatedDeliveryAt})`;
      }
      return orderId;
    },
    ...orderProjection(tx),
    identify: identifier,
    async owns(id, lease) {
      return (
        (await tx.sql`select order_id from reserve_jobs where order_id=${id} and lease=${lease} for update`).length ===
        1
      );
    },
    async progress(id, plan, outcome = plan.phase) {
      await tx.sql`insert into allocation_attempts values (${plan.planId},${id},${plan.attempt},${JSON.stringify(plan)}::jsonb,${outcome})
        on conflict (plan_id) do update set plan=excluded.plan,outcome=excluded.outcome`;
      await tx.sql`update reserve_jobs set progress=${JSON.stringify(plan)}::jsonb, attempts=0,last_error=null,lease=null,next_attempt=now() where order_id=${id}`;
    },
    async finish(id) {
      await tx.sql`delete from reserve_jobs where order_id = ${id}`;
    },
    async retry(id, seconds, error) {
      await tx.sql`update reserve_jobs set attempts = attempts + 1,lease=null,last_error=${error},
        next_attempt = coalesce(clock_timestamp() + ${seconds} * interval '1 second','infinity'::timestamptz)
        where order_id = ${id}`;
    },
  };
}
@Injectable()
export class OrdersRepository implements Orders {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  async submitted(merchant: string, key: string, externalId: string) {
    const [row] = await this.db.sql<{ found: boolean }[]>`select
      exists(select 1 from commands where merchant_id=${merchant} and kind='create-order' and key=${key})
      or exists(select 1 from orders where merchant=${merchant} and external_id=${externalId}) as found`;
    return row?.found;
  }
  async recipient(merchant: string, id: string): Promise<RecipientDetails | undefined> {
    type Snapshot = Omit<RecipientDetails, "estimatedDeliveryAt"> & {
      estimatedDeliveryAt: Date | null;
      shipments: Shipment[] | null;
      status: OrderStatus;
    };
    const [row] = await this.db.sql<Snapshot[]>`select r.customer_id as "customerId", r.recipient as customer,
      d.delivery,d.estimated_delivery_at as "estimatedDeliveryAt",o.allocation->'shipments' as shipments,o.status
      from orders o join order_recipients r on r.order_id=o.id join order_delivery d on d.order_id=o.id
      where o.id=${id} and o.merchant=${merchant}`;
    if (!row) return;
    const { estimatedDeliveryAt, shipments, status, ...data } = row;
    return { ...data, estimatedDeliveryAt: deliveryEstimate(status, estimatedDeliveryAt, shipments) };
  }
  async list(merchant: string, q: OrderQuery) {
    type Row = {
      orderId: string;
      externalOrderId: string;
      createdAt: Date;
      status: OrderStatus;
      city: string | null;
      deliveryType: RecipientDetails["delivery"]["type"] | null;
      shipBy: Date | null;
      estimatedDeliveryAt: Date | null;
      shipments: Shipment[] | null;
      shipmentCount: number | null;
    };
    const {
      cursor,
      limit,
      orderId,
      externalOrderId,
      status,
      customerId,
      cityId,
      deliveryType,
      warehouseId,
      createdFrom,
      createdTo,
    } = q;
    const rows = await this.db.sql<Row[]>`
      select o.id as "orderId",o.external_id as "externalOrderId",o.created_at as "createdAt",o.status,
        o.request->'destination'->>'city' as city,d.delivery->>'type' as "deliveryType",o.ship_by as "shipBy",
        d.estimated_delivery_at as "estimatedDeliveryAt",o.allocation->'shipments' as shipments,
        coalesce(jsonb_array_length(o.allocation->'shipments'),case when o.shipment_id is not null then 1 end) as "shipmentCount"
      from orders o left join order_delivery d on d.order_id=o.id
      where o.merchant=${merchant}
        and (${cursor ?? null}::text is null or (o.created_at,o.id)<(
          select p.created_at,p.id from orders p where p.merchant=${merchant} and p.id=${cursor ?? null}))
        and (${orderId ?? null}::text is null or o.id=${orderId ?? null})
        and (${externalOrderId ?? null}::text is null or o.external_id=${externalOrderId ?? null})
        and (${status ?? null}::text is null or o.status=${status ?? null})
        and (${customerId ?? null}::text is null or exists(select 1 from order_recipients r
          where r.order_id=o.id and r.customer_id=${customerId ?? null}))
        and (${cityId ?? null}::text is null or d.delivery->>'cityId'=${cityId ?? null})
        and (${deliveryType ?? null}::text is null or d.delivery->>'type'=${deliveryType ?? null})
        and (${warehouseId ?? null}::text is null or o.warehouse=${warehouseId ?? null}
          or o.allocation->'shipments' @> ${JSON.stringify([{ warehouseId }])}::jsonb)
        and (${createdFrom ?? null}::timestamptz is null or o.created_at>=${createdFrom ?? null})
        and (${createdTo ?? null}::timestamptz is null or o.created_at<${createdTo ?? null})
      order by o.created_at desc,o.id desc limit ${limit + 1}`;
    return listPage(
      "orders",
      rows.map(({ shipments, estimatedDeliveryAt, ...row }) => ({
        ...row,
        estimatedDeliveryAt: deliveryEstimate(row.status, estimatedDeliveryAt, shipments),
      })),
      limit,
      (row) => row.orderId,
    );
  }
  async history(merchant: string, customerId: string, limit: number, before?: string) {
    return this.db.sql<{ orderId: string; externalOrderId: string; createdAt: Date; status: OrderStatus }[]>`
      select o.id as "orderId",o.external_id as "externalOrderId",o.created_at as "createdAt",o.status
      from order_recipients r join orders o on o.id=r.order_id
      where o.merchant=${merchant} and r.customer_id=${customerId}
        and (${before ?? null}::text is null or r.revision < (select x.revision from order_recipients x
          where x.customer_id=r.customer_id and x.order_id=${before ?? null}))
      order by r.revision desc limit ${limit}`;
  }

  async atWarehouse(merchant: string, id: string, warehouse: string) {
    return this.db.getRepository(OrderEntity).existsBy({ merchant, id, warehouse });
  }

  async claimJobs(limit: number) {
    const [rows] = await this.db.sql<PgMutation<ClaimedJob>>`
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
    `;
    return rows;
  }

  transaction<T>(work: (tx: OrderTransaction) => Promise<T>) {
    return this.db.transaction((tx) => work(orderTransaction(tx)));
  }
  async review(merchant: string) {
    return this.db.sql<{ orderId: string; reason: string }[]>`select id as "orderId", reason from orders
        where merchant=${merchant} and status='MANUAL_REVIEW' order by created_at`;
  }
  async detail(merchant: string, id: string) {
    return (
      await this.db.sql<Detail[]>`
        select allocation, request->'destination' as destination, id as "orderId", external_id as "externalOrderId", warehouse as "warehouseId", status, reason,
        created_at as "createdAt", ship_by as "shipBy",
        (select jsonb_agg(jsonb_build_object('sku', sku, 'quantity', quantity) order by sku)
          from order_lines where order_id = orders.id) as items,
        case when shipment_id is null then '[]'::jsonb else
          jsonb_build_array(jsonb_build_object('shipmentId', shipment_id, 'carrier', carrier)) end as shipments
        from orders where merchant = ${merchant} and id = ${id}`
    ).at(0);
  }
}

export function orderProjection(tx: Tx): ProjectOrder {
  return {
    async cancellationPending(merchant, orderId) {
      const rows = await tx.sql`
        select 1 from operation_jobs where merchant = ${merchant} and resource = ${orderId} and kind = 'cancel'
      `;
      return rows.length === 1;
    },
    async lock(merchant, id) {
      return (
        await tx.sql<Row[]>`
        select projection_version as version, created_at, status, warehouse, allocation, request from orders
        where id = ${id} and merchant = ${merchant} for update`
      ).at(0);
    },
    async schedule(orderId, payload, headers, progress) {
      await tx.sql`insert into reserve_jobs (order_id, payload, headers, progress)
        values (${orderId}, ${JSON.stringify(payload)}::jsonb, ${JSON.stringify(headers)}::jsonb, ${progress ? JSON.stringify(progress) : null}::jsonb)`;
    },
    async save(id, status, allocation, reason) {
      const [result] = await tx.sql<PgMutation<{ version: number }>>`
        update orders set status = ${status}, reason=${reason ?? null},
        projection_version = projection_version + 1, allocation=${allocation ? JSON.stringify(allocation) : null}::jsonb
        where id=${id} and status=any(${allowedFrom[status]}::text[]) returning projection_version as version`;
      if (!result[0]) throw Error(`Invalid order transition for ${id} to ${status}`);
      return result[0].version;
    },
    publish: (event) => publish(tx, event),
  };
}
