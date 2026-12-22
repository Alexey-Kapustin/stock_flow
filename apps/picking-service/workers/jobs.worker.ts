import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import type { Db } from "../../../packages/configuration/database";
import { DATABASE } from "../../../packages/configuration/tokens";
import { monitor } from "./metrics";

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
