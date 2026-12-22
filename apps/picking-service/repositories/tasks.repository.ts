import { Inject, Injectable } from "@nestjs/common";
import { DATABASE } from "../../../packages/configuration/tokens";
import { sql } from "kysely";
import { json, lock, once, type Db, type Tx } from "../../../packages/configuration/database";
import { publish } from "../../../packages/messaging";
import type { Sync } from "../../../packages/contracts/network";
import type { Projection, Tasks, TaskKind, Actor } from "../services/types";
import type { Task } from "../models/task";

const taskColumns = sql`task_id as "taskId", shipment_id as "shipmentId", snapshot`;
@Injectable()
export class TasksRepository implements Tasks {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  async find(merchant: string, kind: TaskKind, value: string) {
    const column = kind === "task" ? sql`task_id` : sql`shipment_id`;
    return (
      await sql<Task>`select ${taskColumns} from fulfillment
        where merchant = ${merchant} and ${column} = ${value}`.execute(this.db)
    ).rows[0];
  }
  async list(merchant: string, warehouse?: string) {
    return (
      await sql<Task>`select ${taskColumns} from fulfillment where merchant = ${merchant}
        and (${warehouse ?? null}::text is null or warehouse=${warehouse ?? null}) order by task_id`.execute(
        this.db,
      )
    ).rows;
  }
  async conflict(who: Actor, id: string, scan: Sync["scans"][number], reason: string) {
    await sql`insert into conflicts values (${who.merchant},${id},${scan.scanId},${who.warehouse},${reason},${json(scan)})
        on conflict do nothing`.execute(this.db);
  }
  async conflicts(who: Actor, id: string) {
    return (
      await sql`select reason,payload from conflicts where merchant=${who.merchant} and warehouse=${who.warehouse}
        and task_id=${id}`.execute(this.db)
    ).rows;
  }
  once: Tasks["once"] = (merchant, kind, key, payload, run) =>
    this.db.transaction().execute((tx) => once(tx, merchant, kind, key, payload, run));
}

export function taskProjection(tx: Tx): Projection {
  return {
    async lockVersion(merchant, order) {
      await lock(tx, "task", [merchant, order]);
      const {
        rows: [row],
      } = await sql<{ source_version: number }>`
        select source_version from fulfillment where order_id = ${order}`.execute(tx);
      return row?.source_version ?? 0;
    },
    async save(merchant, { taskId, shipmentId, snapshot }) {
      await sql`insert into fulfillment values (${snapshot.orderId}, ${merchant}, ${snapshot.warehouseId}, ${taskId},
        ${shipmentId}, ${snapshot.state}, ${snapshot.version}, ${json(snapshot)})
        on conflict (order_id) do update set state = excluded.state, source_version = excluded.source_version,
          snapshot = excluded.snapshot`.execute(tx);
    },
    publish: (event) => publish(tx, event),
  };
}
