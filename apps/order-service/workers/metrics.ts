import type { Db } from "@configuration/database";
import { type OrderStatus, orderStatuses } from "@contracts";
import { updateStateSizes } from "@observability";
import { task } from "@resilience/worker";
import { sql } from "kysely";

export function monitor(db: Db) {
  return task("orders metrics", 2000, async () => {
    const { rows } = await sql<{
      state: OrderStatus;
      count: string;
    }>`select status as state, count(*) from orders group by status`.execute(db);
    updateStateSizes("order", orderStatuses.options, rows);
  });
}
