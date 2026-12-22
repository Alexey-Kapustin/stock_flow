import { Module } from "@nestjs/common";
import { IdentityController } from "./controllers/identity.controller";
import { IdentityService } from "./services/identity.service";

@Module({ controllers: [IdentityController], providers: [IdentityService] })
export class AppModule {}
