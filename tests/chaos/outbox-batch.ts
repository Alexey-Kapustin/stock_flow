import assert from "node:assert/strict";
import type { Db } from "@configuration/database";
import { deadLettersTopic, eventsTopic } from "@contracts";
import { publishBatch } from "@messaging/outbox-batch";
import type { ProducerBatch } from "kafkajs";
import { sql } from "kysely";

export async function verifyOutboxBatch(db: Db) {
  const pending = async () =>
    (await sql`select position from outbox where published_at is null`.execute(db)).rows.length;
  await sql`
    insert into outbox(event_id, topic, message_key, payload, headers)
    select 'batch-' || i, case when i = 2 then ${deadLettersTopic} else ${eventsTopic} end,
      'same-key', jsonb_build_object('eventId', 'batch-' || i), jsonb_build_object('traceparent', 'trace-' || i)
    from generate_series(1,51) i order by i
  `.execute(db);
  let failed: ProducerBatch | undefined;
  const unavailable = {
    async sendBatch(batch: ProducerBatch) {
      failed = batch;
      throw Error("broker disconnected");
    },
  };
  await assert.rejects(publishBatch(db, unavailable), /broker disconnected/);
  assert.equal(await pending(), 51);
  const sent: ProducerBatch[] = [];
  const producer = {
    async sendBatch(batch: ProducerBatch) {
      sent.push(batch);
      assert.equal(await publishBatch(db, unavailable), 0);
      return [];
    },
  };
  assert.equal(await publishBatch(db, producer), 50);
  assert.equal(sent.length, 1);
  assert.equal(await pending(), 1);
  assert.deepEqual(sent[0], failed);
  assert.equal(sent[0]?.acks, -1);
  const topics = sent[0]?.topicMessages;
  assert.deepEqual(
    topics?.map(({ topic, messages }) => [topic, messages.length]),
    [
      [eventsTopic, 49],
      [deadLettersTopic, 1],
    ],
  );
  const first = topics?.[0]?.messages.slice(0, 2);
  assert.deepEqual(
    first?.map((message) => [message.key, JSON.parse(String(message.value)).eventId, message.headers?.traceparent]),
    [
      ["same-key", "batch-1", "trace-1"],
      ["same-key", "batch-3", "trace-3"],
    ],
  );
  assert.equal(await publishBatch(db, producer), 1);
  assert.equal(await publishBatch(db, producer), 0);
  assert.equal(sent.length, 2);

  await sql`
    insert into outbox(event_id,topic,message_key,payload,headers)
    select 'large-' || i, ${eventsTopic}, 'large', to_jsonb(repeat('x', 450000)), '{}'::jsonb
    from generate_series(1,2) i
  `.execute(db);
  assert.equal(await publishBatch(db, producer), 1);
  assert.equal(await pending(), 1);
  assert.equal(await publishBatch(db, producer), 1);
  assert.equal(await pending(), 0);
  console.log("Outbox preserved order, headers and pending rows across failed, competing and size-limited batches");
}
