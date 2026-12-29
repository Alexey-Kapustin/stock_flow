import { EventHandler } from "@messaging/event-handler";
import { EventsController } from "@messaging/events.controller";
import { InboxService } from "@messaging/inbox.service";
import { InboxStore } from "@messaging/inbox.store";
import { OutboxService } from "@messaging/outbox.service";
import { Module, type ModuleMetadata, type Type } from "@nestjs/common";
import { OutboxModule } from "@nestjs/outbox";

export function EventSubscriber(handler: Type<EventHandler>, module: ModuleMetadata) {
  return Module({
    ...module,
    // Outbound events use the ordered KafkaJS batch relay, never a second publisher.
    imports: [...(module.imports ?? []), OutboxModule.forRoot({ relay: { enabled: false } })],
    controllers: [...(module.controllers ?? []), EventsController],
    providers: [
      ...(module.providers ?? []),
      { provide: EventHandler, useClass: handler },
      InboxStore,
      InboxService,
      OutboxService,
    ],
  });
}
