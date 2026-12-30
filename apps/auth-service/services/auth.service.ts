import { ConfigService } from "@configuration/config.service";
import type { Identity } from "@configuration/keycloak";
import { apiClient, webClient } from "@contracts/access";
import { Injectable } from "@nestjs/common";

@Injectable()
export class AuthService {
  constructor(private readonly settings: ConfigService) {}

  config() {
    return {
      issuer: this.settings.getOrThrow("KEYCLOAK_ISSUER"),
      clientId: webClient,
      audience: apiClient,
      codeChallengeMethod: "S256",
    };
  }

  profile({ merchant, actor, roles, warehouse }: Identity) {
    return { merchant, actor, roles, role: roles[0], warehouse };
  }
}
