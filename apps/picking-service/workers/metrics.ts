import { sql } from "kysely";
import type { Db } from "../../../packages/configuration/database";
import { reservationStates } from "../../../packages/contracts";
import { periodic } from "../../../packages/messaging";
import { updateStateSizes } from "../../../packages/observability";

export function monitor(db: Db) {
  return periodic("fulfillment metrics failed", 2000, async () => {
    const { rows } = await sql<{
      state: string;
      count: string;
    }>`select state, count(*) from fulfillment group by state`.execute(db);
    updateStateSizes("fulfillment", reservationStates.options, rows);
  });
}
