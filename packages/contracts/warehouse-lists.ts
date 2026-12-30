import { id, reservation, reservationStates, stockStates } from "@contracts";
import { sync } from "@contracts/network";
import { nextCursor, optionalPage, page, period, validPeriod } from "@contracts/pagination";
import { timestamp } from "@contracts/primitives";
import { z } from "zod";

const conflictCursor = z
  .string()
  .max(241)
  .refine((value) => z.tuple([id, id]).safeParse(value.split("~")).success);
const stockState = z.enum(stockStates);
const balanceCursor = z
  .string()
  .max(620)
  .refine((value) => z.tuple([id, id, id, id, stockState]).safeParse(value.split("~")).success);
const movementCursor = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => value.length < 19 || value <= "9223372036854775807");
const stockFilters = { sku: id.optional(), lot: id.optional(), location: id.optional() };
const taskKind = z.enum(["PICK", "RETURN"]);
const taskStates = z
  .string()
  .max(120)
  .transform((s) => s.split(","))
  .pipe(reservationStates.array().min(1).max(reservationStates.options.length))
  .describe("Одно состояние или несколько через запятую, например PICKED,PACKED");
export const taskQuery = z.strictObject({
  ...optionalPage,
  warehouseId: id.optional(),
  orderId: id.optional(),
  taskId: id.optional(),
  shipmentId: id.optional(),
  state: taskStates.optional(),
  kind: taskKind.optional(),
  worker: id.optional(),
  tote: id.optional(),
  sku: id.optional(),
  location: id.optional(),
});
const task = reservation.extend({
  taskId: id,
  shipmentId: id,
  partId: id.optional(),
  assignmentVersion: z.int().positive(),
  kind: taskKind,
});
export const taskPage = z.object({ tasks: task.array(), nextCursor });
export const taskResponse = z.union([task.array(), taskPage]);

export const conflictQuery = z.strictObject({
  ...page,
  cursor: conflictCursor.optional(),
  taskId: id.optional(),
  reason: id.optional(),
  scanId: id.optional(),
  location: id.optional(),
});
export const conflictList = z.object({
  conflicts: z
    .object({
      taskId: id,
      reason: id,
      payload: sync.shape.scans.element,
    })
    .array(),
  nextCursor: conflictCursor.nullable(),
});

export const balanceQuery = z.strictObject({
  ...optionalPage,
  cursor: balanceCursor.optional(),
  warehouseId: id.optional(),
  ...stockFilters,
  state: stockState.optional(),
});
const lotFields = { sku: id, lot: id, quantity: z.int().positive() };
const balance = z.object({ ...lotFields, warehouseId: id, location: id, state: stockState });
export const balancePage = z.object({ inventory: balance.array(), nextCursor: balanceCursor.nullable() });
export const balanceResponse = z.union([balance.array(), balancePage]);

export const movementKind = z.enum([
  "RECEIVE",
  "HOLD",
  "PUTAWAY",
  "RESERVE",
  "RELEASE",
  "PICK",
  "SHORTAGE",
  "PACK",
  "SHIP",
  "OFFLINE_HOLD",
  "RETURN",
  "RECOUNT",
  "WRITE_OFF",
  "TRANSFER_SEND",
  "TRANSFER_OUT",
  "TRANSFER_IN",
  "RETURN_IN",
  "RESTOCK",
]);
export const movementQuery = z
  .strictObject({
    ...optionalPage,
    cursor: movementCursor.optional(),
    ...stockFilters,
    ...period,
    warehouseId: id.optional(),
    orderId: id.optional(),
    partId: id.optional(),
    operationId: id.optional(),
    receiptId: id.optional(),
    actor: id.optional(),
    kind: movementKind.optional(),
  })
  .refine(validPeriod, "createdFrom must precede createdTo");
const movement = z.object({
  ...lotFields,
  id: movementCursor,
  operationId: id,
  kind: movementKind,
  warehouseId: id,
  source: id,
  sourceState: stockState.nullable(),
  destination: id,
  destinationState: stockState.nullable(),
  orderId: id.nullable(),
  partId: id.nullable(),
  planId: id.nullable(),
  receiptId: id.nullable(),
  actor: id,
  occurredAt: timestamp,
});
export const movementPage = z.object({ movements: movement.array(), nextCursor: movementCursor.nullable() });
export const movementResponse = z.union([movement.array(), movementPage]);
export const recountQuery = z.strictObject({ ...optionalPage, ...stockFilters, orderId: id.optional() });
const recount = z.object({ ...lotFields, id, warehouse: id, location: id, orderId: id });
export const recountPage = z.object({ recounts: recount.array(), nextCursor });
export const recountResponse = z.union([recount.array(), recountPage]);
export type TaskQuery = z.infer<typeof taskQuery>;
export type ConflictQuery = z.infer<typeof conflictQuery>;
export type BalanceQuery = z.infer<typeof balanceQuery>;
export type MovementKind = z.infer<typeof movementKind>;
export type MovementQuery = z.infer<typeof movementQuery>;
export type RecountQuery = z.infer<typeof recountQuery>;
