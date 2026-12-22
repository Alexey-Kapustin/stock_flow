import { Module } from "@nestjs/common";
import { CommandsController } from "./controllers/commands.controller";
import { InventoryController } from "./controllers/inventory.controller";
import { InventoryRepository } from "./repositories/inventory.repository";
import { LedgerRepository } from "./repositories/ledger.repository";
import { LogisticsService } from "./services/logistics.service";
import { PlansService } from "./services/plans.service";
import { StockReceivingService } from "./services/receiving.service";
import { ReservationsService } from "./services/reservations.service";
import { JobsWorker } from "./workers/jobs.worker";
import { OutboxService } from "../../packages/messaging/outbox.service";

@Module({
  controllers: [CommandsController, InventoryController],
  providers: [
    InventoryRepository,
    LedgerRepository,
    LogisticsService,
    PlansService,
    StockReceivingService,
    ReservationsService,
    JobsWorker,
    OutboxService,
  ],
})
export class AppModule {}
