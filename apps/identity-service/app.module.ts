import { IdentityController } from "@identity/controllers/identity.controller";
import { IdentityService } from "@identity/services/identity.service";
import { Module } from "@nestjs/common";

@Module({ controllers: [IdentityController], providers: [IdentityService] })
export class AppModule {}
