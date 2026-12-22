import type {
  AllocationRequest,
  Event,
  PlanCommand,
  Proposal,
  Reservation,
  ReserveCommand,
} from "../../../packages/contracts";
import type { Allocation, Progress } from "../models/plan";
import type { OrderInput } from "../models/order";

export type Actor = { merchant: string; actor: string; warehouse?: string };
export type Row = {
  status: string;
  version: number;
  created_at: Date;
  warehouse: string | null;
  allocation: Allocation | null;
  request: OrderInput;
};
export type Job = {
  orderId: string;
  merchant: string;
  payload: AllocationRequest & { orderId: string; warehouseId?: string };
  headers: Record<string, string>;
  attempts: number;
  progress: Progress | null;
};
type Publish = (event: Omit<Event, "eventId" | "occurredAt">) => Promise<void>;
export interface ProjectOrder {
  lock(merchant: string, orderId: string): Promise<Row | undefined>;
  save(id: string, status: string, allocation: Allocation | null, reason?: string): Promise<number>;
  schedule(orderId: string, payload: Job["payload"], headers: Job["headers"], progress?: Progress): Promise<void>;
  publish: Publish;
}
export interface OrderTransaction extends ProjectOrder {
  identify(prefix: string): string;
  once<T>(merchant: string, operation: string, key: string, payload: unknown, run: () => Promise<T>): Promise<T>;
  external(merchant: string, id: string): Promise<{ id: string; fingerprint: string } | undefined>;
  create(merchant: string, hash: string, order: OrderInput): Promise<string>;
  nextJob(): Promise<Job | undefined>;
  progress(id: string, plan: Progress, outcome?: string): Promise<void>;
  finish(orderId: string): Promise<void>;
  retry(orderId: string, seconds: number): Promise<void>;
}
export type Detail = {
  warehouseId: string | null;
  status: string;
  allocation: Allocation | null;
  items: OrderInput["items"];
  shipments: unknown[];
};
export interface Orders {
  transaction<T>(work: (tx: OrderTransaction) => Promise<T>): Promise<T>;
  review(merchant: string): Promise<{ orderId: string; reason: string }[]>;
  detail(merchant: string, id: string): Promise<Detail | undefined>;
}
export interface Dependencies {
  cancel(who: Actor, orderId: string, key: string): Promise<Reservation>;
  propose(job: Job, request: AllocationRequest): Promise<{ proposal: Proposal | null }>;
  reserve(job: Job, command: ReserveCommand): Promise<{ status: "REJECTED" | "RESERVED"; reason?: string }>;
  settle(who: Actor, command: PlanCommand): Promise<{ expired: boolean; reservations: Reservation[] }>;
  retryLog(orderId: string, error: unknown): void;
}
