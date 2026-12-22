import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@inventory/app.module";

await bootstrap("inventory-service", AppModule, { migrations: `${import.meta.dir}/migrations` });
