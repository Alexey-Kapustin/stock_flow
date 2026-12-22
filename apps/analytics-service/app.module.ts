import { Module } from "@nestjs/common";
import { EventHandler, EventsController } from "../../packages/messaging/events.controller";
import { InboxService } from "../../packages/messaging/inbox.service";
import { OutboxService } from "../../packages/messaging/outbox.service";
import { AnalyticsController } from "./controllers/analytics.controller";
import { AnalyticsRepository } from "./repositories/report.repository";
import { AnalyticsService } from "./services/analytics.service";
import { AnalyticsEventsService } from "./services/events.service";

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
