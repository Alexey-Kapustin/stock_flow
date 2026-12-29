import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@order/app.module";
import { OrderEntity } from "@order/entities/order.entity";
import { OrderLineEntity } from "@order/entities/order-line.entity";

await bootstrap("order-service", AppModule, {
  database: { directory: `${import.meta.dir}/migrations`, entities: [OrderLineEntity, OrderEntity] },
  kafkaGroup: "order-service",
});
