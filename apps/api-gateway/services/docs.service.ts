import { httpFetch, type Service, serviceUrl } from "@configuration/http";
import { issuer } from "@configuration/keycloak";
import { Injectable } from "@nestjs/common";
import { z } from "zod";

const document = z.looseObject({ paths: z.record(z.string(), z.json()) });
const services: Service[] = [
  "auth",
  "catalog",
  "warehouse",
  "receiving",
  "inventory",
  "orders",
  "fulfillment",
  "packing",
  "shipping",
  "returns",
  "billing",
  "analytics",
];

@Injectable()
export class DocsService {
  async spec() {
    const oidc = `${issuer()}/protocol/openid-connect`;
    const documents = await Promise.all(
      services.map(async (service) => {
        const response = await httpFetch(serviceUrl(service) + "/docs-json", { signal: AbortSignal.timeout(5000) });
        return document.parse(await response.json());
      }),
    );
    return {
      ...documents[0],
      info: { title: "StockFlow", version: "1" },
      components: {
        securitySchemes: {
          bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
          keycloak: {
            type: "oauth2",
            flows: {
              authorizationCode: {
                authorizationUrl: `${oidc}/auth`,
                tokenUrl: `${oidc}/token`,
                scopes: { openid: "StockFlow" },
              },
            },
          },
        },
      },
      security: [{ keycloak: ["openid"] }, { bearer: [] }],
      paths: Object.fromEntries(documents.flatMap((d) => Object.entries(d.paths))),
    };
  }
}
