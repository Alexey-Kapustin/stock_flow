import { bootstrap } from "../../packages/configuration/bootstrap";
import { AppModule } from "./app.module";

await bootstrap("warehouse-service", AppModule, { migrations: `${import.meta.dir}/migrations` });
