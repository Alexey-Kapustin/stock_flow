import { AppModule } from "@billing/app.module";
import { ClosedInvoiceEntity } from "@billing/entities/closed-invoice.entity";
import { InvoiceLineEntity } from "@billing/entities/invoice-line.entity";
import { bootstrap } from "@configuration/bootstrap";

await bootstrap("billing-service", AppModule, {
  database: { directory: `${import.meta.dir}/migrations`, entities: [ClosedInvoiceEntity, InvoiceLineEntity] },
  kafkaGroup: "billing-service",
});
