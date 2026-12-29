import { type Db, requiredRow } from "@configuration/database";
import { reservationStates } from "@contracts";
import { stateSize, updateStateSizes } from "@observability";
import { task } from "@resilience/worker";

export function monitor(db: Db) {
  return task("inventory metrics", 2000, async () => {
    const counts = await db.sql<{ state: string; count: string }[]>`
      select state, count(*) from reservations group by state
    `;
    updateStateSizes("reservation", reservationStates.options, counts);
    const disputes = await db.sql<
      {
        count: string;
      }[]
    >`select count(*) from stock_disputes where resolved_at is null`;
    stateSize.set({ state: "open_recounts" }, Number(requiredRow(disputes).count));
  });
}
