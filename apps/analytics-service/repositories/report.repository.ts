import { OrderReportEntity } from "@analytics/entities/order-report.entity";
import type { Db, Tx } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { Event, OrderStatus } from "@contracts";
import { Inject, Injectable } from "@nestjs/common";

@Injectable()
export class AnalyticsRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  async saveStatus(tx: Tx, event: Event, status: OrderStatus) {
    await tx.sql`insert into order_report values (${event.merchantId},${event.aggregateId},${status},
    ${event.aggregateVersion},${event.occurredAt}) on conflict (merchant,id) do update set
    status=excluded.status,version=excluded.version,updated=excluded.updated where order_report.version<excluded.version`;
  }

  orders(merchant: string) {
    return this.db
      .getRepository(OrderReportEntity)
      .createQueryBuilder("report")
      .select("report.status", "status")
      .addSelect("count(*)::int", "orders")
      .addSelect("max(report.updated)", "lastEvent")
      .where("report.merchant = :merchant", { merchant })
      .groupBy("report.status")
      .orderBy("report.status")
      .getRawMany<{ status: OrderStatus; orders: number; lastEvent: Date }>();
  }
}
