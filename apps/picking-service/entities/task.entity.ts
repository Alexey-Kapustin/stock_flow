import type { Reservation, ReservationState } from "@contracts";
import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("fulfillment")
export class TaskEntity {
  @PrimaryColumn("text", { name: "order_id" }) orderId!: string;
  @Column("text") merchant!: string;
  @Column("text") warehouse!: string;
  @Column("text", { name: "task_id" }) taskId!: string;
  @Column("text", { name: "shipment_id" }) shipmentId!: string;
  @Column("text") state!: ReservationState;
  @Column("integer", { name: "source_version" }) sourceVersion!: number;
  @Column("jsonb") snapshot!: Reservation;
}
