import { InvoicesService } from "@billing/services/invoices.service";
import { Workflow, type WorkflowContext } from "@nestjs/workflows";
import { log } from "@observability";

@Workflow("billing.reconcile-delivery")
export class InvoiceWorkflow {
  constructor(private readonly invoices: InvoicesService) {}

  async run(ctx: WorkflowContext, { merchant, orderId }: { merchant: string; orderId: string }) {
    const consistent = await ctx.step("reconcile", () => this.invoices.repair(merchant, orderId), { retry: 12 });
    if (!consistent)
      await ctx.step("report-discrepancy", () => {
        log("error", "delivered invoice requires review", { merchant, orderId });
      });
    return { consistent };
  }
}
