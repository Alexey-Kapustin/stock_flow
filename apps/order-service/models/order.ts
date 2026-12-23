import type { order } from "@contracts";
import type { EventMessage, NewEvent } from "@contracts/events";
import type { z } from "zod";

export type OrderInput = z.infer<typeof order>;
export const accepted = (orderId: string, externalOrderId: string) => ({
  orderId,
  externalOrderId,
  status: "PENDING" as const,
  statusUrl: `/v1/orders/${orderId}`,
});

type OrderMessage = Extract<EventMessage, { type: `order.${string}` }>;
type OrderContext = { merchant: string; orderId: string; version: number; causationId: string };

export function orderEvent({ merchant, orderId, version, causationId }: OrderContext, message: OrderMessage): NewEvent {
  return {
    ...message,
    merchantId: merchant,
    aggregateId: orderId,
    aggregateVersion: version + 1,
    correlationId: orderId,
    causationId,
  };
}
