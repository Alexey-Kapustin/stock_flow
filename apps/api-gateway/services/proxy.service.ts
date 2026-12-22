import { Injectable } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { serviceUrl } from "../../../packages/configuration/http";
import { traceHeaders } from "../../../packages/observability";
import { limiter, route } from "../services/router";

@Injectable()
export class ProxyService {
  private readonly check = limiter(Number(process.env.REQUESTS_PER_SECOND ?? 2000));
  async forward(req: FastifyRequest) {
    const target = route(req.url);
    const headers = { ...traceHeaders(), authorization: req.headers.authorization ?? "" };
    const identity = await fetch(serviceUrl("identity") + "/v1/me", {
      headers,
      signal: AbortSignal.timeout(3000),
    });
    if (!identity.ok || target === "identity") return identity;
    const profile = (await identity.json()) as { merchant: string; actor: string };
    this.check(`${profile.merchant}/${profile.actor}`, Date.now());
    const response = await fetch(serviceUrl(target) + req.url, {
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
