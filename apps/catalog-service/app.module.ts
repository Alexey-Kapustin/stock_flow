import { Module } from "@nestjs/common";
import { CatalogController } from "./controllers/catalog.controller";
import { CatalogRepository } from "./repositories/products.repository";
import { CatalogService } from "./services/catalog.service";

@Module({ controllers: [CatalogController], providers: [CatalogRepository, CatalogService] })
export class AppModule {}
