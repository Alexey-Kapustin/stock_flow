import { missing } from "@configuration/errors";
import type { Input } from "@configuration/validation";
import type { ProfileUpdate } from "@contracts/customers";
import type { customerQuery } from "@contracts/pagination";
import { CustomersRepository } from "@customer/repositories/customers.repository";
import { Injectable } from "@nestjs/common";

@Injectable()
export class CustomersService {
  constructor(private readonly store: CustomersRepository) {}
  project(merchant: string, body: ProfileUpdate) {
    return this.store.project(merchant, body);
  }
  list(merchant: string, query: Input<typeof customerQuery>) {
    return this.store.list(merchant, query);
  }
  async detail(merchant: string, id: string) {
    const row = await this.store.detail(merchant, id);
    if (!row) throw missing("CUSTOMER_NOT_FOUND");
    return row;
  }
}
