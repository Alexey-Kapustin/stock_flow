import { LogisticsClient } from "@logistics/clients/logistics.client";
import { LogisticsController } from "@logistics/controllers/logistics.controller";
import { NetworkRepository } from "@logistics/repositories/network.repository";
import { LogisticsService } from "@logistics/services/logistics.service";
import { Module } from "@nestjs/common";

@Module({
  controllers: [LogisticsController],
  providers: [LogisticsClient, NetworkRepository, LogisticsService],
})
export class AppModule {}
