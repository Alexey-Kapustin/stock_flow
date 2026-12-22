import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import { type Db, identifier, json, lock, once, type Tx } from "../../../packages/configuration/database";
import { DATABASE } from "../../../packages/configuration/tokens";
import { fingerprint } from "../../../packages/contracts/fingerprint";
import type { TransferCommand } from "../../../packages/contracts/network";
import type { ReceiptRecord } from "../models/receipt";
import type { Receipts, ReceivingTransaction } from "../services/receiving.service";

export async function transferred(tx: Tx, merchant: string, id: string, transfer: TransferCommand) {
  const { to, sku, quantity, lot } = transfer;
  const receipt = { warehouseId: to, supplierDocument: id, items: [{ sku, quantity, lot, damaged: 0 }] };
  await sql`insert into receipts values (${merchant},${id},${to},${id},${fingerprint(receipt)},${json(receipt)},'RECEIVED')
    on conflict (merchant,id) do nothing`.execute(tx);
}

export async function received(db: Db | Tx, merchant: string, id: string) {
  await sql`update receipts set status = 'RECEIVED' where merchant = ${merchant} and id = ${id} and status = 'PENDING'`.execute(
    db,
  );
}
function receiving(tx: Tx): ReceivingTransaction {
  return {
    once: (merchant, kind, key, payload, run) => once(tx, merchant, kind, key, payload, run),
    async document(merchant, receipt) {
      await lock(tx, "receipt-document", [merchant, receipt.warehouseId, receipt.supplierDocument]);
      return (
        await sql<ReceiptRecord>`select id, fingerprint, warehouse, status from receipts
        where merchant = ${merchant} and warehouse = ${receipt.warehouseId} and document = ${receipt.supplierDocument}`.execute(
          tx,
        )
      ).rows[0];
    },
    async create(merchant, payload, hash) {
      const id = identifier("RCV");
      await sql`insert into receipts values (${merchant}, ${id}, ${payload.warehouseId}, ${payload.supplierDocument},
        ${hash}, ${json(payload)}, 'PENDING')`.execute(tx);
      return id;
    },
    async lockedReceipt(merchant, id) {
      return (
        await sql<ReceiptRecord>`select id, fingerprint, warehouse, status from receipts
        where merchant = ${merchant} and id = ${id} for update`.execute(tx)
      ).rows[0];
    },
    async placed(merchant, id, status) {
      await sql`update receipts set status = ${status} where merchant = ${merchant} and id = ${id}`.execute(tx);
    },
  };
}

@Injectable()
export class ReceiptsRepository implements Receipts {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  transaction<T>(work: (tx: ReceivingTransaction) => Promise<T>) {
    return this.db.transaction().execute((tx) => work(receiving(tx)));
  }
  received(merchant: string, id: string) {
    return received(this.db, merchant, id);
  }
}
