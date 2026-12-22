import { CatalogController } from "@catalog/controllers/catalog.controller";
import { CatalogRepository } from "@catalog/repositories/products.repository";
import { CatalogService } from "@catalog/services/catalog.service";
import { Module } from "@nestjs/common";

@Module({ controllers: [CatalogController], providers: [CatalogRepository, CatalogService] })
export class AppModule {}
