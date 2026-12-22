import { bootstrap } from "../../packages/configuration/bootstrap";
import { AppModule } from "./app.module";

await bootstrap("receiving-service", AppModule, {
  migrations: `${import.meta.dir}/migrations`,
  kafkaGroup: "receiving-service",
});
