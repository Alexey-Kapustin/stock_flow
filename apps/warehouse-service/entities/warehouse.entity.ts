import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("warehouses")
export class WarehouseEntity {
  @PrimaryColumn("text") id!: string;
  @Column("text") name!: string;
}
