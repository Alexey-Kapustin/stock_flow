import { bootstrap } from "@configuration/bootstrap";
import { AppModule } from "@inventory/app.module";
import { LotEntity } from "@inventory/entities/lot.entity";
import { ReservationEntity } from "@inventory/entities/reservation.entity";
import { ReservationLineEntity } from "@inventory/entities/reservation-line.entity";
import { StockBalanceEntity } from "@inventory/entities/stock-balance.entity";
import { StockDisputeEntity } from "@inventory/entities/stock-dispute.entity";

await bootstrap("inventory-service", AppModule, {
  database: {
    directory: `${import.meta.dir}/migrations`,
    entities: [LotEntity, ReservationLineEntity, ReservationEntity, StockBalanceEntity, StockDisputeEntity],
  },
});
