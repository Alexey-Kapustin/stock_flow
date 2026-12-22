import { createHash } from "node:crypto";
import type { JsonValue } from "@contracts/json";

function canonical(value: JsonValue): JsonValue {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(canonical);
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b, "en"))
      .map(([key, child]) => [key, child === undefined ? undefined : canonical(child)]),
  );
}
export function fingerprint(value: JsonValue) {
  return createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
}
