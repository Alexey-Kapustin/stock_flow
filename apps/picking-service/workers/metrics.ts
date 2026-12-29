import type { Db } from "@configuration/database";
import { reservationStates } from "@contracts";
import { updateStateSizes } from "@observability";
import { task } from "@resilience/worker";

export function monitor(db: Db) {
  return task("fulfillment metrics", 2000, async () => {
    const rows = await db.sql<
      {
        state: string;
        count: string;
      }[]
    >`select state, count(*) from fulfillment group by state`;
    updateStateSizes("fulfillment", reservationStates.options, rows);
  });
}
