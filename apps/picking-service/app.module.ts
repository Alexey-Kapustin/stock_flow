import { EventSubscriber } from "@messaging/event-subscriber";
import { PickingClient } from "@picking/clients/picking.client";
import { TasksController } from "@picking/controllers/tasks.controller";
import { TasksRepository } from "@picking/repositories/tasks.repository";
import { PickingEventsService } from "@picking/services/events.service";
import { PickingService } from "@picking/services/picking.service";
import { JobsWorker } from "@picking/workers/jobs.worker";

@EventSubscriber(PickingEventsService, {
  controllers: [TasksController],
  providers: [PickingClient, TasksRepository, PickingService, JobsWorker],
})
export class AppModule {}
