import { internal } from "@configuration/http";
import { reservation } from "@contracts";
import { allocationResult, planResult, reserveResult } from "@contracts/responses";
import { Injectable } from "@nestjs/common";
import { log, span } from "@observability";
import type { Dependencies } from "@order/services/types";

@Injectable()
export class OrderClient implements Dependencies {
  cancel: Dependencies["cancel"] = (who, orderId, key) =>
    internal(reservation, "inventory", `/internal/reservations/${orderId}/actions`, who.merchant, who.actor, {
      key,
      body: { type: "cancel" },
    });
  propose: Dependencies["propose"] = (job, body) =>
    internal(allocationResult, "allocation", "/internal/plans", job.merchant, "order-worker", {
      key: job.orderId,
      body,
    });
  settle: Dependencies["settle"] = (who, body) =>
    internal(planResult, "inventory", "/internal/plans", who.merchant, who.actor, { key: body.planId, body });
  reserve: Dependencies["reserve"] = (job, body) =>
    span(
      "order.reserve",
      () =>
        internal(reserveResult, "inventory", "/internal/reserve", job.merchant, "order-worker", {
          key: body.orderId,
          body,
        }),
      job.headers,
    );
  retryLog: Dependencies["retryLog"] = (orderId, error) =>
    log("error", "reserve command will be retried", { orderId, error });
}
