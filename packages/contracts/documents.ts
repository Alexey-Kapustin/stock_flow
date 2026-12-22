import type { NewEvent } from "@contracts/index";
import type { JsonValue, Once } from "@contracts/json";
import type { z } from "zod";

export type Actor = { merchant: string; actor: string; warehouse?: string };
export interface DocumentTransaction {
  once: Once;
  get<T extends JsonValue>(merchant: string, id: string, schema: z.ZodType<T>): Promise<T | undefined>;
  save(merchant: string, id: string, document: JsonValue): Promise<void>;
  publish(event: NewEvent): Promise<void>;
}
export interface Documents {
  transaction<T>(work: (tx: DocumentTransaction) => Promise<T>): Promise<T>;
  read<T extends JsonValue>(merchant: string, id: string, schema: z.ZodType<T>): Promise<T | undefined>;
}
