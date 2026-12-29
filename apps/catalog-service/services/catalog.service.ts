import { CatalogRepository } from "@catalog/repositories/products.repository";
import { Injectable } from "@nestjs/common";

@Injectable()
export class CatalogService {
  constructor(private readonly repository: CatalogRepository) {}
  list(merchant: string) {
    return this.repository.list(merchant);
  }
}
