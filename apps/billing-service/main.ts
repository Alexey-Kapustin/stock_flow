import { bootstrap } from "../../packages/configuration/bootstrap";
import { AppModule } from "./app.module";

await bootstrap("billing-service", AppModule, {
  migrations: `${import.meta.dir}/migrations`,
  kafkaGroup: "billing-service",
});
