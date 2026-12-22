import { Module } from "@nestjs/common";
import { ReturnsClient } from "./clients/returns.client";
import { ReturnsController } from "./controllers/returns.controller";
import { ReturnsService } from "./services/returns.service";
import { DocumentsRepository } from "../../packages/configuration/documents";

@Module({ controllers: [ReturnsController], providers: [ReturnsClient, ReturnsService, DocumentsRepository] })
export class AppModule {}
