import { AppModule } from "@catalog/app.module";
import { bootstrap } from "@configuration/bootstrap";

await bootstrap("catalog-service", AppModule, { migrations: `${import.meta.dir}/migrations` });
