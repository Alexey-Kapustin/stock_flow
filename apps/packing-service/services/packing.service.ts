import { Inject, Injectable } from "@nestjs/common";
import { DocumentsRepository } from "../../../packages/configuration/documents";
import { ShipmentClient } from "../../../packages/configuration/shipment";
import { packBoxes } from "../../../algorithms/bin-packing";
import type { Actor } from "../../../packages/contracts/documents";

import { conflict } from "../../../packages/configuration/errors";

@Injectable()
export class PackingService {
  constructor(
    @Inject(DocumentsRepository) private readonly store: DocumentsRepository,
    @Inject(ShipmentClient) private readonly api: ShipmentClient,
  ) {}
  async pack(who: Actor, id: string, key: string, measuredWeight?: number) {
    const reservation = await this.api.reservation(who, id);
    return this.store.transaction((tx) =>
      tx.once(who.merchant, "pack", key, { id, measuredWeight, actor: who.actor }, async () => {
        const products = await this.api.products(who);
        const contents = reservation.lines
          .filter((l) => l.picked)
          .map((line) => {
            const unit = products.find((p) => p.sku === line.sku);
            if (!unit) throw conflict("PRODUCT_NOT_FOUND");
            return { ...unit, quantity: line.picked };
          });
        const weight = contents.reduce((sum, p) => sum + p.weight * p.quantity, 0);
        if (measuredWeight !== undefined && measuredWeight !== weight) throw conflict("WEIGHT_MISMATCH");
        const boxes = packBoxes(contents);
        if (!boxes) throw conflict("MANUAL_PACKING_REQUIRED");
        const row = await this.api.pack(who, id, key);
        const result = { shipmentId: id, orderId: row.parentId ?? row.orderId, state: row.state, weight, boxes };
        await tx.save(who.merchant, id, result);
        return result;
      }),
    );
  }
}
