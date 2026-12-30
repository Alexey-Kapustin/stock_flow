import { config } from "@configuration/config.service";
import { webClient } from "@contracts/access";
import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";

export function setupSwagger(app: INestApplication, name: string) {
  const document = new DocumentBuilder()
    .setTitle(name)
    .setVersion("1")
    .addBearerAuth()
    .addSecurityRequirements("bearer")
    .build();

  if (name === "api-gateway") {
    SwaggerModule.setup(
      "docs",
      app,
      { ...document, paths: {} },
      {
        raw: false,
        swaggerUrl: "/docs-json",
        swaggerOptions: {
          spec: null,
          validatorUrl: null,
          oauth2RedirectUrl: `${config.get("GATEWAY_ORIGIN")}/docs/oauth2-redirect.html`,
          initOAuth: { clientId: webClient, usePkceWithAuthorizationCodeGrant: true, scopes: ["openid"] },
        },
      },
    );
    return;
  }

  SwaggerModule.setup(
    "docs",
    app,
    () => {
      const spec = SwaggerModule.createDocument(app, document);
      spec.paths = Object.fromEntries(Object.entries(spec.paths).filter(([path]) => path.startsWith("/v1/")));
      return spec;
    },
    { ui: false },
  );
}
