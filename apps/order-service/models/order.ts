import type { z } from "zod";
import { type order } from "../../../packages/contracts";

export type OrderInput = z.infer<typeof order>;
export const accepted = (orderId: string, externalOrderId: string) => ({
  orderId,
  externalOrderId,
  status: "PENDING" as const,
  statusUrl: `/v1/orders/${orderId}`,
});
