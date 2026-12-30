import { ConfigService } from "@configuration/config.service";
import { type Db, requiredRow } from "@configuration/database";
import { DATABASE, SERVICE_NAME } from "@configuration/tokens";
import { deadLettersTopic, eventsTopic } from "@contracts";
import { publishBatch } from "@messaging/outbox-batch";
import { Inject, Injectable } from "@nestjs/common";
import { outboxAge, stateSize } from "@observability";
import { BackgroundWorker, task } from "@resilience/worker";
import { Kafka, logLevel, Partitioners, type Producer } from "kafkajs";

@Injectable()
export class OutboxService extends BackgroundWorker {
  topicsReady = false;
  private producer?: Producer;
  constructor(
    @Inject(DATABASE) private readonly db: Db,
    @Inject(SERVICE_NAME) private readonly service: string,
    private readonly config: ConfigService,
  ) {
    super();
  }
  protected tasks() {
    const { db, service } = this;
    const kafka = new Kafka({
      clientId: service,
      brokers: this.config.get("KAFKA_BROKERS"),
      connectionTimeout: 2000,
      requestTimeout: 3000,
      retry: { retries: 2 },
      logLevel: logLevel.WARN,
    });
    const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
    this.producer = producer;
    let connected = false;
    const publisher = task("outbox tick", 150, async () => {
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
      await publishBatch(db, producer);
    });
    const metrics = task("outbox metrics", 2000, async () => {
      const row = requiredRow(
        await db.sql<{ count: string; oldest: number; dlq: string; deferred: string }[]>`
      select count(*) as count, coalesce(extract(epoch from (clock_timestamp() - min(created_at))), 0)::float8 as oldest,
        (select count(*) from deferred_events) as deferred,(select count(*) from dead_letters where replayed_at is null) as dlq
      from outbox where published_at is null
    `,
      );
      stateSize.set({ state: "outbox_pending" }, Number(row.count));
      stateSize.set({ state: "dead_letters" }, Number(row.dlq));
      stateSize.set({ state: "deferred_events" }, Number(row.deferred));
      outboxAge.set(row.oldest);
    });
    return [publisher, metrics];
  }
  override async onModuleDestroy() {
    await super.onModuleDestroy();
    await this.producer?.disconnect();
  }
}
