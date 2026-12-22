import { Inject, Injectable } from "@nestjs/common";
import { DocumentsRepository } from "../../../packages/configuration/documents";
import { conflict, missing } from "../../../packages/configuration/errors";
import { internal } from "../../../packages/configuration/http";
import type { Actor } from "../../../packages/contracts/documents";
import { fingerprint } from "../../../packages/contracts/fingerprint";
import type { Transfer, TransferCommand } from "../../../packages/contracts/network";
import { WarehousesService } from "../services/warehouses.service";

type Document = Transfer & { transferId: string; received: number; inTransit: number };

@Injectable()
export class TransfersService {
  constructor(
    @Inject(DocumentsRepository) private readonly store: DocumentsRepository,
    @Inject(WarehousesService) private readonly warehouses: WarehousesService,
  ) {}
  private post(who: Actor, key: string, body: TransferCommand) {
    return internal("inventory", "/internal/transfers", who.merchant, who.actor, { key, body });
  }
  async send(who: Actor, key: string, body: Transfer) {
    if (who.warehouse !== body.from || !(await this.warehouses.rates()).some((w) => w.warehouseId === body.to))
      throw missing("WAREHOUSE_NOT_FOUND");
    return this.store.transaction((tx) =>
      tx.once(who.merchant, "send", key, body, async () => {
        const transferId = "TR-" + fingerprint([who.merchant, key]);
        const document = { ...body, transferId, received: 0, inTransit: body.quantity };
        await this.post(who, transferId, { ...body, transferId, action: "SEND", offset: 0 });
        await tx.save(who.merchant, transferId, document);
        return document;
      }),
    );
  }
  receive(who: Actor, key: string, id: string, quantity: number) {
    return this.store.transaction((tx) =>
      tx.once(who.merchant, "arrival", key, { id, quantity, warehouse: who.warehouse }, async () => {
        const doc = await tx.get<Document>(who.merchant, id);
        if (!doc || who.warehouse !== doc.to) throw missing("TRANSFER_NOT_FOUND");
        if (quantity > doc.inTransit) throw conflict("TRANSFER_EXCEEDED");
        const { received, inTransit, ...transfer } = doc;
        const receiptId = "ARR-" + fingerprint([id, received]);
        await this.post(who, receiptId, { ...transfer, action: "RECEIVE", offset: received, quantity });
        const updated = { ...doc, received: received + quantity, inTransit: inTransit - quantity };
        await tx.save(who.merchant, id, updated);
        return { ...updated, receiptId };
      }),
    );
  }
}
