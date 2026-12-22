import { Module } from "@nestjs/common";
import { PackingController } from "./controllers/packing.controller";
import { PackingService } from "./services/packing.service";
import { DocumentsRepository } from "../../packages/configuration/documents";
import { ShipmentClient } from "../../packages/configuration/shipment";

@Module({ controllers: [PackingController], providers: [PackingService, DocumentsRepository, ShipmentClient] })
export class AppModule {}
