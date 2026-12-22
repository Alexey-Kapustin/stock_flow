import { project } from "@analytics/repositories/report.repository";
import type { Tx } from "@configuration/database";
import type { Event } from "@contracts";
import type { EventHandler } from "@messaging/events.controller";
import { Injectable } from "@nestjs/common";

@Injectable()
export class AnalyticsEventsService implements EventHandler {
  async handle(tx: Tx, event: Event) {
    await project(tx, event);
  }
}
