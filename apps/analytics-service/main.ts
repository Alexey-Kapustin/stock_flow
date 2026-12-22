import { bootstrap } from "../../packages/configuration/bootstrap";
import { AppModule } from "./app.module";

await bootstrap("analytics-service", AppModule, {
  migrations: `${import.meta.dir}/migrations`,
  kafkaGroup: "analytics-service",
});
