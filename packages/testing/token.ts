import { httpFetch } from "@configuration/http";
import type { Role } from "@contracts";
import { demoAccount, type Tenant } from "@testing/accounts";
import { z } from "zod";

const grant = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() });
const cache = new Map<string, { expires: number; value: Promise<string> }>();

// Local simulator only. Concurrent requests for a role share the same in-flight grant.
export function token(merchant: Tenant, role: Role, warehouse?: string) {
  const { clientId, secret } = demoAccount(merchant, role, warehouse);
  const cached = cache.get(clientId);
  if (cached && Date.now() < cached.expires) return cached.value;

  const realm =
    process.env.KEYCLOAK_INTERNAL_ISSUER ?? `http://127.0.0.1:${process.env.KEYCLOAK_PORT ?? 8080}/realms/stockflow`;
  const value = httpFetch(`${realm}/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: secret }),
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  })
    .then(async (response) => {
      if (!response.ok) {
        await response.body?.cancel();
        throw Error(`Keycloak rejected ${clientId} (HTTP ${response.status})`);
      }
      const result = grant.parse(await response.json());
      cache.set(clientId, { expires: Date.now() + (result.expires_in - 15) * 1000, value });
      return result.access_token;
    })
    .catch((error) => {
      cache.delete(clientId);
      throw error;
    });
  cache.set(clientId, { expires: Infinity, value });
  return value;
}
