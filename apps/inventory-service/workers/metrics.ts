import type { Db } from "../../../packages/configuration/database";
import { periodic } from "../../../packages/messaging";
import { sql } from "kysely";
import { stateSize } from "../../../packages/observability";

export function monitor(db: Db) {
  return periodic("inventory metrics failed", 2000, async () => {
    const counts = await sql<{ state: string; count: string }>`
      select state, count(*) from reservations group by state
    `.execute(db);
    for (const row of counts.rows)
      stateSize.set({ state: `reservation_${row.state.toLowerCase()}` }, Number(row.count));
    const disputes = await sql<{
      count: string;
    }>`select count(*) from stock_disputes where resolved_at is null`.execute(db);
    stateSize.set({ state: "open_recounts" }, Number(disputes.rows[0].count));
  });
}
