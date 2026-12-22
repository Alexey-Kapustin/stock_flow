import { Module } from "@nestjs/common";
import { DocumentsRepository } from "../../packages/configuration/documents";
import { ShipmentClient } from "../../packages/configuration/shipment";
import { PackingController } from "./controllers/packing.controller";
import { PackingService } from "./services/packing.service";

@Module({ controllers: [PackingController], providers: [PackingService, DocumentsRepository, ShipmentClient] })
export class AppModule {}
