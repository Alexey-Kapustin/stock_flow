import { Injectable } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { httpFetch, serviceUrl } from "../../../packages/configuration/http";
import { traceHeaders } from "../../../packages/observability";
import { route } from "../services/router";

@Injectable()
export class ProxyService {
  async forward(req: FastifyRequest) {
    const target = route(req.url);
    const headers = { ...traceHeaders(), authorization: req.headers.authorization ?? "" };
    const identity = await httpFetch(serviceUrl("identity") + "/v1/me", {
      headers,
      signal: AbortSignal.timeout(3000),
    });
    if (!identity.ok || target === "identity") return identity;
    await identity.body?.cancel();
    const response = await httpFetch(serviceUrl(target) + req.url, {
      method: req.method,
      headers: {
        ...headers,
        "idempotency-key": String(req.headers["idempotency-key"] ?? ""),
        ...(req.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
      signal: AbortSignal.timeout(30000),
    });
    return response;
  }
}
