import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@shipping/app.module";

await bootstrap("shipping-service", AppModule, {
  migrations: `${import.meta.dir}/migrations`,
  kafkaGroup: "shipping-service",
});
