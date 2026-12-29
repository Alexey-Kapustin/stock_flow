import http from "k6/http";
import { check } from "k6";
import exec from "k6/execution";

const run = __ENV.RUN_ID || `k6-${Date.now()}`;
if (!__ENV.ACCESS_TOKEN) throw new Error("Set ACCESS_TOKEN with bun tools/cli/index.ts auth token");
const base = __ENV.ORDER_URL || "http://127.0.0.1:3003";

export const options = {
  scenarios: {
    ingress: { executor: "shared-iterations", vus: Number(__ENV.VUS || 16), iterations: Number(__ENV.ITERATIONS || 200) },
  },
  thresholds: { checks: ["rate==1"], http_req_failed: ["rate==0"] },
};

export default function () {
  const id = `${run}-${exec.scenario.iterationInTest}`;
  const response = http.post(`${base}/v1/orders`, JSON.stringify({
    externalOrderId: id, warehouseId: "WH-MSK-01", items: [{ sku: "USB-01", quantity: 1 }],
  }), {
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": id,
      Authorization: `Bearer ${__ENV.ACCESS_TOKEN}`,
    },
  });
  check(response, { "accepted and persisted": result => result.status === 202 && Boolean(result.json("orderId")) });
}
