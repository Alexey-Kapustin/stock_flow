import { apiClient, demoWarehouses, roleNames, warehouseId, webClient } from "@contracts/access";
import { demoAccount } from "@testing/accounts";

// Local realm only. Keycloak resolves the public origin when it imports the file.
const origin = `\${GATEWAY_ORIGIN}`;
const tenants = ["M-01", "M-02"] as const;
const accounts = tenants.flatMap((merchant) =>
  roleNames.flatMap((role) =>
    (role === "merchant" ? [warehouseId] : demoWarehouses).map((warehouse) => ({
      ...demoAccount(merchant, role, warehouse),
      groups: [role === "merchant" ? `/${merchant}` : `/${merchant}/${warehouse}`],
      clientRoles: { [apiClient]: [role] },
      role,
    })),
  ),
);
const oidc = {
  protocol: "openid-connect",
  directAccessGrantsEnabled: false,
  standardFlowEnabled: false,
  fullScopeAllowed: false,
  defaultClientScopes: ["basic", "roles"],
  protocolMappers: [
    {
      name: "stockflow-scope",
      protocol: "openid-connect",
      protocolMapper: "oidc-group-membership-mapper",
      config: { "claim.name": "stockflow_scope", "full.path": "true", "access.token.claim": "true" },
    },
  ],
};
const realm = {
  realm: "stockflow",
  enabled: true,
  registrationAllowed: false,
  accessTokenLifespan: 300,
  roles: { client: { [apiClient]: roleNames.map((name) => ({ name })) } },
  groups: tenants.map((name) => ({ name, subGroups: demoWarehouses.map((warehouse) => ({ name: warehouse })) })),
  clients: [
    { clientId: apiClient, bearerOnly: true, protocol: "openid-connect" },
    {
      ...oidc,
      clientId: webClient,
      publicClient: true,
      standardFlowEnabled: true,
      attributes: { "pkce.code.challenge.method": "S256" },
      redirectUris: [`${origin}/docs/oauth2-redirect.html`],
      webOrigins: [origin],
    },
    ...accounts.map(({ clientId, secret }) => ({ ...oidc, clientId, secret, serviceAccountsEnabled: true })),
  ],
  clientScopeMappings: {
    [apiClient]: [
      { client: webClient, roles: roleNames },
      ...accounts.map(({ clientId, role }) => ({ client: clientId, roles: [role] })),
    ],
  },
  users: [
    ...roleNames.map((role) => ({
      username: role,
      firstName: role,
      lastName: "StockFlow",
      email: `${role}@stockflow.example`,
      emailVerified: true,
      enabled: true,
      credentials: [{ type: "password", value: "stockflow-local", temporary: false }],
      groups: [role === "merchant" ? "/M-01" : `/M-01/${warehouseId}`],
      clientRoles: { [apiClient]: [role] },
    })),
    ...accounts.map(({ actor, clientId, groups, clientRoles }) => ({
      id: actor,
      username: `service-account-${clientId}`,
      serviceAccountClientId: clientId,
      enabled: true,
      groups,
      clientRoles,
    })),
  ],
};

console.log(JSON.stringify(realm));
