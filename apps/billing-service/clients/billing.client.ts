import { Injectable } from "@nestjs/common";
import { internal } from "../../../packages/configuration/http";
import type { Operation } from "../models/tariff";
@Injectable()
export class LedgerClient {
  operations(merchant: string, id: string) {
    return internal<Operation[]>("inventory", "/internal/operations/" + id, merchant, "billing");
  }
}
