import type { Db } from "@configuration/database";
import { DATABASE, SERVICE_NAME } from "@configuration/tokens";
import { Controller, Get, Inject, Optional, Res } from "@nestjs/common";
import { registry } from "@observability";
import type { FastifyReply } from "fastify";
import { sql } from "kysely";

@Controller()
export class OperationsController {
  constructor(
    @Inject(SERVICE_NAME) private readonly name: string,
    @Optional() @Inject(DATABASE) private readonly db?: Db,
  ) {}
  @Get("health")
  async health() {
    if (this.db) await sql`select 1`.execute(this.db);
    return { service: this.name, status: "ok" };
  }
  @Get("metrics")
  metrics(@Res({ passthrough: true }) reply: FastifyReply) {
    reply.type(registry.contentType);
    return registry.metrics();
  }
}
