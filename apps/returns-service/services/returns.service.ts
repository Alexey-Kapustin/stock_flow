import { Inject, Injectable } from "@nestjs/common";
import { DocumentsRepository } from "../../../packages/configuration/documents";
import { conflict, missing } from "../../../packages/configuration/errors";
import type { Actor } from "../../../packages/contracts/documents";
import { fingerprint } from "../../../packages/contracts/fingerprint";
import type { Decision, ReturnedStock, ReturnRequest, Shipment } from "../../../packages/contracts/network";
import { ReturnsClient } from "../clients/returns.client";
import { returnedLines } from "../models/return";

type Document = ReturnRequest & {
  returnId: string;
  warehouseId: string;
  orderId: string;
  items: Shipment["lines"];
  status: "PENDING" | "QUARANTINE" | Decision;
};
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
        if (shipment.status !== "DELIVERED") throw conflict("NOT_DELIVERED");
        const counter = fingerprint([body.shipmentId, body.sku]);
        const used = (await tx.get<number>(merchant, counter)) ?? 0;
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
        });
        return returnId;
      }),
    );
    return this.store.transaction((tx) =>
      tx.once(merchant, "quarantine", key, body, async () => {
        const doc = (await tx.get<Document>(merchant, returnId))!;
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
        const doc = await tx.get<Document>(who.merchant, id);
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
