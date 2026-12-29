import { bootstrap } from "@configuration/bootstrap";
import { DocumentEntity } from "@configuration/document.entity";
import { AppModule } from "@warehouse/app.module";
import { LocationEntity } from "@warehouse/entities/location.entity";
import { ShippingRateEntity } from "@warehouse/entities/shipping-rate.entity";
import { WarehouseEntity } from "@warehouse/entities/warehouse.entity";

await bootstrap("warehouse-service", AppModule, {
  database: {
    directory: `${import.meta.dir}/migrations`,
    entities: [LocationEntity, ShippingRateEntity, WarehouseEntity, DocumentEntity],
  },
});
