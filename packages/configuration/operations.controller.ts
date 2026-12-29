import type { Db } from "@configuration/database";
import { DATABASE, SERVICE_NAME } from "@configuration/tokens";
import { Controller, Get, Inject, Optional, Res } from "@nestjs/common";
import { HealthCheckService, HealthIndicatorService } from "@nestjs/terminus";
import { registry } from "@observability";
import type { FastifyReply } from "fastify";

@Controller()
export class OperationsController {
  constructor(
    private readonly checks: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    @Inject(SERVICE_NAME) private readonly name: string,
    @Optional() @Inject(DATABASE) private readonly db?: Db,
  ) {}
  @Get("health")
  async health() {
    const db = this.db;
    await this.checks.check([
      () =>
        db
          ? this.indicators
              .check("postgres")
              .attempt(async () => {
                await db.sql`select 1`;
              })
              .withTimeout(3000)
          : this.indicators.check("process").up(),
    ]);
    return { service: this.name, status: "ok" };
  }
  @Get("metrics")
  metrics(@Res({ passthrough: true }) reply: FastifyReply) {
    reply.type(registry.contentType);
    return registry.metrics();
  }
}
