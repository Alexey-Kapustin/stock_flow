import { bootstrap } from "@configuration/bootstrap";
import { DocumentEntity } from "@configuration/document.entity";
import { AppModule } from "@shipping/app.module";

await bootstrap("shipping-service", AppModule, {
  database: { directory: `${import.meta.dir}/migrations`, entities: [DocumentEntity] },
  kafkaGroup: "shipping-service",
});
