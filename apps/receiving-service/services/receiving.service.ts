import { Inject, Injectable } from "@nestjs/common";
import { ReceiptsRepository } from "../repositories/receipts.repository";
import { InventoryClient, DirectoryClient } from "../clients/receiving.client";
import type { ReturnedStock } from "../../../packages/contracts/network";
import type { z } from "zod";
import { type ShippingRate, type putaway } from "../../../packages/contracts";
import { fingerprint } from "../../../packages/contracts/fingerprint";
import { conflict, invalid, missing } from "../../../packages/configuration/errors";
import { discrepancies, type Receipt, type ReceiptRecord } from "../models/receipt";

type Placement = z.infer<typeof putaway>;
type Actor = { merchant: string; actor: string; warehouse?: string };
type Result = { receiptId: string; status: string };
type Location = { location: string; maxWeight: number; maxVolume: number };
type Dimensions = { weight: number; volume: number };
type Limits = Location & { skus: Record<string, Dimensions> };
export interface ReceivingTransaction {
  once<T>(merchant: string, operation: string, key: string, body: unknown, run: () => Promise<T>): Promise<T>;
  document(merchant: string, receipt: Receipt): Promise<ReceiptRecord | undefined>;
  create(merchant: string, receipt: Receipt, fingerprint: string): Promise<string>;
  lockedReceipt(merchant: string, id: string): Promise<ReceiptRecord | undefined>;
  placed(merchant: string, receipt: string, status: string): Promise<void>;
}
export interface Receipts {
  transaction<T>(work: (tx: ReceivingTransaction) => Promise<T>): Promise<T>;
  received(merchant: string, receipt: string): Promise<void>;
}
export interface Directory {
  rates(merchant: string): Promise<ShippingRate[]>;
  storage(merchant: string, warehouse: string): Promise<Location[]>;
  products(merchant: string): Promise<(Dimensions & { sku: string })[]>;
}
export interface Inventory {
  returned(who: Actor, key: string, body: ReturnedStock, limits: Limits[]): Promise<unknown>;
  receive(who: Actor, receiptId: string, receipt: Receipt): Promise<Result>;
  putaway(
    who: Actor,
    key: string,
    receiptId: string,
    warehouseId: string,
    placement: Placement,
    limits: Limits[],
  ): Promise<Result>;
}

@Injectable()
export class ReceivingService {
  constructor(
    @Inject(ReceiptsRepository) private readonly store: ReceiptsRepository,
    @Inject(InventoryClient) private readonly inventory: InventoryClient,
    @Inject(DirectoryClient) private readonly directory: DirectoryClient,
  ) {}
  private async limits(merchant: string, warehouse: string, items: { location: string }[]) {
    const locations = new Set(items.map((item) => item.location));
    const cells = (await this.directory.storage(merchant, warehouse)).filter((cell) =>
      locations.has(cell.location),
    );
    if (locations.size !== cells.length) throw conflict("INVALID_STORAGE_LOCATION");
    const skus = Object.fromEntries(
      (await this.directory.products(merchant)).map(({ sku, weight, volume }) => [sku, { weight, volume }]),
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
    if (
      (who.warehouse && who.warehouse !== payload.warehouseId) ||
      !(await this.directory.rates(merchant)).some((rate) => rate.warehouseId === payload.warehouseId)
    )
      throw missing("WAREHOUSE_NOT_FOUND");
    const receiptId = await this.store.transaction((tx) =>
      tx.once(merchant, "receipt", key, payload, async () => {
        const document = await tx.document(merchant, payload);
        const hash = fingerprint(payload);
        if (document) {
          if (document.fingerprint !== hash) throw conflict("SUPPLIER_DOCUMENT_CONFLICT");
          return document.id;
        }
        const skus = new Set((await this.directory.products(merchant)).map((item) => item.sku));
        if (payload.items.some((item) => !skus.has(item.sku))) throw invalid("UNKNOWN_SKU");
        return tx.create(merchant, payload, hash);
      }),
    );
    const result = await this.inventory.receive(who, receiptId, payload);
    await this.store.received(merchant, receiptId);
    return { ...result, discrepancies: discrepancies(payload) };
  }
  putaway(who: Actor, key: string, value: string, body: Placement) {
    return this.store.transaction(async (tx) => {
      const receipt = await tx.lockedReceipt(who.merchant, value);
      if (!receipt || (who.warehouse && who.warehouse !== receipt.warehouse)) throw missing("RECEIPT_NOT_FOUND");
      return tx.once(who.merchant, "putaway", key, { value, body }, async () => {
        if (receipt.status === "PENDING") throw conflict("RECEIPT_PENDING");
        const storage = await this.limits(who.merchant, receipt.warehouse, body.items);
        const result = await this.inventory.putaway(who, key, value, receipt.warehouse, body, storage);
        await tx.placed(who.merchant, value, result.status);
        return result;
      });
    });
  }
}
