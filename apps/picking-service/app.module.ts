import { EventHandler } from "@messaging/event-handler";
import { EventsController } from "@messaging/events.controller";
import { InboxService } from "@messaging/inbox.service";
import { OutboxService } from "@messaging/outbox.service";
import { Module } from "@nestjs/common";
import { PickingClient } from "@picking/clients/picking.client";
import { TasksController } from "@picking/controllers/tasks.controller";
import { TasksRepository } from "@picking/repositories/tasks.repository";
import { PickingEventsService } from "@picking/services/events.service";
import { PickingService } from "@picking/services/picking.service";
import { JobsWorker } from "@picking/workers/jobs.worker";

@Module({
  controllers: [TasksController, EventsController],
  providers: [
    PickingClient,
    TasksRepository,
    { provide: EventHandler, useClass: PickingEventsService },
    PickingService,
    JobsWorker,
    OutboxService,
    InboxService,
  ],
})
export class AppModule {}
