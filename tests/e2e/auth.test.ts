import { expect, test } from "bun:test";
import { httpFetch, serviceUrl } from "@configuration/http";
import { roles } from "@contracts";
import { client } from "@testing/client";
import { token } from "@testing/token";

const gateway = serviceUrl("gateway");

test("Keycloak discovery is public, legacy keys and untrusted identity headers are rejected", async () => {
  const config = await httpFetch(gateway + "/v1/auth/config");
  expect(config.status).toBe(200);
  expect(await config.json()).toMatchObject({
    clientId: "stockflow-web",
    audience: "stockflow-api",
    codeChallengeMethod: "S256",
  });
  const headers = { "x-stockflow-actor": "admin", "x-stockflow-merchant": "M-01", "x-stockflow-role": "merchant" };
  const denied = await httpFetch(gateway + "/v1/me", {
    headers: { ...headers, authorization: "Bearer stockflow-m-01-merchant" },
  });
  expect(denied.status).toBe(401);
  expect(denied.headers.get("www-authenticate")).toBe("Bearer");
  expect(await denied.json()).toEqual({ code: "UNAUTHENTICATED" });
  const authorization = `Bearer ${await token("M-02", "picker", "WH-KLG-01")}`;
  const profile = await httpFetch(gateway + "/v1/auth/me", { headers: { ...headers, authorization } });
  expect(await profile.json()).toEqual({
    actor: "picker-M-02-wh-klg-01",
    merchant: "M-02",
    roles: ["picker"],
    role: "picker",
    warehouse: "WH-KLG-01",
  });
}, 15000);

test("StockFlow roles enforce merchant and warehouse boundaries with real Keycloak tokens", async () => {
  const api = client("M-01", "WH-TUL-01");
  for (const role of roles.options) {
    const profile = await api.get("gateway", "/v1/me", role);
    expect(profile).toMatchObject({ merchant: "M-01", role, roles: [role] });
    if (role === "merchant") expect(profile).not.toHaveProperty("warehouse");
    else {
      expect(profile).toHaveProperty("warehouse", "WH-TUL-01");
      await expect(api.get("gateway", "/v1/analytics/orders", role)).rejects.toMatchObject({ status: 403 });
      await expect(api.get("gateway", "/v1/inventory?warehouseId=WH-MSK-01", role)).rejects.toMatchObject({
        status: 404,
      });
    }
  }
  await expect(api.get("gateway", "/v1/recounts", "packer")).rejects.toMatchObject({ status: 403 });
  expect(await api.get("gateway", "/v1/recounts", "supervisor")).toBeArray();
}, 20000);
