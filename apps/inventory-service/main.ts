import { bootstrap } from "../../packages/configuration/bootstrap";
import { AppModule } from "./app.module";

await bootstrap("inventory-service", AppModule, { migrations: `${import.meta.dir}/migrations` });
