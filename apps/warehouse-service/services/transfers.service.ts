import { documentTransaction } from "@configuration/documents";
import { conflict, missing } from "@configuration/errors";
import { internal } from "@configuration/http";
import { id } from "@contracts";
import type { Actor } from "@contracts/documents";
import { fingerprint } from "@contracts/fingerprint";
import { type Transfer, type TransferCommand, transfer } from "@contracts/network";
import { operationResult } from "@contracts/responses";
import { Inject, Injectable } from "@nestjs/common";
import { jobActor, OperationJobs } from "@resilience/jobs";
import { WarehousesService } from "@warehouse/services/warehouses.service";
import { z } from "zod";

const transferDocument = transfer.safeExtend({
  transferId: id,
  received: z.int().nonnegative(),
  inTransit: z.int().nonnegative(),
});
type Movement = { who: Actor; command: TransferCommand; key: string; document: z.infer<typeof transferDocument> };

@Injectable()
export class TransfersService {
  private readonly sendJob;
  private readonly arrivalJob;
  constructor(
    @Inject(OperationJobs) jobs: OperationJobs,
    @Inject(WarehousesService) private readonly warehouses: WarehousesService,
  ) {
    const move = async ({ who, key, command, document }: Movement) => {
      await internal(operationResult, "inventory", "/internal/transfers", who.merchant, who.actor, {
        key,
        body: command,
      });
      return async (tx: import("@configuration/database").Tx) => {
        await documentTransaction(tx).save(who.merchant, document.transferId, document);
        return command.action === "SEND" ? document : { ...document, receiptId: key };
      };
    };
    this.sendJob = jobs.define("send", move);
    this.arrivalJob = jobs.define("arrival", move);
  }
  async send(who: Actor, key: string, body: Transfer) {
    if (who.warehouse !== body.from || !(await this.warehouses.rates()).some((w) => w.warehouseId === body.to))
      throw missing("WAREHOUSE_NOT_FOUND");
    const transferId = "TR-" + fingerprint([who.merchant, key]);
    return this.sendJob(who.merchant, key, transferId, body, async () => ({
      who: jobActor(who),
      key: transferId,
      command: { ...body, transferId, action: "SEND", offset: 0 },
      document: { ...body, transferId, received: 0, inTransit: body.quantity },
    }));
  }
  receive(who: Actor, key: string, id: string, quantity: number) {
    return this.arrivalJob(who.merchant, key, id, { id, quantity, warehouse: who.warehouse }, async (tx) => {
      const doc = await documentTransaction(tx).get(who.merchant, id, transferDocument);
      if (!doc || who.warehouse !== doc.to) throw missing("TRANSFER_NOT_FOUND");
      if (quantity > doc.inTransit) throw conflict("TRANSFER_EXCEEDED");
      const { received, inTransit, ...transfer } = doc;
      const receiptId = "ARR-" + fingerprint([id, received]);
      return {
        who: jobActor(who),
        key: receiptId,
        command: { ...transfer, action: "RECEIVE", offset: received, quantity },
        document: { ...doc, received: received + quantity, inTransit: inTransit - quantity },
      };
    });
  }
}
