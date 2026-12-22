import { AppModule } from "@api-gateway/app.module";
import { bootstrap } from "@configuration/bootstrap";

await bootstrap("api-gateway", AppModule);
