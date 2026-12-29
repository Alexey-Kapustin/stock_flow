import { type PgMutation, requiredRow, type Tx } from "@configuration/database";
import type { ReservationLine } from "@contracts";
import { LotEntity } from "@inventory/entities/lot.entity";
import { StockDisputeEntity } from "@inventory/entities/stock-dispute.entity";
import type { StorageQueries } from "@inventory/services/types";

const changed = ([, affected]: PgMutation) => affected === 1;

export function storageQueries(tx: Tx): StorageQueries {
  return {
    async candidates(scope, skus) {
      return tx.sql<Omit<ReservationLine, "lineId" | "picked" | "disputed">[]>`
        select sku, lot, location, quantity from reservable where merchant = ${scope.merchant}
        and warehouse = ${scope.warehouse} and sku = any(${skus}::text[])
        order by expires_at nulls last, received_at, id for update
      `;
    },
    async expiration(scope, item) {
      const lot = await tx.findOneByOrFail(LotEntity, {
        merchant: scope.merchant,
        warehouse: scope.warehouse,
        sku: item.sku,
        lot: item.lot,
      });
      return lot.expiresAt;
    },
    async putLot(scope, lot, expiration) {
      await tx.sql`insert into lots (merchant, warehouse, sku, lot, expires_at)
        values (${scope.merchant}, ${scope.warehouse}, ${lot.sku}, ${lot.lot}, ${expiration})
        on conflict do nothing`;
      const [row] = await tx.sql<{ matches: boolean }[]>`
        select expires_at is not distinct from ${expiration}::timestamptz as matches from lots
        where merchant = ${scope.merchant} and warehouse = ${scope.warehouse} and sku = ${lot.sku} and lot = ${lot.lot}
      `;
      if (!row) throw Error("Lot missing after insert");
      return row.matches;
    },
    async addReceiptLine(merchant, receiptId, line) {
      await tx.sql`insert into receipt_lines values (${merchant}, ${receiptId}, ${line.sku}, ${line.lot}, ${line.quantity})`;
    },
    async useReceiptLine(merchant, receiptId, line) {
      return changed(
        await tx.sql`update receipt_lines set remaining = remaining - ${line.quantity}
        where merchant = ${merchant} and receipt_id = ${receiptId} and sku = ${line.sku} and lot = ${line.lot}
          and remaining >= ${line.quantity}`,
      );
    },
    async receiptComplete(merchant, receiptId) {
      return requiredRow(
        await tx.sql<{ complete: boolean }[]>`select not exists(select 1 from receipt_lines where merchant = ${merchant}
        and receipt_id = ${receiptId} and remaining > 0) as complete`,
      ).complete;
    },
    async occupied(warehouse, location) {
      return tx.sql<{ sku: string; quantity: number }[]>`select sku, sum(quantity)::float8 as quantity from (
        select sku, quantity from stock_balances where warehouse = ${warehouse}
          and location = ${location} and state in ('AVAILABLE', 'RESERVED', 'DISPUTED')
        union all
        select l.sku, l.picked from reservation_lines l join reservations r using (reservation_id)
          where r.warehouse = ${warehouse} and l.location = ${location}
            and r.state in ('PICKING', 'EXCEPTION', 'PICKED', 'PACKED', 'CANCELLING')
      ) occupied group by sku`;
    },
    async dispute(merchant, id) {
      return (await tx.findOneBy(StockDisputeEntity, { merchant, id })) ?? undefined;
    },
    async resolveDispute(id) {
      return changed(
        await tx.sql`update stock_disputes set resolved_at = clock_timestamp() where id = ${id} and resolved_at is null`,
      );
    },
  };
}
