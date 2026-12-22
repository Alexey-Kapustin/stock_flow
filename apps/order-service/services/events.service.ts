import { Injectable } from "@nestjs/common";
import type { Event } from "../../../packages/contracts";
import type { Tx } from "../../../packages/configuration/database";
import type { EventHandler } from "../../../packages/messaging/events.controller";
import { orderProjection } from "../repositories/orders.repository";
import { projectOrder } from "./projection";
import { reservationUpdate } from "../../../packages/messaging/reservation";
import { fulfillmentTime } from "../../../packages/observability";

@Injectable()
export class OrderEventsService implements EventHandler {
  async handle(tx: Tx, event: Event) {
    await projectOrder(orderProjection(tx), event, reservationUpdate, (start, end) => {
      fulfillmentTime.observe(Math.max(0, (Date.parse(end) - start.getTime()) / 1000));
    });
  }
}
