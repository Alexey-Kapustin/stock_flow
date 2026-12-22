import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { monitor } from "@picking/workers/metrics";

@Injectable()
export class JobsWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private stops: Array<() => Promise<void>> = [];
  constructor(@Inject(DATABASE) private readonly db: Db) {}
  onApplicationBootstrap() {
    this.stops = [monitor(this.db)];
  }
  async onModuleDestroy() {
    await Promise.all(this.stops.map((stop) => stop()));
  }
}
