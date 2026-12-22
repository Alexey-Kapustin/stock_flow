import { Inject, Injectable } from "@nestjs/common";
import { DATABASE } from "../../../packages/configuration/tokens";
import { sql } from "kysely";
import { identifier, lock, once, type Db, type Tx } from "../../../packages/configuration/database";
import { conflict } from "../../../packages/configuration/errors";
import type { ReservationLine } from "../../../packages/contracts";
import { publish } from "../../../packages/messaging";
import type { InventoryStore, InventoryTransaction, ReservationRecord } from "../services/types";
import { move, stockLock } from "./ledger.repository";

type PgReservation = Omit<ReservationRecord, "expiresAt"> & { expiresAt: Date };
const selection = sql`reservation_id as "reservationId", order_id as "orderId", warehouse as "warehouseId",
  expires_at as "expiresAt", (not pinned and expires_at <= clock_timestamp()) as expired, confirmed, parent_id as "parentId", plan_id as "planId", state, version, worker, tote, carrier, offline`;
const record = (row: PgReservation): ReservationRecord => ({
  ...row,
  parentId: row.parentId ?? undefined,
  planId: row.planId ?? undefined,
  expiresAt: row.expiresAt.toISOString(),
});
const changed = (result: { numAffectedRows?: bigint }) => result.numAffectedRows === 1n;

