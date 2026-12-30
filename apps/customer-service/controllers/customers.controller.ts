import { CurrentUser, type Identity, InternalActor } from "@configuration/auth";
import { Filters } from "@configuration/lists";
import { CommandBody, IdPipe, type Input, responseSchema } from "@configuration/validation";
import { customerList, profileDetail, profileUpdate } from "@contracts/customers";
import type { Actor } from "@contracts/documents";
import { customerQuery } from "@contracts/pagination";
import { CustomersService } from "@customer/services/customers.service";
import { Controller, Get, Param, Post } from "@nestjs/common";
import { ApiOkResponse } from "@nestjs/swagger";

@Controller()
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}
  @Get("v1/customers")
  @ApiOkResponse({ schema: responseSchema(customerList) })
  list(@CurrentUser("merchant") who: Identity, @Filters(customerQuery) query: Input<typeof customerQuery>) {
    return this.customers.list(who.merchant, query);
  }
  @Get("v1/customers/:id")
  @ApiOkResponse({ schema: responseSchema(profileDetail) })
  get(@CurrentUser("merchant") who: Identity, @Param("id", IdPipe) id: string) {
    return this.customers.detail(who.merchant, id);
  }
  @Post("internal/customers/project")
  project(@InternalActor() who: Actor, @CommandBody(profileUpdate) update: Input<typeof profileUpdate>) {
    return this.customers.project(who.merchant, update);
  }
}
