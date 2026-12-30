import { id, item, quantity, scan } from "@contracts/index";
import { dimensions } from "@contracts/layout";
import { z } from "zod";

export const transfer = z
  .strictObject({
    from: id,
    to: id,
    location: id,
    sku: id,
    lot: id,
    quantity,
  })
  .refine((value) => value.from !== value.to, "Two different warehouses required");
export const arrival = z.strictObject({ quantity });
export const tracking = z.strictObject({
  eventId: id,
  carrier: z.literal("virtual-carrier"),
  status: z.enum(["IN_TRANSIT", "DELIVERED"]),
});
export const returnRequest = z.strictObject({ shipmentId: id, ...item.shape });
export const inspection = z.strictObject({ decision: z.enum(["RESTOCK", "WRITE_OFF"]) });
export const sync = z.strictObject({
  assignmentVersion: z.number().int().positive(),
  scans: z
    .array(scan.extend({ sequence: z.number().int().positive() }))
    .min(1)
    .max(100),
});
export type Transfer = z.infer<typeof transfer>;
export type Tracking = z.infer<typeof tracking>;
export type ReturnRequest = z.infer<typeof returnRequest>;
export type Decision = z.infer<typeof inspection>["decision"];
export type Sync = z.infer<typeof sync>;
export const shipment = z.object({
  reservationId: id,
  shipmentId: id,
  orderId: id,
  warehouseId: id,
  carrier: id,
  status: z.union([z.literal("SHIPPED"), tracking.shape.status]),
  trackingNumber: id,
  lines: z.array(item.extend({ lot: id, location: id })),
});
export type Shipment = z.infer<typeof shipment>;
export const returnedStock = z.strictObject({
  returnId: id,
  orderId: id,
  warehouseId: id,
  items: z.array(z.strictObject({ sku: id, lot: id, quantity, location: id })).min(1),
  action: z.enum(["QUARANTINE", "RESTOCK", "WRITE_OFF"]),
});
export type ReturnedStock = z.infer<typeof returnedStock>;
export const transferCommand = transfer.safeExtend({
  transferId: id,
  action: z.enum(["SEND", "RECEIVE"]),
  offset: z.number().int().nonnegative(),
});
export type TransferCommand = z.infer<typeof transferCommand>;

export const storageLimit = z.object({
  location: id,
  maxWeight: z.number().positive(),
  maxVolume: z.number().positive(),
  dimensions: dimensions.optional(),
  skus: z.record(
    id,
    z.object({ weight: z.number().positive(), volume: z.number().positive(), dimensions: dimensions.optional() }),
  ),
});

export type StorageLimit = z.infer<typeof storageLimit>;
