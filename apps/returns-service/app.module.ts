import { Module } from "@nestjs/common";
import { DocumentsRepository } from "../../packages/configuration/documents";
import { ReturnsClient } from "./clients/returns.client";
import { ReturnsController } from "./controllers/returns.controller";
import { ReturnsService } from "./services/returns.service";

@Module({ controllers: [ReturnsController], providers: [ReturnsClient, ReturnsService, DocumentsRepository] })
export class AppModule {}
