import { All, Controller, Inject, Req, Res } from "@nestjs/common";
import type { FastifyRequest, FastifyReply } from "fastify";
import { ProxyService } from "../services/proxy.service";
@Controller("v1")
export class ProxyController {
  constructor(@Inject(ProxyService) private readonly service: ProxyService) {}
  @All([":resource", ":resource/:id", ":resource/:id/:action", ":resource/:id/:action/:verb"])
  async forward(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    const response = await this.service.forward(req);
    return reply.code(response.status).send(await response.json());
  }
}
