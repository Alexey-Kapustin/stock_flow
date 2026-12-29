import { type Db, identifier, type Tx } from "@configuration/database";
import { type Envelope, type Event, envelope, eventsTopic, type NewEvent } from "@contracts";
import type { DeadLetter } from "@contracts/events";
import { traceHeaders } from "@observability";

export async function enqueue(
  tx: Tx,
  topic: string,
  key: string,
  eventId: string,
  payload: Event | Envelope | DeadLetter,
  headers = traceHeaders(),
) {
  await tx.sql`
    insert into outbox (event_id, topic, message_key, payload, headers)
    values (${eventId}, ${topic}, ${key}, ${JSON.stringify(payload)}::jsonb, ${JSON.stringify(headers)}::jsonb)
    on conflict (event_id) do nothing
  `;
}

export async function publish(tx: Tx, event: NewEvent) {
  const full = { ...event, eventId: identifier("evt"), occurredAt: new Date().toISOString() };
  await enqueue(tx, eventsTopic, full.aggregateId, full.eventId, full);
}

export async function replay(db: Db, eventId: string) {
  return db.transaction(async (tx) => {
    const row = (
      await tx.sql<{ raw: string; headers: Record<string, string>; replayed_at: Date | null }[]>`
      select raw, headers, replayed_at from dead_letters where id = ${eventId} for update
    `
    )[0];
    if (!row || row.replayed_at) return false;
    const event = envelope.parse(JSON.parse(row.raw));
    await enqueue(tx, eventsTopic, event.aggregateId, identifier("replay"), event, row.headers);
    await tx.sql`update dead_letters set replayed_at = now() where id = ${eventId}`;
    return true;
  });
}
