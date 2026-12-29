import type { Charge } from "@billing/models/tariff";
import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("invoice_lines")
export class InvoiceLineEntity {
  @PrimaryColumn("text") merchant!: string;
  @PrimaryColumn("text", { name: "operation" }) operationId!: string;
  @Column("text") invoice!: string;
  @Column("text") kind!: Charge["kind"];
  @Column("integer") quantity!: number;
  @Column("text") tariff!: string;
  @Column("integer") rate!: number;
  @Column("bigint", { transformer: { from: Number, to: (value: number) => value } }) amount!: number;
  @Column("text") source!: string;
}
