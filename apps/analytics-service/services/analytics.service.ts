import { Inject, Injectable } from "@nestjs/common";
import { AnalyticsRepository } from "../repositories/report.repository";
@Injectable()
export class AnalyticsService {
  constructor(@Inject(AnalyticsRepository) private readonly repository: AnalyticsRepository) {}
  orders(merchant: string) {
    return this.repository.orders(merchant);
  }
}
