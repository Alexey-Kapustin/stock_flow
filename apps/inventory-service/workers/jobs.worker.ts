import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import { ReservationsService } from "@inventory/services/reservations.service";
import { monitor } from "@inventory/workers/metrics";
import { periodic } from "@messaging";
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";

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
