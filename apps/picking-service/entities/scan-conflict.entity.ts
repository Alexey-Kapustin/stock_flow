import type { Sync } from "@contracts/network";
import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("conflicts")
export class ScanConflictEntity {
  @PrimaryColumn("text") merchant!: string;
  @PrimaryColumn("text", { name: "task_id" }) taskId!: string;
  @PrimaryColumn("text", { name: "scan_id" }) scanId!: string;
  @Column("text") warehouse!: string;
  @Column("text") reason!: string;
  @Column("jsonb") payload!: Sync["scans"][number];
}
