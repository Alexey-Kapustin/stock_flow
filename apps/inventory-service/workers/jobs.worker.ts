import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import { InventoryRepository } from "@inventory/repositories/inventory.repository";
import { LedgerRepository } from "@inventory/repositories/ledger.repository";
import { expireReservations } from "@inventory/services/expiry";
import { monitor } from "@inventory/workers/metrics";
import { Inject, Injectable } from "@nestjs/common";
import { log, stateSize } from "@observability";
import { BackgroundWorker, task } from "@resilience/worker";

@Injectable()
export class JobsWorker extends BackgroundWorker {
  constructor(
    @Inject(DATABASE) private readonly db: Db,
    @Inject(LedgerRepository) private readonly ledger: LedgerRepository,
    @Inject(InventoryRepository) private readonly inventory: InventoryRepository,
  ) {
    super();
  }
  protected tasks() {
    let previous = 0;
    return [
      monitor(this.db),
      task("inventory reconciliation", 2000, async () => {
        const count = await this.ledger.audit();
        stateSize.set({ state: "stock_mismatches" }, count);
        if (count && count !== previous)
          log("error", "stock excluded from reservation after reconciliation", { count });
        previous = count;
      }),
      task("reservation expiry", 500, () => expireReservations(this.inventory)),
    ];
  }
}
