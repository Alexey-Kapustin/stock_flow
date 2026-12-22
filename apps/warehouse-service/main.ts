import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@warehouse/app.module";

await bootstrap("warehouse-service", AppModule, { migrations: `${import.meta.dir}/migrations` });
