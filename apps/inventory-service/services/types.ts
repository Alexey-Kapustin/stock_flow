import type {
  Event,
  Reservation,
  ReservationLine,
  ReservationState,
  StockState,
} from "../../../packages/contracts";

export type Actor = { merchant: string; actor: string };
export type Scope = { merchant: string; warehouse: string };
export type MoveContext = Scope & { operation: string; actor: string; orderId?: string; receiptId?: string };
export type Point = { location: string; state?: StockState };
export const point = (location: string, state?: StockState): Point => ({ location, state });
export type Item = { sku: string; quantity: number };
export type LotItem = Item & { lot: string };
export type Transition = {
  state: ReservationState;
  event: string;
  worker?: string;
  tote?: string;
  carrier?: string;
  offline?: boolean;
};
export type ReservationRecord = Omit<Reservation, "lines"> & { expired: boolean; confirmed: boolean };
export type Expiration = Scope & { orderId: string };
export type Dispute = Scope & LotItem & { location: string; orderId: string };
export interface InventoryTransaction {
  identify(prefix: string): string;
  once<T>(merchant: string, kind: string, key: string, payload: unknown, run: () => Promise<T>): Promise<T>;
  lockStock(scope: Scope): Promise<void>;
  lockPutaway(warehouse: string): Promise<void>;
  publish(event: Omit<Event, "eventId" | "occurredAt">): Promise<void>;
  move(ctx: MoveContext, kind: string, item: LotItem, from: Point, to: Point): Promise<void>;
  reservation(merchant: string, orderId: string, locked?: boolean): Promise<ReservationRecord | undefined>;
  reservationLines(reservationId: string): Promise<ReservationLine[]>;
  candidates(scope: Scope, skus: string[]): Promise<Omit<ReservationLine, "lineId" | "picked" | "disputed">[]>;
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
