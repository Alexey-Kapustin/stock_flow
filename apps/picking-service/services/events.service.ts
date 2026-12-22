import { Injectable } from "@nestjs/common";
import type { Tx } from "../../../packages/configuration/database";
import type { Event } from "../../../packages/contracts";
import type { EventHandler } from "../../../packages/messaging/events.controller";
import { reservationUpdate } from "../../../packages/messaging/reservation";
import { taskProjection } from "../repositories/tasks.repository";
import { projectTask } from "./projection";

@Injectable()
export class PickingEventsService implements EventHandler {
  async handle(tx: Tx, event: Event) {
    await projectTask(taskProjection(tx), event, reservationUpdate);
  }
}
