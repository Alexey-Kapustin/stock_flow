import { DocumentsRepository } from "@configuration/documents";
import { Module } from "@nestjs/common";
import { ReturnsClient } from "@returns/clients/returns.client";
import { ReturnsController } from "@returns/controllers/returns.controller";
import { ReturnsService } from "@returns/services/returns.service";

@Module({ controllers: [ReturnsController], providers: [ReturnsClient, ReturnsService, DocumentsRepository] })
export class AppModule {}
