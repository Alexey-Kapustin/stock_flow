import type { Tx } from "@configuration/database";
import type { Event } from "@contracts";
import type { EventHandler } from "@messaging/event-handler";
import { reservationUpdate } from "@messaging/reservation";
import { Injectable } from "@nestjs/common";
import { fulfillmentTime } from "@observability";
import { orderProjection } from "@order/repositories/orders.repository";
import { projectOrder } from "@order/services/projection";
import { sql } from "kysely";

@Injectable()
export class OrderEventsService implements EventHandler {
  async handle(tx: Tx, event: Event) {
    await projectOrder(orderProjection(tx), event, reservationUpdate, (start, end) => {
      fulfillmentTime.observe(Math.max(0, (Date.parse(end) - start.getTime()) / 1000));
    });
    if (event.type.startsWith("inventory.reservation.")) {
      await sql`delete from reserve_jobs j using orders o where j.order_id=o.id and o.id=${event.correlationId}
        and o.merchant=${event.merchantId} and o.warehouse is not null and j.next_attempt='infinity'
        and o.status<>'MANUAL_REVIEW'`.execute(tx);
    }
  }
}
