import { AnalyticsController } from "@analytics/controllers/analytics.controller";
import { AnalyticsRepository } from "@analytics/repositories/report.repository";
import { AnalyticsService } from "@analytics/services/analytics.service";
import { AnalyticsEventsService } from "@analytics/services/events.service";
import { EventSubscriber } from "@messaging/event-subscriber";

@EventSubscriber(AnalyticsEventsService, {
  controllers: [AnalyticsController],
  providers: [AnalyticsRepository, AnalyticsService],
})
export class AppModule {}
