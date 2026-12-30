import { timingSafeEqual } from "node:crypto";
import { ConfigService } from "@configuration/config.service";
import { Failure } from "@configuration/errors";
import { authenticate } from "@configuration/keycloak";
import { parse } from "@configuration/validation";
import { id, type Role, roles } from "@contracts";
import type { Actor } from "@contracts/documents";
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  type Type,
  UseGuards,
} from "@nestjs/common";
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

const principal = Symbol("stockflow.principal");
type Request = FastifyRequest & { [principal]?: Actor };
const request = (ctx: ExecutionContext) => ctx.switchToHttp().getRequest<Request>();
const actorParam = createParamDecorator((_, ctx) => request(ctx)[principal]);

@Injectable()
class InternalGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(ctx: ExecutionContext) {
    const req = request(ctx);
    const supplied = fastifyHeader(req, "x-stockflow-internal");
    const expected = this.config.get("INTERNAL_TOKEN");
    if (!supplied || !expected || !equal(supplied, expected)) throw new Failure(401, "UNAUTHENTICATED");
    req[principal] = {
      merchant: parse(id, fastifyHeader(req, "x-stockflow-merchant")),
      actor: parse(id, fastifyHeader(req, "x-stockflow-actor")),
    };
    return true;
  }
}

function authenticated(guard: CanActivate | Type<CanActivate>, allowed?: Role[]): ParameterDecorator {
  return (target, property, index) => {
    if (property === undefined) throw new Error("Expected a route");
    const descriptor = Object.getOwnPropertyDescriptor(target, property)!;
    if (allowed) {
      const permitted = allowed.length ? allowed : roles.options;
      ApiExtension("x-roles", permitted)(target, property, descriptor);
      ApiOperation({ description: `Роли доступа — ${permitted.join(", ")}` })(target, property, descriptor);
    }
    UseGuards(guard)(target, property, descriptor);
    actorParam()(target, property, index);
  };
}
export const CurrentUser = (...allowed: Role[]) =>
  authenticated(
    {
      async canActivate(ctx) {
        const req = request(ctx);
        req[principal] = await auth(req, allowed);
        return true;
      },
    },
    allowed,
  );
export const InternalActor = () => authenticated(InternalGuard);
export const IdempotencyKey = createParamDecorator((_, ctx) =>
  parse(id, fastifyHeader(request(ctx), "idempotency-key")),
);
