import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@packing/app.module";

await bootstrap("packing-service", AppModule, { migrations: `${import.meta.dir}/migrations` });
