import { Module } from "@nestjs/common";
import { AnalyticsController } from "./controllers/analytics.controller";
import { AnalyticsRepository } from "./repositories/report.repository";
import { AnalyticsService } from "./services/analytics.service";
import { AnalyticsEventsService } from "./services/events.service";
import { OutboxService } from "../../packages/messaging/outbox.service";
import { EventsController, EventHandler } from "../../packages/messaging/events.controller";
import { InboxService } from "../../packages/messaging/inbox.service";

@Module({
  controllers: [AnalyticsController, EventsController],
  providers: [
    AnalyticsRepository,
    AnalyticsService,
    { provide: EventHandler, useClass: AnalyticsEventsService },
    OutboxService,
    InboxService,
  ],
})
export class AppModule {}
