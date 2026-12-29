import { LedgerClient } from "@billing/clients/billing.client";
import { InvoicesController } from "@billing/controllers/invoices.controller";
import { workflowSchema } from "@billing/migrations/1800000000000-workflows";
import { InvoicesRepository } from "@billing/repositories/invoices.repository";
import { BillingEventsService } from "@billing/services/events.service";
import { InvoiceWorkflow } from "@billing/services/invoice.workflow";
import { InvoicesService } from "@billing/services/invoices.service";
import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import { EventSubscriber } from "@messaging/event-subscriber";
import { WorkflowStorage, WorkflowsModule } from "@nestjs/workflows";
import { fromTypeOrm, PostgresWorkflowStore } from "@nestjs/workflows/postgres";

@EventSubscriber(BillingEventsService, {
  imports: [WorkflowsModule.forRoot({ worker: { concurrency: 4 } })],
  controllers: [InvoicesController],
  providers: [
    LedgerClient,
    InvoicesRepository,
    InvoicesService,
    InvoiceWorkflow,
    {
      provide: PostgresWorkflowStore,
      inject: [DATABASE, WorkflowStorage],
      useFactory: (db: Db, storage: WorkflowStorage) =>
        new PostgresWorkflowStore(
          {
            executor: fromTypeOrm(db),
            schema: workflowSchema,
            migrate: false,
          },
          storage,
        ),
    },
  ],
})
export class AppModule {}
