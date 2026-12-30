import { DocsController } from "@api-gateway/controllers/docs.controller";
import { ProxyController } from "@api-gateway/controllers/proxy.controller";
import { DocsService } from "@api-gateway/services/docs.service";
import { ProxyService } from "@api-gateway/services/proxy.service";
import { ConfigService } from "@configuration/config.service";
import { Module } from "@nestjs/common";
import { ThrottlerModule } from "@nestjs/throttler";

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [{ name: "default", ttl: 1000, limit: config.get("REQUESTS_PER_SECOND") }],
        getTracker: (req) => String(req.headers?.authorization ?? req.ip ?? "anonymous"),
      }),
    }),
  ],
  controllers: [DocsController, ProxyController],
  providers: [DocsService, ProxyService],
})
export class AppModule {}
