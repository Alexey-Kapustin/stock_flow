import { Injectable } from "@nestjs/common";
import { internal } from "../../../packages/configuration/http";
import { log, span } from "../../../packages/observability";
import type { Dependencies } from "../services/types";

@Injectable()
export class OrderClient implements Dependencies {
  cancel: Dependencies["cancel"] = (who, orderId, key) =>
    internal("inventory", `/internal/reservations/${orderId}/actions`, who.merchant, who.actor, {
      key,
      body: { type: "cancel" },
    });
  propose: Dependencies["propose"] = (job, body) =>
    internal("allocation", "/internal/plans", job.merchant, "order-worker", { key: job.orderId, body });
  settle: Dependencies["settle"] = (who, body) =>
    internal("inventory", "/internal/plans", who.merchant, who.actor, { key: body.planId, body });
  reserve: Dependencies["reserve"] = (job, body) =>
    span(
      "order.reserve",
      () => internal("inventory", "/internal/reserve", job.merchant, "order-worker", { key: body.orderId, body }),
      job.headers,
    );
  retryLog: Dependencies["retryLog"] = (orderId, error) =>
    log("error", "reserve command will be retried", { orderId, error: String(error) });
}
