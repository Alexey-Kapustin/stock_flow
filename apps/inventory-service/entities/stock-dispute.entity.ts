import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("stock_disputes")
export class StockDisputeEntity {
  @PrimaryColumn("text") id!: string;
  @Column("text") merchant!: string;
  @Column("text") warehouse!: string;
  @Column("text") sku!: string;
  @Column("text") lot!: string;
  @Column("text") location!: string;
  @Column("integer") quantity!: number;
  @Column("text", { name: "order_id" }) orderId!: string;
  @Column("timestamptz", { name: "resolved_at", nullable: true }) resolvedAt!: Date | null;
}
