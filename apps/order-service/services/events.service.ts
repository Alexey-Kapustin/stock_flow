import type { Tx } from "@configuration/database";
import type { Event } from "@contracts";
import type { EventHandler } from "@messaging/events.controller";
import { reservationUpdate } from "@messaging/reservation";
import { Injectable } from "@nestjs/common";
import { fulfillmentTime } from "@observability";
import { orderProjection } from "@order/repositories/orders.repository";
import { projectOrder } from "@order/services/projection";

@Injectable()
export class OrderEventsService implements EventHandler {
  async handle(tx: Tx, event: Event) {
    await projectOrder(orderProjection(tx), event, reservationUpdate, (start, end) => {
      fulfillmentTime.observe(Math.max(0, (Date.parse(end) - start.getTime()) / 1000));
    });
  }
}
