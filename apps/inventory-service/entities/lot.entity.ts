import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("lots")
export class LotEntity {
  @PrimaryColumn("text") merchant!: string;
  @PrimaryColumn("text") warehouse!: string;
  @PrimaryColumn("text") sku!: string;
  @PrimaryColumn("text") lot!: string;
  @Column("timestamptz", { name: "received_at" }) receivedAt!: Date;
  @Column("timestamptz", { name: "expires_at", nullable: true }) expiresAt!: Date | null;
}
