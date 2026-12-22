import { Inject, Injectable } from "@nestjs/common";
import { DocumentsRepository } from "../../../packages/configuration/documents";
import { ShipmentClient } from "../../../packages/configuration/shipment";
import type { Actor, DocumentTransaction } from "../../../packages/contracts/documents";
import type { Reservation } from "../../../packages/contracts";
import type { Shipment, Tracking } from "../../../packages/contracts/network";
import { missing, conflict } from "../../../packages/configuration/errors";
import { advance, dispatched } from "../models/shipment";

export async function recordDispatch(tx: DocumentTransaction, merchant: string, row: Reservation) {
  const shipment = dispatched(row);
  const old = await tx.get<Shipment>(merchant, shipment.shipmentId);
  if (old) return old;
  await tx.save(merchant, shipment.shipmentId, shipment);
  return shipment;
}

@Injectable()
export class ShippingService {
  constructor(
    @Inject(DocumentsRepository) private readonly store: DocumentsRepository,
    @Inject(ShipmentClient) private readonly api: ShipmentClient,
  ) {}
  async get(who: Actor, id: string) {
    const row = await this.store.read<Shipment>(who.merchant, id);
    if (!row)
      return this.api
        .reservation(who, id)
        .then((r) => ({ ...r, shipmentId: id, orderId: r.parentId ?? r.orderId }));
    if (who.warehouse && row.warehouseId !== who.warehouse) throw missing("SHIPMENT_NOT_FOUND");
    return row;
  }
  async dispatch(who: Actor, id: string, key: string) {
    await this.api.reservation(who, id);
    return this.store.transaction((tx) =>
      tx.once(who.merchant, "dispatch", key, { id, actor: who.actor }, async () => {
        const row = await this.api.dispatch(who, id, key);
        const shipment = await recordDispatch(tx, who.merchant, row);
        return { ...shipment, state: row.state };
      }),
    );
  }
  track(who: Actor, id: string, key: string, body: Tracking) {
    const { merchant } = who;
    return this.store.transaction((tx) =>
      tx.once(merchant, "track", key, { id, body, actor: who.actor }, async () => {
        const row = await tx.get<Shipment>(merchant, id);
        if (!row || row.warehouseId !== who.warehouse) throw missing("SHIPMENT_NOT_FOUND");
        if (row.carrier !== body.carrier) throw conflict("CARRIER_MISMATCH");
        return tx.once(merchant, "tracking-" + body.carrier, body.eventId, { id, body }, async () => {
          const updated = advance(row, body);
          if (updated !== row) {
            await tx.save(merchant, id, updated);
            await tx.publish({
              type: "shipping.tracking.v1",
              merchantId: merchant,
              aggregateId: id,
              aggregateVersion: updated.status === "DELIVERED" ? 3 : 2,
              causationId: body.eventId,
              correlationId: row.orderId,
              data: updated,
            });
          }
          return updated;
        });
      }),
    );
  }
}
