import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("reservation_lines")
export class ReservationLineEntity {
  @PrimaryColumn("text", { name: "line_id" }) lineId!: string;
  @Column("text", { name: "reservation_id" }) reservationId!: string;
  @Column("text") sku!: string;
  @Column("text") lot!: string;
  @Column("text") location!: string;
  @Column("integer") quantity!: number;
  @Column("integer") picked!: number;
  @Column("integer") disputed!: number;
}
