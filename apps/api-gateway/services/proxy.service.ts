import { route } from "@api-gateway/services/router";
import { Failure } from "@configuration/errors";
import { httpFetch, type Service, serviceUrl } from "@configuration/http";
import { Injectable } from "@nestjs/common";
import { traceHeaders } from "@observability";
import { guarded, retryAfter } from "@resilience/policy";
import type { FastifyRequest } from "fastify";

@Injectable()
export class ProxyService {
  async forward(req: FastifyRequest) {
    const target = route(req.url);
    const send = (service: Service, identity: boolean) =>
      guarded(service, identity ? 3000 : 30000, async (signal, end) => {
        const response = await httpFetch(serviceUrl(service) + (identity ? "/v1/me" : req.url), {
          method: identity ? "GET" : req.method,
          headers: {
            ...traceHeaders(),
            authorization: req.headers.authorization ?? "",
            "x-stockflow-deadline": end,
            ...(!identity ? { "idempotency-key": String(req.headers["idempotency-key"] ?? "") } : {}),
            ...(!identity && req.body !== undefined ? { "content-type": "application/json" } : {}),
          },
          body: identity ? undefined : JSON.stringify(req.body),
          signal,
        });
        const body = await response.json();
        if (response.status >= 500 || response.status === 429)
          throw new Failure(
            response.status,
            (body as { code?: string })?.code ?? "DEPENDENCY_ERROR",
            undefined,
            retryAfter(response.headers.get("retry-after")),
          );
        return { status: response.status, body };
      });
    const identity = await send("identity", true);
    if (identity.status >= 400 || target === "identity") return identity;
    return send(target, false);
  }
}
