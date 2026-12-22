import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import type { Db } from "../../../packages/configuration/database";
import { DATABASE } from "../../../packages/configuration/tokens";

@Injectable()
export class CatalogRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}
  async list(merchant: string) {
    return (
      await sql`select sku, barcode, weight, width, depth, height, width*depth*height as volume
    from products where merchant=${merchant} order by sku`.execute(this.db)
    ).rows;
  }
}
