import { id, orderStatuses, proposal, reservation } from "@contracts";
import { dimensions, type WarehouseLayout } from "@contracts/layout";
import { shipment } from "@contracts/network";
import { z } from "zod";

export const product = z.object({
  sku: id,
  barcode: id,
  weight: z.int().positive(),
  width: z.int().positive(),
  depth: z.int().positive(),
  height: z.int().positive(),
  volume: z.int().positive(),
});
export type Product = z.infer<typeof product>;

export const storageCell = z.object({
  location: id,
  maxWeight: z.int().positive(),
  maxVolume: z.int().positive(),
  dimensions: dimensions.optional(),
  x: z.int(),
  y: z.int(),
});
export type StorageCell = z.infer<typeof storageCell>;
export type WarehouseLocation = WarehouseLayout["locations"][number];

export const operation = z.object({
  operationId: id,
  kind: z.enum(["SHIP", "RESTOCK", "WRITE_OFF"]),
  quantity: z.int().positive(),
});
export type Operation = z.infer<typeof operation>;
export const operationResult = z.object({ operationId: id });
export type OperationResult = z.infer<typeof operationResult>;

export const receiveResult = z.object({ receiptId: id, status: z.literal("RECEIVED") });
export const putawayResult = z.object({ receiptId: id, status: z.enum(["PLACED", "PARTIALLY_PLACED"]) });
export type ReceiveResult = z.infer<typeof receiveResult>;
export type PutawayResult = z.infer<typeof putawayResult>;

export const allocationResult = z.object({
  proposal: proposal.nullable(),
  reason: z.enum(["DELIVERY_UNAVAILABLE", "INSUFFICIENT_STOCK"]).optional(),
});
export const reserveResult = z.discriminatedUnion("status", [
  z.object({ status: z.literal("RESERVED"), reservation }),
  z.object({ status: z.literal("REJECTED"), reason: z.string() }),
]);
export const planResult = z.object({ expired: z.boolean(), reservations: z.array(reservation) });
export type AllocationResult = z.infer<typeof allocationResult>;
export type ReserveResult = z.infer<typeof reserveResult>;
export type PlanResult = z.infer<typeof planResult>;

export const orderSummary = z.object({ planId: id.optional(), status: orderStatuses });
export const shipmentResult = z.union([shipment, reservation.extend({ shipmentId: id })]);
export type ShipmentResult = z.infer<typeof shipmentResult>;
