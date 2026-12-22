// Optional object properties are omitted by JSON.stringify.
export type JsonObject = { [key: string]: JsonValue | undefined };
export type JsonValue = null | boolean | number | string | JsonObject | JsonValue[];

export type Once = <T extends JsonValue>(
  merchant: string,
  kind: string,
  key: string,
  payload: JsonObject,
  run: () => Promise<T>,
) => Promise<T>;
