import type { Db } from "@configuration/database";
import { Failure } from "@configuration/errors";
import { internal } from "@configuration/http";
import { type OrderStatus, type Reservation, reservation } from "@contracts";
import { snapshotEvent } from "@messaging/reservation";
import { log } from "@observability";
import type { Allocation } from "@order/models/plan";
import { orderProjection } from "@order/repositories/orders.repository";
import { projectOrder, saveStatus } from "@order/services/projection";
import { sql } from "kysely";
import { z } from "zod";

type Candidate = {
  id: string;
  merchant: string;
  status: OrderStatus;
  warehouse: string | null;
  allocation: Allocation | null;
};
const actor = "order-audit";

async function orphan(db: Db, { merchant, id }: Candidate) {
  await db.transaction().execute(async (tx) => {
    const orders = orderProjection(tx);
    const row = await orders.lock(merchant, id);
    if (!row || !["PENDING", "ALLOCATING"].includes(row.status)) return;
    if ((await sql`select order_id from reserve_jobs where order_id=${id}`.execute(tx)).rows.length) return;
    if (row.status === "PENDING" && row.request) {
      const { externalOrderId, ...payload } = row.request;
      await orders.schedule(id, { ...payload, orderId: id }, {});
      log("warn", "restored missing order job", { orderId: id });
      return;
    }
    const status = "MANUAL_REVIEW";
    await saveStatus(orders, merchant, id, id, { status, allocation: row.allocation }, "MISSING_RESERVATION_JOB");
  });
}

async function check(db: Db, row: Candidate) {
  const { id, merchant, allocation, status } = row;
  if (!allocation && (!row.warehouse || status === "ALLOCATING")) return orphan(db, row);
  const parts = allocation?.shipments ?? [{ partId: id, version: 0 }];
  for (const { partId: part, version: previousVersion } of parts) {
    let current: Reservation;
    try {
      current = await internal(reservation, "inventory", "/internal/reservations/" + part, merchant, actor);
    } catch (error) {
      if (status === "PENDING" && error instanceof Failure && error.code === "RESERVATION_NOT_FOUND")
        return orphan(db, row);
      throw error;
    }
    if (
      current.orderId !== part ||
      (current.parentId ?? current.orderId) !== id ||
      (current.planId && current.planId !== allocation?.planId)
    )
      throw Error("Reservation identity mismatch");
    if (current.version > previousVersion) {
      await db.transaction().execute((tx) =>
        projectOrder(
          orderProjection(tx),
          snapshotEvent(merchant, current),
          async (_, version) => (current.version > version ? current : undefined),
          () => {},
        ),
      );
    }
    if (!["EXPIRED", "CANCELLED", "SHIPPED"].includes(current.state))
      await internal(z.boolean(), "fulfillment", "/internal/tasks/" + part + "/reconcile", merchant, actor, {
        key: part,
        body: {},
      });
  }
  if (["SHIPPED", "PARTIALLY_SHIPPED", "DELIVERED"].includes(status)) {
    const consistent = await internal(
      z.boolean(),
      "billing",
      "/internal/invoices/" + id + "/reconcile",
      merchant,
      actor,
      { key: id, body: {} },
    );
    if (!consistent) log("error", "invoice reconciliation requires review", { merchant, orderId: id });
  }
}

export async function reconcileOrders(db: Db) {
  const { rows } = await sql<Candidate>`update orders set check_after=clock_timestamp()+
    case when status='DELIVERED' then interval '1 hour' else interval '2 minutes' end
    where id in (select id from orders o where check_after<=now()
      and status not in ('REJECTED','CANCELLED','EXPIRED','MANUAL_REVIEW')
      and not exists(select 1 from reserve_jobs j where j.order_id=o.id)
      order by check_after limit 4 for update skip locked)
    returning id,merchant,status,warehouse,allocation`.execute(db);
  await Promise.all(
    rows.map((row) =>
      check(db, row).catch((error) =>
        log("error", "order reconciliation failed", { orderId: row.id, error: String(error) }),
      ),
    ),
  );
}
