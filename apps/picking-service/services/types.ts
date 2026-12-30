import type { FulfillmentAction, NewEvent, Reservation, ReservationState } from "@contracts";
import type { Actor } from "@contracts/documents";
import type { Once } from "@contracts/json";
import type { Sync } from "@contracts/network";
import type { TaskQuery } from "@contracts/warehouse-lists";
import type { Task } from "@picking/models/task";

export type { Actor };
export type TaskKind = "task" | "shipment";
export type Inventory = (who: Actor, orderId: string, action: FulfillmentAction, key: string) => Promise<Reservation>;

export type ScanResult = { sequence: number; scanId: string } & (
  | { status: "ACCEPTED"; state: ReservationState }
  | { status: "CONFLICT"; reason: string }
);
export type ScanConflict = { reason: string; payload: Sync["scans"][number] };
export interface Tasks {
  find(merchant: string, kind: TaskKind, value: string): Promise<Task | undefined>;
  list(merchant: string, query: TaskQuery): Promise<Task[]>;
  once: Once;
  conflict(who: Actor, id: string, scan: Sync["scans"][number], reason: string): Promise<void>;
  conflicts(who: Actor, id: string): Promise<ScanConflict[]>;
}
export interface Projection {
  lockVersion(merchant: string, order: string): Promise<number>;
  save(merchant: string, task: Task): Promise<void>;
  publish(event: NewEvent): Promise<void>;
}
