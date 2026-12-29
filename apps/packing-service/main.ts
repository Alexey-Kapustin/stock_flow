import { bootstrap } from "@configuration/bootstrap";
import { DocumentEntity } from "@configuration/document.entity";
import { AppModule } from "@packing/app.module";

await bootstrap("packing-service", AppModule, {
  database: { directory: `${import.meta.dir}/migrations`, entities: [DocumentEntity] },
});
