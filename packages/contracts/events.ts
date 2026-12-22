import { type Envelope, id, orderStatuses, readyPlan, reservation, reservationStates } from "@contracts";
import { returnedStock, shipment, transferCommand } from "@contracts/network";
import { z } from "zod";

const changes = [
  "created",
  "picking",
  "picked",
  "scanned",
  "shortage",
  "replacement",
  "packed",
  "shipped",
  "cancelling",
  "cancelled",
  "expired",
] as const;
export type ReservationChange = (typeof changes)[number];
const reservationEvents = changes.flatMap((change) => [
  `inventory.reservation.${change}.v1` as const,
  `inventory.hold.${change}.v1` as const,
]);

const message = z.discriminatedUnion("type", [
  z.object({ type: z.literal(reservationEvents), data: reservation.extend({ operationId: id.optional() }) }),
  z.object({ type: z.literal("inventory.transfer.v1"), data: transferCommand }),
  z.object({
    type: z.literal(["inventory.return.received.v1", "inventory.return.inspected.v1"]),
    data: returnedStock.extend({ operationId: id }),
  }),
  z.object({ type: z.literal("inventory.receipt.posted.v1"), data: z.object({ warehouseId: id }) }),
  z.object({
    type: z.literal("inventory.putaway.completed.v1"),
    data: z.object({ warehouseId: id, complete: z.boolean() }),
  }),
  z.object({
    type: z.literal("inventory.recount.completed.v1"),
    data: z.object({ found: z.int().nonnegative(), expected: z.int().positive() }),
  }),
  z.object({
    type: z.literal("order.created.v1"),
    data: z.object({ orderId: id, externalOrderId: id, status: z.literal("PENDING"), statusUrl: z.string() }),
  }),
  z.object({
    type: z.literal("order.rejected.v1"),
    data: z.object({ status: z.enum(["REJECTED", "MANUAL_REVIEW"]), reason: z.string() }),
  }),
  z.object({ type: z.literal("order.plan.ready.v1"), data: readyPlan }),
  z.object({ type: z.literal("order.status.changed.v1"), data: z.object({ orderId: id, status: orderStatuses }) }),
  z.object({ type: z.literal("shipping.tracking.v1"), data: shipment }),
  z.object({
    type: z.literal("fulfillment.task.changed.v1"),
    data: z.object({ taskId: id, shipmentId: id, state: reservationStates }),
  }),
]);

export type EventMessage = z.infer<typeof message>;
export type NewEvent = Omit<Envelope, "type" | "data" | "eventId" | "occurredAt"> & EventMessage;
export type Event = NewEvent & { eventId: string; occurredAt: string };
export type DeadLetter = { id: string; service: string; raw: string; error: string };

// Consumers acknowledge newer event types without passing unrecognised data to a handler.
const supported = new Set<string>(message.options.flatMap((option) => [...option.shape.type.values]));
export function decodeEvent(input: Envelope): Event | undefined {
  if (!supported.has(input.type)) return;
  return { ...input, ...message.parse(input) };
}
