import { CatalogRepository } from "@catalog/repositories/products.repository";
import { Inject, Injectable } from "@nestjs/common";
@Injectable()
export class CatalogService {
  constructor(@Inject(CatalogRepository) private readonly repository: CatalogRepository) {}
  list(merchant: string) {
    return this.repository.list(merchant);
  }
}
