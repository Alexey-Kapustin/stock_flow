import type { Db } from "@configuration/database";
import { reservationStates } from "@contracts";
import { updateStateSizes } from "@observability";
import { task } from "@resilience/worker";
import { sql } from "kysely";

export function monitor(db: Db) {
  return task("fulfillment metrics", 2000, async () => {
    const { rows } = await sql<{
      state: string;
      count: string;
    }>`select state, count(*) from fulfillment group by state`.execute(db);
    updateStateSizes("fulfillment", reservationStates.options, rows);
  });
}
