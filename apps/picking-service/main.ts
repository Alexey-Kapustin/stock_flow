import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@picking/app.module";

await bootstrap("picking-service", AppModule, {
  migrations: `${import.meta.dir}/migrations`,
  kafkaGroup: "fulfillment-service",
});
