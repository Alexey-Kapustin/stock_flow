import { expect, test } from "bun:test";
import { keycloakVerifier } from "@configuration/keycloak";
import { apiClient } from "@contracts/access";
import { generateKeyPair, type JWTPayload, SignJWT } from "jose";

const issuer = "https://login.example/realms/stockflow";
const { privateKey, publicKey } = await generateKeyPair("RS256");
const verify = keycloakVerifier(issuer, async () => publicKey);
const access = (...roles: string[]) => ({ [apiClient]: { roles } });

function sign(claims: JWTPayload = {}) {
  return new SignJWT({
    iss: issuer,
    aud: apiClient,
    sub: "alice",
    typ: "Bearer",
    resource_access: access("picker"),
    stockflow_scope: ["/M-01/WH-MSK-01"],
    exp: Math.floor(Date.now() / 1000) + 60,
    ...claims,
  })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuedAt()
    .sign(privateKey);
}

test("only signed, unexpired Keycloak access tokens issued for this API are accepted", async () => {
  for (const claims of [
    { iss: "https://other.example" },
    { aud: "account" },
    { sub: undefined },
    { exp: 1 },
    { exp: undefined },
    { nbf: 4102444800 },
    { typ: "ID" },
  ]) {
    await expect(verify(await sign(claims))).rejects.toMatchObject({ status: 401 });
  }
  const other = await generateKeyPair("RS256");
  await expect(keycloakVerifier(issuer, async () => other.publicKey)(await sign())).rejects.toMatchObject({
    status: 401,
  });
  await expect(verify("stockflow-m-01-merchant")).rejects.toMatchObject({ status: 401 });
  const offline = keycloakVerifier(issuer, async () => {
    throw Error("offline");
  });
  await expect(offline(await sign())).rejects.toMatchObject({ status: 503, code: "AUTH_UNAVAILABLE" });
});

test("only StockFlow client roles grant access, and staff may combine roles at one warehouse", async () => {
  const token = await sign({ resource_access: access("receiver", "picker"), realm_access: { roles: ["merchant"] } });
  expect(await verify(token, ["picker"])).toEqual({
    actor: "alice",
    merchant: "M-01",
    roles: ["receiver", "picker"],
    warehouse: "WH-MSK-01",
  });
  await expect(verify(token, ["supervisor", "receiver"])).resolves.toMatchObject({ actor: "alice" });
  await expect(verify(token, ["merchant"])).rejects.toMatchObject({ status: 403 });
  await expect(verify(await sign({ resource_access: { other: { roles: ["picker"] } } }))).rejects.toMatchObject({
    status: 403,
  });
});

test("a principal needs exactly one tenant scope and cannot mix merchant and warehouse permissions", async () => {
  const merchant = { resource_access: access("merchant"), stockflow_scope: ["/M-02"] };
  expect(await verify(await sign(merchant))).toEqual({ actor: "alice", merchant: "M-02", roles: ["merchant"] });
  for (const claims of [
    { resource_access: access() },
    { resource_access: access("admin") },
    { resource_access: access("merchant") },
    { ...merchant, resource_access: access("merchant", "picker") },
    { stockflow_scope: [] },
    { stockflow_scope: ["/M-01"] },
    { stockflow_scope: ["/M-01/WH-MSK-01", "/M-02/WH-MSK-01"] },
    { stockflow_scope: ["/M-01/WH-MSK-01/extra"] },
    { stockflow_scope: ["/M-01/"] },
    { stockflow_scope: ["//WH-MSK-01"] },
  ]) {
    await expect(verify(await sign(claims))).rejects.toMatchObject({ status: 403 });
  }
});
