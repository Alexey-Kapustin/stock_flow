import { CommandsController } from "@inventory/controllers/commands.controller";
import { InventoryController } from "@inventory/controllers/inventory.controller";
import { InventoryRepository } from "@inventory/repositories/inventory.repository";
import { LedgerRepository } from "@inventory/repositories/ledger.repository";
import { InventoryQueryService } from "@inventory/services/inventory-query.service";
import { LogisticsService } from "@inventory/services/logistics.service";
import { PlansService } from "@inventory/services/plans.service";
import { StockReceivingService } from "@inventory/services/receiving.service";
import { ReservationsService } from "@inventory/services/reservations.service";
import { JobsWorker } from "@inventory/workers/jobs.worker";
import { OutboxService } from "@messaging/outbox.service";
import { Module } from "@nestjs/common";

@Module({
  controllers: [CommandsController, InventoryController],
  providers: [
    InventoryRepository,
    LedgerRepository,
    InventoryQueryService,
    LogisticsService,
    PlansService,
    StockReceivingService,
    ReservationsService,
    JobsWorker,
    OutboxService,
  ],
})
export class AppModule {}
