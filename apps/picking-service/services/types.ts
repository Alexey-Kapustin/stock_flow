import type { Event, FulfillmentAction, Reservation } from "../../../packages/contracts";
import type { Sync } from "../../../packages/contracts/network";
import type { Task } from "../models/task";
export type Actor = { merchant: string; actor: string; warehouse?: string };
export type TaskKind = "task" | "shipment";
export type Inventory = (
  who: Actor,
  orderId: string,
  action: FulfillmentAction,
  key: string,
) => Promise<Reservation>;
export type Once = <T>(
  merchant: string,
  kind: string,
  key: string,
  payload: unknown,
  run: () => Promise<T>,
) => Promise<T>;
export interface Tasks {
  find(merchant: string, kind: TaskKind, value: string): Promise<Task | undefined>;
  list(merchant: string, warehouse?: string): Promise<Task[]>;
  once: Once;
  conflict(who: Actor, id: string, scan: Sync["scans"][number], reason: string): Promise<void>;
  conflicts(who: Actor, id: string): Promise<unknown[]>;
}
export interface Projection {
  lockVersion(merchant: string, order: string): Promise<number>;
  save(merchant: string, task: Task): Promise<void>;
  publish(event: Omit<Event, "eventId" | "occurredAt">): Promise<void>;
}
