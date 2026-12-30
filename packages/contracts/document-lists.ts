import { id, receipt, warehouseOrigin } from "@contracts";
import { returnRequest, shipment, transfer } from "@contracts/network";
import { nextCursor, page } from "@contracts/pagination";
import { z } from "zod";

export const shipmentQuery = z.strictObject({
  ...page,
  orderId: id.optional(),
  warehouseId: id.optional(),
  status: shipment.shape.status.optional(),
  trackingNumber: id.optional(),
  shipmentId: id.optional(),
});
export const shipmentList = z.object({ shipments: shipment.array(), nextCursor });

export const returnDocument = returnRequest.extend({
  returnId: id,
  warehouseId: id,
  orderId: id,
  items: shipment.shape.lines,
  status: z.enum(["PENDING", "QUARANTINE", "RESTOCK", "WRITE_OFF"]),
});
export const returnQuery = z.strictObject({
  ...page,
  orderId: id.optional(),
  shipmentId: id.optional(),
  warehouseId: id.optional(),
  returnId: id.optional(),
  sku: id.optional(),
  status: returnDocument.shape.status.optional(),
});
export const returnList = z.object({ returns: returnDocument.array(), nextCursor });

export const invoiceQuery = z.strictObject({
  ...page,
  orderId: id.optional(),
  closed: z
    .enum(["true", "false"])
    .transform((s) => s === "true")
    .optional(),
});
export const invoiceRow = z.object({
  invoiceId: id,
  orderId: id,
  closed: z.boolean(),
  currency: z.literal("RUB"),
  total: z.int().nonnegative(),
  lineCount: z.int().nonnegative(),
});
export const invoiceList = z.object({ invoices: invoiceRow.array(), nextCursor });

const receiptStatus = z.enum(["PENDING", "RECEIVED", "PARTIALLY_PLACED", "PLACED"]);
export const receiptQuery = z.strictObject({
  ...page,
  warehouseId: id.optional(),
  receiptId: id.optional(),
  supplierDocument: id.optional(),
  status: receiptStatus.optional(),
  sku: id.optional(),
  lot: id.optional(),
});
export const receiptRow = z.object({
  receiptId: id,
  warehouseId: id,
  supplierDocument: id,
  status: receiptStatus,
  expectedQuantity: z.int().nonnegative(),
  quantity: z.int().nonnegative(),
  damaged: z.int().nonnegative(),
});
export const receiptList = z.object({ receipts: receiptRow.array(), nextCursor });
export const receiptRemaining = z.object({ sku: id, lot: id, remaining: z.int().nonnegative() });
export const receiptDetail = receiptRow.extend({
  items: receipt.shape.items.element
    .safeExtend({
      expectedQuantity: z.int().nonnegative(),
      placed: z.int().nonnegative().nullable(),
      remaining: z.int().nonnegative().nullable(),
    })
    .array(),
});

export const transferDocument = transfer.safeExtend({
  transferId: id,
  received: z.int().nonnegative(),
  inTransit: z.int().nonnegative(),
});
export const transferRow = transferDocument.safeExtend({
  direction: z.enum(["INBOUND", "OUTBOUND"]),
  status: z.enum(["IN_TRANSIT", "PARTIALLY_RECEIVED", "RECEIVED"]),
  receiptIds: id.array(),
});
export const transferQuery = z.strictObject({
  ...page,
  transferId: id.optional(),
  from: id.optional(),
  to: id.optional(),
  direction: transferRow.shape.direction.optional(),
  status: transferRow.shape.status.optional(),
  sku: id.optional(),
  lot: id.optional(),
});
export const transferList = z.object({ transfers: transferRow.array(), nextCursor });
export const transferTarget = warehouseOrigin.pick({ warehouseId: true, name: true, cityId: true });
