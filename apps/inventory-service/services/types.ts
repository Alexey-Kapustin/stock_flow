import type { NewEvent, Reservation, ReservationLine, ReservationState, StockState } from "@contracts";
import type { ReservationChange } from "@contracts/events";
import type { Once } from "@contracts/json";

export type Actor = { merchant: string; actor: string };
export type Scope = { merchant: string; warehouse: string };
export type MoveContext = Scope & { operation: string; actor: string; orderId?: string; receiptId?: string };
export type Point = { location: string; state?: StockState };
export const point = (location: string, state?: StockState): Point => ({ location, state });
export type Item = { sku: string; quantity: number };
export type LotItem = Item & { lot: string };
export type Transition = {
  state: ReservationState;
  event: ReservationChange;
  worker?: string;
  tote?: string;
  carrier?: string;
  offline?: boolean;
};
export type ReservationRecord = Omit<Reservation, "lines"> & { expired: boolean; confirmed: boolean };
export type Expiration = Scope & { orderId: string };
export type Dispute = Scope & LotItem & { location: string; orderId: string };
export interface InventoryTransaction extends ReservationQueries, StorageQueries {
  identify(prefix: string): string;
  once: Once;
  lockStock(scope: Scope): Promise<void>;
  lockPutaway(warehouse: string): Promise<void>;
  publish(event: NewEvent): Promise<void>;
  move(ctx: MoveContext, kind: MovementKind, item: LotItem, from: Point, to: Point): Promise<void>;
}
export interface ReservationQueries {
  reservation(merchant: string, orderId: string, locked?: boolean): Promise<ReservationRecord | undefined>;
  reservationLines(reservationId: string): Promise<ReservationLine[]>;
  lockPlan(merchant: string, planId: string): Promise<ReservationRecord[]>;
  confirmPlan(merchant: string, planId: string): Promise<void>;
  pinPlan(merchant: string, planId: string): Promise<void>;
  createReservation(
    scope: Scope,
    orderId: string,
    ttl: number,
    allocation?: { parentId: string; planId: string },
  ): Promise<ReservationRecord>;
  addDemand(reservationId: string, item: Item): Promise<void>;
  demand(reservationId: string): Promise<Item[]>;
  addLine(reservationId: string, item: ReservationLine): Promise<void>;
  increasePicked(lineId: string, quantity: number): Promise<void>;
  addDispute(dispute: Dispute, lineId: string): Promise<void>;
  toteInUse(warehouse: string, tote: string): Promise<boolean>;
  wasPacked(merchant: string, orderId: string): Promise<boolean>;
  changeReservation(reservationId: string, next: Transition): Promise<ReservationRecord>;
}
export interface StorageQueries {
  candidates(scope: Scope, skus: string[]): Promise<Omit<ReservationLine, "lineId" | "picked" | "disputed">[]>;
  expiration(scope: Scope, item: LotItem): Promise<Date | null>;
  putLot(scope: Scope, lot: LotItem, expiration: Date | null): Promise<boolean>;
  addReceiptLine(merchant: string, receiptId: string, line: LotItem): Promise<void>;
  useReceiptLine(merchant: string, receiptId: string, line: LotItem): Promise<boolean>;
  receiptComplete(merchant: string, receiptId: string): Promise<boolean>;
  occupied(warehouse: string, location: string): Promise<Item[]>;
  dispute(merchant: string, disputeId: string): Promise<Dispute | undefined>;
  resolveDispute(disputeId: string): Promise<boolean>;
}
export interface InventoryStore {
  transaction<T>(work: (tx: InventoryTransaction) => Promise<T>, consistentRead?: boolean): Promise<T>;
  expired(): Promise<Expiration[]>;
}

export type Recount = Omit<Dispute, "merchant"> & { id: string };
export type Balance = LotItem & { warehouseId: string; location: string; state: StockState };
export type Difference = Pick<Balance, "sku" | "lot" | "location" | "state"> & { expected: string; actual: string };
export type MovementKind =
  | "RECEIVE"
  | "HOLD"
  | "PUTAWAY"
  | "RESERVE"
  | "RELEASE"
  | "PICK"
  | "SHORTAGE"
  | "PACK"
  | "SHIP"
  | "OFFLINE_HOLD"
  | "RETURN"
  | "RECOUNT"
  | "WRITE_OFF"
  | "TRANSFER_SEND"
  | "TRANSFER_OUT"
  | "TRANSFER_IN"
  | "RETURN_IN"
  | "RESTOCK";
export type Movement = LotItem & {
  id: string;
  operationId: string;
  kind: MovementKind;
  warehouseId: string;
  source: string;
  sourceState: StockState | null;
  destination: string;
  destinationState: StockState | null;
  orderId: string | null;
  partId: string | null;
  planId: string | null;
  receiptId: string | null;
  actor: string;
  occurredAt: Date;
};
