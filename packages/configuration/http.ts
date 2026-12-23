import { timingSafeEqual } from "node:crypto";
import { Failure, invalid } from "@configuration/errors";
import { demoWarehouses, id, warehouseId } from "@contracts";
import type { JsonObject } from "@contracts/json";
import { ApiBody, ApiHeader } from "@nestjs/swagger";
import type { SchemaObject } from "@nestjs/swagger/dist/interfaces/open-api-spec.interface";
import { traceHeaders } from "@observability";
import { guarded, retryAfter } from "@resilience/policy";
import type { FastifyRequest } from "fastify";
import { Agent, type RequestInit, fetch as undiciFetch } from "undici/index.js";
import { z } from "zod";

type Role = "merchant" | "receiver" | "picker" | "packer" | "supervisor";
export type Identity = { merchant: string; actor: string; role: Role; warehouse?: string };
type Credential = Identity & { token: string };
export const demoCredentials: Credential[] = ["M-01", "M-02"].flatMap((merchant) =>
  (["merchant", "receiver", "picker", "packer", "supervisor"] as const).flatMap((role) =>
    (role === "merchant" ? [warehouseId] : demoWarehouses).map((warehouse) => {
      const suffix = warehouse === warehouseId ? "" : `-${warehouse.toLowerCase()}`;
      return {
        merchant,
        role,
        actor: `${role}-${merchant}${suffix}`,
        warehouse: role === "merchant" ? undefined : warehouse,
        token: `stockflow-${merchant.toLowerCase()}-${role}${suffix}`,
      };
    }),
  ),
);
const fastifyHeader = (request: FastifyRequest, name: string) => {
  const value = request.headers[name];
  return typeof value === "string" ? value : undefined;
};
function equal(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function auth(request: FastifyRequest, ...roles: Role[]): Identity {
  const token = fastifyHeader(request, "authorization")?.match(/^Bearer (\S+)$/)?.[1];
  const credentials = process.env.STOCKFLOW_CREDENTIALS
    ? z
        .array(
          z.object({
            merchant: id,
            actor: id,
            role: z.enum(["merchant", "receiver", "picker", "packer", "supervisor"]),
            warehouse: id.optional(),
            token: z.string().min(1),
          }),
        )
        .parse(JSON.parse(process.env.STOCKFLOW_CREDENTIALS))
    : process.env.DEMO_CREDENTIALS === "true"
      ? demoCredentials
      : [];
  const identity = token && credentials.find((person) => equal(token, person.token));
  if (!identity) throw new Failure(401, "UNAUTHENTICATED");
  if (roles.length && !roles.includes(identity.role)) throw new Failure(403, "FORBIDDEN");
  if (identity.role !== "merchant" && !identity.warehouse) throw new Failure(403, "WAREHOUSE_ACCESS_DENIED");
  return identity;
}
export function internalAuth(request: FastifyRequest) {
  const supplied = fastifyHeader(request, "x-stockflow-internal");
  if (!supplied || !process.env.INTERNAL_TOKEN || !equal(supplied, process.env.INTERNAL_TOKEN)) {
    throw new Failure(401, "UNAUTHENTICATED");
  }
  return {
    merchant: parse(id, fastifyHeader(request, "x-stockflow-merchant")),
    actor: parse(id, fastifyHeader(request, "x-stockflow-actor")),
  };
}
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw invalid(
      "INVALID_REQUEST",
      result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  return result.data;
}
export const key = (request: FastifyRequest) => parse(id, fastifyHeader(request, "idempotency-key"));
export function Command(schema: z.ZodType) {
  return (target: object, property: string, descriptor: PropertyDescriptor) => {
    ApiHeader({ name: "Idempotency-Key", required: true })(target, property, descriptor);
    ApiBody({
      schema: z.toJSONSchema(schema, { io: "input", target: "openapi-3.0" }) as SchemaObject,
      required: false,
    })(target, property, descriptor);
  };
}
const ports = {
  gateway: 3000,
  inventory: 3002,
  warehouse: 3001,
  orders: 3003,
  fulfillment: 3004,
  identity: 3010,
  catalog: 3011,
  receiving: 3012,
  allocation: 3013,
  packing: 3014,
  shipping: 3015,
  returns: 3016,
  billing: 3017,
  analytics: 3018,
};
export type Service = keyof typeof ports;
export function serviceUrl(target: Service) {
  const port = ports[target];
  return process.env[`${target.toUpperCase()}_URL`] ?? `http://localhost:${port}`;
}
export const httpAgent = new Agent({
  connections: 64,
  keepAliveTimeout: 30_000,
  keepAliveMaxTimeout: 60_000,
});
export function httpFetch(input: string | URL, init: RequestInit = {}) {
  return undiciFetch(input, { ...init, dispatcher: httpAgent });
}
export async function internal<T>(
  schema: z.ZodType<T>,
  target: Service,
  path: string,
  merchant: string,
  actor: string,
  command?: { key: string; body: JsonObject },
): Promise<T> {
  return guarded(target, 3500, async (signal, end) => {
    const response = await httpFetch(serviceUrl(target) + path, {
      method: command ? "POST" : "GET",
      headers: {
        ...traceHeaders(),
        "x-stockflow-deadline": end,
        "x-stockflow-internal": process.env.INTERNAL_TOKEN ?? "",
        "x-stockflow-merchant": merchant,
        "x-stockflow-actor": actor,
        ...(command ? { "content-type": "application/json", "idempotency-key": command.key } : {}),
      },
      body: command ? JSON.stringify(command.body) : undefined,
      signal,
    });
    return readInternalResponse(schema, response);
  });
}

export async function readInternalResponse<T>(
  schema: z.ZodType<T>,
  response: Pick<Awaited<ReturnType<typeof httpFetch>>, "json" | "ok" | "status"> & {
    headers: { get(key: string): string | null };
  },
): Promise<T> {
  const body = await response.json().catch(() => undefined);
  if (!response.ok) {
    const failure = dependencyError.safeParse(body);
    throw new Failure(
      response.status,
      failure.data?.code ?? "DEPENDENCY_ERROR",
      undefined,
      retryAfter(response.headers.get("retry-after")),
    );
  }
  const result = schema.safeParse(body);
  if (!result.success) throw new Failure(502, "INVALID_DEPENDENCY_RESPONSE");
  return result.data;
}

const dependencyError = z.object({ code: z.string() });
