import type { Invoice } from "@billing/services/invoices.service";
import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("closed_invoices")
export class ClosedInvoiceEntity {
  @PrimaryColumn("text") merchant!: string;
  @PrimaryColumn("text") invoice!: string;
  @Column("jsonb") snapshot!: Invoice;
}
