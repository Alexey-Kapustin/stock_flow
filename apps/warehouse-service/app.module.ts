import { DocumentsRepository } from "@configuration/documents";
import { Module } from "@nestjs/common";
import { TransfersController } from "@warehouse/controllers/transfers.controller";
import { WarehousesController } from "@warehouse/controllers/warehouses.controller";
import { WarehousesRepository } from "@warehouse/repositories/warehouses.repository";
import { TransfersService } from "@warehouse/services/transfers.service";
import { WarehousesService } from "@warehouse/services/warehouses.service";

@Module({
  controllers: [TransfersController, WarehousesController],
  providers: [WarehousesRepository, TransfersService, WarehousesService, DocumentsRepository],
})
export class AppModule {}
