import { conflict } from "@configuration/errors";
import type { ReturnedStock, TransferCommand } from "@contracts/network";
import type { OperationResult } from "@contracts/responses";
import { InventoryRepository } from "@inventory/repositories/inventory.repository";
import { checkCapacity, type StorageLimit } from "@inventory/services/capacity";
import { type Actor, point } from "@inventory/services/types";
import { Inject, Injectable } from "@nestjs/common";

@Injectable()
export class LogisticsService {
  constructor(@Inject(InventoryRepository) private readonly store: InventoryRepository) {}
  transferStock(who: Actor, key: string, body: TransferCommand): Promise<OperationResult> {
    const { merchant, actor } = who;
    const { from, to, location, transferId, action } = body;
    return this.store.transaction((tx) =>
      tx.once(merchant, "transfer-" + action, key, body, async () => {
        for (const warehouse of [from, to].sort()) await tx.lockStock({ merchant, warehouse });
        const ctx = { merchant, actor, warehouse: from, operation: tx.identify("op"), receiptId: transferId };
        const transit = point(transferId, "IN_TRANSIT");
        if (action === "SEND") {
          const row = (await tx.candidates(ctx, [body.sku])).find((l) => l.lot === body.lot && l.location === location);
          if (!row || row.quantity < body.quantity) throw conflict("INSUFFICIENT_STOCK");
          await tx.move(ctx, "TRANSFER_SEND", body, point(location, "AVAILABLE"), transit);
        } else {
          const expiration = await tx.expiration(ctx, body);
          const target = { ...ctx, warehouse: to };
          if (!(await tx.putLot(target, body, expiration))) throw conflict("LOT_EXPIRY_MISMATCH");
          await tx.move(ctx, "TRANSFER_OUT", body, transit, point(to));
          await tx.move(target, "TRANSFER_IN", body, point(from), point("RECEIVING", "RECEIVING"));
          await tx.addReceiptLine(merchant, key, body);
        }
        await tx.publish({
          type: "inventory.transfer.v1",
          merchantId: merchant,
          aggregateId: transferId,
          aggregateVersion: action === "SEND" ? 1 : body.offset + 2,
          correlationId: transferId,
          causationId: key,
          data: body,
        });
        return { operationId: ctx.operation };
      }),
    );
  }

  returned(who: Actor, key: string, body: ReturnedStock, limits: StorageLimit[]): Promise<OperationResult> {
    const { merchant, actor } = who;
    const { warehouseId: warehouse, action, orderId, returnId } = body;
    const incoming = action === "QUARANTINE";
    return this.store.transaction((tx) =>
      tx.once(merchant, incoming ? "return-in" : "inspection", key, body, async () => {
        const ctx = { merchant, warehouse, actor, orderId, receiptId: returnId, operation: tx.identify("op") };
        if (action === "RESTOCK") await tx.lockPutaway(warehouse);
        await tx.lockStock(ctx);
        const hold = point(returnId, "QUARANTINE");
        for (const item of body.items) {
          if (incoming) await tx.move(ctx, "RETURN_IN", item, point("CUSTOMER"), hold);
          else {
            if (action === "RESTOCK") await checkCapacity(tx, warehouse, item, limits);
            const target = action === "RESTOCK" ? point(item.location, "AVAILABLE") : point("WRITE-OFF");
            await tx.move(ctx, action, item, hold, target);
          }
        }
        await tx.publish({
          type: incoming ? "inventory.return.received.v1" : "inventory.return.inspected.v1",
          merchantId: merchant,
          aggregateId: key,
          aggregateVersion: incoming ? 1 : 2,
          correlationId: orderId,
          causationId: key,
          data: { ...body, operationId: ctx.operation },
        });
        return { operationId: ctx.operation };
      }),
    );
  }
}
