import { type Db, requiredRow } from "@configuration/database";
import { DATABASE, SERVICE_NAME } from "@configuration/tokens";
import { deadLettersTopic, type Envelope, eventsTopic } from "@contracts";
import type { DeadLetter } from "@contracts/events";
import { periodic } from "@messaging/index";
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { eventCount, outboxAge, span, stateSize, traceHeaders } from "@observability";
import { Kafka, logLevel, Partitioners } from "kafkajs";
import { sql } from "kysely";

type OutboxRow = {
  position: string;
  topic: string;
  message_key: string;
  payload: Envelope | DeadLetter;
  headers: Record<string, string>;
};

@Injectable()
export class OutboxService implements OnApplicationBootstrap, OnModuleDestroy {
  topicsReady = false;
  private stop?: () => Promise<void>;
  constructor(
    @Inject(DATABASE) private readonly db: Db,
    @Inject(SERVICE_NAME) private readonly service: string,
  ) {}
  onApplicationBootstrap() {
    const { db, service } = this;
    const kafka = new Kafka({
      clientId: service,
      brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
      connectionTimeout: 2000,
      requestTimeout: 3000,
      retry: { retries: 2 },
      logLevel: logLevel.WARN,
    });
    const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
    let connected = false;
    const sendPending = async () => {
      if (!this.topicsReady) {
        const admin = kafka.admin();
        try {
          await admin.connect();
          await admin.createTopics({
            topics: [eventsTopic, deadLettersTopic].map((topic) => ({
              topic,
              numPartitions: 3,
              replicationFactor: 1,
            })),
          });
          this.topicsReady = true;
        } finally {
          await admin.disconnect();
        }
      }
      if (!connected) {
        await producer.connect();
        connected = true;
      }
      return db.transaction().execute(async (tx) => {
        if (
          !requiredRow(
            await sql<{
              locked: boolean;
            }>`select pg_try_advisory_xact_lock(hashtext(current_schema()), 109) as locked`.execute(tx),
          ).locked
        ) {
          return false;
        }
        const {
          rows: [row],
        } = await sql<OutboxRow>`
        select position, topic, message_key, payload, headers from outbox
        where published_at is null order by position limit 1
      `.execute(tx);
        if (!row) return false;
        await span(
          "kafka.publish",
          async () => {
            await producer.send({
              topic: row.topic,
              acks: -1,
              messages: [{ key: row.message_key, value: JSON.stringify(row.payload), headers: traceHeaders() }],
            });
          },
          row.headers,
        );
        await sql`update outbox set published_at = clock_timestamp() where position = ${row.position}`.execute(tx);
        eventCount.inc({ operation: "publish", outcome: "success" });
        return true;
      });
    };

    const publisher = periodic("outbox tick failed", 150, async () => {
      for (let i = 0; i < 50; i++) {
        if (!(await sendPending())) return;
      }
    });
    const metrics = periodic("outbox metrics failed", 2000, async () => {
      const row = requiredRow(
        await sql<{ count: string; oldest: number; dlq: string }>`
      select count(*) as count, coalesce(extract(epoch from (clock_timestamp() - min(created_at))), 0)::float8 as oldest,
        (select count(*) from dead_letters where replayed_at is null) as dlq
      from outbox where published_at is null
    `.execute(db),
      );
      stateSize.set({ state: "outbox_pending" }, Number(row.count));
      stateSize.set({ state: "dead_letters" }, Number(row.dlq));
      outboxAge.set(row.oldest);
    });
    this.stop = async () => {
      await Promise.all([publisher(), metrics()]);
      await producer.disconnect();
    };
  }
  async onModuleDestroy() {
    await this.stop?.();
  }
}
