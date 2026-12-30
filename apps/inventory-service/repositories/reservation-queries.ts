import { identifier, lock, type PgMutation, type Tx } from "@configuration/database";
import { conflict } from "@configuration/errors";
import { ReservationEntity } from "@inventory/entities/reservation.entity";
import { ReservationLineEntity } from "@inventory/entities/reservation-line.entity";
import { StockDisputeEntity } from "@inventory/entities/stock-dispute.entity";
import type { ReservationQueries, ReservationRecord } from "@inventory/services/types";
import { In } from "typeorm";

type PgReservation = Omit<ReservationRecord, "expiresAt" | "planId" | "parentId" | "lastLocation" | "station"> & {
  lastLocation: string | null;
  station: ReservationRecord["station"] | null;
  expiresAt: Date;
  planId: string | null;
  parentId: string | null;
};
const selection = () => `reservation_id as "reservationId", order_id as "orderId", warehouse as "warehouseId",
  last_location as "lastLocation", station,
  expires_at as "expiresAt", (not pinned and expires_at <= clock_timestamp()) as expired, confirmed, parent_id as "parentId", plan_id as "planId", state, version, worker, tote, carrier, offline`;
const record = (row: PgReservation): ReservationRecord => ({
  ...row,
  lastLocation: row.lastLocation ?? undefined,
  station: row.station ?? undefined,
  parentId: row.parentId ?? undefined,
  planId: row.planId ?? undefined,
  expiresAt: row.expiresAt.toISOString(),
});

export function reservationQueries(tx: Tx): ReservationQueries {
  return {
    async reservation(merchant, orderId, locked) {
      const [row] = await tx.sql<PgReservation[]>`
        select ${selection} from reservations where merchant = ${merchant} and order_id = ${orderId}
        ${() => (locked ? "for update" : "")}
      `;
      return row && record(row);
    },
    async reservationLines(reservationId) {
      return tx.find(ReservationLineEntity, {
        select: { lineId: true, sku: true, lot: true, location: true, quantity: true, picked: true, disputed: true },
        where: { reservationId },
        order: { lineId: "ASC" },
      });
    },
    async lockPlan(merchant, planId) {
      await lock(tx, "plan", [merchant, planId]);
      return (
        await tx.sql<PgReservation[]>`select ${selection} from reservations where merchant = ${merchant}
        and plan_id = ${planId} order by warehouse for update`
      ).map(record);
    },
    async confirmPlan(merchant, planId) {
      await tx.update(ReservationEntity, { merchant, planId }, { confirmed: true });
    },
    async pinPlan(merchant, planId) {
      await tx.update(ReservationEntity, { merchant, planId }, { pinned: true });
    },
    async createReservation(scope, orderId, ttl, allocation) {
      const [row] = await tx.sql<PgReservation[]>`
        insert into reservations (reservation_id, merchant, warehouse, order_id, expires_at, state, version, parent_id, plan_id, confirmed)
        values (${identifier("RSV")}, ${scope.merchant}, ${scope.warehouse}, ${orderId},
          clock_timestamp() + ${ttl} * interval '1 second', 'ACTIVE', 1, ${allocation?.parentId ?? null}, ${allocation?.planId ?? null}, ${!allocation})
        returning ${selection}
      `;
      if (!row) throw Error("Reservation missing after insert");
      return record(row);
    },
    async addDemand(reservationId, item) {
      await tx.sql`insert into order_demand values (${reservationId}, ${item.sku}, ${item.quantity})`;
    },
    async demand(reservationId) {
      return tx.sql<{ sku: string; quantity: number }[]>`
        select sku, quantity from order_demand where reservation_id = ${reservationId}
      `;
    },
    async addLine(reservationId, line) {
      await tx.insert(ReservationLineEntity, { ...line, reservationId });
    },
    async increasePicked(lineId, quantity) {
      await tx.increment(ReservationLineEntity, { lineId }, "picked", quantity);
    },
    async addDispute({ merchant, warehouse, sku, lot, location, quantity, orderId }, lineId) {
      await tx.increment(ReservationLineEntity, { lineId }, "disputed", quantity);
      await tx.insert(StockDisputeEntity, {
        id: identifier("COUNT"),
        merchant,
        warehouse,
        sku,
        lot,
        location,
        quantity,
        orderId,
      });
    },
    async toteInUse(warehouse, tote) {
      await lock(tx, "tote", [warehouse, tote]);
      return tx.existsBy(ReservationEntity, {
        warehouseId: warehouse,
        tote,
        state: In(["PICKING", "EXCEPTION", "PICKED", "PACKED", "CANCELLING"]),
      });
    },
    async wasPacked(merchant, orderId) {
      const rows = await tx.sql`
        select 1 from stock_movements where merchant = ${merchant} and order_id = ${orderId} and kind = 'PACK' limit 1
      `;
      return rows.length > 0;
    },
    async changeReservation(reservationId, next) {
      const [[row]] = await tx.sql<PgMutation<PgReservation>>`
        update reservations set state = ${next.state}, version = version + 1,
        offline = coalesce(${next.offline ?? null}, offline),
        last_location = coalesce(${next.lastLocation ?? null}, last_location),
        station = coalesce(${next.station ?? null}, station),
        worker = coalesce(${next.worker ?? null}, worker), tote = coalesce(${next.tote ?? null}, tote),
        carrier = coalesce(${next.carrier ?? null}, carrier)
        where reservation_id = ${reservationId}
          and (state <> 'ACTIVE' or ${next.state} <> 'PICKING' or pinned or expires_at > clock_timestamp())
        returning ${selection}`;
      if (!row) throw conflict("RESERVATION_EXPIRED");
      return record(row);
    },
  };
}
