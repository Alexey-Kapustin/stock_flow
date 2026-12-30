import { CurrentUser, IdempotencyKey, type Identity, InternalActor } from "@configuration/auth";
import { Filters } from "@configuration/lists";
import { Command, CommandBody, IdPipe, type Input, responseSchema } from "@configuration/validation";
import { claim, empty, scan, shortage } from "@contracts";
import type { Actor } from "@contracts/documents";
import { taskRoute } from "@contracts/layout";
import { sync } from "@contracts/network";
import { conflictList, conflictQuery, taskQuery, taskResponse } from "@contracts/warehouse-lists";
import { Controller, Get, Param, Post } from "@nestjs/common";
import { ApiConflictResponse, ApiOkResponse } from "@nestjs/swagger";
import { PickingService } from "@picking/services/picking.service";

@Controller()
export class TasksController {
  constructor(private readonly picking: PickingService) {}

  @Post("internal/tasks/:id/reconcile")
  repair(@InternalActor() who: Actor, @Param("id", IdPipe) value: string) {
    return this.picking.repair(who, value);
  }

  @Get("v1/tasks")
  @ApiOkResponse({ schema: responseSchema(taskResponse) })
  tasks(@CurrentUser() who: Identity, @Filters(taskQuery) query: Input<typeof taskQuery>) {
    return this.picking.list(who, query);
  }

  @Get("v1/tasks/conflicts")
  @ApiOkResponse({ schema: responseSchema(conflictList) })
  queue(@CurrentUser("supervisor") who: Identity, @Filters(conflictQuery) query: Input<typeof conflictQuery>) {
    return this.picking.queue(who, query);
  }

  @Get("v1/tasks/:id")
  async task(@CurrentUser() who: Identity, @Param("id", IdPipe) value: string) {
    return this.picking.get(who, "task", value);
  }

  @Post("v1/tasks/:id/claim")
  @Command(claim)
  claim(
    @CurrentUser("picker") who: Identity,
    @Param("id", IdPipe) value: string,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof claim>,
  ) {
    return this.picking.act(who, "task", value, { type: "claim", ...body }, key);
  }

  @Post("v1/tasks/:id/scans")
  @Command(scan)
  scan(
    @CurrentUser("picker") who: Identity,
    @Param("id", IdPipe) value: string,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof scan>,
  ) {
    return this.picking.act(who, "task", value, { type: "scan", ...body }, key);
  }

  @Post("v1/tasks/:id/shortage")
  @Command(shortage)
  shortage(
    @CurrentUser("picker") who: Identity,
    @Param("id", IdPipe) value: string,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof shortage>,
  ) {
    return this.picking.act(who, "task", value, { type: "shortage", ...body }, key);
  }

  @Post("v1/tasks/:id/replace")
  @Command(empty)
  replace(@CurrentUser("supervisor") who: Identity, @Param("id", IdPipe) value: string, @IdempotencyKey() key: string) {
    return this.picking.act(who, "task", value, { type: "replace" }, key);
  }

  @Post("v1/tasks/:id/return")
  @Command(empty)
  returnGoods(
    @CurrentUser("receiver", "supervisor") who: Identity,
    @Param("id", IdPipe) value: string,
    @IdempotencyKey() key: string,
  ) {
    return this.picking.act(who, "task", value, { type: "return" }, key);
  }

  @Post("v1/tasks/:id/scans/sync")
  @Command(sync)
  sync(
    @CurrentUser("picker") who: Identity,
    @Param("id", IdPipe) value: string,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof sync>,
  ) {
    return this.picking.sync(who, value, key, body);
  }

  @Get("v1/tasks/:id/route")
  @ApiOkResponse({ schema: responseSchema(taskRoute) })
  @ApiConflictResponse({ description: "NO_PICKING_ROUTE или INVALID_RESERVATION_STATE" })
  route(@CurrentUser() who: Identity, @Param("id", IdPipe) value: string) {
    return this.picking.route(who, value);
  }
  @Get("v1/tasks/:id/conflicts")
  conflicts(@CurrentUser("supervisor") who: Identity, @Param("id", IdPipe) value: string) {
    return this.picking.conflicts(who, value);
  }
}
