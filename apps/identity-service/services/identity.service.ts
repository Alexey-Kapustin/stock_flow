import type { Identity } from "@configuration/http";
import { Injectable } from "@nestjs/common";
@Injectable()
export class IdentityService {
  profile({ merchant, actor, role, warehouse }: Identity) {
    return { merchant, actor, role, warehouse };
  }
}
