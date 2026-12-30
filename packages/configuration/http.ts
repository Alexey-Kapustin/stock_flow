import { config, type Service } from "@configuration/config.service";
import { Failure } from "@configuration/errors";
import type { JsonObject } from "@contracts/json";
import { traceHeaders } from "@observability";
import { guarded, retryAfter } from "@resilience/policy";
import { Agent, fetch as undiciFetch } from "undici/index.js";
import { z } from "zod";

export type { Service };
export function serviceUrl(target: Service) {
  return config.serviceUrl(target);
}
export const httpAgent = new Agent({
  connections: 64,
  keepAliveTimeout: 30_000,
  keepAliveMaxTimeout: 60_000,
});
type RequestOptions = {
  method?: string;
  headers?: Record<string, string>;
  body?: string | URLSearchParams;
  signal?: AbortSignal;
  redirect?: "error" | "follow" | "manual";
};
export function httpFetch(input: string | URL, init: RequestOptions = {}) {
  if (!init.method || init.method === "GET") return fetch(input, init);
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
        "x-stockflow-internal": config.getOrThrow("INTERNAL_TOKEN"),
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
