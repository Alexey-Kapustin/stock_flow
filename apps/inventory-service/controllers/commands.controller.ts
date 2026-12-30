import { IdempotencyKey, InternalActor } from "@configuration/auth";
import { CommandBody, IdPipe, type Input } from "@configuration/validation";
import { fulfillmentAction, planCommand, putawayCommand, receiptCommand, reserveCommand } from "@contracts";
import type { Actor } from "@contracts/documents";
import { returnedStock, storageLimit, transferCommand } from "@contracts/network";
import { InventoryQueryService } from "@inventory/services/inventory-query.service";
import { LogisticsService } from "@inventory/services/logistics.service";
import { PlansService } from "@inventory/services/plans.service";
import { StockReceivingService } from "@inventory/services/receiving.service";
import { ReservationsService } from "@inventory/services/reservations.service";
import { Controller, Get, Param, Post } from "@nestjs/common";
import { z } from "zod";

const returnWithLimits = returnedStock.extend({ limits: z.array(storageLimit) });
const putawayWithLimits = putawayCommand.extend({ limits: z.array(storageLimit).min(1) });

@Controller()
export class CommandsController {
  constructor(
    private readonly queries: InventoryQueryService,
    private readonly receiving: StockReceivingService,
    private readonly reservations: ReservationsService,
    private readonly plans: PlansService,
    private readonly logistics: LogisticsService,
  ) {}
  @Post("internal/transfers")
  transfer(
    @InternalActor() who: Actor,
    @IdempotencyKey() key: string,
    @CommandBody(transferCommand) body: Input<typeof transferCommand>,
  ) {
    return this.logistics.transferStock(who, key, body);
  }

  @Post("internal/returns")
  returned(
    @InternalActor() who: Actor,
    @IdempotencyKey() key: string,
    @CommandBody(returnWithLimits) body: Input<typeof returnWithLimits>,
  ) {
    const { limits, ...command } = body;
    return this.logistics.returned(who, key, command, limits);
  }

  @Post("internal/receive")
  receive(
    @InternalActor() who: Actor,
    @IdempotencyKey() key: string,
    @CommandBody(receiptCommand) body: Input<typeof receiptCommand>,
  ) {
    return this.receiving.receive(who, key, body);
  }

  @Post("internal/putaway")
  putaway(
    @InternalActor() who: Actor,
    @IdempotencyKey() key: string,
    @CommandBody(putawayWithLimits) body: Input<typeof putawayWithLimits>,
  ) {
    const { limits, ...command } = body;
    return this.receiving.putaway(who, key, command, limits);
  }

  @Get("internal/receipts/:id/remaining")
  remaining(@InternalActor() who: Actor, @Param("id", IdPipe) id: string) {
    return this.queries.remaining(who.merchant, id);
  }

  @Get("internal/operations/:order")
  operations(@InternalActor() who: Actor, @Param("order", IdPipe) value: string) {
    return this.queries.operations(who.merchant, value);
  }

  @Get("internal/availability")
  available(@InternalActor() who: Actor) {
    return this.queries.availability(who.merchant);
  }

  @Post("internal/plans")
  settle(
    @InternalActor() who: Actor,
    @IdempotencyKey() key: string,
    @CommandBody(planCommand) body: Input<typeof planCommand>,
  ) {
    return this.plans.settlePlan(who, key, body);
  }

  @Post("internal/reserve")
  reserve(
    @InternalActor() who: Actor,
    @IdempotencyKey() key: string,
    @CommandBody(reserveCommand) body: Input<typeof reserveCommand>,
  ) {
    return this.reservations.reserve(who, key, body);
  }

  @Get("internal/reservations/:order")
  lookup(@InternalActor() who: Actor, @Param("order", IdPipe) order: string) {
    return this.reservations.lookup(who.merchant, order);
  }

  @Post("internal/reservations/:order/actions")
  action(
    @InternalActor() who: Actor,
    @Param("order", IdPipe) order: string,
    @IdempotencyKey() key: string,
    @CommandBody(fulfillmentAction) body: Input<typeof fulfillmentAction>,
  ) {
    return this.reservations.execute(who, order, key, body);
  }
}
