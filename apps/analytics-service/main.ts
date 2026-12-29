import { AppModule } from "@analytics/app.module";
import { OrderReportEntity } from "@analytics/entities/order-report.entity";
import { bootstrap } from "@configuration/bootstrap";

await bootstrap("analytics-service", AppModule, {
  database: { directory: `${import.meta.dir}/migrations`, entities: [OrderReportEntity] },
  kafkaGroup: "analytics-service",
});
