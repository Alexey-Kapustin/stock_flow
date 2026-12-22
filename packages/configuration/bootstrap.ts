import "reflect-metadata";
import { type Db, database, migrate } from "@configuration/database";
import { Failure } from "@configuration/errors";
import { DATABASE, SERVICE_NAME } from "@configuration/tokens";
import { connectKafka } from "@messaging/kafka";
import {
  Controller,
  Get,
  Global,
  type INestApplication,
  Inject,
  Module,
  Optional,
  Res,
  type Type,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { httpDuration, log, logger, registry, telemetry } from "@observability";
import { context, isSpanContextValid, propagation, SpanStatusCode, trace } from "@opentelemetry/api";
import type { FastifyReply, FastifyRequest } from "fastify";
import { sql } from "kysely";

@Controller()
class OperationsController {
  constructor(
    @Inject(SERVICE_NAME) private readonly name: string,
    @Optional() @Inject(DATABASE) private readonly db?: Db,
  ) {}
  @Get("health")
  async health() {
    if (this.db) await sql`select 1`.execute(this.db);
    return { service: this.name, status: "ok" };
  }
  @Get("metrics")
  metrics(@Res({ passthrough: true }) reply: FastifyReply) {
    reply.type(registry.contentType);
    return registry.metrics();
  }
}

@Global()
@Module({ controllers: [OperationsController] })
class RuntimeModule {}

type Options = { migrations?: string; kafkaGroup?: string };
export async function bootstrap(name: string, appModule: Type, options: Options = {}) {
  const sdk = telemetry(name);
  const db = options.migrations ? database() : undefined;
  try {
    if (!process.env.INTERNAL_TOKEN) throw Error("INTERNAL_TOKEN is required");
    if (db && options.migrations) await migrate(db, options.migrations);
    const providers = [{ provide: SERVICE_NAME, useValue: name }, ...(db ? [{ provide: DATABASE, useValue: db }] : [])];
    const app = await NestFactory.create<NestFastifyApplication>(
      {
        module: RuntimeModule,
        imports: [appModule],
        providers,
        exports: providers,
      },
      new FastifyAdapter({ loggerInstance: logger, disableRequestLogging: true }),
      { logger: false, abortOnError: false },
    );
    const stopKafka = options.kafkaGroup ? connectKafka(app, options.kafkaGroup) : undefined;
    configure(app);
    const document = new DocumentBuilder()
      .setTitle(name)
      .setVersion("1")
      .addBearerAuth()
      .addSecurityRequirements("bearer")
      .build();
    if (name !== "api-gateway")
      SwaggerModule.setup(
        "docs",
        app,
        () => {
          const spec = SwaggerModule.createDocument(app, document);
          spec.paths = Object.fromEntries(Object.entries(spec.paths).filter(([path]) => path.startsWith("/v1/")));
          return spec;
        },
        { ui: false },
      );
    await app.listen(Number(process.env.PORT ?? 3000), "0.0.0.0");
    const stop = async () => {
      try {
        await stopKafka?.();
        await app.close();
        await db?.destroy();
        await sdk.shutdown();
      } catch (error) {
        log("error", "shutdown failed", { error: String(error) });
        process.exitCode = 1;
      }
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    log("info", "service listening", { service: name });
  } catch (error) {
    log("error", "startup failed", { service: name, error: String(error) });
    await db?.destroy();
    await sdk.shutdown();
    process.exit(1);
  }
}

function configure(app: INestApplication) {
  const fastify = app.getHttpAdapter().getInstance();
  const requests = new WeakMap<FastifyRequest, () => void>();
  fastify.addHook("onRequest", (request: FastifyRequest, reply: FastifyReply, done: () => void) => {
    if (!request.url.startsWith("/v1/") && !request.url.startsWith("/internal/")) return done();
    const started = performance.now();
    const end = httpDuration.startTimer();
    const parent = propagation.extract(context.active(), request.headers);
    trace
      .getTracer("stockflow")
      .startActiveSpan(`${request.method} ${request.routeOptions.url}`, {}, parent, (active) => {
        requests.set(request, () => {
          const route = request.routeOptions.url ?? "unknown";
          const status = reply.statusCode;
          active.setAttribute("http.response.status_code", status);
          if (status >= 500) active.setStatus({ code: SpanStatusCode.ERROR });
          end({
            method: request.method,
            route,
            status: String(status),
          });
          const span = active.spanContext();
          log(status >= 500 ? "error" : status >= 400 ? "warn" : "info", "request completed", {
            requestId: request.id,
            method: request.method,
            url: request.url,
            route,
            status,
            durationMs: Number((performance.now() - started).toFixed(2)),
            ...(isSpanContextValid(span) ? { traceId: span.traceId, spanId: span.spanId } : {}),
          });
          active.end();
        });
        done();
      });
  });
  fastify.addHook("onResponse", (request: FastifyRequest, _reply: FastifyReply, done: () => void) => {
    requests.get(request)?.();
    done();
  });
  app.useGlobalFilters({
    catch(error: unknown, host: import("@nestjs/common").ArgumentsHost) {
      const reply = host.switchToHttp().getResponse<FastifyReply>();
      const status =
        error instanceof Failure
          ? error.status
          : error instanceof Error && "statusCode" in error
            ? Number(error.statusCode)
            : error instanceof Error && "getStatus" in error && typeof error.getStatus === "function"
              ? Number(error.getStatus())
              : 500;
      if (status >= 500) log("error", "request failed", { error: String(error) });
      reply.status(status).send(
        error instanceof Failure
          ? { code: error.code, details: error.details }
          : {
              code:
                status === 404
                  ? "NOT_FOUND"
                  : status === 429
                    ? "RATE_LIMITED"
                    : status < 500
                      ? "INVALID_REQUEST"
                      : "INTERNAL_ERROR",
            },
      );
    },
  });
}
