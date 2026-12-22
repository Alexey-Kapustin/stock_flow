import { Inject, Injectable } from "@nestjs/common";
import { CatalogRepository } from "../repositories/products.repository";
@Injectable()
export class CatalogService {
  constructor(@Inject(CatalogRepository) private readonly repository: CatalogRepository) {}
  list(merchant: string) {
    return this.repository.list(merchant);
  }
}
