import { timingSafeEqual } from "node:crypto";
import { Failure } from "@configuration/errors";
import { authenticate } from "@configuration/keycloak";
import { parse } from "@configuration/validation";
import { id, type Role, roles } from "@contracts";
import type { Actor } from "@contracts/documents";
import { createParamDecorator, type ExecutionContext, UseGuards } from "@nestjs/common";
import { ApiExtension, ApiOperation } from "@nestjs/swagger";
import type { FastifyRequest } from "fastify";

export type { Identity } from "@configuration/keycloak";

const fastifyHeader = (request: FastifyRequest, name: string) => {
  const value = request.headers[name];
  return typeof value === "string" ? value : undefined;
};
function equal(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
function auth(request: FastifyRequest, allowed: Role[]) {
  const token = fastifyHeader(request, "authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new Failure(401, "UNAUTHENTICATED");
  return authenticate(token, allowed);
}
function internalAuth(request: FastifyRequest) {
  const supplied = fastifyHeader(request, "x-stockflow-internal");
  if (!supplied || !process.env.INTERNAL_TOKEN || !equal(supplied, process.env.INTERNAL_TOKEN)) {
    throw new Failure(401, "UNAUTHENTICATED");
  }
  return {
    merchant: parse(id, fastifyHeader(request, "x-stockflow-merchant")),
    actor: parse(id, fastifyHeader(request, "x-stockflow-actor")),
  };
}

const principal = Symbol("stockflow.principal");
type Request = FastifyRequest & { [principal]?: Actor };
const request = (ctx: ExecutionContext) => ctx.switchToHttp().getRequest<Request>();
const actorParam = createParamDecorator((_, ctx) => request(ctx)[principal]);

// Check permissions before Nest runs validation pipes, even for malformed commands.
function authenticated(check: (req: FastifyRequest) => Actor | Promise<Actor>, allowed?: Role[]): ParameterDecorator {
  return (target, property, index) => {
    if (property === undefined) throw new Error("Expected a route");
    const descriptor = Object.getOwnPropertyDescriptor(target, property)!;
    if (allowed) {
      const permitted = allowed.length ? allowed : roles.options;
      ApiExtension("x-roles", permitted)(target, property, descriptor);
      ApiOperation({ description: `Роли доступа — ${permitted.join(", ")}` })(target, property, descriptor);
    }
    UseGuards({
      async canActivate(ctx) {
        const req = request(ctx);
        req[principal] = await check(req);
        return true;
      },
    })(target, property, descriptor);
    actorParam()(target, property, index);
  };
}
export const CurrentUser = (...allowed: Role[]) => authenticated((req) => auth(req, allowed), allowed);
export const InternalActor = () => authenticated(internalAuth);
export const IdempotencyKey = createParamDecorator((_, ctx) =>
  parse(id, fastifyHeader(request(ctx), "idempotency-key")),
);
