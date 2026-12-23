import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import { Inject, Injectable } from "@nestjs/common";
import { monitor } from "@picking/workers/metrics";
import { BackgroundWorker } from "@resilience/worker";

@Injectable()
export class JobsWorker extends BackgroundWorker {
  constructor(@Inject(DATABASE) private readonly db: Db) {
    super();
  }
  protected tasks() {
    return [monitor(this.db)];
  }
}
