import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("locations")
export class LocationEntity {
  @PrimaryColumn("text") warehouse!: string;
  @PrimaryColumn("text") id!: string;
  @Column("text") zone!: string;
  @Column("text") kind!: string;
  @Column("integer", { name: "max_weight" }) maxWeight!: number;
  @Column("integer", { name: "max_volume" }) maxVolume!: number;
  @Column("integer") x!: number;
  @Column("integer") y!: number;
  @Column("boolean") blocked!: boolean;
  @Column("text", { name: "access_node", nullable: true }) accessNode!: string | null;
  @Column("integer", { nullable: true }) aisle!: number | null;
  @Column("integer", { nullable: true }) rack!: number | null;
  @Column("integer", { nullable: true }) tier!: number | null;
  @Column("integer", { nullable: true }) bay!: number | null;
  @Column("integer", { name: "width_mm", nullable: true }) width!: number | null;
  @Column("integer", { name: "depth_mm", nullable: true }) depth!: number | null;
  @Column("integer", { name: "height_mm", nullable: true }) height!: number | null;
}
