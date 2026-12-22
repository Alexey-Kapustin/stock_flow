import { type Db, identifier, json, lock, type Tx } from "@configuration/database";
import { DATABASE, SERVICE_NAME } from "@configuration/tokens";
import { deadLettersTopic, type Event, envelope } from "@contracts";
import { enqueue } from "@messaging/index";
import { Inject, Injectable } from "@nestjs/common";
import type { KafkaContext } from "@nestjs/microservices";
import { eventCount, log, span } from "@observability";
import { sql } from "kysely";

type Handler = (tx: Tx, event: Event) => Promise<void>;

@Injectable()
export class InboxService {
  constructor(
    @Inject(DATABASE) private readonly db: Db,
    @Inject(SERVICE_NAME) private readonly service: string,
  ) {}

  async consume(context: KafkaContext, handle: Handler) {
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
                if (result.numAffectedRows === 1n) await handle(tx, event);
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
