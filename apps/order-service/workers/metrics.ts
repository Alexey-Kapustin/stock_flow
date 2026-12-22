import type { Db } from "@configuration/database";
import { orderStatus, reservationStates } from "@contracts";
import { periodic } from "@messaging";
import { updateStateSizes } from "@observability";
import { sql } from "kysely";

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
