import type { Tx } from "@configuration/database";
import type { Event } from "@contracts";
import type { EventHandler } from "@messaging/events.controller";
import { reservationUpdate } from "@messaging/reservation";
import { Injectable } from "@nestjs/common";
import { taskProjection } from "@picking/repositories/tasks.repository";
import { projectTask } from "@picking/services/projection";

@Injectable()
export class PickingEventsService implements EventHandler {
  async handle(tx: Tx, event: Event) {
    await projectTask(taskProjection(tx), event, reservationUpdate);
  }
}
