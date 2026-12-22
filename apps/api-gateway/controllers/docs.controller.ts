import { DocsService } from "@api-gateway/services/docs.service";
import { Controller, Get, Inject } from "@nestjs/common";

@Controller()
export class DocsController {
  constructor(@Inject(DocsService) private readonly docs: DocsService) {}
  @Get("docs-json") spec() {
    return this.docs.spec();
  }
}
