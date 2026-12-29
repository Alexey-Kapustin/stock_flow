import { type Db, identifier, lock, type PgMutation } from "@configuration/database";
import { DATABASE, SERVICE_NAME } from "@configuration/tokens";
import { deadLettersTopic, envelope } from "@contracts";
import { decodeEvent } from "@contracts/events";
import { EventHandler } from "@messaging/event-handler";
import { enqueue } from "@messaging/index";
import { Inject, Injectable } from "@nestjs/common";
import type { KafkaContext } from "@nestjs/microservices";
import { OutboxInbox } from "@nestjs/outbox";
import { eventCount, log, span } from "@observability";
import { delayMs, permanent, retryTransaction } from "@resilience/policy";
import { BackgroundWorker, task } from "@resilience/worker";
import { ZodError } from "zod";

type Delivery = { id: string; raw: string; headers: Record<string, string>; attempts: number };

@Injectable()
export class InboxService extends BackgroundWorker {
  constructor(
    private readonly handler: EventHandler,
    @Inject(DATABASE) private readonly db: Db,
    @Inject(SERVICE_NAME) private readonly service: string,
    private readonly inbox: OutboxInbox,
  ) {
    super();
  }

  protected tasks() {
    return [task("event retry", 250, () => this.retryDue())];
  }

  async retryDue() {
    const [[row]] = await this.db.sql<PgMutation<Delivery>>`
      update deferred_events set next_attempt=now()+interval '30 seconds'
      where id=(select id from deferred_events where next_attempt<=now() order by next_attempt
        limit 1 for update skip locked) returning *
    `;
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
              db.transaction(async (tx) => {
                await this.inbox.processInTransaction(tx, service, id, async () => {
                  if (decoded) await this.handler.handle(tx, decoded);
                });
                if (attempts) {
                  await tx.sql`delete from deferred_events where id=${id}`;
                  await tx.sql`update dead_letters set replayed_at=now() where id=${id} and replayed_at is null`;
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
          await db.sql`insert into deferred_events(id,raw,headers,attempts,next_attempt,error)
            values(${id},${raw},${JSON.stringify(headers)}::jsonb,${attempts + 1},clock_timestamp()+${delayMs(attempts, error)}*interval '1 ms',${failure})
            on conflict(id) do update set attempts=excluded.attempts,next_attempt=excluded.next_attempt,error=excluded.error
            where deferred_events.attempts<excluded.attempts`;
          eventCount.inc({ operation: "consume", outcome: "deferred" });
          return;
        }
      }
    }
    await db.transaction(async (tx) => {
      await lock(tx, "dead-letter", [id]);
      await tx.sql`delete from deferred_events where id=${id}`;
      if ((await tx.sql`select event_id from inbox where event_id=${id}`).length) return;
      await tx.sql`
        insert into dead_letters (id, raw, headers, error) values (${id}, ${raw}, ${JSON.stringify(headers)}::jsonb, ${failure})
        on conflict (id) do update set error = excluded.error, replayed_at = null
      `;
      if (lastChance) {
        await tx.sql`insert into deferred_events(id,raw,headers,attempts,next_attempt,error)
          values(${id},${raw},${JSON.stringify(headers)}::jsonb,12,clock_timestamp()+interval '15 minutes',${failure})`;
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
