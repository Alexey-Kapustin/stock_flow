import { requiredRow, type Tx } from "@configuration/database";
import type { ReservationLine } from "@contracts";
import type { Dispute, StorageQueries } from "@inventory/services/types";
import { sql } from "kysely";

const changed = (result: { numAffectedRows?: bigint }) => result.numAffectedRows === 1n;

export function storageQueries(tx: Tx): StorageQueries {
  return {
    async candidates(scope, skus) {
      return (
        await sql<Omit<ReservationLine, "lineId" | "picked" | "disputed">>`
        select sku, lot, location, quantity from reservable where merchant = ${scope.merchant}
        and warehouse = ${scope.warehouse} and sku = any(${skus}::text[])
        order by expires_at nulls last, received_at, id for update
      `.execute(tx)
      ).rows;
    },
    async expiration(scope, item) {
      return requiredRow(
        await sql<{ expires_at: Date | null }>`select expires_at from lots where merchant=${scope.merchant}
        and warehouse=${scope.warehouse} and sku=${item.sku} and lot=${item.lot}`.execute(tx),
      ).expires_at;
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
      if (!row) throw Error("Lot missing after insert");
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
      return requiredRow(
        await sql<{ complete: boolean }>`select not exists(select 1 from receipt_lines where merchant = ${merchant}
        and receipt_id = ${receiptId} and remaining > 0) as complete`.execute(tx),
      ).complete;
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
        await sql<Dispute>`
        select merchant, warehouse, sku, lot, location, quantity, order_id as "orderId" from stock_disputes
        where merchant = ${merchant} and id = ${id}`.execute(tx)
      ).rows.at(0);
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
