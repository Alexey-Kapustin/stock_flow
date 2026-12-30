import "reflect-metadata";
import { expect, test } from "bun:test";
import { AppModule as AuthModule } from "@auth/app.module";
import { AuthService } from "@auth/services/auth.service";
import { ConfigService } from "@configuration/config.service";
import { RuntimeModule } from "@configuration/runtime.module";
import { kafkaOptions } from "@messaging/kafka";
import { Test } from "@nestjs/testing";

test("configuration parses a snapshot and supplies typed defaults to services and CLI clients", () => {
  const defaults = new ConfigService({});
  expect(defaults.get("PORT")).toBe(3000);
  expect(defaults.get("RESERVATION_TTL_SECONDS")).toBe(900);
  expect(defaults.get("REQUESTS_PER_SECOND")).toBe(2000);
  expect(defaults.get("KAFKA_BROKERS")).toEqual(["localhost:9092"]);
  expect(defaults.get("LOG_LEVEL")).toBe("info");
  expect(defaults.serviceUrl("orders")).toBe("http://localhost:3003");
  const source = {
    PORT: "3100",
    ORDERS_URL: "https://orders.example/",
    RESERVATION_TTL_SECONDS: "4",
    REQUESTS_PER_SECOND: "25",
    KAFKA_BROKERS: "one:9092, two:9093",
  };
  const config = new ConfigService(source);
  source.PORT = "4000";
  expect(config.get("PORT")).toBe(3100);
  expect(config.get("RESERVATION_TTL_SECONDS")).toBe(4);
  expect(config.get("REQUESTS_PER_SECOND")).toBe(25);
  expect(config.serviceUrl("orders")).toBe("https://orders.example");
  expect(kafkaOptions("test", config).options?.client?.brokers).toEqual(["one:9092", "two:9093"]);
});

test("server credentials are required at startup while the database URL is required only on demand", () => {
  const token = { INTERNAL_TOKEN: "test-token" };
  expect(() => new ConfigService({}).validateServer()).toThrow("INTERNAL_TOKEN is required");
  expect(() => new ConfigService(token).validateServer()).toThrow("KEYCLOAK_ISSUER is required");
  const auth = new ConfigService({ ...token, KEYCLOAK_ISSUER: "https://login.example/realms/test" });
  auth.validateServer();
  expect(() => auth.getOrThrow("DATABASE_URL")).toThrow("DATABASE_URL is required");
});

test("invalid settings identify the affected keys without disclosing their values", () => {
  for (const [key, value] of Object.entries({
    PORT: "65536",
    RESERVATION_TTL_SECONDS: "0",
    REQUESTS_PER_SECOND: "1.5",
    KEYCLOAK_ISSUER: "file:///tmp/realm",
    KEYCLOAK_INTERNAL_ISSUER: "invalid",
    LOG_LEVEL: "verbose",
    KAFKA_BROKERS: "one:9092, two:99999",
    INVENTORY_URL: "invalid",
    INTERNAL_TOKEN: "  ",
  })) {
    expect(() => new ConfigService({ [key]: value })).toThrow(key);
  }
  const bad = { DATABASE_URL: "https://user:secret@example.com", INTERNAL_TOKEN: "test-token", PORT: "-1" };
  expect(() => new ConfigService(bad)).toThrow(/^Invalid environment variables: PORT, DATABASE_URL$/);
});

test("Nest services can override ConfigService without changing the environment", async () => {
  const issuer = "https://login.example/realms/test";
  const context = await Test.createTestingModule({ imports: [RuntimeModule.register("auth-service", AuthModule)] })
    .overrideProvider(ConfigService)
    .useValue(new ConfigService({ KEYCLOAK_ISSUER: issuer }))
    .compile();
  try {
    expect(context.get(AuthService).config().issuer).toBe(issuer);
  } finally {
    await context.close();
  }
});
