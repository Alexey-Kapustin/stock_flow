import { AppModule } from "@auth/app.module";
import { bootstrap } from "@configuration/bootstrap";

await bootstrap("auth-service", AppModule);
