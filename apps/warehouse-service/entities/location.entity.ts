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
}
