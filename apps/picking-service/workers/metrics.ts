import type { Db } from "@configuration/database";
import { reservationStates } from "@contracts";
import { periodic } from "@messaging";
import { updateStateSizes } from "@observability";
import { sql } from "kysely";

export function monitor(db: Db) {
  return periodic("fulfillment metrics failed", 2000, async () => {
    const { rows } = await sql<{
      state: string;
      count: string;
    }>`select state, count(*) from fulfillment group by state`.execute(db);
    updateStateSizes("fulfillment", reservationStates.options, rows);
  });
}
