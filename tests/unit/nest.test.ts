import "reflect-metadata";
import { expect, mock, test } from "bun:test";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { AppModule as AnalyticsModule } from "@analytics/app.module";
import { RuntimeModule } from "@configuration/runtime.module";
import { type Event, eventsTopic } from "@contracts";
import { AppModule as InventoryModule } from "@inventory/app.module";
import { LedgerRepository } from "@inventory/repositories/ledger.repository";
import { InventoryQueryService } from "@inventory/services/inventory-query.service";
import { EventHandler } from "@messaging/event-handler";
import { EventsController } from "@messaging/events.controller";
import { kafkaOptions } from "@messaging/kafka";
import { OutboxService } from "@messaging/outbox.service";
import type { Type } from "@nestjs/common";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { ServerKafka } from "@nestjs/microservices";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import {
  type CompiledQuery,
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from "kysely";

function testDatabase(driver = new DummyDriver()) {
  return new Kysely<Record<string, never>>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => driver,
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
}

test("Nest resolves every application and its event handlers with the production runtime module", async () => {
  const root = resolve(import.meta.dir, "../..");
  const paths = Array.from(new Bun.Glob("apps/*/app.module.ts").scanSync({ cwd: root, absolute: true }));
  expect(paths).toHaveLength(14);
  const subscribers = [];
  for (const path of paths) {
    const { AppModule } = await import(path);
    const db = existsSync(join(dirname(path), "migrations")) ? testDatabase() : undefined;
    const runtime = RuntimeModule.register("test", AppModule, db);
    const context = await Test.createTestingModule({ imports: [runtime] }).compile();
    try {
      const controllers: Type[] = Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, AppModule);
      expect(controllers.length, path).toBeGreaterThan(0);
      for (const controller of controllers) expect(context.get(controller), path).toBeInstanceOf(controller);
      if (controllers.includes(EventsController)) {
        expect(context.get(EventHandler).handle, path).toBeFunction();
        expect(context.get(OutboxService), path).toBeInstanceOf(OutboxService);
        subscribers.push(path);
      }
    } finally {
      await context.close();
      await db?.destroy();
    }
  }
  expect(subscribers).toHaveLength(6);
});

test("Inventory restricts employee queries to their own warehouse", async () => {
  const db = testDatabase();
  const balances = mock<LedgerRepository["balances"]>(async () => []);
  const context = await Test.createTestingModule({
    imports: [RuntimeModule.register("inventory", InventoryModule, db)],
  })
    .overrideProvider(LedgerRepository)
    .useValue({ balances })
    .compile();
  try {
    const queries = context.get(InventoryQueryService);
    const who = { merchant: "M-01", actor: "alice", role: "picker", warehouse: "WH-MSK-01" } as const;
    await queries.balances(who);
    expect(balances).toHaveBeenCalledWith(who.merchant, who.warehouse, undefined);
    expect(() => queries.balances(who, "WH-KLG-01")).toThrow("WAREHOUSE_NOT_FOUND");
    expect(() => queries.movements(who, undefined, "WH-KLG-01")).toThrow("WAREHOUSE_NOT_FOUND");
    expect(() => queries.reconcile(who, "WH-KLG-01")).toThrow("WAREHOUSE_NOT_FOUND");
  } finally {
    await context.close();
    await db.destroy();
  }
});

test("Nest Kafka routes a raw message through inbox and projects only the first delivery", async () => {
  const queries: CompiledQuery[] = [];
  const driver = new DummyDriver();
  const connection = await driver.acquireConnection();
  let duplicate = false;
  connection.executeQuery = async (query) => {
    queries.push(query);
    if (!query.sql.includes("insert into inbox")) return { rows: [] };
    const numAffectedRows = duplicate ? 0n : 1n;
    duplicate = true;
    return { rows: [], numAffectedRows };
  };
  driver.acquireConnection = async () => connection;
  const db = testDatabase(driver);
  const context = await Test.createTestingModule({
    imports: [RuntimeModule.register("analytics", AnalyticsModule, db)],
  }).compile();
  const app = context.createNestApplication(new FastifyAdapter(), { logger: false });
  const server = new ServerKafka(kafkaOptions("analytics-service").options!);
  app.connectMicroservice({ strategy: server });
  const event: Event = {
    type: "order.status.changed.v1",
    eventId: "evt-1",
    merchantId: "M-01",
    aggregateId: "ORD-1",
    aggregateVersion: 2,
    occurredAt: "2026-01-01T00:00:00Z",
    correlationId: "ORD-1",
    causationId: "cmd-1",
    data: { orderId: "ORD-1", status: "RESERVED" },
  };
  try {
    for (const offset of ["0", "1"]) {
      await server.handleMessage({
        topic: eventsTopic,
        partition: 1,
        message: {
          value: Buffer.from(JSON.stringify(event)),
          key: null,
          timestamp: "0",
          offset,
          attributes: 0,
          headers: {},
        },
        heartbeat: async () => {},
        pause: () => () => {},
      });
    }
    expect(queries.map((q) => q.parameters)).toEqual([
      [event.eventId],
      [event.merchantId, event.aggregateId, "RESERVED", event.aggregateVersion, event.occurredAt],
      [event.eventId],
    ]);
  } finally {
    await app.close();
    await db.destroy();
  }
});
