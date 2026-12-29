import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("shipping_rates")
export class ShippingRateEntity {
  @PrimaryColumn("text", { name: "warehouse" }) warehouseId!: string;
  @Column("integer") cost!: number;
  @Column("integer", { name: "dispatch_minutes" }) dispatchMinutes!: number;
  @Column("integer", { name: "distance_km" }) distanceKm!: number;
}
