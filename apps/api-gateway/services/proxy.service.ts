import { route } from "@api-gateway/services/router";
import { ConfigService, type Service } from "@configuration/config.service";
import { Failure } from "@configuration/errors";
import { httpFetch } from "@configuration/http";
import { Injectable } from "@nestjs/common";
import { traceHeaders } from "@observability";
import { guarded, retryAfter } from "@resilience/policy";
import type { FastifyRequest } from "fastify";

@Injectable()
export class ProxyService {
  constructor(private readonly config: ConfigService) {}

  async forward(req: FastifyRequest) {
    const target = route(req.url);
    const send = (service: Service, check = false) =>
      guarded(service, check ? 3000 : 30000, async (signal, end) => {
        const response = await httpFetch(this.config.serviceUrl(service) + (check ? "/v1/me" : req.url), {
          method: check ? "GET" : req.method,
          headers: {
            ...traceHeaders(),
            authorization: req.headers.authorization ?? "",
            "x-stockflow-deadline": end,
            ...(!check ? { "idempotency-key": String(req.headers["idempotency-key"] ?? "") } : {}),
            ...(!check && req.body !== undefined ? { "content-type": "application/json" } : {}),
          },
          body: check ? undefined : JSON.stringify(req.body),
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
    if (target !== "auth") {
      const profile = await send("auth", true);
      if (profile.status !== 200) return profile;
    }
    return send(target);
  }
}
