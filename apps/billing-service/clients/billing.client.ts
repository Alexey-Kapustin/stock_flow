import type { Operation } from "@billing/models/tariff";
import { internal } from "@configuration/http";
import { Injectable } from "@nestjs/common";
@Injectable()
export class LedgerClient {
  operations(merchant: string, id: string) {
    return internal<Operation[]>("inventory", "/internal/operations/" + id, merchant, "billing");
  }
}
