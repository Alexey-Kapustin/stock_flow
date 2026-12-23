import { documentTransaction } from "@configuration/documents";
import { conflict, missing } from "@configuration/errors";
import { id } from "@contracts";
import type { Actor } from "@contracts/documents";
import { fingerprint } from "@contracts/fingerprint";
import { type Decision, type ReturnedStock, type ReturnRequest, returnRequest, shipment } from "@contracts/network";
import { Inject, Injectable } from "@nestjs/common";
import { jobActor, OperationJobs } from "@resilience/jobs";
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
  private readonly quarantine;
  private readonly inspection;
  constructor(
    @Inject(OperationJobs) jobs: OperationJobs,
    @Inject(ReturnsClient) private readonly api: ReturnsClient,
  ) {
    const move = async ({ who, doc, action }: { who: Actor; doc: Document; action: ReturnedStock["action"] }) => {
      const { returnId, orderId, warehouseId } = doc;
      await this.api.post(who, returnId, { returnId, orderId, warehouseId, items: doc.items, action });
      return async (tx: import("@configuration/database").Tx) => {
        const updated = { ...doc, status: action };
        await documentTransaction(tx).save(who.merchant, returnId, updated);
        return updated;
      };
    };
    this.quarantine = jobs.define("quarantine", move, true);
    this.inspection = jobs.define("inspect", move);
  }
  async create(who: Actor, key: string, body: ReturnRequest) {
    const { merchant } = who;
    const returnId = "RET-" + fingerprint([merchant, key]);
    const old = await this.quarantine.completed(merchant, key, body);
    if (old) return old.response;
    const shipment = await this.api.shipment(who, body.shipmentId);
    return this.quarantine(merchant, key, returnId, body, async (raw) => {
      const tx = documentTransaction(raw);
      await tx.once(merchant, "request", key, body, async () => {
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
      });
      const doc = await tx.get(merchant, returnId, returnDocument);
      if (doc?.status !== "PENDING") throw conflict("RETURN_NOT_PENDING");
      return { who: jobActor(who), doc, action: "QUARANTINE" };
    });
  }
  inspect(who: Actor, key: string, id: string, decision: Decision) {
    return this.inspection(who.merchant, key, id, { id, decision, warehouse: who.warehouse }, async (tx) => {
      const doc = await documentTransaction(tx).get(who.merchant, id, returnDocument);
      if (!doc || who.warehouse !== doc.warehouseId) throw missing("RETURN_NOT_FOUND");
      if (doc.status !== "QUARANTINE") throw conflict("NOT_IN_QUARANTINE");
      return { who: jobActor(who), doc, action: decision };
    });
  }
}
