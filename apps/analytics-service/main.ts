import { AppModule } from "@analytics/app.module";
import { bootstrap } from "@configuration/bootstrap";

await bootstrap("analytics-service", AppModule, {
  migrations: `${import.meta.dir}/migrations`,
  kafkaGroup: "analytics-service",
});
