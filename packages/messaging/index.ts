import { type Db, identifier, json, type Tx } from "@configuration/database";
import { type Envelope, type Event, envelope, eventsTopic, type NewEvent } from "@contracts";
import type { DeadLetter } from "@contracts/events";
import { log, traceHeaders } from "@observability";
import { sql } from "kysely";

export function periodic(name: string, interval: number, work: () => Promise<void>) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let running: Promise<void> | undefined;
  const tick = () => {
    if (stopped) return;
    running = work()
      .catch((error) => log("error", name, { error: String(error) }))
      .finally(() => {
        if (!stopped) timer = setTimeout(tick, interval);
      });
  };
  timer = setTimeout(tick, 0);
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}

export async function enqueue(
  tx: Tx,
  topic: string,
  key: string,
  eventId: string,
  payload: Event | Envelope | DeadLetter,
  headers = traceHeaders(),
) {
  await sql`
    insert into outbox (event_id, topic, message_key, payload, headers)
    values (${eventId}, ${topic}, ${key}, ${json(payload)}, ${json(headers)})
    on conflict (event_id) do nothing
  `.execute(tx);
}

export async function publish(tx: Tx, event: NewEvent) {
  const full = { ...event, eventId: identifier("evt"), occurredAt: new Date().toISOString() };
  await enqueue(tx, eventsTopic, full.aggregateId, full.eventId, full);
}

export async function replay(db: Db, eventId: string) {
  return db.transaction().execute(async (tx) => {
    const row = (
      await sql<{ raw: string; headers: Record<string, string>; replayed_at: Date | null }>`
      select raw, headers, replayed_at from dead_letters where id = ${eventId} for update
    `.execute(tx)
    ).rows[0];
    if (!row || row.replayed_at) return false;
    const event = envelope.parse(JSON.parse(row.raw));
    await enqueue(tx, eventsTopic, event.aggregateId, identifier("replay"), event, row.headers);
    await sql`update dead_letters set replayed_at = now() where id = ${eventId}`.execute(tx);
    return true;
  });
}
