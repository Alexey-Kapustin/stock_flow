import { NetworkClient } from "@allocation/clients/allocation.client";
import { PlansController } from "@allocation/controllers/plans.controller";
import { AllocationService } from "@allocation/services/planner.service";
import { Module } from "@nestjs/common";

@Module({ controllers: [PlansController], providers: [NetworkClient, AllocationService] })
export class AppModule {}
