import { AnalyticsRepository } from "@analytics/repositories/report.repository";
import type { Tx } from "@configuration/database";
import type { Event } from "@contracts";
import type { EventHandler } from "@messaging/event-handler";
import { Inject, Injectable } from "@nestjs/common";

@Injectable()
export class AnalyticsEventsService implements EventHandler {
  constructor(@Inject(AnalyticsRepository) private readonly repository: AnalyticsRepository) {}

  async handle(tx: Tx, event: Event) {
    if (
      event.type !== "order.plan.ready.v1" &&
      event.type !== "order.status.changed.v1" &&
      event.type !== "order.created.v1" &&
      event.type !== "order.rejected.v1"
    )
      return;
    const status = event.type === "order.plan.ready.v1" ? "RESERVED" : event.data.status;
    await this.repository.saveStatus(tx, event, status);
  }
}
