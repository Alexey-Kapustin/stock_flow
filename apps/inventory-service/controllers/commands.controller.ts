import { Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { internalAuth, key, parse } from "../../../packages/configuration/http";
import {
  fulfillmentAction,
  id,
  planCommand,
  putawayCommand,
  receiptCommand,
  reserveCommand,
} from "../../../packages/contracts";
import { returnedStock, transferCommand } from "../../../packages/contracts/network";

const storage = z.object({
  location: id,
  maxWeight: z.number().positive(),
  maxVolume: z.number().positive(),
  skus: z.record(id, z.object({ weight: z.number().positive(), volume: z.number().positive() })),
});

import { LedgerRepository } from "../repositories/ledger.repository";
import { LogisticsService } from "../services/logistics.service";
import { PlansService } from "../services/plans.service";
import { StockReceivingService } from "../services/receiving.service";
import { ReservationsService } from "../services/reservations.service";
@Controller()
export class CommandsController {
  constructor(
    @Inject(LedgerRepository) private readonly ledger: LedgerRepository,
    @Inject(StockReceivingService) private readonly receiving: StockReceivingService,
    @Inject(ReservationsService) private readonly reservations: ReservationsService,
    @Inject(PlansService) private readonly plans: PlansService,
    @Inject(LogisticsService) private readonly logistics: LogisticsService,
  ) {}
  @Post("internal/transfers")
  transfer(@Req() req: FastifyRequest) {
    return this.logistics.transferStock(internalAuth(req), key(req), parse(transferCommand, req.body));
  }

  @Post("internal/returns")
  returned(@Req() req: FastifyRequest) {
    const { limits, ...command } = parse(returnedStock.extend({ limits: z.array(storage) }), req.body);
    return this.logistics.returned(internalAuth(req), key(req), command, limits);
  }

  @Post("internal/receive")
  receive(@Req() req: FastifyRequest) {
    return this.receiving.receive(internalAuth(req), key(req), parse(receiptCommand, req.body));
  }

  @Post("internal/putaway")
  putaway(@Req() req: FastifyRequest) {
    const who = internalAuth(req);
    const { limits, ...command } = parse(putawayCommand.extend({ limits: z.array(storage).min(1) }), req.body);
    return this.receiving.putaway(who, key(req), command, limits);
  }

  @Get("internal/operations/:order")
  operations(@Req() req: FastifyRequest, @Param("order") value: string) {
    return this.ledger.operations(internalAuth(req).merchant, parse(id, value));
  }

  @Get("internal/availability")
  available(@Req() req: FastifyRequest) {
    return this.ledger.availability(internalAuth(req).merchant);
  }

  @Post("internal/plans")
  settle(@Req() req: FastifyRequest) {
    return this.plans.settlePlan(internalAuth(req), key(req), parse(planCommand, req.body));
  }

  @Post("internal/reserve")
  reserve(@Req() req: FastifyRequest) {
    return this.reservations.reserve(internalAuth(req), key(req), parse(reserveCommand, req.body));
  }

  @Get("internal/reservations/:order")
  lookup(@Req() req: FastifyRequest, @Param("order") order: string) {
    return this.reservations.lookup(internalAuth(req).merchant, parse(id, order));
  }

  @Post("internal/reservations/:order/actions")
  action(@Req() req: FastifyRequest, @Param("order") order: string) {
    return this.reservations.execute(internalAuth(req), parse(id, order), key(req), parse(fulfillmentAction, req.body));
  }
}
