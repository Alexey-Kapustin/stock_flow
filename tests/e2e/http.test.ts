import { expect, test } from "bun:test";
import { httpFetch, serviceUrl } from "@configuration/http";
import { client } from "@testing/client";

type Parameter = { name: string; in: string; required: boolean; schema: { type: string } };
type Operation = {
  responses: Record<string, { content?: Record<string, { schema?: unknown }> }>;
  parameters: Parameter[];
  requestBody?: unknown;
  "x-roles"?: string[];
  security?: unknown[];
};

test("OpenAPI includes public route parameters, filters and command contracts", async () => {
  const response = await fetch(serviceUrl("gateway") + "/docs-json");
  expect(response.status).toBe(200);
  const { paths, security } = (await response.json()) as {
    paths: Record<string, Record<string, Operation>>;
    security: unknown[];
  };
  expect(security).toContainEqual({ keycloak: ["openid"] });
  const queries: Parameter[] = [];
  for (const [path, methods] of Object.entries(paths)) {
    expect(path.startsWith("/v1/")).toBeTrue();
    for (const [method, operation] of Object.entries(methods)) {
      if (path === "/v1/auth/config") expect(operation.security).toEqual([]);
      else expect(operation["x-roles"]?.length, path).toBeGreaterThan(0);
      for (const [, name] of path.matchAll(/\{(\w+)\}/g)) {
        expect(operation.parameters).toContainEqual({
          name: name!,
          in: "path",
          required: true,
          schema: { type: "string" },
        });
      }
      if (method === "post") {
        expect(operation.requestBody).toBeDefined();
        expect(operation.parameters).toContainEqual(
          expect.objectContaining({ name: "Idempotency-Key", in: "header", required: true }),
        );
      }
      queries.push(...operation.parameters.filter((param) => param.in === "query"));
    }
  }
  expect(paths["/v1/orders/{id}"]).toBeDefined();
  expect(paths["/v1/orders"]?.post?.["x-roles"]).toEqual(["merchant"]);
  expect(paths["/v1/logistics/options"]?.post?.["x-roles"]).toEqual(["merchant"]);
  for (const path of [
    "/v1/orders",
    "/v1/invoices",
    "/v1/customers",
    "/v1/customers/{id}",
    "/v1/customers/{id}/orders",
    "/v1/orders/{id}/delivery",
    "/v1/logistics/cities",
    "/v1/logistics/pickup-points",
  ]) {
    expect(paths[path]?.get?.["x-roles"], path).toEqual(["merchant"]);
  }
  const filters: Record<string, string[]> = {
    orders: [
      "externalOrderId",
      "orderId",
      "customerId",
      "cityId",
      "warehouseId",
      "status",
      "deliveryType",
      "createdFrom",
      "createdTo",
    ],
    customers: ["externalId"],
    "customers/{id}/orders": [],
    shipments: ["orderId", "shipmentId", "warehouseId", "trackingNumber", "status"],
    invoices: ["orderId", "closed"],
    receipts: ["warehouseId", "sku", "lot", "status", "supplierDocument", "receiptId"],
    transfers: ["transferId", "direction", "from", "to", "sku", "lot", "status"],
    returns: ["returnId", "orderId", "shipmentId", "warehouseId", "sku", "status"],
    tasks: ["warehouseId", "orderId", "taskId", "shipmentId", "state", "kind", "sku", "location", "worker", "tote"],
    "tasks/conflicts": ["taskId", "reason", "scanId", "location"],
    inventory: ["warehouseId", "sku", "lot", "location", "state"],
    movements: [
      "orderId",
      "partId",
      "warehouseId",
      "operationId",
      "receiptId",
      "actor",
      "kind",
      "sku",
      "lot",
      "location",
      "createdFrom",
      "createdTo",
    ],
    recounts: ["sku", "lot", "location", "orderId"],
  };
  for (const [path, names] of Object.entries(filters)) {
    const method = paths["/v1/" + path]?.get;
    expect(
      method?.parameters
        .filter((p) => p.in === "query" && !p.required)
        .map((p) => p.name)
        .sort(),
      path,
    ).toEqual([...names, "cursor", "limit"].sort());
    expect(method?.responses["200"]?.content?.["application/json"]?.schema, path).toBeDefined();
  }
  for (const path of [
    "orders/{id}",
    "orders/{id}/shipments",
    "shipments/{id}",
    "receipts/{id}",
    "transfers/{id}",
    "returns/{id}",
    "warehouses/{id}/transfer-targets",
  ]) {
    expect(paths["/v1/" + path]?.get?.responses["200"]?.content?.["application/json"]?.schema, path).toBeDefined();
  }
  expect(paths["/v1/logistics/pickup-points"]?.get?.parameters.map((p) => p.name).sort()).toEqual(["cityId", "type"]);
  expect(queries.filter((q) => q.required).map((q) => q.name)).toEqual(["warehouseId"]);
});

test("permissions are checked before validation and reconciliation requires a warehouse", async () => {
  const api = client();
  const response = await httpFetch(serviceUrl("gateway") + "/v1/orders", { method: "POST" });
  expect(response.status).toBe(401);
  await response.body?.cancel();
  await expect(api.post("gateway", "/v1/orders", "picker", "invalid", {})).rejects.toMatchObject({
    status: 403,
    code: "FORBIDDEN",
  });
  await expect(api.post("gateway", "/v1/orders", "merchant", "invalid", {})).rejects.toMatchObject({
    status: 400,
    code: "INVALID_REQUEST",
  });
  await expect(api.get("gateway", "/v1/inventory/reconcile")).rejects.toMatchObject({
    status: 400,
    code: "INVALID_REQUEST",
  });
});
