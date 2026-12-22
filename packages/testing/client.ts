import { httpFetch, serviceUrl } from "@configuration/http";
import { warehouseId } from "@contracts";
import type { JsonObject } from "@contracts/json";

export type Service = "warehouse" | "inventory" | "orders" | "fulfillment" | "gateway";
export type Role = "merchant" | "receiver" | "picker" | "packer" | "supervisor";
export type Tenant = "M-01" | "M-02";
export const token = (merchant: Tenant, role: Role) => `stockflow-${merchant.toLowerCase()}-${role}`;
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly path: string,
  ) {
    super(`${status} ${code} (${path})`);
  }
}
export function client(merchant: Tenant = "M-01", warehouse = warehouseId) {
  async function request(target: Service, path: string, role: Role, command?: { key: string; body: JsonObject }) {
    const response = await httpFetch(serviceUrl(target) + path, {
      method: command ? "POST" : "GET",
      headers: {
        authorization:
          `Bearer ${token(merchant, role)}` +
          (role !== "merchant" && warehouse !== warehouseId ? `-${warehouse.toLowerCase()}` : ""),
        ...(command ? { "content-type": "application/json", "idempotency-key": command.key } : {}),
      },
      body: command ? JSON.stringify(command.body) : undefined,
      signal: AbortSignal.timeout(35_000),
    });
    if (!response.ok) {
      const body = (await response.json()) as { code?: string };
      throw new ApiError(response.status, body.code ?? "HTTP_FAILURE", path);
    }
    return response;
  }
  return {
    get: async <T>(target: Service, path: string, role: Role = "merchant") =>
      (await request(target, path, role)).json() as Promise<T>,
    post: async <T>(target: Service, path: string, role: Role, key: string, body: JsonObject) =>
      (await request(target, path, role, { key, body })).json() as Promise<T>,
    loseResponse: async (target: Service, path: string, role: Role, key: string, body: JsonObject) => {
      const response = await request(target, path, role, { key, body });
      await response.body?.cancel();
    },
  };
}

export async function until<T>(check: () => Promise<T | undefined>, description: string, timeout = 25_000) {
  const end = Date.now() + timeout;
  do {
    const result = await check();
    if (result !== undefined) return result;
    await Bun.sleep(125);
  } while (Date.now() < end);
  throw Error(`Timed out waiting for ${description}`);
}
