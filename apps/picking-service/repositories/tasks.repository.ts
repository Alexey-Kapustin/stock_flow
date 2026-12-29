import { type Db, lock, once, type Tx } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { Reservation } from "@contracts";
import type { Sync } from "@contracts/network";
import { publish } from "@messaging";
import { snapshotEvent } from "@messaging/reservation";
import { Inject, Injectable } from "@nestjs/common";
import { ScanConflictEntity } from "@picking/entities/scan-conflict.entity";
import { TaskEntity } from "@picking/entities/task.entity";
import type { Task } from "@picking/models/task";
import { projectTask } from "@picking/services/projection";
import type { Actor, Projection, ScanConflict, TaskKind, Tasks } from "@picking/services/types";

const select = { taskId: true, shipmentId: true, snapshot: true };
@Injectable()
export class TasksRepository implements Tasks {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  repair(merchant: string, snapshot: Reservation) {
    return this.db.transaction((tx) =>
      projectTask(taskProjection(tx), snapshotEvent(merchant, snapshot), async (_, previous) =>
        snapshot.version > previous ? snapshot : undefined,
      ),
    );
  }
  async find(merchant: string, kind: TaskKind, value: string) {
    const where = kind === "task" ? { merchant, taskId: value } : { merchant, shipmentId: value };
    return (await this.db.getRepository(TaskEntity).findOne({ select, where })) ?? undefined;
  }
  list(merchant: string, warehouse?: string): Promise<Task[]> {
    return this.db.getRepository(TaskEntity).find({
      select,
      where: { merchant, ...(warehouse && { warehouse }) },
      order: { taskId: "ASC" },
    });
  }
  async conflict(who: Actor, id: string, scan: Sync["scans"][number], reason: string) {
    await this.db
      .sql`insert into conflicts values (${who.merchant},${id},${scan.scanId},${who.warehouse},${reason},${JSON.stringify(scan)}::jsonb)
        on conflict do nothing`;
  }
  conflicts(who: Actor, taskId: string): Promise<ScanConflict[]> {
    if (!who.warehouse) return Promise.resolve([]);
    return this.db.getRepository(ScanConflictEntity).find({
      select: { reason: true, payload: true },
      where: { merchant: who.merchant, warehouse: who.warehouse, taskId },
    });
  }
  once: Tasks["once"] = (merchant, kind, key, payload, run) =>
    this.db.transaction((tx) => once(tx, merchant, kind, key, payload, run));
}

export function taskProjection(tx: Tx): Projection {
  return {
    async lockVersion(merchant, order) {
      await lock(tx, "task", [merchant, order]);
      const row = await tx.findOne(TaskEntity, { select: { sourceVersion: true }, where: { orderId: order } });
      return row?.sourceVersion ?? 0;
    },
    async save(merchant, { taskId, shipmentId, snapshot }) {
      await tx.sql`insert into fulfillment values (${snapshot.orderId}, ${merchant}, ${snapshot.warehouseId}, ${taskId},
        ${shipmentId}, ${snapshot.state}, ${snapshot.version}, ${JSON.stringify(snapshot)}::jsonb)
        on conflict (order_id) do update set state = excluded.state, source_version = excluded.source_version,
          snapshot = excluded.snapshot`;
    },
    publish: (event) => publish(tx, event),
  };
}
