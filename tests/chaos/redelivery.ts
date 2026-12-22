import assert from "node:assert/strict";
import { Kafka, Partitioners } from "kafkajs";
import { Pool } from "pg";
import { identifier } from "../../packages/configuration/database";
import { type Event, eventsTopic } from "../../packages/contracts";
import { until } from "../../packages/testing/client";

const connectionString = process.env.VERIFICATION_DATABASE_URL;
const brokers = process.env.KAFKA_BROKERS?.split(",");
if (!connectionString || !brokers) throw Error("Verification database and broker are required");
const db = new Pool({ connectionString });
const producer = new Kafka({ clientId: "stockflow-redelivery-test", brokers }).producer({
  createPartitioner: Partitioners.DefaultPartitioner,
});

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
  const marker = identifier("evt");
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
  assert.equal(before.copies, 1);
  await producer.connect();
  await producer.send({
    topic: eventsTopic,
    messages: [
      { key: original.aggregateId, value: JSON.stringify(original) },
      { key: original.aggregateId, value: JSON.stringify({ ...original, eventId: marker, type: "test.barrier.v1" }) },
    ],
  });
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
} finally {
  await producer.disconnect();
  await db.end();
}
