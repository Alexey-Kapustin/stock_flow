import { bootstrap } from "../../packages/configuration/bootstrap";
import { AppModule } from "./app.module";

await bootstrap("shipping-service", AppModule, {
  migrations: `${import.meta.dir}/migrations`,
  kafkaGroup: "shipping-service",
});
