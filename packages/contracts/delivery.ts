import { id, orderItems, timestamp } from "@contracts/primitives";
import { z } from "zod";

const label = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}]+$/u);
const cityName = label(120);
export const address = z.strictObject({
  city: cityName,
  street: label(160),
  building: label(40),
  apartment: label(32).optional(),
  postalCode: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});
export const customer = z.strictObject({
  externalId: id.optional(),
  fullName: label(160),
  phone: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{7,14}$/),
  email: z.email().max(254).optional(),
});
export const pointType = z.enum(["PICKUP_POINT", "LOCKER"]);
export const serviceLevel = z.enum(["ECONOMY", "STANDARD", "EXPRESS"]);
const terms = { serviceLevel: serviceLevel.default("STANDARD"), deliverBy: timestamp.optional() };
const collection = z.strictObject({
  ...terms,
  type: pointType,
  pickupPointId: id,
  city: cityName.optional(),
});
export const delivery = z.discriminatedUnion("type", [
  z.strictObject({ ...terms, type: z.literal("COURIER"), address }),
  collection,
]);

export const coordinates = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
export const city = coordinates.extend({ cityId: id, name: cityName, region: label(120), timeZone: label(80) });
export const pickupPoint = coordinates.extend({
  pickupPointId: id,
  cityId: id,
  type: pointType,
  address: label(200),
  maxWeight: z.int().positive(),
  dimensions: z.object({ width: z.int().positive(), depth: z.int().positive(), height: z.int().positive() }),
});

const demand = { items: orderItems, warehouseId: id.optional(), shipBy: timestamp.optional() };
export const optionsRequest = z.discriminatedUnion("type", [
  z.strictObject({ ...demand, ...terms, type: z.literal("COURIER"), city: cityName }),
  collection.extend(demand),
]);
const lane = z.object({ warehouseId: id, distanceKm: z.int().nonnegative(), transitMinutes: z.int().positive() });
export const deliveryPlan = z.object({ lanes: lane.array().min(1), deliverBy: timestamp.optional() });
export const optionsResult = z.object({
  city,
  pickupPoint: pickupPoint.optional(),
  serviceLevel,
  weight: z.int().positive(),
  options: lane.extend({ dispatchMinutes: z.int().nonnegative(), estimatedDeliveryAt: timestamp }).array().min(1),
});
const resolved = { ...terms, cityId: id, city: cityName, weight: z.int().positive() };
export const deliverySnapshot = z.discriminatedUnion("type", [
  z.object({ ...resolved, type: z.literal("COURIER"), address }),
  z.object({ ...resolved, type: pointType, pickupPointId: id, pickupPoint }),
]);
export const recipientDetails = z.object({
  customerId: id.nullable(),
  customer,
  delivery: deliverySnapshot,
  estimatedDeliveryAt: timestamp.nullable(),
});
export type Customer = z.infer<typeof customer>;
export type Delivery = z.infer<typeof delivery>;
export type DeliverySnapshot = z.infer<typeof deliverySnapshot>;
export type OptionsRequest = z.infer<typeof optionsRequest>;
export type OptionsResult = z.infer<typeof optionsResult>;
export type City = z.infer<typeof city>;
export type PickupPoint = z.infer<typeof pickupPoint>;
export type DeliveryPlan = z.infer<typeof deliveryPlan>;
export type RecipientDetails = z.infer<typeof recipientDetails>;
