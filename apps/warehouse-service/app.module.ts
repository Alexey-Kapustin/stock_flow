import { Module } from "@nestjs/common";
import { OperationJobs } from "@resilience/jobs";
import { TransfersController } from "@warehouse/controllers/transfers.controller";
import { WarehousesController } from "@warehouse/controllers/warehouses.controller";
import { TransfersRepository } from "@warehouse/repositories/transfers.repository";
import { WarehousesRepository } from "@warehouse/repositories/warehouses.repository";
import { TransfersService } from "@warehouse/services/transfers.service";
import { WarehousesService } from "@warehouse/services/warehouses.service";

@Module({
  controllers: [TransfersController, WarehousesController],
  providers: [TransfersRepository, WarehousesRepository, TransfersService, WarehousesService, OperationJobs],
})
export class AppModule {}
