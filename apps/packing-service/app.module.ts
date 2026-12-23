import { ShipmentClient } from "@configuration/shipment";
import { Module } from "@nestjs/common";
import { PackingController } from "@packing/controllers/packing.controller";
import { PackingService } from "@packing/services/packing.service";
import { OperationJobs } from "@resilience/jobs";

@Module({ controllers: [PackingController], providers: [PackingService, OperationJobs, ShipmentClient] })
export class AppModule {}
