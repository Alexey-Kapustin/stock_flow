import { type Db, fingerprint, once } from "@configuration/database";
import { conflict } from "@configuration/errors";
import { DATABASE } from "@configuration/tokens";
import type { City, OptionsRequest, OptionsResult, PickupPoint } from "@contracts/delivery";
import type { Lane } from "@logistics/models/delivery";
import { Inject, Injectable } from "@nestjs/common";

@Injectable()
export class NetworkRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}
  async previous(merchant: string, key: string, request: OptionsRequest) {
    const [row] = await this.db.sql<{ fingerprint: string; response: OptionsResult }[]>`
      select fingerprint,response from commands where merchant_id=${merchant} and kind='delivery-options' and key=${key}`;
    if (row && row.fingerprint !== fingerprint(request)) throw conflict("IDEMPOTENCY_CONFLICT");
    return row?.response;
  }
  remember(merchant: string, key: string, request: OptionsRequest, result: OptionsResult) {
    return this.db.transaction((tx) => once(tx, merchant, "delivery-options", key, request, async () => result));
  }
  cities() {
    return this.db.sql<City[]>`select id as "cityId", name, region, latitude, longitude, time_zone as "timeZone"
      from cities order by id`;
  }
  points(cityId?: string, type?: PickupPoint["type"], pointId?: string) {
    return this.db.sql<PickupPoint[]>`select id as "pickupPointId", city_id as "cityId",kind as type, address,
      latitude,longitude,max_weight as "maxWeight",jsonb_build_object('width',width,'depth',depth,'height',height) as dimensions
      from pickup_points where active and (${cityId ?? null}::text is null or city_id=${cityId ?? null})
      and (${type ?? null}::text is null or kind=${type ?? null})
      and (${pointId ?? null}::text is null or id=${pointId ?? null}) order by id`;
  }
  lanes(cityId: string) {
    return this.db.sql<Lane[]>`select origin,distance_km as "distanceKm",travel_minutes as "travelMinutes"
      from lanes where destination=${cityId} order by origin`;
  }
}
