import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@identity/app.module";

await bootstrap("identity-service", AppModule);
