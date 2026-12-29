import { bootstrap } from "@configuration/bootstrap";
import { DocumentEntity } from "@configuration/document.entity";
import { AppModule } from "@returns/app.module";

await bootstrap("returns-service", AppModule, {
  database: { directory: `${import.meta.dir}/migrations`, entities: [DocumentEntity] },
});
