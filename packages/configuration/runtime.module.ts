import { ConfigService, config } from "@configuration/config.service";
import type { Db } from "@configuration/database";
import { OperationsController } from "@configuration/operations.controller";
import { DATABASE, SERVICE_NAME } from "@configuration/tokens";
import { type DynamicModule, Global, Module, type Type } from "@nestjs/common";
import { TerminusModule } from "@nestjs/terminus";

@Global()
@Module({ controllers: [OperationsController] })
export class RuntimeModule {
  static register(name: string, appModule: Type, db?: Db): DynamicModule {
    const providers = [
      { provide: ConfigService, useValue: config },
      { provide: SERVICE_NAME, useValue: name },
      ...(db ? [{ provide: DATABASE, useValue: db }] : []),
    ];
    return { module: RuntimeModule, imports: [appModule, TerminusModule], providers, exports: providers };
  }
}
