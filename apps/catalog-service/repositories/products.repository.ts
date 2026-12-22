import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { Product } from "@contracts/responses";
import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";

@Injectable()
export class CatalogRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}
  async list(merchant: string) {
    return (
      await sql<Product>`select sku, barcode, weight, width, depth, height, width*depth*height as volume
    from products where merchant=${merchant} order by sku`.execute(this.db)
    ).rows;
  }
}
