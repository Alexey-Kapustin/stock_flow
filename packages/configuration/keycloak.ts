import { Failure } from "@configuration/errors";
import { id, type Role, roles } from "@contracts";
import { apiClient } from "@contracts/access";
import type { Actor } from "@contracts/documents";
import { createRemoteJWKSet, errors, type JWTVerifyGetKey, jwtVerify } from "jose";
import { z } from "zod";

export type Identity = Actor & { roles: Role[] };

export function issuer() {
  const url = process.env.KEYCLOAK_ISSUER;
  if (!url) throw new Error("KEYCLOAK_ISSUER is required");
  return url;
}

// Group paths are /merchant or /merchant/warehouse. Require exactly one membership.
const group = z.preprocess(
  (path) => (typeof path === "string" ? path.split("/") : undefined),
  z.tuple([z.literal(""), id, id.optional()]),
);
const access = z.object({
  sub: id,
  stockflow_scope: z.tuple([group]),
  resource_access: z.object({ [apiClient]: z.object({ roles: z.array(roles).nonempty() }) }),
});

export function keycloakVerifier(issuer: string, keys: JWTVerifyGetKey) {
  return async (token: string, allowed: Role[] = []): Promise<Identity> => {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience: apiClient,
      algorithms: ["RS256"],
      requiredClaims: ["sub", "exp", "iat"],
    }).catch((error: unknown) => {
      if (
        error instanceof errors.JOSEError &&
        !(error instanceof errors.JWKSTimeout) &&
        !(error instanceof errors.JWKSInvalid) &&
        error.code !== errors.JOSEError.code
      ) {
        throw new Failure(401, "UNAUTHENTICATED");
      }
      throw new Failure(503, "AUTH_UNAVAILABLE");
    });
    if (payload.typ !== "Bearer") throw new Failure(401, "UNAUTHENTICATED");
    const claims = access.safeParse(payload);
    if (!claims.success) throw new Failure(403, "FORBIDDEN");
    const { sub, resource_access, stockflow_scope } = claims.data;
    const assigned = resource_access[apiClient].roles;
    if (allowed.length && !assigned.some((role) => allowed.includes(role))) throw new Failure(403, "FORBIDDEN");

    const [, merchant, warehouse] = stockflow_scope[0];
    if (assigned.includes("merchant")) {
      if (warehouse !== undefined || assigned.length !== 1) throw new Failure(403, "FORBIDDEN");
    } else if (!warehouse) throw new Failure(403, "WAREHOUSE_ACCESS_DENIED");
    return { merchant, actor: sub, roles: assigned, warehouse };
  };
}

let verify: ReturnType<typeof keycloakVerifier> | undefined;
export function authenticate(token: string, allowed: Role[]) {
  if (!verify) {
    const realm = process.env.KEYCLOAK_INTERNAL_ISSUER ?? issuer();
    const keys = createRemoteJWKSet(new URL(`${realm}/protocol/openid-connect/certs`), { timeoutDuration: 2000 });
    verify = keycloakVerifier(issuer(), keys);
  }
  return verify(token, allowed);
}
