import { type Db, identifier, json, lock } from "@configuration/database";
import { DATABASE, SERVICE_NAME } from "@configuration/tokens";
import { deadLettersTopic, envelope } from "@contracts";
import { decodeEvent } from "@contracts/events";
import { EventHandler } from "@messaging/event-handler";
import { enqueue } from "@messaging/index";
import { Inject, Injectable } from "@nestjs/common";
import type { KafkaContext } from "@nestjs/microservices";
import { eventCount, log, span } from "@observability";
import { sql } from "kysely";

@Injectable()
export class InboxService {
  constructor(
    @Inject(EventHandler) private readonly handler: EventHandler,
    @Inject(DATABASE) private readonly db: Db,
    @Inject(SERVICE_NAME) private readonly service: string,
  ) {}

  async consume(context: KafkaContext) {
    const { db, service } = this;
    const message = context.getMessage();
    const raw = message.value?.toString() ?? "";
    const headers = Object.fromEntries(
      Object.entries(message.headers ?? {}).map(([key, value]) => [key, String(value)]),
    );
    const offset = `offset-${context.getPartition()}-${message.offset}`;
    const heartbeat = context.getHeartbeat();
    const validation = envelope.safeParse(safeJson(raw));
    let failure = "INVALID_EVENT";
    if (validation.success) {
      const event = validation.data;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          await span(
            `consume ${event.type}`,
            () =>
              db.transaction().execute(async (tx) => {
                const result = await sql`
                  insert into inbox values (${event.eventId}, now()) on conflict do nothing
                `.execute(tx);
                if (result.numAffectedRows === 1n) {
                  const decoded = decodeEvent(event);
                  if (decoded) await this.handler.handle(tx, decoded);
                }
              }),
            headers,
          );
          eventCount.inc({ operation: "consume", outcome: "success" });
          return;
        } catch (error) {
          failure = String(error);
          await heartbeat();
          await Bun.sleep(200 * 2 ** attempt);
        }
      }
    }
    const id = validation.success ? validation.data.eventId : offset;
    await db.transaction().execute(async (tx) => {
      await lock(tx, "dead-letter", [id]);
      await sql`
        insert into dead_letters (id, raw, headers, error) values (${id}, ${raw}, ${json(headers)}, ${failure})
        on conflict (id) do update set error = excluded.error, replayed_at = null
      `.execute(tx);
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
