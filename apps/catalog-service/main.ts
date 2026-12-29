import { AppModule } from "@catalog/app.module";
import { ProductEntity } from "@catalog/entities/product.entity";
import { bootstrap } from "@configuration/bootstrap";

await bootstrap("catalog-service", AppModule, {
  database: { directory: `${import.meta.dir}/migrations`, entities: [ProductEntity] },
});
