import { Injectable } from "@nestjs/common";
import type { Tx } from "../../../packages/configuration/database";
import type { Event } from "../../../packages/contracts";
import type { EventHandler } from "../../../packages/messaging/events.controller";
import { project } from "../repositories/report.repository";

@Injectable()
export class AnalyticsEventsService implements EventHandler {
  async handle(tx: Tx, event: Event) {
    await project(tx, event);
  }
}
