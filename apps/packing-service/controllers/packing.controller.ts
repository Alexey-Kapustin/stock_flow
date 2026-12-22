import { Controller, Inject, Param, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { pack, id } from "../../../packages/contracts";
import { auth, Command, parse, key } from "../../../packages/configuration/http";
import { z } from "zod";

const request = pack.extend({ measuredWeight: z.number().int().positive().optional() });
import { PackingService } from "../services/packing.service";
@Controller("v1/shipments")
export class PackingController {
  constructor(@Inject(PackingService) private readonly packing: PackingService) {}
  @Post(":id/pack")
  @Command(request)
  pack(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.packing.pack(
      auth(req, "packer", "supervisor"),
      parse(id, value),
      key(req),
      parse(request, req.body).measuredWeight,
    );
  }
}
