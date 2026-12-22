import { bootstrap } from "../../packages/configuration/bootstrap";
import { AppModule } from "./app.module";

await bootstrap("order-service", AppModule, {
  migrations: `${import.meta.dir}/migrations`,
  kafkaGroup: "order-service",
});
