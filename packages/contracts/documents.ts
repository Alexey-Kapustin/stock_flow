import type { Event } from "@contracts/index";

export type Actor = { merchant: string; actor: string; warehouse?: string };
export interface DocumentTransaction {
  once<T>(merchant: string, kind: string, key: string, payload: unknown, run: () => Promise<T>): Promise<T>;
  get<T>(merchant: string, id: string): Promise<T | undefined>;
  save(merchant: string, id: string, document: unknown): Promise<void>;
  publish(event: Omit<Event, "eventId" | "occurredAt">): Promise<void>;
}
export interface Documents {
  transaction<T>(work: (tx: DocumentTransaction) => Promise<T>): Promise<T>;
  read<T>(merchant: string, id: string): Promise<T | undefined>;
}
