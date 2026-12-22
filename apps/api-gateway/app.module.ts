import { Module } from "@nestjs/common";
import { ThrottlerModule } from "@nestjs/throttler";
import { DocsController } from "./controllers/docs.controller";
import { ProxyController } from "./controllers/proxy.controller";
import { DocsService } from "./services/docs.service";
import { ProxyService } from "./services/proxy.service";

@Module({
  imports: [
    ThrottlerModule.forRoot({
      throttlers: [
        {
          name: "default",
          ttl: 1000,
          limit: Number(process.env.REQUESTS_PER_SECOND ?? 2000),
        },
      ],
      getTracker: (req) => String(req.headers?.authorization ?? req.ip ?? "anonymous"),
    }),
  ],
  controllers: [DocsController, ProxyController],
  providers: [DocsService, ProxyService],
})
export class AppModule {}
