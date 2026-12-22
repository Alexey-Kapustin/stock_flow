import { Module } from "@nestjs/common";
import { DocsController } from "./controllers/docs.controller";
import { ProxyController } from "./controllers/proxy.controller";
import { DocsService } from "./services/docs.service";
import { ProxyService } from "./services/proxy.service";

@Module({ controllers: [DocsController, ProxyController], providers: [DocsService, ProxyService] })
export class AppModule {}
