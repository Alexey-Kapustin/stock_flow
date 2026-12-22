import { conflict, missing } from "@configuration/errors";
import { type putawayCommand, quarantineLocation, type receiptCommand, receivingLocation } from "@contracts";
import type { PutawayResult, ReceiveResult } from "@contracts/responses";
import { InventoryRepository } from "@inventory/repositories/inventory.repository";
import { checkCapacity, type StorageLimit } from "@inventory/services/capacity";
import { type Actor, point } from "@inventory/services/types";
import { Inject, Injectable } from "@nestjs/common";
import type { z } from "zod";

@Injectable()
export class StockReceivingService {
  constructor(@Inject(InventoryRepository) private readonly store: InventoryRepository) {}
  receive(who: Actor, key: string, body: z.infer<typeof receiptCommand>): Promise<ReceiveResult> {
    const scope = { merchant: who.merchant, warehouse: body.receipt.warehouseId };
    return this.store.transaction((tx) =>
      tx.once<ReceiveResult>(who.merchant, "receive", key, body, async () => {
        await tx.lockStock(scope);
        const ctx = { ...scope, actor: who.actor, operation: tx.identify("op"), receiptId: body.receiptId };
        for (const line of body.receipt.items) {
          if (line.quantity) {
            const expiration = line.expiresAt ? new Date(line.expiresAt) : null;
            if (!(await tx.putLot(scope, line, expiration))) throw conflict("LOT_EXPIRY_MISMATCH");
            await tx.move(ctx, "RECEIVE", line, point("SUPPLIER"), point(receivingLocation, "RECEIVING"));
          }
          if (line.damaged) {
            await tx.move(
              ctx,
              "HOLD",
              { ...line, quantity: line.damaged },
              point(receivingLocation, "RECEIVING"),
              point(quarantineLocation, "QUARANTINE"),
            );
          }
          await tx.addReceiptLine(scope.merchant, body.receiptId, {
            ...line,
            quantity: line.quantity - line.damaged,
          });
        }
        await tx.publish({
          type: "inventory.receipt.posted.v1",
          merchantId: who.merchant,
          aggregateId: body.receiptId,
          aggregateVersion: 1,
          correlationId: body.receiptId,
          causationId: key,
          data: { warehouseId: scope.warehouse },
        });
        return { receiptId: body.receiptId, status: "RECEIVED" };
      }),
    );
  }

  putaway(
    who: Actor,
    key: string,
    body: z.infer<typeof putawayCommand>,
    limits: StorageLimit[],
  ): Promise<PutawayResult> {
    const scope = { merchant: who.merchant, warehouse: body.warehouseId };
    return this.store.transaction((tx) =>
      tx.once<PutawayResult>(who.merchant, "putaway", key, body, async () => {
        await tx.lockPutaway(scope.warehouse);
        await tx.lockStock(scope);
        const ctx = { ...scope, actor: who.actor, operation: tx.identify("op"), receiptId: body.receiptId };
        for (const line of body.items) {
          await checkCapacity(tx, scope.warehouse, line, limits);
          if (!(await tx.useReceiptLine(who.merchant, body.receiptId, line)))
            throw conflict("RECEIPT_QUANTITY_EXCEEDED");
          await tx.move(ctx, "PUTAWAY", line, point(receivingLocation, "RECEIVING"), point(line.location, "AVAILABLE"));
        }
        const complete = await tx.receiptComplete(who.merchant, body.receiptId);
        await tx.publish({
          type: "inventory.putaway.completed.v1",
          merchantId: who.merchant,
          aggregateId: ctx.operation,
          aggregateVersion: 1,
          correlationId: body.receiptId,
          causationId: key,
          data: { warehouseId: scope.warehouse, complete },
        });
        return { receiptId: body.receiptId, status: complete ? "PLACED" : "PARTIALLY_PLACED" };
      }),
    );
  }

  recount(merchant: string, actor: string, disputeId: string, key: string, found: number, warehouse: string) {
    return this.store.transaction((tx) =>
      tx.once(merchant, "recount", key, { disputeId, found, warehouse }, async () => {
        const dispute = await tx.dispute(merchant, disputeId);
        if (!dispute || dispute.warehouse !== warehouse) throw missing("RECOUNT_NOT_FOUND");
        await tx.lockStock(dispute);
        if (found > dispute.quantity || !(await tx.resolveDispute(disputeId))) throw conflict("INVALID_RECOUNT");
        const ctx = { ...dispute, actor, operation: tx.identify("op") };
        const source = point(dispute.location, "DISPUTED");
        if (found)
          await tx.move(ctx, "RECOUNT", { ...dispute, quantity: found }, source, point(dispute.location, "AVAILABLE"));
        if (found < dispute.quantity) {
          await tx.move(
            ctx,
            "WRITE_OFF",
            { ...dispute, quantity: dispute.quantity - found },
            source,
            point("WRITE-OFF"),
          );
        }
        await tx.publish({
          type: "inventory.recount.completed.v1",
          merchantId: merchant,
          aggregateId: disputeId,
          aggregateVersion: 1,
          correlationId: dispute.orderId,
          causationId: key,
          data: { found, expected: dispute.quantity },
        });
        return { disputeId, found, writtenOff: dispute.quantity - found };
      }),
    );
  }
}
