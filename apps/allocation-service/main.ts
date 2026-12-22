import { AppModule } from "@allocation/app.module";
import { bootstrap } from "@configuration/bootstrap";

await bootstrap("allocation-service", AppModule);
