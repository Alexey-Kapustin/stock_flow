import { conflict, Failure, missing } from "@configuration/errors";
import { listPage, pageSize, warehouseScope } from "@configuration/lists";
import type { FulfillmentAction } from "@contracts";
import type { Sync } from "@contracts/network";
import type { ConflictQuery, TaskQuery } from "@contracts/warehouse-lists";
import { Injectable } from "@nestjs/common";
import { PickingClient } from "@picking/clients/picking.client";
import { taskView } from "@picking/models/task";
import { TasksRepository } from "@picking/repositories/tasks.repository";
import { pickingRoute } from "@picking/services/route";
import type { Actor, ScanResult, TaskKind } from "@picking/services/types";

@Injectable()
export class PickingService {
  constructor(
    private readonly tasks: TasksRepository,
    private readonly client: PickingClient,
  ) {}
  private async find(who: Actor, kind: TaskKind, value: string) {
    const row = await this.tasks.find(who.merchant, kind, value);
    if (!row || (who.warehouse && who.warehouse !== row.snapshot.warehouseId)) throw missing("TASK_NOT_FOUND");
    return row;
  }
  async repair(who: Actor, id: string) {
    const snapshot = await this.client.lookup(who, id);
    if (snapshot.orderId !== id) throw conflict("RESERVATION_MISMATCH");
    const current = await this.client.check(who, snapshot.parentId ?? id);
    if (snapshot.planId && snapshot.planId !== current.planId) throw conflict("PLAN_NOT_ACTIVE");
    if (
      snapshot.state === "ACTIVE" &&
      !["RESERVED", "FULFILLING", "PARTIALLY_SHIPPED", "EXCEPTION"].includes(current.status)
    )
      return false;
    await this.tasks.repair(who.merchant, snapshot);
    return true;
  }
  async act(who: Actor, kind: TaskKind, value: string, action: FulfillmentAction, key: string) {
    const task = await this.find(who, kind, value);
    const { orderId, parentId, planId } = task.snapshot;
    const { merchant, actor } = who;
    const snapshot = await this.tasks.once(merchant, action.type, key, { orderId, action, actor }, async () => {
      if (action.type === "claim") {
        const current = await this.client.check(who, parentId ?? orderId);
        if (
          parentId &&
          (current.planId !== planId ||
            !["RESERVED", "FULFILLING", "PARTIALLY_SHIPPED", "EXCEPTION"].includes(current.status))
        ) {
          throw conflict("PLAN_NOT_ACTIVE");
        }
      }
      return this.client.inventory(who, orderId, action, key);
    });
    return taskView({ ...task, snapshot });
  }
  async list(who: Actor, query: TaskQuery) {
    const limit = pageSize(query);
    const rows = (
      await this.tasks.list(who.merchant, { ...query, warehouseId: warehouseScope(who, query.warehouseId), limit })
    ).map(taskView);
    return limit ? listPage("tasks", rows, limit, (row) => row.taskId) : rows;
  }
  async queue(who: Actor, query: ConflictQuery) {
    if (!who.warehouse) throw missing("WAREHOUSE_NOT_FOUND");
    const rows = await this.tasks.queue(who.merchant, who.warehouse, query);
    return listPage("conflicts", rows, query.limit, (row) => row.taskId + "~" + row.payload.scanId);
  }
  async get(who: Actor, kind: TaskKind, id: string) {
    return taskView(await this.find(who, kind, id));
  }
  conflicts(who: Actor, id: string) {
    return this.tasks.conflicts(who, id);
  }
  async route(who: Actor, id: string) {
    const row = await this.find(who, "task", id);
    const [current, layout] = await Promise.all([
      this.client.lookup(who, row.snapshot.orderId),
      this.client.layout(who, row.snapshot.warehouseId),
    ]);
    return pickingRoute(current, layout);
  }
  async sync(who: Actor, id: string, key: string, body: Sync) {
    const task = taskView(await this.find(who, "task", id));
    return this.tasks.once(who.merchant, "sync", key, { id, actor: who.actor, body }, async () => {
      const results: ScanResult[] = [];
      for (const entry of body.scans) {
        const { sequence, ...scan } = entry;
        try {
          if (sequence !== results.length + 1 || task.assignmentVersion !== body.assignmentVersion) {
            throw conflict("ASSIGNMENT_CONFLICT");
          }
          const result = await this.client.inventory(
            who,
            task.partId ?? task.orderId,
            { type: "scan", ...scan },
            scan.scanId,
          );
          results.push({ sequence, scanId: scan.scanId, status: "ACCEPTED", state: result.state });
        } catch (error) {
          if (!(error instanceof Failure) || error.status !== 409) throw error;
          await this.tasks.conflict(who, id, entry, error.code);
          results.push({ sequence, scanId: scan.scanId, status: "CONFLICT", reason: error.code });
        }
      }
      return results;
    });
  }
}
