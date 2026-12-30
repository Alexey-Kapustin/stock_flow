import { z } from "zod";

export const id = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
export const quantity = z.number().int().min(1).max(1_000_000);
export const timestamp = z.iso.datetime({ offset: true }).refine((value) => Number.isFinite(Date.parse(value)));
export const item = z.strictObject({ sku: id, quantity });
export const orderItems = z
  .array(item)
  .min(1)
  .max(100)
  .refine((lines) => new Set(lines.map((line) => line.sku)).size === lines.length, "Duplicate order SKU");
