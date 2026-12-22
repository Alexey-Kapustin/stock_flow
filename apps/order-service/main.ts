import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@order/app.module";

await bootstrap("order-service", AppModule, {
  migrations: `${import.meta.dir}/migrations`,
  kafkaGroup: "order-service",
});
