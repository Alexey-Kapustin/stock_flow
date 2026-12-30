import { conflict, Failure, invalid, missing } from "@configuration/errors";
import { listPage, warehouseScope } from "@configuration/lists";
import type { putaway, ShippingRate } from "@contracts";
import type { receiptQuery } from "@contracts/document-lists";
import type { Actor } from "@contracts/documents";
import { fingerprint } from "@contracts/fingerprint";
import type { Once } from "@contracts/json";
import type { ReturnedStock, StorageLimit } from "@contracts/network";
import type { OperationResult, Product, PutawayResult, ReceiveResult, StorageCell } from "@contracts/responses";
import { Injectable } from "@nestjs/common";
import { DirectoryClient, InventoryClient } from "@receiving/clients/receiving.client";
import { discrepancies, type Receipt, type ReceiptRecord, receiptSummary } from "@receiving/models/receipt";
import { ReceiptsRepository, received, receiving } from "@receiving/repositories/receipts.repository";
import { jobActor, OperationJobs } from "@resilience/jobs";
import type { z } from "zod";

type Placement = z.infer<typeof putaway>;

export interface ReceivingTransaction {
  once: Once;
  document(merchant: string, receipt: Receipt): Promise<ReceiptRecord | undefined>;
  create(merchant: string, receipt: Receipt, fingerprint: string): Promise<string>;
  lockedReceipt(merchant: string, id: string): Promise<ReceiptRecord | undefined>;
  placed(merchant: string, receipt: string, status: PutawayResult["status"]): Promise<void>;
}
export interface Directory {
  rates(merchant: string): Promise<ShippingRate[]>;
  storage(merchant: string, warehouse: string, locations: string[]): Promise<StorageCell[]>;
  products(merchant: string): Promise<Product[]>;
}
export interface Inventory {
  returned(who: Actor, key: string, body: ReturnedStock, limits: StorageLimit[]): Promise<OperationResult>;
  receive(who: Actor, receiptId: string, receipt: Receipt): Promise<ReceiveResult>;
  putaway(
    who: Actor,
    key: string,
    receiptId: string,
    warehouseId: string,
    placement: Placement,
    limits: StorageLimit[],
  ): Promise<PutawayResult>;
}

