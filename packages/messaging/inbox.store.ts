import type { Db, PgMutation, Tx } from "@configuration/database";
import { DATABASE, SERVICE_NAME } from "@configuration/tokens";
import { Inject, Injectable } from "@nestjs/common";
import { type OutboxInboxStore, OutboxStorage, OutboxTransactionRequiredError } from "@nestjs/outbox";

// Each service owns a separate schema and has a single Kafka consumer group.
// Keep the original event_id key, including every delivery recorded before the upgrade.
@Injectable()
export class InboxStore implements OutboxInboxStore<Tx> {
  constructor(
    @Inject(DATABASE) private readonly db: Db,
    @Inject(SERVICE_NAME) private readonly service: string,
    storage: OutboxStorage,
  ) {
    storage.registerSource({ inbox: this });
  }
  private checkConsumer(consumer: string) {
    if (consumer !== this.service) throw new Error("Inbox belongs to another service");
  }
  async recordInbox(tx: Tx | undefined, consumer: string, messageId: string) {
    this.checkConsumer(consumer);
    if (tx && !tx.queryRunner?.isTransactionActive)
      throw new OutboxTransactionRequiredError("Expected an active TypeORM transaction");
    const rows = await (tx ?? this.db).sql<{ event_id: string }[]>`
      insert into inbox(event_id) values (${messageId}) on conflict do nothing returning event_id`;
    return rows.length === 1;
  }
  async hasInbox(consumer: string, messageId: string) {
    this.checkConsumer(consumer);
    const rows = await this.db.sql`select 1 from inbox where event_id=${messageId}`;
    return rows.length > 0;
  }
  async pruneInbox(before: number) {
    const [, count] = await this.db.sql<PgMutation>`delete from inbox where received_at < ${new Date(before)}`;
    return count;
  }
}
