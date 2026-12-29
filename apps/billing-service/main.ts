import { AppModule } from "@billing/app.module";
import { ClosedInvoiceEntity } from "@billing/entities/closed-invoice.entity";
import { InvoiceLineEntity } from "@billing/entities/invoice-line.entity";
import { BillingWorkflows1800000000000 } from "@billing/migrations/1800000000000-workflows";
import { bootstrap } from "@configuration/bootstrap";

await bootstrap("billing-service", AppModule, {
  database: {
    directory: `${import.meta.dir}/migrations`,
    entities: [ClosedInvoiceEntity, InvoiceLineEntity],
    migrations: [BillingWorkflows1800000000000],
  },
  kafkaGroup: "billing-service",
});