@Injectable()
export class ReceivingService {
  private readonly receiveJob;
  private readonly placementJob;
  constructor(
    jobs: OperationJobs,
    private readonly store: ReceiptsRepository,
    private readonly inventory: InventoryClient,
    private readonly directory: DirectoryClient,
  ) {
    this.receiveJob = jobs.define(
      "receive",
      async ({ who, receiptId, payload }: { who: Actor; receiptId: string; payload: Receipt }) => {
        const result = await this.inventory.receive(who, receiptId, payload);
        return async (tx) => {
          await received(tx, who.merchant, receiptId);
          return { ...result, discrepancies: discrepancies(payload) };
        };
      },
      true,
    );
    this.placementJob = jobs.define(
      "putaway",
      async ({
        who,
        key,
        value,
        warehouse,
        body,
        storage,
      }: {
        who: Actor;
        key: string;
        value: string;
        warehouse: string;
        body: Placement;
        storage: StorageLimit[];
      }) => {
        const result = await this.inventory.putaway(who, key, value, warehouse, body, storage);
        return async (tx) => {
          await receiving(tx).placed(who.merchant, value, result.status);
          return result;
        };
      },
    );
  }
  async list(who: Actor, query: z.infer<typeof receiptQuery>) {
    if (!who.warehouse) throw missing("WAREHOUSE_NOT_FOUND");
    warehouseScope(who, query.warehouseId);
    const rows = await this.store.list(who.merchant, who.warehouse, query);
    return listPage("receipts", rows.map(receiptSummary), query.limit, (row) => row.receiptId);
  }
  async get(who: Actor, id: string) {
    if (!who.warehouse) throw missing("RECEIPT_NOT_FOUND");
    const row = await this.store.detail(who.merchant, who.warehouse, id);
    if (!row) throw missing("RECEIPT_NOT_FOUND");
    const balances = row.status === "PENDING" ? [] : await this.inventory.remaining(who, id);
    const items = row.payload.items.map((line) => {
      const remaining = balances.find((b) => b.sku === line.sku && b.lot === line.lot)?.remaining ?? null;
      const good = line.quantity - line.damaged;
      if (row.status !== "PENDING" && (remaining === null || remaining > good))
        throw new Failure(502, "INVALID_DEPENDENCY_RESPONSE");
      return {
        ...line,
        expectedQuantity: line.expectedQuantity ?? line.quantity,
        remaining,
        placed: remaining === null ? null : good - remaining,
      };
    });
    return { ...receiptSummary(row), items };
  }
  private async limits(merchant: string, warehouse: string, items: { location: string }[]) {
    const locations = new Set(items.map((item) => item.location));
    const cells = (await this.directory.storage(merchant, warehouse, [...locations])).filter((cell) =>
      locations.has(cell.location),
    );
    if (locations.size !== cells.length) throw conflict("INVALID_STORAGE_LOCATION");
    const skus = Object.fromEntries(
      (await this.directory.products(merchant)).map(({ sku, weight, volume, width, depth, height }) => [
        sku,
        { weight, volume, dimensions: { width, depth, height } },
      ]),
    );
    return cells.map((cell) => ({ ...cell, skus }));
  }
  async returned(who: Actor, key: string, body: ReturnedStock) {
    const storage = body.action === "RESTOCK" ? await this.limits(who.merchant, body.warehouseId, body.items) : [];
    return this.inventory.returned(who, key, body, storage);
  }
  async receive(who: Actor, key: string, payload: Receipt) {
    const { merchant } = who;
    if (payload.supplierDocument.startsWith("ARR-")) throw invalid("RESERVED_DOCUMENT_PREFIX");
    if (who.warehouse && who.warehouse !== payload.warehouseId) throw missing("WAREHOUSE_NOT_FOUND");
    const old = await this.receiveJob.completed(merchant, key, payload);
    if (old) return old.response;
    if (!(await this.directory.rates(merchant)).some((rate) => rate.warehouseId === payload.warehouseId))
      throw missing("WAREHOUSE_NOT_FOUND");
    const skus = new Set((await this.directory.products(merchant)).map((item) => item.sku));
    const resource = fingerprint([payload.warehouseId, payload.supplierDocument]);
    return this.receiveJob(merchant, key, resource, payload, async (raw) => {
      const tx = receiving(raw);
      const receiptId = await tx.once(merchant, "receipt", key, payload, async () => {
        const document = await tx.document(merchant, payload);
        const hash = fingerprint(payload);
        if (document) {
          if (document.fingerprint !== hash) throw conflict("SUPPLIER_DOCUMENT_CONFLICT");
          return document.id;
        }

        if (payload.items.some((item) => !skus.has(item.sku))) throw invalid("UNKNOWN_SKU");
        return tx.create(merchant, payload, hash);
      });
      return { who: jobActor(who), receiptId, payload };
    });
  }
  async putaway(who: Actor, key: string, value: string, body: Placement) {
    const warehouse = await this.store.warehouse(who.merchant, value);
    if (!warehouse || (who.warehouse && who.warehouse !== warehouse)) throw missing("RECEIPT_NOT_FOUND");
    const old = await this.placementJob.completed(who.merchant, key, { value, body });
    if (old) return old.response;
    const storage = await this.limits(who.merchant, warehouse, body.items);
    return this.placementJob(who.merchant, key, value, { value, body }, async (raw) => {
      const receipt = await receiving(raw).lockedReceipt(who.merchant, value);
      if (!receipt || receipt.warehouse !== warehouse) throw missing("RECEIPT_NOT_FOUND");
      if (receipt.status === "PENDING") throw conflict("RECEIPT_PENDING");
      return { who: jobActor(who), key, value, warehouse, body, storage };
    });
  }
}
