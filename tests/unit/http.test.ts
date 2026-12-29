import "reflect-metadata";
import { expect, test } from "bun:test";
import { OperationsController } from "@configuration/operations.controller";
import { DATABASE, SERVICE_NAME } from "@configuration/tokens";
import { CommandsController } from "@inventory/controllers/commands.controller";
import { StockReceivingService } from "@inventory/services/receiving.service";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { TerminusModule } from "@nestjs/terminus";
import { Test } from "@nestjs/testing";

test("internal command receives the validated payload, Zod defaults, actor and key", async () => {
  const context = await Test.createTestingModule({
    controllers: [CommandsController],
    providers: [
      {
        provide: StockReceivingService,
        useValue: {
          receive: (actor: unknown, key: string, body: unknown) => ({ actor, key, body }),
        },
      },
    ],
  })
    .useMocker(() => ({}))
    .compile();
  const app = context.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false });
  const previous = process.env.INTERNAL_TOKEN;
  process.env.INTERNAL_TOKEN = "test-token";
  try {
    await app.init();
    const response = await app.inject({
      method: "POST",
      url: "/internal/receive",
      headers: {
        "x-stockflow-internal": "test-token",
        "x-stockflow-actor": "receiver",
        "x-stockflow-merchant": "M",
        "idempotency-key": "receive-1",
      },
      payload: {
        receiptId: "R",
        receipt: { warehouseId: "W", supplierDocument: "S", items: [{ sku: "SKU", lot: "L", quantity: 1 }] },
      },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      actor: { merchant: "M", actor: "receiver" },
      key: "receive-1",
      body: { receiptId: "R", receipt: { warehouseId: "W", items: [{ damaged: 0 }] } },
    });
  } finally {
    if (previous === undefined) delete process.env.INTERNAL_TOKEN;
    else process.env.INTERNAL_TOKEN = previous;
    await app.close();
  }
});

test("Terminus preserves healthy responses and reports unavailable PostgreSQL with 503", async () => {
  let available = true;
  const db = {
    async sql() {
      if (!available) throw Error("offline");
    },
  };
  const context = await Test.createTestingModule({
    controllers: [OperationsController],
    imports: [TerminusModule],
    providers: [
      { provide: SERVICE_NAME, useValue: "inventory" },
      { provide: DATABASE, useValue: db },
    ],
  }).compile();
  const app = context.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false });
  try {
    await app.init();
    expect((await app.inject("/health")).json<{ service: string; status: string }>()).toEqual({
      service: "inventory",
      status: "ok",
    });
    available = false;
    expect((await app.inject("/health")).statusCode).toBe(503);
  } finally {
    await app.close();
  }
});
