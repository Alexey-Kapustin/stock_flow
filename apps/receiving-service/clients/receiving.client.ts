import { internal } from "@configuration/http";
import { shippingRate } from "@contracts";
import { receiptRemaining } from "@contracts/document-lists";
import type { Actor } from "@contracts/documents";
import { operationResult, product, putawayResult, receiveResult, storageCell } from "@contracts/responses";
import { Injectable } from "@nestjs/common";
import type { Directory, Inventory } from "@receiving/services/receiving.service";
@Injectable()
export class InventoryClient implements Inventory {
  remaining(who: Actor, id: string) {
    return internal(
      receiptRemaining.array(),
      "inventory",
      "/internal/receipts/" + id + "/remaining",
      who.merchant,
      who.actor,
    );
  }
  returned: Inventory["returned"] = (who, key, body, limits) =>
    internal(operationResult, "inventory", "/internal/returns", who.merchant, who.actor, {
      key,
      body: { ...body, limits },
    });
  receive: Inventory["receive"] = (who, receiptId, receipt) =>
    internal(receiveResult, "inventory", "/internal/receive", who.merchant, who.actor, {
      key: receiptId,
      body: { receiptId, receipt },
    });
  putaway: Inventory["putaway"] = (who, key, receiptId, warehouseId, placement, limits) =>
    internal(putawayResult, "inventory", "/internal/putaway", who.merchant, who.actor, {
      key,
      body: { receiptId, warehouseId, items: placement.items, limits },
    });
}
@Injectable()
export class DirectoryClient implements Directory {
  rates: Directory["rates"] = (merchant) =>
    internal(shippingRate.array(), "warehouse", "/internal/warehouses", merchant, "receiving");
  storage: Directory["storage"] = (merchant, warehouse, locations) =>
    internal(
      storageCell.array(),
      "warehouse",
      `/internal/storage/${warehouse}?locations=${locations.join(",")}`,
      merchant,
      "receiving",
    );
  products: Directory["products"] = (merchant) =>
    internal(product.array(), "catalog", "/internal/products", merchant, "receiving");
}
