import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("order_lines")
export class OrderLineEntity {
  @PrimaryColumn("text", { name: "order_id" }) orderId!: string;
  @PrimaryColumn("text") sku!: string;
  @Column("integer") quantity!: number;
}
