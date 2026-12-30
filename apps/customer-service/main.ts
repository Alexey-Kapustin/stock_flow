import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@customer/app.module";

await bootstrap("customer-service", AppModule, {
  database: { directory: `${import.meta.dir}/migrations` },
});
