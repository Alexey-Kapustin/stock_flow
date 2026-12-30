import { id, timestamp } from "@contracts/primitives";
import { z } from "zod";

export const defaultLimit = 50;
const limit = z
  .string()
  .regex(/^[1-9][0-9]{0,2}$/)
  .transform(Number)
  .pipe(z.int().max(100));
export const optionalPage = { limit: limit.optional(), cursor: id.optional() };
export const page = { ...optionalPage, limit: limit.default(defaultLimit) };
const boundary = timestamp.refine((value) => !value.startsWith("0000-") && !/[+-](?:1[6-9]|2\d):\d{2}$/.test(value));
export const period = { createdFrom: boundary.optional(), createdTo: boundary.optional() };
export function validPeriod({ createdFrom, createdTo }: { createdFrom?: string; createdTo?: string }) {
  return !createdFrom || !createdTo || Date.parse(createdFrom) < Date.parse(createdTo);
}

export const nextCursor = id.nullable();
export const customerQuery = z.strictObject({ ...page, externalId: id.optional() });
export const historyQuery = z.strictObject(page);
