import { missing } from "@configuration/errors";
import { parse } from "@configuration/validation";
import type { Actor } from "@contracts/documents";
import { defaultLimit } from "@contracts/pagination";
import { createParamDecorator } from "@nestjs/common";
import { ApiQuery, type SchemaObject } from "@nestjs/swagger";
import type { FastifyRequest } from "fastify";
import { z } from "zod";

export function Filters(schema: z.ZodObject): ParameterDecorator {
  const shape = z.toJSONSchema(schema, { io: "input", target: "openapi-3.0" }) as SchemaObject;
  const query = createParamDecorator((_, ctx) => parse(schema, ctx.switchToHttp().getRequest<FastifyRequest>().query));
  return (target, property, index) => {
    if (property === undefined) throw Error("Expected a route");
    const descriptor = Object.getOwnPropertyDescriptor(target, property)!;
    for (const [name, field] of Object.entries(shape.properties ?? {})) {
      ApiQuery({
        name,
        required: false,
        schema: name === "limit" ? { type: "integer", minimum: 1, maximum: 100 } : field,
      })(target, property, descriptor);
    }
    query()(target, property, index);
  };
}

export function warehouseScope(who: Actor, requested?: string) {
  if (who.warehouse && requested && requested !== who.warehouse) throw missing("WAREHOUSE_NOT_FOUND");
  return who.warehouse ?? requested;
}

export function pageSize({ limit, cursor }: { limit?: number; cursor?: string }) {
  return limit ?? (cursor ? defaultLimit : undefined);
}

export type Page<K extends string, T> = Record<K, T[]> & { nextCursor: string | null };
export function listPage<K extends string, T>(name: K, rows: T[], limit: number, key: (row: T) => string) {
  const nextCursor = rows.length > limit ? key(rows[limit - 1]!) : null;
  return { [name]: rows.slice(0, limit), nextCursor } as Page<K, T>;
}
