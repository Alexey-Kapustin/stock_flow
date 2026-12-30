import assert from "node:assert/strict";
import type { Db } from "@configuration/database";
import { customerId } from "@contracts/customers";
import { Customers1800100000200 } from "@customer/migrations/1800100000200-customers";
import { CustomersRepository } from "@customer/repositories/customers.repository";
import { OrderDelivery1800100000300 } from "@order/migrations/1800100000300-delivery";
import { OrdersRepository } from "@order/repositories/orders.repository";
import { syncCustomers } from "@order/workers/customers";

export async function verifyCustomerSync(db: Db) {
  await db.transaction(async (tx) => {
    await new OrderDelivery1800100000300().up(tx.queryRunner!);
    await new Customers1800100000200().up(tx.queryRunner!);
  });
  const orders = new OrdersRepository(db);
  const profiles = new CustomersRepository(db);
  const merchant = "M";
  const externalId = "repeat";
  const id = customerId(merchant, externalId);
  const submit = (building: string, phone: string) =>
    orders.transaction((tx) =>
      tx.create(
        merchant,
        "hash",
        {
          externalOrderId: "sync-" + building,
          items: [{ sku: "SKU", quantity: 1 }],
        },
        {
          customerId: id,
          customer: { externalId, fullName: "Тестовый получатель", phone },
          delivery: {
            type: "COURIER",
            city: "Москва",
            cityId: "MSK",
            address: { city: "Москва", street: "Лесная", building },
            weight: 100,
            serviceLevel: "STANDARD",
          },
          estimatedDeliveryAt: null,
        },
      ),
    );
  const first = await submit("1", "+79990000001");
  await syncCustomers(db, {
    projectCustomer: async () => {
      throw Error("OFFLINE");
    },
  });
  assert.equal(await profiles.detail(merchant, id), undefined);
  await db.sql`update order_recipients set next_sync=now()+interval '1 hour' where order_id=${first}`;
  const second = await submit("2", "+79990000002");
  await db.sql`update orders set created_at='2026-01-02T03:04:05.123456Z' where id in (${first},${second})`;
  const filter = { customerId: id, limit: 1, createdFrom: "2026-01-02T03:04:05Z", createdTo: "2026-01-02T03:04:06Z" };
  const page = await orders.list(merchant, filter);
  const ids = [first, second].sort().reverse();
  assert.equal(page.orders[0]?.orderId, ids[0]);
  assert.equal(page.nextCursor, ids[0]);
  const other = await orders.list(merchant, { ...filter, cursor: page.nextCursor! });
  assert.equal(other.orders[0]?.orderId, ids[1]);
  assert.equal(other.nextCursor, null);
  await syncCustomers(db, {
    async projectCustomer(tenant, _, data) {
      await profiles.project(tenant, data);
      throw Error("ACK_LOST");
    },
  });
  await db.sql`update order_recipients set next_sync=now() where next_sync is not null`;
  let calls = 0;
  const retry = () =>
    syncCustomers(db, {
      async projectCustomer(tenant, _, data) {
        calls++;
        return profiles.project(tenant, data);
      },
    });
  await Promise.all([retry(), retry()]);
  assert.equal(calls, 2);
  assert.equal((await db.sql`select order_id from order_recipients where next_sync is not null`).length, 0);
  const current = await profiles.detail(merchant, id);
  assert.equal(current?.phone, "+79990000002");
  assert.deepEqual(
    current?.addresses.map((a) => a.building),
    ["2", "1"],
  );
  assert.equal((await orders.recipient(merchant, first))?.customer.phone, "+79990000001");
  console.log("Customer projection recovered from outage, lost acknowledgement and stale delivery");
}
