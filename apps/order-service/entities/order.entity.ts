import type { OrderStatus } from "@contracts";
import type { StoredOrder } from "@order/models/delivery";
import type { Allocation } from "@order/models/plan";
import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("orders")
export class OrderEntity {
  @PrimaryColumn("text") id!: string;
  @Column("text") merchant!: string;
  @Column("text", { name: "external_id" }) externalId!: string;
  @Column("text", { nullable: true }) warehouse!: string | null;
  @Column("text") fingerprint!: string;
  @Column("text") status!: OrderStatus;
  @Column("text", { nullable: true }) reason!: string | null;
  @Column("timestamptz", { name: "ship_by", nullable: true }) shipBy!: Date | null;
  @Column("timestamptz", { name: "created_at" }) createdAt!: Date;
  @Column("integer", { name: "projection_version" }) projectionVersion!: number;
  @Column("text", { name: "shipment_id", nullable: true }) shipmentId!: string | null;
  @Column("text", { nullable: true }) carrier!: string | null;
  @Column("jsonb", { nullable: true }) allocation!: Allocation | null;
  @Column("jsonb", { nullable: true }) request!: StoredOrder | null;
  @Column("timestamptz", { name: "check_after" }) checkAfter!: Date;
}
