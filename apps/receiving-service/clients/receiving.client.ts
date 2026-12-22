import { Injectable } from "@nestjs/common";
import { internal } from "../../../packages/configuration/http";
import type { Directory, Inventory } from "../services/receiving.service";
@Injectable()
export class InventoryClient implements Inventory {
  returned: Inventory["returned"] = (who, key, body, limits) =>
    internal("inventory", "/internal/returns", who.merchant, who.actor, { key, body: { ...body, limits } });
  receive: Inventory["receive"] = (who, receiptId, receipt) =>
    internal("inventory", "/internal/receive", who.merchant, who.actor, {
      key: receiptId,
      body: { receiptId, receipt },
    });
  putaway: Inventory["putaway"] = (who, key, receiptId, warehouseId, placement, limits) =>
    internal("inventory", "/internal/putaway", who.merchant, who.actor, {
      key,
      body: { receiptId, warehouseId, items: placement.items, limits },
    });
}
@Injectable()
export class DirectoryClient implements Directory {
  rates: Directory["rates"] = (merchant) => internal("warehouse", "/internal/warehouses", merchant, "receiving");
  storage: Directory["storage"] = (merchant, warehouse) =>
    internal("warehouse", `/internal/storage/${warehouse}`, merchant, "receiving");
  products: Directory["products"] = (merchant) => internal("catalog", "/internal/products", merchant, "receiving");
}
