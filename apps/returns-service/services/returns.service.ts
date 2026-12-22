import { DocumentsRepository } from "@configuration/documents";
import { conflict, missing } from "@configuration/errors";
import { id } from "@contracts";
import type { Actor } from "@contracts/documents";
import { fingerprint } from "@contracts/fingerprint";
import { type Decision, type ReturnedStock, type ReturnRequest, returnRequest, shipment } from "@contracts/network";
import { Inject, Injectable } from "@nestjs/common";
import { ReturnsClient } from "@returns/clients/returns.client";
import { returnedLines } from "@returns/models/return";
import { z } from "zod";

const returnDocument = returnRequest.extend({
  returnId: id,
  warehouseId: id,
  orderId: id,
  items: shipment.shape.lines,
  status: z.enum(["PENDING", "QUARANTINE", "RESTOCK", "WRITE_OFF"]),
});
type Document = z.infer<typeof returnDocument>;
@Injectable()
export class ReturnsService {
  constructor(
    @Inject(DocumentsRepository) private readonly store: DocumentsRepository,
    @Inject(ReturnsClient) private readonly api: ReturnsClient,
  ) {}
  private async move(who: Actor, doc: Document, action: ReturnedStock["action"]) {
    const { returnId, orderId, warehouseId } = doc;
    await this.api.post(who, returnId, { returnId, orderId, warehouseId, items: doc.items, action });
  }
  async create(who: Actor, key: string, body: ReturnRequest) {
    const { merchant } = who;
    const returnId = "RET-" + fingerprint([merchant, key]);
    await this.store.transaction((tx) =>
      tx.once(merchant, "request", key, body, async () => {
        const shipment = await this.api.shipment(who, body.shipmentId);
        if (!("status" in shipment) || shipment.status !== "DELIVERED") throw conflict("NOT_DELIVERED");
        const counter = fingerprint([body.shipmentId, body.sku]);
        const used = (await tx.get(merchant, counter, z.int().nonnegative())) ?? 0;
        const items = returnedLines(shipment, body, used);
        if (!items) throw conflict("RETURN_QUANTITY_EXCEEDED");
        await tx.save(merchant, counter, used + body.quantity);
        await tx.save(merchant, returnId, {
          ...body,
          returnId,
          items,
          status: "PENDING",
          warehouseId: shipment.warehouseId,
          orderId: shipment.orderId,
        } satisfies Document);
        return returnId;
      }),
    );
    return this.store.transaction((tx) =>
      tx.once(merchant, "quarantine", key, body, async () => {
        const doc = await tx.get(merchant, returnId, returnDocument);
        if (!doc) throw missing("RETURN_NOT_FOUND");
        await this.move(who, doc, "QUARANTINE");
        doc.status = "QUARANTINE";
        await tx.save(merchant, returnId, doc);
        return doc;
      }),
    );
  }
  inspect(who: Actor, key: string, id: string, decision: Decision) {
    return this.store.transaction((tx) =>
      tx.once(who.merchant, "inspect", key, { id, decision, warehouse: who.warehouse }, async () => {
        const doc = await tx.get(who.merchant, id, returnDocument);
        if (!doc || who.warehouse !== doc.warehouseId) throw missing("RETURN_NOT_FOUND");
        if (doc.status !== "QUARANTINE") throw conflict("NOT_IN_QUARANTINE");
        await this.move(who, doc, decision);
        doc.status = decision;
        await tx.save(who.merchant, id, doc);
        return doc;
      }),
    );
  }
}
