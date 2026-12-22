import { bootstrap } from "../../packages/configuration/bootstrap";
import { AppModule } from "./app.module";

await bootstrap("picking-service", AppModule, {
  migrations: `${import.meta.dir}/migrations`,
  kafkaGroup: "fulfillment-service",
});
