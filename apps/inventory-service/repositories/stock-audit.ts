import { type Db, type PgMutation, requiredRow, type Tx } from "@configuration/database";
import { stockLock } from "@inventory/repositories/stock-movements";
import type { Scope } from "@inventory/services/types";
import { retryTransaction } from "@resilience/policy";

type Batch = Scope & { ids: string[] };

async function checkBatch(tx: Tx, batch: Batch) {
  await stockLock(tx, batch);
  const [claimed] = await tx.sql<PgMutation<{ id: string }>>`
    update stock_checks set pending_since=null
    where id=any(${batch.ids}::bigint[]) and pending_since is not null returning id
  `;
  if (!claimed.length) return;
  const ids = claimed.map((row) => row.id);
  await tx.sql`
    merge into stock_mismatches m using (
      select c.*, coalesce(b.quantity, 0) as actual from stock_checks c
      left join stock_balances b using (merchant,warehouse,sku,lot,location,state)
      where c.id=any(${ids}::bigint[])
    ) s on (m.merchant,m.warehouse,m.sku,m.lot,m.location,m.state) =
           (s.merchant,s.warehouse,s.sku,s.lot,s.location,s.state)
    when matched and s.expected=s.actual then delete
    when matched then update set expected=s.expected, actual=s.actual
    when not matched and s.expected<>s.actual then
      insert (merchant,warehouse,sku,lot,location,state,expected,actual)
      values (s.merchant,s.warehouse,s.sku,s.lot,s.location,s.state,s.expected,s.actual)
  `;
}

export async function auditStock(db: Db) {
  const rows = await db.sql<Batch[]>`
    select merchant, warehouse, array_agg(id) as ids from (
      select id, merchant, warehouse from stock_checks where pending_since is not null
      order by pending_since, id limit 500
    ) pending group by merchant, warehouse
  `;
  for (const batch of rows) {
    await retryTransaction(() => db.transaction((tx) => checkBatch(tx, batch)));
  }
  return Number(requiredRow(await db.sql<{ count: string }[]>`select count(*) from stock_mismatches`).count);
}
