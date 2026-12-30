import { internal } from "@configuration/http";
import { id, reservation } from "@contracts";
import type { ProfileUpdate } from "@contracts/customers";
import { type OptionsRequest, optionsResult } from "@contracts/delivery";
import { allocationResult, planResult, reserveResult } from "@contracts/responses";
import { Injectable } from "@nestjs/common";
import { log, span } from "@observability";
import type { Dependencies } from "@order/services/types";
import { z } from "zod";

@Injectable()
export class OrderClient implements Dependencies {
  deliveryOptions(merchant: string, key: string, body: OptionsRequest) {
    return internal(optionsResult, "logistics", "/internal/logistics/options", merchant, "orders", { key, body });
  }
  projectCustomer(merchant: string, key: string, body: ProfileUpdate) {
    return internal(z.object({ customerId: id }), "customers", "/internal/customers/project", merchant, "orders", {
      key,
      body,
    });
  }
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
  retryLog: Dependencies["retryLog"] = (orderId, error) => log("error", "reservation step failed", { orderId, error });
}
