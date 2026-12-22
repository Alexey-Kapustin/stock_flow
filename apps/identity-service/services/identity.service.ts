import { Injectable } from "@nestjs/common";
import type { Identity } from "../../../packages/configuration/http";
@Injectable()
export class IdentityService {
  profile({ merchant, actor, role, warehouse }: Identity) {
    return { merchant, actor, role, warehouse };
  }
}
