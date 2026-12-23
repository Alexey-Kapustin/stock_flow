import { type Db, requiredRow } from "@configuration/database";
import { reservationStates } from "@contracts";
import { stateSize, updateStateSizes } from "@observability";
import { task } from "@resilience/worker";
import { sql } from "kysely";

export function monitor(db: Db) {
  return task("inventory metrics", 2000, async () => {
    const counts = await sql<{ state: string; count: string }>`
      select state, count(*) from reservations group by state
    `.execute(db);
    updateStateSizes("reservation", reservationStates.options, counts.rows);
    const disputes = await sql<{
      count: string;
    }>`select count(*) from stock_disputes where resolved_at is null`.execute(db);
    stateSize.set({ state: "open_recounts" }, Number(requiredRow(disputes).count));
  });
}