function transaction(tx: Tx): InventoryTransaction {
  return {
    identify: identifier,
    once: (merchant, kind, key, payload, run) => once(tx, merchant, kind, key, payload, run),
    lockStock: (scope) => stockLock(tx, scope),
    lockPutaway: (warehouse) => lock(tx, "putaway-capacity", [warehouse]),
    publish: (event) => publish(tx, event),
    move: (ctx, kind, item, source, target) => move(tx, ctx, kind, item, source, target),
    async reservation(merchant, orderId, locked) {
      const {
        rows: [row],
      } = await sql<PgReservation>`
        select ${selection} from reservations where merchant = ${merchant} and order_id = ${orderId}
        ${locked ? sql`for update` : sql``}
      `.execute(tx);
      return row && record(row);
    },
    async reservationLines(reservationId) {
      return (
        await sql<ReservationLine>`
        select line_id as "lineId", sku, lot, location, quantity, picked, disputed from reservation_lines
        where reservation_id = ${reservationId} order by line_id
      `.execute(tx)
      ).rows;
    },
    async candidates(scope, skus) {
      return (
        await sql<Omit<ReservationLine, "lineId" | "picked" | "disputed">>`
        select sku, lot, location, quantity from reservable where merchant = ${scope.merchant}
        and warehouse = ${scope.warehouse} and sku = any(${skus}::text[])
        order by expires_at nulls last, received_at, id for update
      `.execute(tx)
      ).rows;
    },
    async lockPlan(merchant, planId) {
      await lock(tx, "plan", [merchant, planId]);
      return (
        await sql<PgReservation>`select ${selection} from reservations where merchant = ${merchant}
        and plan_id = ${planId} order by warehouse for update`.execute(tx)
      ).rows.map(record);
    },
    async confirmPlan(merchant, planId) {
      await sql`update reservations set confirmed = true where merchant = ${merchant} and plan_id = ${planId}`.execute(
        tx,
      );
    },
    async pinPlan(merchant, planId) {
      await sql`update reservations set pinned = true where merchant = ${merchant} and plan_id = ${planId}`.execute(
        tx,
      );
    },
    async createReservation(scope, orderId, ttl, allocation) {
      const {
        rows: [row],
      } = await sql<PgReservation>`
        insert into reservations (reservation_id, merchant, warehouse, order_id, expires_at, state, version, parent_id, plan_id, confirmed)
        values (${identifier("RSV")}, ${scope.merchant}, ${scope.warehouse}, ${orderId},
          clock_timestamp() + ${ttl} * interval '1 second', 'ACTIVE', 1, ${allocation?.parentId ?? null}, ${allocation?.planId ?? null}, ${!allocation})
        returning ${selection}
      `.execute(tx);
      return record(row);
    },
    async addDemand(reservationId, item) {
      await sql`insert into order_demand values (${reservationId}, ${item.sku}, ${item.quantity})`.execute(tx);
    },
    async demand(reservationId) {
      return (
        await sql<{ sku: string; quantity: number }>`
        select sku, quantity from order_demand where reservation_id = ${reservationId}
      `.execute(tx)
      ).rows;
    },
    async addLine(reservationId, line) {
      await sql`insert into reservation_lines (line_id, reservation_id, sku, lot, location, quantity)
        values (${line.lineId}, ${reservationId}, ${line.sku}, ${line.lot}, ${line.location}, ${line.quantity})`.execute(
        tx,
      );
    },
    async increasePicked(lineId, quantity) {
      await sql`update reservation_lines set picked = picked + ${quantity} where line_id = ${lineId}`.execute(tx);
    },
    async addDispute(item, lineId) {
      await sql`update reservation_lines set disputed = disputed + ${item.quantity} where line_id = ${lineId}`.execute(
        tx,
      );
      await sql`insert into stock_disputes (id, merchant, warehouse, sku, lot, location, quantity, order_id)
        values (${identifier("COUNT")}, ${item.merchant}, ${item.warehouse}, ${item.sku}, ${item.lot},
          ${item.location}, ${item.quantity}, ${item.orderId})`.execute(tx);
    },
    async toteInUse(warehouse, tote) {
      await lock(tx, "tote", [warehouse, tote]);
      const { rows } = await sql`select 1 from reservations where warehouse = ${warehouse} and tote = ${tote}
        and state in ('PICKING', 'EXCEPTION', 'PICKED', 'PACKED', 'CANCELLING')`.execute(tx);
      return rows.length > 0;
    },
    async wasPacked(merchant, orderId) {
      const { rows } = await sql`select 1 from stock_movements where merchant = ${merchant}
        and order_id = ${orderId} and kind = 'PACK' limit 1`.execute(tx);
      return rows.length > 0;
    },
    async changeReservation(reservationId, next) {
      const {
        rows: [row],
      } = await sql<PgReservation>`update reservations set state = ${next.state}, version = version + 1,
        offline = coalesce(${next.offline ?? null}, offline),
        worker = coalesce(${next.worker ?? null}, worker), tote = coalesce(${next.tote ?? null}, tote),
        carrier = coalesce(${next.carrier ?? null}, carrier)
        where reservation_id = ${reservationId}
          and (state <> 'ACTIVE' or ${next.state} <> 'PICKING' or pinned or expires_at > clock_timestamp())
        returning ${selection}`.execute(tx);
      if (!row) throw conflict("RESERVATION_EXPIRED");
      return record(row);
    },
    async expiration(scope, item) {
      return (
        await sql<{ expires_at: Date | null }>`select expires_at from lots where merchant=${scope.merchant}
        and warehouse=${scope.warehouse} and sku=${item.sku} and lot=${item.lot}`.execute(tx)
      ).rows[0].expires_at;
    },
    async putLot(scope, lot, expiration) {
      await sql`insert into lots (merchant, warehouse, sku, lot, expires_at)
        values (${scope.merchant}, ${scope.warehouse}, ${lot.sku}, ${lot.lot}, ${expiration})
        on conflict do nothing`.execute(tx);
      const {
        rows: [row],
      } = await sql<{ matches: boolean }>`
        select expires_at is not distinct from ${expiration}::timestamptz as matches from lots
        where merchant = ${scope.merchant} and warehouse = ${scope.warehouse} and sku = ${lot.sku} and lot = ${lot.lot}
      `.execute(tx);
      return row.matches;
    },
    async addReceiptLine(merchant, receiptId, line) {
      await sql`insert into receipt_lines values (${merchant}, ${receiptId}, ${line.sku}, ${line.lot}, ${line.quantity})`.execute(
        tx,
      );
    },
    async useReceiptLine(merchant, receiptId, line) {
      return changed(
        await sql`update receipt_lines set remaining = remaining - ${line.quantity}
        where merchant = ${merchant} and receipt_id = ${receiptId} and sku = ${line.sku} and lot = ${line.lot}
          and remaining >= ${line.quantity}`.execute(tx),
      );
    },
    async receiptComplete(merchant, receiptId) {
      return (
        await sql<{ complete: boolean }>`select not exists(select 1 from receipt_lines where merchant = ${merchant}
        and receipt_id = ${receiptId} and remaining > 0) as complete`.execute(tx)
      ).rows[0].complete;
    },
    async occupied(warehouse, location) {
      return (
        await sql<{ sku: string; quantity: number }>`select sku, sum(quantity)::float8 as quantity from (
        select sku, quantity from stock_balances where warehouse = ${warehouse}
          and location = ${location} and state in ('AVAILABLE', 'RESERVED', 'DISPUTED')
        union all
        select l.sku, l.picked from reservation_lines l join reservations r using (reservation_id)
          where r.warehouse = ${warehouse} and l.location = ${location}
            and r.state in ('PICKING', 'EXCEPTION', 'PICKED', 'PACKED', 'CANCELLING')
      ) occupied group by sku`.execute(tx)
      ).rows;
    },
    async dispute(merchant, id) {
      return (
        await sql<import("../services/types").Dispute>`
        select merchant, warehouse, sku, lot, location, quantity, order_id as "orderId" from stock_disputes
        where merchant = ${merchant} and id = ${id}`.execute(tx)
      ).rows[0];
    },
    async resolveDispute(id) {
      return changed(
        await sql`update stock_disputes set resolved_at = clock_timestamp() where id = ${id} and resolved_at is null`.execute(
          tx,
        ),
      );
    },
  };
}

@Injectable()
export class InventoryRepository implements InventoryStore {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  transaction<T>(work: (tx: InventoryTransaction) => Promise<T>, consistentRead?: boolean) {
    const builder = this.db.transaction();
    return (consistentRead ? builder.setIsolationLevel("repeatable read") : builder).execute((tx) =>
      work(transaction(tx)),
    );
  }
  async expired() {
    return (
      await sql<{ merchant: string; orderId: string; warehouse: string }>`
        select merchant, order_id as "orderId", warehouse from reservations
        where state = 'ACTIVE' and not pinned and expires_at <= clock_timestamp() order by expires_at limit 50`.execute(
        this.db,
      )
    ).rows;
  }
}
