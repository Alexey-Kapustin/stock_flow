import { ProxyService } from "@api-gateway/services/proxy.service";
import { All, Controller, Inject, Req, Res, UseGuards } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import type { FastifyReply, FastifyRequest } from "fastify";

@Controller("v1")
@UseGuards(ThrottlerGuard)
export class ProxyController {
  constructor(@Inject(ProxyService) private readonly service: ProxyService) {}
  @All([":resource", ":resource/:id", ":resource/:id/:action", ":resource/:id/:action/:verb"])
  async forward(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    const response = await this.service.forward(req);
    return reply.code(response.status).send(await response.json());
  }
}
