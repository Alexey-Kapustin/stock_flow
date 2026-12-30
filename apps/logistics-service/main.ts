import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@logistics/app.module";

await bootstrap("logistics-service", AppModule, {
  database: { directory: `${import.meta.dir}/migrations` },
});
