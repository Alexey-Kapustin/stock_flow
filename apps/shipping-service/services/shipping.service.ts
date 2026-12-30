import { DocumentsRepository } from "@configuration/documents";
import { conflict, missing } from "@configuration/errors";
import { listPage, warehouseScope } from "@configuration/lists";
import { ShipmentClient } from "@configuration/shipment";
import type { Input } from "@configuration/validation";
import type { Reservation } from "@contracts";
import type { shipmentQuery } from "@contracts/document-lists";
import type { Actor, DocumentTransaction } from "@contracts/documents";
import { shipment as shipmentSchema, type Tracking } from "@contracts/network";
import type { ShipmentResult } from "@contracts/responses";
import { Injectable } from "@nestjs/common";
import { advance, dispatched } from "@shipping/models/shipment";

export async function recordDispatch(tx: DocumentTransaction, merchant: string, row: Reservation) {
  const shipment = dispatched(row);
  const old = await tx.get(merchant, shipment.shipmentId, shipmentSchema);
  if (old) return old;
  await tx.save(merchant, shipment.shipmentId, shipment);
  return shipment;
}

@Injectable()
export class ShippingService {
  constructor(
    private readonly store: DocumentsRepository,
    private readonly api: ShipmentClient,
  ) {}
  async list(who: Actor, { cursor, limit, ...filters }: Input<typeof shipmentQuery>) {
    const warehouseId = warehouseScope(who, filters.warehouseId);
    const rows = await this.store.list(who.merchant, shipmentSchema, { ...filters, warehouseId }, limit, cursor);
    return listPage("shipments", rows, limit, (row) => row.shipmentId);
  }
  async get(who: Actor, id: string): Promise<ShipmentResult> {
    const row = await this.store.read(who.merchant, id, shipmentSchema);
    if (!row)
      return this.api.reservation(who, id).then((r) => ({ ...r, shipmentId: id, orderId: r.parentId ?? r.orderId }));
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
        const row = await tx.get(merchant, id, shipmentSchema);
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
