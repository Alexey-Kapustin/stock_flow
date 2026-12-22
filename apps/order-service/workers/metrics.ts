import type { Db } from "../../../packages/configuration/database";
import { periodic } from "../../../packages/messaging";
import { orderStatus, reservationStates } from "../../../packages/contracts";
import { sql } from "kysely";
import { updateStateSizes } from "../../../packages/observability";

export function monitor(db: Db) {
  return periodic("orders metrics failed", 2000, async () => {
    const { rows } = await sql<{
      state: string;
      count: string;
    }>`select status as state, count(*) from orders group by status`.execute(db);
    updateStateSizes(
      "order",
      [
        "PENDING",
        "REJECTED",
        "ALLOCATING",
        "MANUAL_REVIEW",
        "FULFILLING",
        "PARTIALLY_SHIPPED",
        "DELIVERED",
        ...reservationStates.options.map(orderStatus),
      ],
      rows,
    );
  });
}
