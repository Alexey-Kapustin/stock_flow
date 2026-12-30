import { expectTypeOf, test } from "bun:test";
import type { AnalyticsService } from "@analytics/services/analytics.service";
import type { CatalogService } from "@catalog/services/catalog.service";
import type { Page } from "@configuration/lists";
import type { Availability, OrderStatus } from "@contracts";
import type { Operation, OperationResult, Product, StorageCell } from "@contracts/responses";
import type { InventoryQueryService } from "@inventory/services/inventory-query.service";
import type { Movement, Recount } from "@inventory/services/types";
import type { OrdersRepository } from "@order/repositories/orders.repository";
import type { Detail } from "@order/services/types";
import type { PickingService } from "@picking/services/picking.service";
import type { ScanConflict } from "@picking/services/types";
import type { ReceivingService } from "@receiving/services/receiving.service";
import type { WarehousesService } from "@warehouse/services/warehouses.service";

test("repository and service results preserve row types and missing records", () => {
  expectTypeOf<OrdersRepository["detail"]>().returns.toEqualTypeOf<Promise<Detail | undefined>>();
  expectTypeOf<InventoryQueryService["movements"]>().returns.toEqualTypeOf<
    Promise<Movement[] | Page<"movements", Movement>>
  >();
  expectTypeOf<InventoryQueryService["recounts"]>().returns.toEqualTypeOf<
    Promise<Recount[] | Page<"recounts", Recount>>
  >();
  expectTypeOf<InventoryQueryService["operations"]>().returns.toEqualTypeOf<Promise<Operation[]>>();
  expectTypeOf<InventoryQueryService["availability"]>().returns.toEqualTypeOf<Promise<Availability[]>>();
  expectTypeOf<PickingService["conflicts"]>().returns.toEqualTypeOf<Promise<ScanConflict[]>>();
  expectTypeOf<ReceivingService["returned"]>().returns.toEqualTypeOf<Promise<OperationResult>>();
  expectTypeOf<CatalogService["list"]>().returns.toEqualTypeOf<Promise<Product[]>>();
  expectTypeOf<WarehousesService["storage"]>().returns.toEqualTypeOf<Promise<StorageCell[]>>();
  expectTypeOf<AnalyticsService["orders"]>().returns.toEqualTypeOf<
    Promise<{ status: OrderStatus; orders: number; lastEvent: Date }[]>
  >();
});
