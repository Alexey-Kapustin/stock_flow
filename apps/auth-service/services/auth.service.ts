import { type Identity, issuer } from "@configuration/keycloak";
import { apiClient, webClient } from "@contracts/access";
import { Injectable } from "@nestjs/common";

@Injectable()
export class AuthService {
  config() {
    return { issuer: issuer(), clientId: webClient, audience: apiClient, codeChallengeMethod: "S256" };
  }

  profile({ merchant, actor, roles, warehouse }: Identity) {
    return { merchant, actor, roles, role: roles[0], warehouse };
  }
}
