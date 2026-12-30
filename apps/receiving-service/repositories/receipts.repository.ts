import { type Db, identifier, lock, once, type Tx } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { Input } from "@configuration/validation";
import type { receiptQuery } from "@contracts/document-lists";
import { fingerprint } from "@contracts/fingerprint";
import type { TransferCommand } from "@contracts/network";
import { Inject, Injectable } from "@nestjs/common";
import { ReceiptEntity } from "@receiving/entities/receipt.entity";
import type { ReceivingTransaction } from "@receiving/services/receiving.service";

export async function transferred(tx: Tx, merchant: string, id: string, transfer: TransferCommand) {
  const { to, sku, quantity, lot } = transfer;
  const receipt = { warehouseId: to, supplierDocument: id, items: [{ sku, quantity, lot, damaged: 0 }] };
  await tx.sql`insert into receipts values (${merchant},${id},${to},${id},${fingerprint(receipt)},${JSON.stringify(receipt)}::jsonb,'RECEIVED')
    on conflict (merchant,id) do nothing`;
}

export async function received(db: Db | Tx, merchant: string, id: string) {
  await db.getRepository(ReceiptEntity).update({ merchant, id, status: "PENDING" }, { status: "RECEIVED" });
}
export function receiving(tx: Tx): ReceivingTransaction {
  const receipts = tx.getRepository(ReceiptEntity);
  const select = { id: true, fingerprint: true, warehouse: true, status: true };
  return {
    once: (merchant, kind, key, payload, run) => once(tx, merchant, kind, key, payload, run),
    async document(merchant, receipt) {
      await lock(tx, "receipt-document", [merchant, receipt.warehouseId, receipt.supplierDocument]);
      return (
        (await receipts.findOne({
          select,
          where: { merchant, warehouse: receipt.warehouseId, document: receipt.supplierDocument },
        })) ?? undefined
      );
    },
    async create(merchant, payload, hash) {
      const id = identifier("RCV");
      await receipts.insert({
        merchant,
        id,
        warehouse: payload.warehouseId,
        document: payload.supplierDocument,
        fingerprint: hash,
        payload,
        status: "PENDING",
      });
      return id;
    },
    async lockedReceipt(merchant, id) {
      return (
        (await receipts.findOne({ select, where: { merchant, id }, lock: { mode: "pessimistic_write" } })) ?? undefined
      );
    },
    async placed(merchant, id, status) {
      await receipts.update({ merchant, id }, { status });
    },
  };
}

@Injectable()
export class ReceiptsRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  async list(
    merchant: string,
    warehouse: string,
    { limit, cursor, sku, lot, receiptId, supplierDocument, status }: Input<typeof receiptQuery>,
  ) {
    return this.db.sql<Pick<ReceiptEntity, "id" | "payload" | "status">[]>`
      select id,payload,status from receipts where merchant=${merchant} and warehouse=${warehouse}
        and id>${cursor ?? ""} and (${receiptId ?? null}::text is null or id=${receiptId ?? null})
        and (${status ?? null}::text is null or status=${status ?? null})
        and (${supplierDocument ?? null}::text is null or document=${supplierDocument ?? null})
        and payload->'items' @> ${JSON.stringify([{ sku, lot }])}::jsonb
      order by id limit ${limit + 1}`;
  }
  detail(merchant: string, warehouse: string, id: string) {
    return this.db.getRepository(ReceiptEntity).findOneBy({ merchant, warehouse, id });
  }
  async warehouse(merchant: string, id: string) {
    return (
      await this.db.getRepository(ReceiptEntity).findOne({ select: { warehouse: true }, where: { merchant, id } })
    )?.warehouse;
  }
}
