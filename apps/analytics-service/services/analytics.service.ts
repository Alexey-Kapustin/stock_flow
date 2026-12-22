import { AnalyticsRepository } from "@analytics/repositories/report.repository";
import { Inject, Injectable } from "@nestjs/common";
@Injectable()
export class AnalyticsService {
  constructor(@Inject(AnalyticsRepository) private readonly repository: AnalyticsRepository) {}
  orders(merchant: string) {
    return this.repository.orders(merchant);
  }
}
