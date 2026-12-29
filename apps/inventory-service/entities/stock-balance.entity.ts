import type { StockState } from "@contracts";
import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("stock_balances")
export class StockBalanceEntity {
  @PrimaryColumn("bigint") id!: string;
  @Column("text") merchant!: string;
  @Column("text", { name: "warehouse" }) warehouseId!: string;
  @Column("text") sku!: string;
  @Column("text") lot!: string;
  @Column("text") location!: string;
  @Column("text") state!: StockState;
  @Column("integer") quantity!: number;
  @Column("integer") version!: number;
}
