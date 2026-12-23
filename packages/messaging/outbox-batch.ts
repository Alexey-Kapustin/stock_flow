import { type Db, requiredRow } from "@configuration/database";
import { eventCount, span } from "@observability";
import type { Message, Producer } from "kafkajs";
import { sql } from "kysely";

type OutboxRow = {
  position: string;
  topic: string;
  message_key: string;
  payload: string;
  headers: Record<string, string>;
};

const maxEvents = 50;
const maxBytes = 768 * 1024;

function collectBatch(rows: OutboxRow[]) {
  const topics = new Map<string, Message[]>();
  const positions: string[] = [];
  let bytes = 0;
  for (const { position, topic, message_key: key, payload: value, headers } of rows) {
    bytes += Buffer.byteLength(value) + Buffer.byteLength(key) + Buffer.byteLength(JSON.stringify(headers));
    if (positions.length && bytes > maxBytes) break;
    const messages = topics.get(topic) ?? [];
    messages.push({ key, value, headers });
    topics.set(topic, messages);
    positions.push(position);
  }
  const topicMessages = Array.from(topics, ([topic, messages]) => ({ topic, messages }));
  return { positions, topicMessages };
}

export async function publishBatch(db: Db, producer: Pick<Producer, "sendBatch">) {
  const count = await db.transaction().execute(async (tx) => {
    const { locked } = requiredRow(
      await sql<{ locked: boolean }>`
      select pg_try_advisory_xact_lock(hashtext(current_schema()), 109) as locked
    `.execute(tx),
    );
    if (!locked) return 0;

    const { rows } = await sql<OutboxRow>`
      select position, topic, message_key, payload::text as payload, headers from outbox
      where published_at is null order by position limit ${maxEvents}
    `.execute(tx);
    if (!rows.length) return 0;

    const { positions, topicMessages } = collectBatch(rows);
    await span("kafka.publish", () => producer.sendBatch({ acks: -1, topicMessages }));
    await sql`
      update outbox set published_at = clock_timestamp() where position = any(${positions}::bigint[])
    `.execute(tx);
    return positions.length;
  });
  if (count) eventCount.inc({ operation: "publish", outcome: "success" }, count);
  return count;
}
