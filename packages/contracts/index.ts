import { z } from "zod";
import { roleNames } from "./access";

export { demoWarehouses, type Role, warehouseId } from "./access";

export const roles = z.enum(roleNames);
export const id = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
export const quantity = z.number().int().min(1).max(1_000_000);
const timestamp = z.iso.datetime({ offset: true });
export const receivingLocation = "RECEIVING";
export const quarantineLocation = "Q-01";
export const shippingLocation = "DOCK-2";
export const item = z.strictObject({ sku: id, quantity });
const stockItem = item.extend({ lot: id });
export const receipt = z
  .strictObject({
    warehouseId: id,
    supplierDocument: id,
    items: z
      .array(
        stockItem
          .extend({
            quantity: quantity.or(z.literal(0)),
            expectedQuantity: quantity.optional(),
            damaged: quantity.or(z.literal(0)).default(0),
            expiresAt: timestamp.optional(),
          })
          .refine(
            (line) => line.damaged <= line.quantity && (line.quantity > 0 || line.expectedQuantity !== undefined),
            "Quantity and quality counts do not match the supplier document",
          ),
      )
      .min(1)
      .max(100),
  })
  .refine(
    (value) => new Set(value.items.map((line) => JSON.stringify([line.sku, line.lot]))).size === value.items.length,
    "Duplicate SKU and lot",
  );
export const putaway = z.strictObject({
  items: z
    .array(stockItem.extend({ location: id }))
    .min(1)
    .max(100),
});
export const order = z
  .strictObject({
    externalOrderId: id,
    warehouseId: id.optional(),
    destination: z.strictObject({ city: z.string().trim().min(1).max(120), pickupPointId: id.optional() }).optional(),
    allowSplit: z.boolean().optional(),
    shipBy: timestamp.optional(),
    items: z.array(item).min(1).max(100),
  })
  .refine((value) => new Set(value.items.map((line) => line.sku)).size === value.items.length, "Duplicate order SKU");
export const scan = z.strictObject({
  scanId: id,
  lineId: id,
  barcode: id,
  location: id,
  quantity,
});
export const shortage = z.strictObject({ lineId: id, quantity });
export const claim = z.strictObject({ tote: id, offline: z.boolean().optional() });
export const pack = z.strictObject({ station: z.literal(shippingLocation) });
export const dispatch = z.strictObject({ carrier: z.literal("virtual-carrier") });
export const empty = z.strictObject({});
export const stockStates = [
  "RECEIVING",
  "QUARANTINE",
  "AVAILABLE",
  "RESERVED",
  "PICKED",
  "PACKED",
  "DISPUTED",
  "IN_TRANSIT",
] as const;
export type StockState = (typeof stockStates)[number];
export const reservationStates = z.enum([
  "ACTIVE",
  "PICKING",
  "PICKED",
  "PACKED",
  "SHIPPED",
  "EXPIRED",
  "EXCEPTION",
  "CANCELLING",
  "CANCELLED",
]);
export type ReservationState = z.infer<typeof reservationStates>;

export const reservationLine = stockItem.extend({
  lineId: id,
  location: id,
  picked: z.number().int().nonnegative(),
  disputed: z.number().int().nonnegative(),
});
export const reservation = z.object({
  reservationId: id,
  parentId: id.optional(),
  planId: id.optional(),
  orderId: id,
  warehouseId: id,
  expiresAt: timestamp,
  state: reservationStates,
  version: z.number().int().positive(),
  lines: z.array(reservationLine),
  offline: z.boolean().optional(),
  worker: id.nullable(),
  tote: id.nullable(),
  carrier: id.nullable(),
});
export type Reservation = z.infer<typeof reservation>;
export type ReservationLine = z.infer<typeof reservationLine>;
export const fulfillmentAction = z.discriminatedUnion("type", [
  claim.extend({ type: z.literal("claim") }),
  scan.extend({ type: z.literal("scan") }),
  shortage.extend({ type: z.literal("shortage") }),
  pack.extend({ type: z.literal("pack") }),
  dispatch.extend({ type: z.literal("dispatch") }),
  z.strictObject({ type: z.literal("cancel") }),
  z.strictObject({ type: z.literal("return") }),
  z.strictObject({ type: z.literal("replace") }),
]);
export type FulfillmentAction = z.infer<typeof fulfillmentAction>;

const metadata = z.object({
  aggregateId: id,
  aggregateVersion: z.int().positive(),
  correlationId: id,
  causationId: id,
  merchantId: id,
});
export const envelope = metadata.extend({
  eventId: id,
  occurredAt: timestamp,
  type: z.string().regex(/^[a-z.]+\.v1$/),
  data: z.json(),
});
export type Envelope = z.infer<typeof envelope>;
export type { Event, NewEvent } from "@contracts/events";
export const eventsTopic = "stockflow.events.v1";
export const deadLettersTopic = "stockflow.events.dlq.v1";

export const receiptCommand = z.strictObject({ receiptId: id, receipt });
export const putawayCommand = z.strictObject({
  receiptId: id,
  warehouseId: id,
  items: putaway.shape.items,
});
export const reserveCommand = z.strictObject({
  orderId: id,
  warehouseId: id,
  items: order.shape.items,
  allocation: z.strictObject({ parentId: id, planId: id }).optional(),
});
export const planCommand = z.strictObject({
  orderId: id,
  planId: id,
  action: z.enum(["confirm", "rollback", "cancel"]),
  parts: z.array(id).min(1),
});
export const readyPlan = z.object({ planId: id, reservations: z.array(reservation).min(1) });
export const shippingRate = z.object({
  warehouseId: id,
  cost: z.int().nonnegative(),
  dispatchMinutes: z.int().nonnegative(),
  distanceKm: z.int().nonnegative(),
});
export type ShippingRate = z.infer<typeof shippingRate>;
export const availability = z.object({ warehouseId: id, sku: id, quantity: z.int().nonnegative() });
export type Availability = z.infer<typeof availability>;

export const pickingTaskId = (orderId: string) => `TSK-${orderId}`;
export const shipmentId = (orderId: string) => `SHP-${orderId}`;
export const orderStatus = (state: ReservationState) => (state === "ACTIVE" ? "RESERVED" : state);

export const orderStatuses = z.enum([
  "PENDING",
  "REJECTED",
  "ALLOCATING",
  "MANUAL_REVIEW",
  "FULFILLING",
  "PARTIALLY_SHIPPED",
  "DELIVERED",
  ...reservationStates.options.map(orderStatus),
]);
export type OrderStatus = z.infer<typeof orderStatuses>;

export type Demand = z.infer<typeof item>;
export const proposal = z.object({
  cost: z.int().nonnegative(),
  parts: z.array(z.object({ warehouseId: id, items: order.shape.items })).min(1),
});
export type Proposal = z.infer<typeof proposal>;
export type PlanCommand = z.infer<typeof planCommand>;
export type ReserveCommand = z.infer<typeof reserveCommand>;
export const allocationRequest = z.strictObject({
  items: order.shape.items,
  allowSplit: order.shape.allowSplit,
  shipBy: order.shape.shipBy,
  destination: order.shape.destination,
});
export type AllocationRequest = z.infer<typeof allocationRequest>;
