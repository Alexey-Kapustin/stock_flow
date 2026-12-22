import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import type { Db, Tx } from "../../../packages/configuration/database";
import { DATABASE } from "../../../packages/configuration/tokens";
import type { Event } from "../../../packages/contracts";

export async function project(tx: Tx, event: Event) {
  if (!event.type.startsWith("order.")) return;
  const status = event.type === "order.plan.ready.v1" ? "RESERVED" : (event.data as { status: string }).status;
  if (!status) return;
  await sql`insert into order_report values (${event.merchantId},${event.aggregateId},${status},
    ${event.aggregateVersion},${event.occurredAt}) on conflict (merchant,id) do update set
    status=excluded.status,version=excluded.version,updated=excluded.updated where order_report.version<excluded.version`.execute(
    tx,
  );
}
@Injectable()
export class AnalyticsRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}
  async orders(merchant: string) {
    return (
      await sql`select status,count(*)::int as orders,max(updated) as "lastEvent"
    from order_report where merchant=${merchant} group by status order by status`.execute(this.db)
    ).rows;
  }
}
