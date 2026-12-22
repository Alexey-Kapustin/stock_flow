import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@receiving/app.module";

await bootstrap("receiving-service", AppModule, {
  migrations: `${import.meta.dir}/migrations`,
  kafkaGroup: "receiving-service",
});
