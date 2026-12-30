import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("warehouses")
export class WarehouseEntity {
  @PrimaryColumn("text") id!: string;
  @Column("text") name!: string;
  @Column("text", { name: "city_id" }) cityId!: string;
  @Column("double precision") latitude!: number;
  @Column("double precision") longitude!: number;
  @Column("integer", { name: "layout_version" }) layoutVersion!: number;
}
