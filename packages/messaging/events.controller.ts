import type { Tx } from "@configuration/database";
import { type Event, eventsTopic } from "@contracts";
import { InboxService } from "@messaging/inbox.service";
import { Controller, Inject } from "@nestjs/common";
import { Ctx, EventPattern, type KafkaContext } from "@nestjs/microservices";

export abstract class EventHandler {
  abstract handle(tx: Tx, event: Event): Promise<void>;
}

@Controller()
export class EventsController {
  constructor(
    @Inject(InboxService) private readonly inbox: InboxService,
    @Inject(EventHandler) private readonly handler: EventHandler,
  ) {}

  @EventPattern(eventsTopic)
  receive(@Ctx() context: KafkaContext) {
    return this.inbox.consume(context, (tx, event) => this.handler.handle(tx, event));
  }
}
