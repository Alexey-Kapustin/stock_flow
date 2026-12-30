import "reflect-metadata";
import { config } from "@configuration/config.service";
import { type DatabaseOptions, type Db, database, migrate } from "@configuration/database";
import { HttpExceptionFilter } from "@configuration/http-exception.filter";
import { registerRequestHooks } from "@configuration/request-hooks";
import { RuntimeModule } from "@configuration/runtime.module";
import { setupSwagger } from "@configuration/swagger";
import { connectKafka } from "@messaging/kafka";
import type { Type } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { log, logger, telemetry } from "@observability";
import { LogController } from "fastify";

type Options = { database?: DatabaseOptions & { directory: string }; kafkaGroup?: string };

export async function bootstrap(name: string, appModule: Type, options: Options = {}) {
  const sdk = telemetry(name);
  let db: Db | undefined;
  try {
    config.validateServer();
    if (options.database) {
      db = database(options.database);
      await db.initialize();
      await migrate(db, options.database.directory);
    }

    const app = await NestFactory.create<NestFastifyApplication>(
      RuntimeModule.register(name, appModule, db),
      new FastifyAdapter({ loggerInstance: logger, logController: new LogController({ disableRequestLogging: true }) }),
      { logger: false, abortOnError: false },
    );
    const stopKafka = options.kafkaGroup ? connectKafka(app, options.kafkaGroup) : undefined;
    registerRequestHooks(app.getHttpAdapter().getInstance(), name);
    app.useGlobalFilters(new HttpExceptionFilter());
    setupSwagger(app, name);
    await app.listen(config.get("PORT"), "0.0.0.0");

    const stop = async () => {
      try {
        await stopKafka?.();
        await app.close();
        if (db?.isInitialized) await db.destroy();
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
    if (db?.isInitialized) await db.destroy();
    await sdk.shutdown();
    process.exit(1);
  }
}
