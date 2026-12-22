import { Inject, Injectable } from "@nestjs/common";
import { conflict, Failure, missing } from "../../../packages/configuration/errors";
import type { FulfillmentAction } from "../../../packages/contracts";
import type { Sync } from "../../../packages/contracts/network";
import { PickingClient } from "../clients/picking.client";
import { taskView } from "../models/task";
import { TasksRepository } from "../repositories/tasks.repository";
import { pickingRoute } from "./route";
import type { Actor, TaskKind } from "./types";

@Injectable()
export class PickingService {
  constructor(
    @Inject(TasksRepository) private readonly tasks: TasksRepository,
    @Inject(PickingClient) private readonly client: PickingClient,
  ) {}
  private async find(who: Actor, kind: TaskKind, value: string) {
    const row = await this.tasks.find(who.merchant, kind, value);
    if (!row || (who.warehouse && who.warehouse !== row.snapshot.warehouseId)) throw missing("TASK_NOT_FOUND");
    return row;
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
  async list(who: Actor) {
    return (await this.tasks.list(who.merchant, who.warehouse)).map(taskView);
  }
  async get(who: Actor, kind: TaskKind, id: string) {
    return taskView(await this.find(who, kind, id));
  }
  conflicts(who: Actor, id: string) {
    return this.tasks.conflicts(who, id);
  }
  async route(who: Actor, id: string) {
    const row = await this.find(who, "task", id);
    return pickingRoute(row.snapshot.lines, await this.client.layout(who, row.snapshot.warehouseId));
  }
  async sync(who: Actor, id: string, key: string, body: Sync) {
    const task = taskView(await this.find(who, "task", id));
    return this.tasks.once(who.merchant, "sync", key, { id, actor: who.actor, body }, async () => {
      const results = [];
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
