import { context, propagation, SpanStatusCode, trace } from "@opentelemetry/api";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";

export function telemetry(service: string) {
  process.env.OTEL_SERVICE_NAME ??= service;
  const sdk = new NodeSDK({
    traceExporter: process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT ? new OTLPTraceExporter() : undefined,
  });
  if (process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) sdk.start();
  return sdk;
}

export const registry = new Registry();
collectDefaultMetrics({ register: registry });
export const httpDuration = new Histogram({
  name: "stockflow_http_seconds", help: "HTTP request duration", labelNames: ["method", "route", "status"],
  registers: [registry],
});
export const eventCount = new Counter({
  name: "stockflow_events_total", help: "Events by operation and outcome", labelNames: ["operation", "outcome"],
  registers: [registry],
});
export const fulfillmentTime = new Histogram({
  name: "stockflow_order_fulfillment_seconds", help: "Elapsed time from order creation to shipment",
  buckets: [0.5, 1, 2, 5, 10, 30, 60, 300, 900, 3600, 14400], registers: [registry],
});
export const stateSize = new Gauge({
  name: "stockflow_state_rows", help: "Operational queue size", labelNames: ["state"],
  registers: [registry],
});
export function updateStateSizes(prefix: string, states: readonly string[], totals: { state: string; count: string }[]) {
  const counts = new Map(totals.map(({ state, count }) => [state, Number(count)]));
  for (const state of states) stateSize.set({ state: `${prefix}_${state.toLowerCase()}` }, counts.get(state) ?? 0);
}
export const outboxAge = new Gauge({
  name: "stockflow_outbox_oldest_seconds", help: "Age of oldest unpublished event", registers: [registry],
});
export function log(level: "info" | "error", message: string, fields: Record<string, unknown> = {}) {
  const traceId = trace.getActiveSpan()?.spanContext().traceId;
  console[level](JSON.stringify({ timestamp: new Date().toISOString(), level, message, traceId, ...fields }));
}
export function traceHeaders() {
  const headers: Record<string, string> = {};
  propagation.inject(context.active(), headers);
  return headers;
}
export async function span<T>(name: string, work: () => Promise<T>, headers?: Record<string, string>): Promise<T> {
  const parent = headers ? propagation.extract(context.active(), headers) : context.active();
  return trace.getTracer("stockflow").startActiveSpan(name, {}, parent, async active => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof Error) active.recordException(error);
      active.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      active.end();
    }
  });
}
