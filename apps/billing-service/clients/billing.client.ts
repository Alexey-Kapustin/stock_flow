import { internal } from "@configuration/http";
import { operation } from "@contracts/responses";
import { Injectable } from "@nestjs/common";
@Injectable()
export class LedgerClient {
  operations(merchant: string, id: string) {
    return internal(operation.array(), "inventory", "/internal/operations/" + id, merchant, "billing");
  }
}
