import { Module } from "@nestjs/common";
import { TransfersController } from "./controllers/transfers.controller";
import { WarehousesController } from "./controllers/warehouses.controller";
import { WarehousesRepository } from "./repositories/warehouses.repository";
import { TransfersService } from "./services/transfers.service";
import { WarehousesService } from "./services/warehouses.service";
import { DocumentsRepository } from "../../packages/configuration/documents";

@Module({
  controllers: [TransfersController, WarehousesController],
  providers: [WarehousesRepository, TransfersService, WarehousesService, DocumentsRepository],
})
export class AppModule {}
