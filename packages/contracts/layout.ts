import { id, quantity, station } from "@contracts";
import { z } from "zod";

export const dimensions = z.object({
  width: z.int().positive(),
  depth: z.int().positive(),
  height: z.int().positive(),
});
export const passageState = z.strictObject({ blocked: z.boolean() });
export const passageResult = z.object({
  warehouseId: id,
  passageId: id,
  blocked: z.boolean(),
  layoutVersion: z.int().positive(),
});
const node = z.object({ id, x: z.int(), y: z.int() });
const passage = z.object({
  id,
  source: id,
  target: id,
  distance: z.int().positive(),
  oneWay: z.boolean(),
  blocked: z.boolean(),
});

const location = z.object({ id, kind: id, accessNode: id.nullable(), blocked: z.boolean() });
export const navigation = z.object({
  warehouseId: id,
  layoutVersion: z.int().positive(),
  nodes: z.array(node),
  passages: z.array(passage),
  locations: z.array(location),
});
const position = z.int().positive().nullable();
export const warehouseLayout = navigation.extend({
  cityId: id.optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  locations: z.array(
    location.extend({
      zone: id,
      x: z.int(),
      y: z.int(),
      aisle: position,
      rack: position,
      tier: position,
      bay: position,
      maxWeight: z.int().positive(),
      maxVolume: z.int().positive(),
      dimensions: dimensions.optional(),
    }),
  ),
});
const distance = z.int().nonnegative().nullable();
export const taskRoute = z.object({
  warehouseId: id,
  layoutVersion: z.int().positive(),
  reservationVersion: z.int().positive(),
  strategy: z.enum(["address", "nearest", "twoOpt", "exact"]),
  comparison: z.object({ address: distance, nearest: distance, twoOpt: distance, exact: distance }),
  station,
  distance: z.int().nonnegative(),
  unit: z.literal("m"),
  stops: z.array(id),
  path: z.array(node.extend({ pickLocations: z.array(id) })),
  picks: z.array(z.object({ location: id, lineId: id, sku: id, lot: id, quantity })),
});
export type WarehouseLayout = z.infer<typeof warehouseLayout>;
export type TaskRoute = z.infer<typeof taskRoute>;
export type Navigation = z.infer<typeof navigation>;
export type WalkNode = z.infer<typeof node>;
export type Passage = z.infer<typeof passage>;
