import { Controller, Get, Inject } from "@nestjs/common";
import { DocsService } from "../services/docs.service";
@Controller()
export class DocsController {
  constructor(@Inject(DocsService) private readonly docs: DocsService) {}
  @Get("docs-json") spec() {
    return this.docs.spec();
  }
}
