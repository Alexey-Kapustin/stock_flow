FROM oven/bun:1.3.13 AS realm
WORKDIR /app
COPY tsconfig.json tsconfig.json
COPY packages/contracts/access.ts packages/contracts/
COPY packages/testing/accounts.ts packages/testing/
COPY infrastructure/keycloak/realm.ts infrastructure/keycloak/
RUN bun infrastructure/keycloak/realm.ts > /stockflow-realm.json

FROM quay.io/keycloak/keycloak:26.8.4
COPY --from=realm /stockflow-realm.json /opt/keycloak/data/import/stockflow-realm.json
