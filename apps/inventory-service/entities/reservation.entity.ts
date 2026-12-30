import type { ReservationState } from "@contracts";
import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("reservations")
export class ReservationEntity {
  @PrimaryColumn("text", { name: "reservation_id" }) reservationId!: string;
  @Column("text") merchant!: string;
  @Column("text", { name: "warehouse" }) warehouseId!: string;
  @Column("text", { name: "order_id" }) orderId!: string;
  @Column("timestamptz", { name: "expires_at" }) expiresAt!: Date;
  @Column("text") state!: ReservationState;
  @Column("integer") version!: number;
  @Column("text", { nullable: true }) worker!: string | null;
  @Column("text", { nullable: true }) tote!: string | null;
  @Column("text", { nullable: true }) carrier!: string | null;
  @Column("text", { name: "parent_id", nullable: true }) parentId!: string | null;
  @Column("text", { name: "plan_id", nullable: true }) planId!: string | null;
  @Column("boolean") confirmed!: boolean;
  @Column("boolean") pinned!: boolean;
  @Column("boolean") offline!: boolean;
  @Column("text", { name: "last_location", nullable: true }) lastLocation!: string | null;
  @Column("text", { nullable: true }) station!: string | null;
}
