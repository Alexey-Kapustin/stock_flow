import assert from "node:assert/strict";
import { identifier } from "@configuration/database";
import { type Event, eventsTopic } from "@contracts";
import { until } from "@testing/client";
import { Kafka, Partitioners } from "kafkajs";
import { Pool } from "pg";

const connectionString = process.env.VERIFICATION_DATABASE_URL;
const brokers = process.env.KAFKA_BROKERS?.split(",");
if (!connectionString || !brokers) throw Error("Verification database and broker are required");
const db = new Pool({ connectionString });
const producer = new Kafka({ clientId: "stockflow-redelivery-test", brokers }).producer({
  createPartitioner: Partitioners.DefaultPartitioner,
});

async function redeliver(original: Event) {
  const marker = identifier("evt");
  await producer.send({
    topic: eventsTopic,
    messages: [
      { key: original.aggregateId, value: JSON.stringify(original) },
      { key: original.aggregateId, value: JSON.stringify({ ...original, eventId: marker, type: "test.barrier.v1" }) },
    ],
  });
  return marker;
}

async function verifyInvoiceWorkflow() {
  const {
    rows: [source],
  } = await db.query<{ payload: Event }>(`
    select payload from orders.outbox
    where payload->>'type' = 'order.status.changed.v1' and payload#>>'{data,status}' = 'DELIVERED'
      and published_at is not null order by position desc limit 1
  `);
  assert.ok(source, "Deliver an order before testing invoice redelivery");
  const { payload } = source;
  const workflow = async () => {
    const { rows } = await db.query(
      `
      select id, status, output, runs, updated_at from billing_workflows.instances
      where workflow = 'billing.reconcile-delivery' and input->>'orderId' = $1
    `,
      [payload.aggregateId],
    );
    return rows;
  };
  const before = await until(async () => {
    const rows = await workflow();
    return rows[0]?.status === "completed" ? rows : undefined;
  }, "delivery invoice workflow");
  assert.equal(before.length, 1);
  assert.deepEqual(before[0].output, { consistent: true });
  const marker = await redeliver(payload);
  await until(async () => {
    const result = await db.query("select 1 from billing.inbox where event_id=$1", [marker]);
    return result.rowCount === 1 || undefined;
  }, "billing processed the next offset");
  assert.deepEqual(await workflow(), before);
  console.log(`Delivery redelivery kept one completed invoice workflow for ${payload.aggregateId}`);
}

try {
  const {
    rows: [source],
  } = await db.query<{ payload: Event }>(`
    select payload from inventory.outbox
    where payload->>'type' = 'inventory.reservation.created.v1' and published_at is not null
    order by position desc limit 1
  `);
  assert.ok(source, "Create a reservation before testing redelivery");
  const original = source.payload;
  const consumerCount = async (id: string) => {
    const {
      rows: [row],
    } = await db.query<{ fulfilled: number; ordered: number }>(
      `
      select (select count(*)::int from fulfillment.inbox where event_id = $1) as fulfilled,
        (select count(*)::int from orders.inbox where event_id = $1) as ordered
    `,
      [id],
    );
    assert.ok(row);
    return row;
  };
  await until(async () => {
    const counts = await consumerCount(original.eventId);
    return (counts.fulfilled === 1 && counts.ordered === 1) || undefined;
  }, "original event committed");
  const {
    rows: [before],
  } = await db.query<{ copies: number }>(
    `
    select count(*)::int as copies from fulfillment.outbox where payload->>'causationId' = $1
  `,
    [original.eventId],
  );
  assert.ok(before);
  assert.equal(before.copies, 1);
  await producer.connect();
  const marker = await redeliver(original);
  await until(async () => {
    const counts = await consumerCount(marker);
    return (counts.fulfilled === 1 && counts.ordered === 1) || undefined;
  }, "offset behind redelivered event");
  const {
    rows: [after],
  } = await db.query<{ copies: number; tasks: number }>(
    `
    select (select count(*)::int from fulfillment.outbox where payload->>'causationId' = $1) as copies,
      (select count(*)::int from fulfillment.fulfillment where order_id = $2) as tasks
  `,
    [original.eventId, original.correlationId],
  );
  assert.deepEqual(after, { copies: 1, tasks: 1 });
  assert.deepEqual(await consumerCount(original.eventId), { fulfilled: 1, ordered: 1 });
  console.log(`Kafka redelivery kept one task and one projection event for ${original.correlationId}`);
  await verifyInvoiceWorkflow();
} finally {
  await producer.disconnect();
  await db.end();
}
