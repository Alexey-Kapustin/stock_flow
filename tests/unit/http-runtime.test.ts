import "reflect-metadata";
import { expect, test } from "bun:test";
import { DocsController } from "@api-gateway/controllers/docs.controller";
import { DocsService } from "@api-gateway/services/docs.service";
import { Failure } from "@configuration/errors";
import { HttpExceptionFilter } from "@configuration/http-exception.filter";
import { registerRequestHooks } from "@configuration/request-hooks";
import { setupSwagger } from "@configuration/swagger";
import { Controller, Get, HttpException, Param } from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { deadline } from "@resilience/policy";

type ErrorBody = { code: string; details?: Failure["details"] };
type Timing = { deadline: number | null };

@Controller()
class TestController {
  @Get(["v1/time", "internal/time", "health"])
  time() {
    return { deadline: deadline.getStore() ?? null };
  }

  @Get("v1/errors/:kind")
  fail(@Param("kind") kind: string) {
    if (kind === "auth") throw new Failure(401, "UNAUTHENTICATED");
    if (kind === "retry") throw new Failure(429, "BUSY", undefined, 1500);
    if (kind === "invalid") throw new Failure(400, "INVALID_REQUEST", [{ path: "sku", message: "Required" }]);
    if (kind === "limit") throw new HttpException("Too many requests", 429);
    if (kind === "body") throw Object.assign(new Error("Bad body"), { statusCode: 400 });
    throw new Error("Internal details");
  }
}

async function createApp(name: string) {
  const module = await Test.createTestingModule({
    controllers: name === "api-gateway" ? [TestController, DocsController] : [TestController],
    providers: [{ provide: DocsService, useValue: { spec: () => ({ info: { title: "StockFlow" } }) } }],
  }).compile();
  const app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false });
  registerRequestHooks(app.getHttpAdapter().getInstance(), name);
  app.useGlobalFilters(new HttpExceptionFilter());
  setupSwagger(app, name);
  await app.init();
  return app;
}

test("HTTP errors preserve business details and headers while hiding unexpected errors", async () => {
  const app = await createApp("test-service");
  try {
    const auth = await app.inject("/v1/errors/auth");
    expect(auth.statusCode).toBe(401);
    expect(auth.headers["www-authenticate"]).toBe("Bearer");
    expect(auth.json<ErrorBody>()).toEqual({ code: "UNAUTHENTICATED" });
    const retry = await app.inject("/v1/errors/retry");
    expect(retry.statusCode).toBe(429);
    expect(retry.headers["retry-after"]).toBe("2");
    expect(retry.json<ErrorBody>()).toEqual({ code: "BUSY" });
    expect((await app.inject("/v1/errors/invalid")).json<ErrorBody>()).toEqual({
      code: "INVALID_REQUEST",
      details: [{ path: "sku", message: "Required" }],
    });
    for (const [url, status, code] of [
      ["/v1/errors/body", 400, "INVALID_REQUEST"],
      ["/v1/missing", 404, "NOT_FOUND"],
      ["/v1/errors/limit", 429, "RATE_LIMITED"],
      ["/v1/errors/unknown", 500, "INTERNAL_ERROR"],
    ] as const) {
      const response = await app.inject(url);
      expect(response.statusCode).toBe(status);
      expect(response.json<ErrorBody>()).toEqual({ code });
    }
  } finally {
    await app.close();
  }
});

test("services honor upstream deadlines and publish only public routes", async () => {
  const app = await createApp("test-service");
  try {
    const upstream = Date.now() + 5000;
    const headers = { "x-stockflow-deadline": String(upstream) };
    for (const url of ["/v1/time", "/internal/time"]) {
      expect((await app.inject({ url, headers })).json<Timing>()).toEqual({ deadline: upstream });
    }
    expect((await app.inject({ url: "/health", headers })).json<Timing>()).toEqual({ deadline: null });
    const spec = (await app.inject("/docs-json")).json<{ paths: object; security: object[] }>();
    expect(Object.keys(spec.paths).sort()).toEqual(["/v1/errors/{kind}", "/v1/time"]);
    expect(spec.security).toEqual([{ bearer: [] }]);
    expect((await app.inject("/docs")).statusCode).toBe(404);
  } finally {
    await app.close();
  }
});

test("gateway ignores client deadlines and leaves the combined OpenAPI route to DocsController", async () => {
  const app = await createApp("api-gateway");
  try {
    const now = Date.now();
    const response = await app.inject({ url: "/v1/time", headers: { "x-stockflow-deadline": "1" } });
    expect(response.json<Timing>().deadline).toBeGreaterThanOrEqual(now + 30_000);
    expect((await app.inject("/docs")).statusCode).toBe(200);
    expect((await app.inject("/docs-json")).json<{ info: { title: string } }>()).toEqual({
      info: { title: "StockFlow" },
    });
  } finally {
    await app.close();
  }
});
