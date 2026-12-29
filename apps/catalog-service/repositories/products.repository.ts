import { ProductEntity } from "@catalog/entities/product.entity";
import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { Product } from "@contracts/responses";
import { Inject, Injectable } from "@nestjs/common";

@Injectable()
export class CatalogRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  async list(merchant: string): Promise<Product[]> {
    const rows = await this.db.getRepository(ProductEntity).find({ where: { merchant }, order: { sku: "ASC" } });
    return rows.map(({ sku, barcode, weight, width, depth, height }) => ({
      sku,
      barcode,
      weight,
      width,
      depth,
      height,
      volume: width * depth * height,
    }));
  }
}
