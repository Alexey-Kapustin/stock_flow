import { invalid } from "@configuration/errors";
import { empty, id } from "@contracts";
import { applyDecorators, createParamDecorator, type PipeTransform, UseInterceptors } from "@nestjs/common";
import { ApiBody, ApiHeader, type SchemaObject } from "@nestjs/swagger";
import type { FastifyRequest } from "fastify";
import { z } from "zod";

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw invalid(
      "INVALID_REQUEST",
      result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  return result.data;
}

export class IdPipe implements PipeTransform {
  transform(value: unknown) {
    return parse(id, value);
  }
}
export type Input<S extends z.ZodType> = z.output<S>;
export const responseSchema = (schema: z.ZodType) => z.toJSONSchema(schema, { target: "openapi-3.0" }) as SchemaObject;

export function Command(schema: z.ZodType) {
  return applyDecorators(
    ApiHeader({ name: "Idempotency-Key", required: true }),
    ApiBody({
      schema: z.toJSONSchema(schema, { io: "input", target: "openapi-3.0" }) as SchemaObject,
      required: schema !== empty,
    }),
    UseInterceptors({
      intercept(ctx, next) {
        const req = ctx.switchToHttp().getRequest<FastifyRequest>();
        req.body = parse(schema, schema === empty ? (req.body ?? {}) : req.body);
        return next.handle();
      },
    }),
  );
}

export function CommandBody(schema?: z.ZodType) {
  return createParamDecorator((_, ctx) => {
    const body = ctx.switchToHttp().getRequest<FastifyRequest>().body;
    return schema ? parse(schema, body) : body;
  })();
}
