import { httpDuration, log } from "@observability";
import { context, isSpanContextValid, propagation, type Span, SpanStatusCode, trace } from "@opentelemetry/api";
import { deadline } from "@resilience/policy";
import type { FastifyInstance, FastifyRequest } from "fastify";

function requestDeadline(request: FastifyRequest, service: string) {
  const local = Date.now() + 30_000;
  if (service === "api-gateway") return local;
  const upstream = Number(request.headers["x-stockflow-deadline"]);
  return Number.isSafeInteger(upstream) ? Math.min(local, upstream) : local;
}

type RequestTrace = { span: Span; started: number; end: ReturnType<typeof httpDuration.startTimer> };

export function registerRequestHooks(fastify: FastifyInstance, service: string) {
  const requests = new WeakMap<FastifyRequest, RequestTrace>();
  fastify.addHook("onRequest", (request, _reply, done) => {
    if (!request.url.startsWith("/v1/") && !request.url.startsWith("/internal/")) return done();
    const started = performance.now();
    const end = httpDuration.startTimer();
    const parent = propagation.extract(context.active(), request.headers);
    const operation = `${request.method} ${request.routeOptions.url}`;
    trace.getTracer("stockflow").startActiveSpan(operation, {}, parent, (span) => {
      requests.set(request, { span, started, end });
      deadline.run(requestDeadline(request, service), done);
    });
  });

  fastify.addHook("onResponse", (request, reply, done) => {
    const current = requests.get(request);
    if (!current) return done();
    const { span, started, end } = current;
    const route = request.routeOptions.url ?? "unknown";
    const status = reply.statusCode;
    span.setAttribute("http.response.status_code", status);
    if (status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
    end({ method: request.method, route, status: String(status) });
    const spanContext = span.spanContext();
    log(status >= 500 ? "error" : status >= 400 ? "warn" : "info", "request completed", {
      requestId: request.id,
      method: request.method,
      url: request.url,
      route,
      status,
      durationMs: Number((performance.now() - started).toFixed(2)),
      ...(isSpanContextValid(spanContext) ? { traceId: spanContext.traceId, spanId: spanContext.spanId } : {}),
    });
    span.end();
    done();
  });
}
