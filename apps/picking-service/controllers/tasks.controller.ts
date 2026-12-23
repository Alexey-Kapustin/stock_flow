import { auth, Command, type Identity, internalAuth, key, parse } from "@configuration/http";
import { claim, empty, type FulfillmentAction, id, scan, shortage } from "@contracts";
import { sync } from "@contracts/network";
import { Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import { PickingService } from "@picking/services/picking.service";
import type { FastifyRequest } from "fastify";

@Controller()
export class TasksController {
  constructor(@Inject(PickingService) private readonly picking: PickingService) {}
  private taskCommand(req: FastifyRequest, value: string, who: Identity, action: FulfillmentAction) {
    return this.picking.act(who, "task", parse(id, value), action, key(req));
  }

  @Post("internal/tasks/:id/reconcile")
  repair(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.picking.repair(internalAuth(req), parse(id, value));
  }

  @Get("v1/tasks")
  tasks(@Req() req: FastifyRequest) {
    return this.picking.list(auth(req));
  }

  @Get("v1/tasks/:id")
  async task(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.picking.get(auth(req), "task", parse(id, value));
  }

  @Post("v1/tasks/:id/claim")
  @Command(claim)
  claim(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.taskCommand(req, value, auth(req, "picker"), { type: "claim", ...parse(claim, req.body) });
  }

  @Post("v1/tasks/:id/scans")
  @Command(scan)
  scan(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.taskCommand(req, value, auth(req, "picker"), { type: "scan", ...parse(scan, req.body) });
  }

  @Post("v1/tasks/:id/shortage")
  @Command(shortage)
  shortage(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.taskCommand(req, value, auth(req, "picker"), { type: "shortage", ...parse(shortage, req.body) });
  }

  @Post("v1/tasks/:id/replace")
  @Command(empty)
  replace(@Req() req: FastifyRequest, @Param("id") value: string) {
    parse(empty, req.body ?? {});
    return this.taskCommand(req, value, auth(req, "supervisor"), { type: "replace" });
  }

  @Post("v1/tasks/:id/return")
  @Command(empty)
  returnGoods(@Req() req: FastifyRequest, @Param("id") value: string) {
    parse(empty, req.body ?? {});
    return this.taskCommand(req, value, auth(req, "receiver", "supervisor"), { type: "return" });
  }

  @Post("v1/tasks/:id/scans/sync")
  @Command(sync)
  sync(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.picking.sync(auth(req, "picker"), parse(id, value), key(req), parse(sync, req.body));
  }

  @Get("v1/tasks/:id/route")
  route(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.picking.route(auth(req), parse(id, value));
  }
  @Get("v1/tasks/:id/conflicts")
  conflicts(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.picking.conflicts(auth(req, "supervisor"), parse(id, value));
  }
}
