import { eventsTopic } from "@contracts";
import { InboxService } from "@messaging/inbox.service";
import { Controller } from "@nestjs/common";
import { Ctx, EventPattern, type KafkaContext } from "@nestjs/microservices";

@Controller()
export class EventsController {
  constructor(private readonly inbox: InboxService) {}

  @EventPattern(eventsTopic)
  receive(@Ctx() context: KafkaContext) {
    return this.inbox.consume(context);
  }
}
