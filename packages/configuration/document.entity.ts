import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("documents")
export class DocumentEntity {
  @PrimaryColumn("text") merchant!: string;
  @PrimaryColumn("text") id!: string;
  @Column("jsonb") body!: unknown;
}
