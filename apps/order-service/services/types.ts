import type { AllocationRequest, NewEvent, OrderStatus, PlanCommand, Reservation, ReserveCommand } from "@contracts";
import type { RecipientDetails } from "@contracts/delivery";
import type { Actor } from "@contracts/documents";
import type { Once } from "@contracts/json";
import type { AllocationResult, PlanResult, ReserveResult } from "@contracts/responses";
import type { StoredOrder } from "@order/models/delivery";
import type { OrderInput } from "@order/models/order";
import type { Allocation, Progress } from "@order/models/plan";
import type { OrderState } from "@order/models/transitions";

export type { Actor };
export type Row = OrderState & { created_at: Date };
export type Job = {
  orderId: string;
  merchant: string;
  payload: AllocationRequest & { orderId: string; warehouseId?: string };
  headers: Record<string, string>;
  attempts: number;
  progress: Progress | null;
};
export type ClaimedJob = Job & { lease: string };
type Publish = (event: NewEvent) => Promise<void>;
export interface ProjectOrder {
  cancellationPending(merchant: string, orderId: string): Promise<boolean>;
  lock(merchant: string, orderId: string): Promise<Row | undefined>;
  save(id: string, status: OrderStatus, allocation: Allocation | null, reason?: string): Promise<number>;
  schedule(orderId: string, payload: Job["payload"], headers: Job["headers"], progress?: Progress): Promise<void>;
  publish: Publish;
}
export interface OrderTransaction extends ProjectOrder {
  identify(prefix: string): string;
  once: Once;
  external(merchant: string, id: string): Promise<{ id: string; fingerprint: string } | undefined>;
  create(merchant: string, hash: string, order: StoredOrder, details?: RecipientDetails): Promise<string>;
  owns(orderId: string, lease: string): Promise<boolean>;
  progress(id: string, plan: Progress, outcome?: string): Promise<void>;
  finish(orderId: string): Promise<void>;
  retry(orderId: string, seconds: number | null, error: string): Promise<void>;
}
export type Detail = {
  warehouseId: string | null;
  status: OrderStatus;
  allocation: Allocation | null;
  items: OrderInput["items"];
  orderId: string;
  externalOrderId: string;
  destination: NonNullable<OrderInput["destination"]> | null;
  reason: string | null;
  createdAt: Date;
  shipBy: Date | null;
  shipments: { shipmentId: string; carrier: string | null }[];
};
export interface Orders {
  claimJobs(limit: number): Promise<ClaimedJob[]>;
  transaction<T>(work: (tx: OrderTransaction) => Promise<T>): Promise<T>;
  review(merchant: string): Promise<{ orderId: string; reason: string }[]>;
  detail(merchant: string, id: string): Promise<Detail | undefined>;
}
export interface Dependencies {
  cancel(who: Actor, orderId: string, key: string): Promise<Reservation>;
  propose(job: Job, request: AllocationRequest): Promise<AllocationResult>;
  reserve(job: Job, command: ReserveCommand): Promise<ReserveResult>;
  settle(who: Actor, command: PlanCommand): Promise<PlanResult>;
  retryLog(orderId: string, error: string): void;
}
