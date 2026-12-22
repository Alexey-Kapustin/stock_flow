import { Controller, Get, Inject, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { auth } from "../../../packages/configuration/http";
import { AnalyticsService } from "../services/analytics.service";
@Controller("v1/analytics")
export class AnalyticsController {
  constructor(@Inject(AnalyticsService) private readonly analytics: AnalyticsService) {}
  @Get("orders")
  orders(@Req() req: FastifyRequest) {
    return this.analytics.orders(auth(req, "merchant").merchant);
  }
}
