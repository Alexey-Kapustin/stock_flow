import { packBoxes } from "@algorithms/bin-packing";
import { documentTransaction } from "@configuration/documents";
import { conflict } from "@configuration/errors";
import { ShipmentClient } from "@configuration/shipment";
import type { Actor } from "@contracts/documents";
import { Inject, Injectable } from "@nestjs/common";
import { jobActor, OperationJobs } from "@resilience/jobs";

type Packing = {
  who: Actor;
  id: string;
  key: string;
  weight: number;
  boxes: NonNullable<ReturnType<typeof packBoxes>>;
};

@Injectable()
export class PackingService {
  private readonly submit;
  constructor(
    @Inject(OperationJobs) jobs: OperationJobs,
    @Inject(ShipmentClient) private readonly api: ShipmentClient,
  ) {
    this.submit = jobs.define("pack", async ({ who, id, key, weight, boxes }: Packing) => {
      const row = await this.api.pack(who, id, key);
      const result = { shipmentId: id, orderId: row.parentId ?? row.orderId, state: row.state, weight, boxes };
      return async (tx) => {
        await documentTransaction(tx).save(who.merchant, id, result);
        return result;
      };
    });
  }
  async pack(who: Actor, id: string, key: string, measuredWeight?: number) {
    const reservation = await this.api.reservation(who, id);
    const request = { id, measuredWeight, actor: who.actor };
    const old = await this.submit.completed(who.merchant, key, request);
    if (old) return old.response;
    const products = await this.api.products(who);
    return this.submit(who.merchant, key, id, request, async () => {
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
      return { who: jobActor(who), id, key, weight, boxes };
    });
  }
}
