import { DocsService } from "@api-gateway/services/docs.service";
import { Controller, Get } from "@nestjs/common";

@Controller()
export class DocsController {
  constructor(private readonly docs: DocsService) {}
  @Get("docs-json") spec() {
    return this.docs.spec();
  }
}
