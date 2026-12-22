import { Module } from "@nestjs/common";
import { DocumentsRepository } from "../../packages/configuration/documents";
import { TransfersController } from "./controllers/transfers.controller";
import { WarehousesController } from "./controllers/warehouses.controller";
import { WarehousesRepository } from "./repositories/warehouses.repository";
import { TransfersService } from "./services/transfers.service";
import { WarehousesService } from "./services/warehouses.service";

@Module({
  controllers: [TransfersController, WarehousesController],
  providers: [WarehousesRepository, TransfersService, WarehousesService, DocumentsRepository],
})
export class AppModule {}
