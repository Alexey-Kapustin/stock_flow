import { id, item, order, orderStatuses, proposal, reservationStates } from "@contracts";
import { pointType, recipientDetails } from "@contracts/delivery";
import { nextCursor, page, period, validPeriod } from "@contracts/pagination";
import { timestamp } from "@contracts/primitives";
import { z } from "zod";

const deliveryType = z.enum(["COURIER", ...pointType.options]);
export const orderQuery = z
  .strictObject({
    ...page,
    ...period,
    orderId: id.optional(),
    externalOrderId: id.optional(),
    status: orderStatuses.optional(),
    customerId: id.optional(),
    cityId: id.optional(),
    deliveryType: deliveryType.optional(),
    warehouseId: id.optional(),
  })
  .refine(validPeriod, "createdFrom must precede createdTo");
export type OrderQuery = z.infer<typeof orderQuery>;
export const orderHeader = z.object({ orderId: id, externalOrderId: id, createdAt: timestamp, status: orderStatuses });
const orderRow = orderHeader.extend({
  city: z.string().nullable(),
  deliveryType: deliveryType.nullable(),
  shipBy: timestamp.nullable(),
  estimatedDeliveryAt: timestamp.nullable(),
  shipmentCount: z.int().nonnegative().nullable(),
});
export const orderList = z.object({ orders: orderRow.array(), nextCursor });
export const orderHistory = z.object({ orders: orderHeader.array(), nextCursor });
const legacyPart = z.strictObject({ shipmentId: id, carrier: id.nullable() });
const plannedPart = proposal.shape.parts.element.extend({
  partId: id,
  shipmentId: id,
  taskId: id,
  reservationId: id,
  version: z.int().nonnegative(),
  status: z.enum(["PLANNED", "IN_TRANSIT", "DELIVERED", ...reservationStates.exclude(["ACTIVE"]).options]),
  carrier: id.nullable(),
  trackingNumber: id.optional(),
});
export const orderShipments = z.union([plannedPart, legacyPart]).array();
export const orderDetail = orderHeader.extend({
  warehouseId: id.nullable(),
  destination: order.shape.destination.unwrap().nullable(),
  reason: z.string().nullable(),
  shipBy: timestamp.nullable(),
  planId: id.optional(),
  cost: z.int().nonnegative().optional(),
  shipments: orderShipments,
  items: item
    .extend({ shipped: z.int().nonnegative().optional(), delivered: z.int().nonnegative().optional() })
    .array(),
  ...recipientDetails.partial().shape,
});
