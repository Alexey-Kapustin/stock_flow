import { z } from "zod";

const positiveInt = z.coerce.number().int().positive();
const port = positiveInt.max(65535);
const httpUrl = z.url({ protocol: /^https?$/ });
const baseUrl = httpUrl.transform((url) => url.replace(/\/+$/, ""));
const broker = z
  .string()
  .trim()
  .regex(/^(?:\[[^\]\s]+\]|[^\s:/]+):\d+$/)
  .refine((value) => port.safeParse(value.slice(value.lastIndexOf(":") + 1)).success);

const servicePorts = {
  gateway: 3000,
  warehouse: 3001,
  inventory: 3002,
  orders: 3003,
  fulfillment: 3004,
  auth: 3010,
  catalog: 3011,
  receiving: 3012,
  allocation: 3013,
  packing: 3014,
  shipping: 3015,
  returns: 3016,
  billing: 3017,
  analytics: 3018,
  customers: 3019,
  logistics: 3020,
};
export type Service = keyof typeof servicePorts;

const environment = z.object({
  PORT: port.default(3000),
  INTERNAL_TOKEN: z
    .string()
    .min(1)
    .refine((value) => value === value.trim())
    .optional(),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).optional(),
  KEYCLOAK_ISSUER: httpUrl.optional(),
  KEYCLOAK_INTERNAL_ISSUER: baseUrl.optional(),
  KEYCLOAK_PORT: port.default(8080),
  GATEWAY_ORIGIN: baseUrl.default("http://127.0.0.1:3000"),
  REQUESTS_PER_SECOND: positiveInt.default(2000),
  RESERVATION_TTL_SECONDS: positiveInt.default(900),
  KAFKA_BROKERS: z
    .string()
    .default("localhost:9092")
    .transform((value) => value.split(","))
    .pipe(z.array(broker)),
  LOG_LEVEL: z.enum(["silent", "fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  OTEL_SERVICE_NAME: z.string().trim().min(1).optional(),
  OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: httpUrl.optional(),
});
type Environment = z.output<typeof environment>;

export class ConfigService {
  readonly #values: Environment;
  readonly #urls = new Map<string, string>();

  constructor(source: NodeJS.ProcessEnv = process.env) {
    const parsed = environment.safeParse(source);
    if (!parsed.success) {
      const keys = new Set(parsed.error.issues.map((issue) => issue.path[0]));
      throw new Error(`Invalid environment variables: ${[...keys].join(", ")}`);
    }
    this.#values = parsed.data;
    for (const [service, defaultPort] of Object.entries(servicePorts)) {
      const key = `${service.toUpperCase()}_URL`;
      const url = baseUrl.safeParse(source[key] ?? `http://localhost:${defaultPort}`);
      if (!url.success) throw new Error(`Invalid service URL: ${key}`);
      this.#urls.set(service, url.data);
    }
  }

  get<K extends keyof Environment>(key: K): Environment[K] {
    return this.#values[key];
  }

  getOrThrow<K extends keyof Environment>(key: K): NonNullable<Environment[K]> {
    const value = this.get(key);
    if (value == null) throw new Error(`${key} is required`);
    return value;
  }

  serviceUrl(service: Service) {
    return this.#urls.get(service)!;
  }

  validateServer() {
    this.getOrThrow("INTERNAL_TOKEN");
    this.getOrThrow("KEYCLOAK_ISSUER");
  }
}

export const config = new ConfigService();
