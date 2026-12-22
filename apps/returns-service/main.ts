import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@returns/app.module";

await bootstrap("returns-service", AppModule, { migrations: `${import.meta.dir}/migrations` });
