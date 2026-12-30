import type { Db, PgMutation } from "@configuration/database";
import type { ProfileUpdate } from "@contracts/customers";
import { log } from "@observability";
import type { OrderClient } from "@order/clients/order.client";
import { delayMs } from "@resilience/policy";

type Pending = {
  orderId: string;
  merchant: string;
  customerId: string;
  revision: string;
  attempts: number;
  customer: ProfileUpdate["customer"];
  orderedAt: Date;
  address: ProfileUpdate["address"] | null;
};

export async function syncCustomers(db: Db, client: Pick<OrderClient, "projectCustomer">) {
  const [rows] = await db.sql<PgMutation<Pending>>`
    with due as (select order_id from order_recipients where next_sync<=now()
      order by next_sync,revision limit 12 for update skip locked)
    update order_recipients r set next_sync=clock_timestamp()+interval '30 seconds',attempts=attempts+1
      from due join orders o on o.id=due.order_id join order_delivery d on d.order_id=o.id
      where r.order_id=due.order_id
      returning r.order_id as "orderId",o.merchant,r.customer_id as "customerId",r.revision,r.attempts,
        r.recipient as customer,o.created_at as "orderedAt",d.delivery->'address' as address`;
  await Promise.all(
    rows.map(async ({ orderId, merchant, customerId, revision, attempts, customer, orderedAt, address }) => {
      try {
        const result = await client.projectCustomer(merchant, orderId, {
          customer,
          revision: Number(revision),
          orderedAt: orderedAt.toISOString(),
          address: address ?? undefined,
        });
        if (result.customerId !== customerId) throw Error("Customer identity mismatch");
        await db.sql`update order_recipients set next_sync=null where order_id=${orderId} and attempts=${attempts}`;
      } catch (error) {
        log("warn", "customer sync delayed", { orderId, attempts });
        await db.sql`update order_recipients set next_sync=clock_timestamp()+${delayMs(attempts - 1, error)} * interval '1 millisecond'
        where order_id=${orderId} and attempts=${attempts}`;
      }
    }),
  );
}
