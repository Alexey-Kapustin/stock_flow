import { Injectable, Inject, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { DATABASE } from "../../../packages/configuration/tokens";
import type { Db } from "../../../packages/configuration/database";
import { monitor } from "./metrics";
import { periodic } from "../../../packages/messaging";
import { ReservationsService } from "../services/reservations.service";

@Injectable()
export class JobsWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private stops: Array<() => Promise<void>> = [];
  constructor(
    @Inject(DATABASE) private readonly db: Db,
    @Inject(ReservationsService) private readonly reservations: ReservationsService,
  ) {}
  onApplicationBootstrap() {
    this.stops = [monitor(this.db), periodic("reservation expiry failed", 500, () => this.reservations.expire())];
  }
  async onModuleDestroy() {
    await Promise.all(this.stops.map((stop) => stop()));
  }
}
