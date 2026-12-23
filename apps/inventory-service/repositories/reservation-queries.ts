import { identifier, lock, type Tx } from "@configuration/database";
import { conflict } from "@configuration/errors";
import type { ReservationLine } from "@contracts";
import type { ReservationQueries, ReservationRecord } from "@inventory/services/types";
import { sql } from "kysely";

type PgReservation = Omit<ReservationRecord, "expiresAt" | "planId" | "parentId"> & {
  expiresAt: Date;
  planId: string | null;
  parentId: string | null;
};
const selection = sql`reservation_id as "reservationId", order_id as "orderId", warehouse as "warehouseId",
  expires_at as "expiresAt", (not pinned and expires_at <= clock_timestamp()) as expired, confirmed, parent_id as "parentId", plan_id as "planId", state, version, worker, tote, carrier, offline`;
const record = (row: PgReservation): ReservationRecord => ({
  ...row,
  parentId: row.parentId ?? undefined,
  planId: row.planId ?? undefined,
  expiresAt: row.expiresAt.toISOString(),
});

export function reservationQueries(tx: Tx): ReservationQueries {
  return {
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
      await sql`update reservations set pinned = true where merchant = ${merchant} and plan_id = ${planId}`.execute(tx);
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
      if (!row) throw Error("Reservation missing after insert");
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
      const { rows } = await sql<{
        present: number;
      }>`select 1 as present from reservations where warehouse = ${warehouse} and tote = ${tote}
        and state in ('PICKING', 'EXCEPTION', 'PICKED', 'PACKED', 'CANCELLING')`.execute(tx);
      return rows.length > 0;
    },
    async wasPacked(merchant, orderId) {
      const { rows } = await sql<{
        present: number;
      }>`select 1 as present from stock_movements where merchant = ${merchant}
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
  };
}
