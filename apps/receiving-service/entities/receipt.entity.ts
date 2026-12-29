import type { Receipt, ReceiptRecord } from "@receiving/models/receipt";
import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("receipts")
export class ReceiptEntity {
  @PrimaryColumn("text") merchant!: string;
  @PrimaryColumn("text") id!: string;
  @Column("text") warehouse!: string;
  @Column("text") document!: string;
  @Column("text") fingerprint!: string;
  @Column("jsonb") payload!: Receipt;
  @Column("text") status!: ReceiptRecord["status"];
}
