import { Module } from "@nestjs/common";
import { NetworkClient } from "./clients/allocation.client";
import { PlansController } from "./controllers/plans.controller";
import { AllocationService } from "./services/planner.service";

@Module({ controllers: [PlansController], providers: [NetworkClient, AllocationService] })
export class AppModule {}
