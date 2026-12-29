import { type Db, identifier, lock, once, type Tx } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { JsonObject, JsonValue } from "@contracts/json";
import { reservationQueries } from "@inventory/repositories/reservation-queries";
import { move, stockLock } from "@inventory/repositories/stock-movements";
import { storageQueries } from "@inventory/repositories/storage-queries";
import type { InventoryStore, InventoryTransaction } from "@inventory/services/types";
import { publish } from "@messaging";
import { Inject, Injectable } from "@nestjs/common";
import { retryTransaction } from "@resilience/policy";

function transaction(tx: Tx): InventoryTransaction {
  return {
    identify: identifier,
    once: (merchant, kind, key, payload, run) => once(tx, merchant, kind, key, payload, run),
    lockStock: (scope) => stockLock(tx, scope),
    lockPutaway: (warehouse) => lock(tx, "putaway-capacity", [warehouse]),
    publish: (event) => publish(tx, event),
    move: (ctx, kind, item, source, target) => move(tx, ctx, kind, item, source, target),
    ...reservationQueries(tx),
    ...storageQueries(tx),
  };
}

@Injectable()
export class InventoryRepository implements InventoryStore {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  transaction<T>(work: (tx: InventoryTransaction) => Promise<T>, consistentRead?: boolean) {
    return retryTransaction(() =>
      this.db.transaction(consistentRead ? "REPEATABLE READ" : "READ COMMITTED", (tx) => work(transaction(tx))),
    );
  }

  command<T extends JsonValue>(
    merchant: string,
    kind: string,
    key: string,
    payload: JsonObject,
    run: (tx: InventoryTransaction) => Promise<T>,
  ) {
    return this.transaction((tx) => tx.once(merchant, kind, key, payload, () => run(tx)));
  }

  async expired() {
    return this.db.sql<{ merchant: string; orderId: string; warehouse: string }[]>`
        select merchant, order_id as "orderId", warehouse from reservations
        where state = 'ACTIVE' and not pinned and expires_at <= clock_timestamp() order by expires_at limit 50`;
  }
}
