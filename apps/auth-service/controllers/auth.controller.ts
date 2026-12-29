import { AuthService } from "@auth/services/auth.service";
import { CurrentUser, type Identity } from "@configuration/auth";
import { Controller, Get } from "@nestjs/common";
import { ApiOperation } from "@nestjs/swagger";

@Controller("v1")
export class AuthController {
  constructor(private readonly service: AuthService) {}

  @Get("auth/config")
  @ApiOperation({ security: [] })
  config() {
    return this.service.config();
  }

  @Get(["me", "auth/me"])
  profile(@CurrentUser() who: Identity) {
    return this.service.profile(who);
  }
}
