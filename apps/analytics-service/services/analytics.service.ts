import { AnalyticsRepository } from "@analytics/repositories/report.repository";
import { Injectable } from "@nestjs/common";

@Injectable()
export class AnalyticsService {
  constructor(private readonly repository: AnalyticsRepository) {}
  orders(merchant: string) {
    return this.repository.orders(merchant);
  }
}
