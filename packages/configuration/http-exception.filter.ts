import { Failure } from "@configuration/errors";
import { type ArgumentsHost, Catch, type ExceptionFilter } from "@nestjs/common";
import { log } from "@observability";
import type { FastifyReply } from "fastify";

function statusOf(error: unknown) {
  if (error instanceof Failure) return error.status;
  if (!(error instanceof Error)) return 500;
  if ("statusCode" in error) return Number(error.statusCode);
  if ("getStatus" in error && typeof error.getStatus === "function") return Number(error.getStatus());
  return 500;
}

function defaultCode(status: number) {
  if (status === 404) return "NOT_FOUND";
  if (status === 429) return "RATE_LIMITED";
  return status < 500 ? "INVALID_REQUEST" : "INTERNAL_ERROR";
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter<unknown> {
  catch(error: unknown, host: ArgumentsHost) {
    const reply = host.switchToHttp().getResponse<FastifyReply>();
    const status = statusOf(error);
    if (status === 401) reply.header("WWW-Authenticate", "Bearer");
    if (status >= 500) log("error", "request failed", { error: String(error) });
    if (error instanceof Failure && error.retryAfterMs) {
      reply.header("Retry-After", Math.ceil(error.retryAfterMs / 1000));
    }
    const body =
      error instanceof Failure ? { code: error.code, details: error.details } : { code: defaultCode(status) };
    reply.status(status).send(body);
  }
}
