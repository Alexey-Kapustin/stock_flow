import { AnalyticsController } from "@analytics/controllers/analytics.controller";
import { AnalyticsRepository } from "@analytics/repositories/report.repository";
import { AnalyticsService } from "@analytics/services/analytics.service";
import { AnalyticsEventsService } from "@analytics/services/events.service";
import { EventHandler } from "@messaging/event-handler";
import { EventsController } from "@messaging/events.controller";
import { InboxService } from "@messaging/inbox.service";
import { OutboxService } from "@messaging/outbox.service";
import { Module } from "@nestjs/common";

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
