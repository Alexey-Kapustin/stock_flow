import type { OrderStatus } from "@contracts";
import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("order_report")
export class OrderReportEntity {
  @PrimaryColumn("text") merchant!: string;
  @PrimaryColumn("text") id!: string;
  @Column("text") status!: OrderStatus;
  @Column("integer") version!: number;
  @Column("timestamptz") updated!: Date;
}
