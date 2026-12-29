import { AnalyticsService } from "@analytics/services/analytics.service";
import { CurrentUser, type Identity } from "@configuration/auth";
import { Controller, Get } from "@nestjs/common";

@Controller("v1/analytics")
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}
  @Get("orders")
  orders(@CurrentUser("merchant") who: Identity) {
    return this.analytics.orders(who.merchant);
  }
}
