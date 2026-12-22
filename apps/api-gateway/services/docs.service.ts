import { httpFetch, type Service, serviceUrl } from "@configuration/http";
import type { JsonObject } from "@contracts/json";
import { Injectable } from "@nestjs/common";
import { z } from "zod";

const document = z.looseObject({ paths: z.record(z.string(), z.json()) });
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
  async spec(): Promise<{ info: { title: string; version: string }; paths: JsonObject }> {
    const documents = await Promise.all(
      services.map(async (service) => {
        const response = await httpFetch(serviceUrl(service) + "/docs-json", { signal: AbortSignal.timeout(5000) });
        return document.parse(await response.json());
      }),
    );
    return {
      ...documents[0],
      info: { title: "StockFlow", version: "1" },
      paths: Object.fromEntries(documents.flatMap((d) => Object.entries(d.paths))),
    };
  }
}
