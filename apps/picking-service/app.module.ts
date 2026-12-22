import { Module } from "@nestjs/common";
import { PickingClient } from "./clients/picking.client";
import { TasksController } from "./controllers/tasks.controller";
import { TasksRepository } from "./repositories/tasks.repository";
import { PickingEventsService } from "./services/events.service";
import { PickingService } from "./services/picking.service";
import { JobsWorker } from "./workers/jobs.worker";
import { OutboxService } from "../../packages/messaging/outbox.service";
import { EventsController, EventHandler } from "../../packages/messaging/events.controller";
import { InboxService } from "../../packages/messaging/inbox.service";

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
