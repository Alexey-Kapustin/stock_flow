import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@picking/app.module";
import { ScanConflictEntity } from "@picking/entities/scan-conflict.entity";
import { TaskEntity } from "@picking/entities/task.entity";

await bootstrap("picking-service", AppModule, {
  database: { directory: `${import.meta.dir}/migrations`, entities: [ScanConflictEntity, TaskEntity] },
  kafkaGroup: "fulfillment-service",
});
