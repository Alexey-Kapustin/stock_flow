import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("products")
export class ProductEntity {
  @PrimaryColumn("text") merchant!: string;
  @PrimaryColumn("text") sku!: string;
  @Column("text") barcode!: string;
  @Column("integer") weight!: number;
  @Column("integer") width!: number;
  @Column("integer") depth!: number;
  @Column("integer") height!: number;
}
