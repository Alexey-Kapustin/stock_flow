import type { Db, Tx } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { Event, OrderStatus } from "@contracts";
import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";

@Injectable()
export class AnalyticsRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  async saveStatus(tx: Tx, event: Event, status: OrderStatus) {
    await sql`insert into order_report values (${event.merchantId},${event.aggregateId},${status},
    ${event.aggregateVersion},${event.occurredAt}) on conflict (merchant,id) do update set
    status=excluded.status,version=excluded.version,updated=excluded.updated where order_report.version<excluded.version`.execute(
      tx,
    );
  }

  async orders(merchant: string) {
    return (
      await sql<{
        status: OrderStatus;
        orders: number;
        lastEvent: Date;
      }>`select status,count(*)::int as orders,max(updated) as "lastEvent"
    from order_report where merchant=${merchant} group by status order by status`.execute(this.db)
    ).rows;
  }
}
