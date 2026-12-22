import { Injectable } from "@nestjs/common";
import { httpFetch, type Service, serviceUrl } from "../../../packages/configuration/http";

const services: Service[] = [
  "identity",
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
    const documents = await Promise.all(
      services.map(async (service) => {
        const response = await httpFetch(serviceUrl(service) + "/docs-json", { signal: AbortSignal.timeout(5000) });
        return (await response.json()) as { paths: Record<string, unknown> };
      }),
    );
    return {
      ...documents[0],
      info: { title: "StockFlow", version: "1" },
      paths: Object.assign({}, ...documents.map((d) => d.paths)),
    };
  }
}
