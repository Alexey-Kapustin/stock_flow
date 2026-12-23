import { type Db, identifier, json, lock } from "@configuration/database";
import { DATABASE, SERVICE_NAME } from "@configuration/tokens";
import { deadLettersTopic, envelope } from "@contracts";
import { decodeEvent } from "@contracts/events";
import { EventHandler } from "@messaging/event-handler";
import { enqueue } from "@messaging/index";
import { Inject, Injectable } from "@nestjs/common";
import type { KafkaContext } from "@nestjs/microservices";
import { eventCount, log, span } from "@observability";
import { delayMs, permanent, retryTransaction } from "@resilience/policy";
import { BackgroundWorker, task } from "@resilience/worker";
import { sql } from "kysely";
import { ZodError } from "zod";

type Delivery = { id: string; raw: string; headers: Record<string, string>; attempts: number };

@Injectable()
export class InboxService extends BackgroundWorker {
  constructor(
    @Inject(EventHandler) private readonly handler: EventHandler,
    @Inject(DATABASE) private readonly db: Db,
    @Inject(SERVICE_NAME) private readonly service: string,
  ) {
    super();
  }

  protected tasks() {
    return [task("event retry", 250, () => this.retryDue())];
  }

  async retryDue() {
    const row = (
      await sql<Delivery>`update deferred_events set next_attempt=now()+interval '30 seconds'
      where id=(select id from deferred_events where next_attempt<=now() order by next_attempt
        limit 1 for update skip locked) returning *`.execute(this.db)
    ).rows[0];
    if (row) await this.deliver(row);
  }

  async consume(context: KafkaContext) {
    const message = context.getMessage();
    const raw = message.value?.toString() ?? "";
    const headers = Object.fromEntries(
      Object.entries(message.headers ?? {}).map(([key, value]) => [key, String(value)]),
    );
    const id = `offset-${context.getPartition()}-${message.offset}`;
    return this.deliver({ raw, headers, id, attempts: 0 });
  }

  async deliver({ raw, headers, id, attempts }: Delivery) {
    const { db, service } = this;
    const validation = envelope.safeParse(safeJson(raw));
    let failure = "INVALID_EVENT";
    let lastChance = false;
    if (validation.success) {
      const event = validation.data;
      id = event.eventId;
      try {
        const decoded = decodeEvent(event);
        await span(
          `consume ${event.type}`,
          () =>
            retryTransaction(() =>
              db.transaction().execute(async (tx) => {
                const result = await sql`insert into inbox values (${id},now()) on conflict do nothing`.execute(tx);
                if (result.numAffectedRows === 1n && decoded) await this.handler.handle(tx, decoded);
                if (attempts) {
                  await sql`delete from deferred_events where id=${id}`.execute(tx);
                  await sql`update dead_letters set replayed_at=now() where id=${id} and replayed_at is null`.execute(
                    tx,
                  );
                }
              }),
            ),
          headers,
        );
        eventCount.inc({ operation: "consume", outcome: "success" });
        return;
      } catch (error) {
        failure = String(error);
        lastChance = attempts === 11 && !(error instanceof ZodError) && !permanent(error);
        if (!(error instanceof ZodError) && !permanent(error) && attempts < 11) {
          await sql`insert into deferred_events(id,raw,headers,attempts,next_attempt,error)
            values(${id},${raw},${json(headers)},${attempts + 1},clock_timestamp()+${delayMs(attempts, error)}*interval '1 ms',${failure})
            on conflict(id) do update set attempts=excluded.attempts,next_attempt=excluded.next_attempt,error=excluded.error
            where deferred_events.attempts<excluded.attempts`.execute(db);
          eventCount.inc({ operation: "consume", outcome: "deferred" });
          return;
        }
      }
    }
    await db.transaction().execute(async (tx) => {
      await lock(tx, "dead-letter", [id]);
      await sql`delete from deferred_events where id=${id}`.execute(tx);
      if ((await sql`select event_id from inbox where event_id=${id}`.execute(tx)).rows.length) return;
      await sql`
        insert into dead_letters (id, raw, headers, error) values (${id}, ${raw}, ${json(headers)}, ${failure})
        on conflict (id) do update set error = excluded.error, replayed_at = null
      `.execute(tx);
      if (lastChance) {
        await sql`insert into deferred_events(id,raw,headers,attempts,next_attempt,error)
          values(${id},${raw},${json(headers)},12,clock_timestamp()+interval '15 minutes',${failure})`.execute(tx);
      }
      await enqueue(tx, deadLettersTopic, id, identifier("dlq"), { id, service, raw, error: failure });
    });
    eventCount.inc({ operation: "consume", outcome: "dead_letter" });
    log("error", "event moved to dead letter queue", { id, service, error: failure });
  }
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}
