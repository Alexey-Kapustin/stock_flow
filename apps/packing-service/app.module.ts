import { DocumentsRepository } from "@configuration/documents";
import { ShipmentClient } from "@configuration/shipment";
import { Module } from "@nestjs/common";
import { PackingController } from "@packing/controllers/packing.controller";
import { PackingService } from "@packing/services/packing.service";

@Module({ controllers: [PackingController], providers: [PackingService, DocumentsRepository, ShipmentClient] })
export class AppModule {}
