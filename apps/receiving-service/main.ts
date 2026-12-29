import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@receiving/app.module";
import { ReceiptEntity } from "@receiving/entities/receipt.entity";

await bootstrap("receiving-service", AppModule, {
  database: { directory: `${import.meta.dir}/migrations`, entities: [ReceiptEntity] },
  kafkaGroup: "receiving-service",
});
