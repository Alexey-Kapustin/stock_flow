import { ProxyService } from "@api-gateway/services/proxy.service";
import { All, Controller, Req, Res, UseGuards } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import type { FastifyReply, FastifyRequest } from "fastify";

@Controller("v1")
@UseGuards(ThrottlerGuard)
export class ProxyController {
  constructor(private readonly service: ProxyService) {}
  @All([":resource", ":resource/:id", ":resource/:id/:action", ":resource/:id/:action/:verb"])
  async forward(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    const response = await this.service.forward(req);
    if (/^\/v1\/(customers|orders)(?:[/?]|$)/.test(req.url)) reply.header("Cache-Control", "private, no-store");
    if (response.status === 401) reply.header("WWW-Authenticate", "Bearer");
    return reply.code(response.status).send(response.body);
  }
}
