import { bootstrap } from "../../packages/configuration/bootstrap";
import { AppModule } from "./app.module";

await bootstrap("catalog-service", AppModule, { migrations: `${import.meta.dir}/migrations` });
