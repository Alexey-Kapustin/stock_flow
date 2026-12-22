import { AppModule } from "@billing/app.module";
import { bootstrap } from "@configuration/bootstrap";

await bootstrap("billing-service", AppModule, {
  migrations: `${import.meta.dir}/migrations`,
  kafkaGroup: "billing-service",
});
