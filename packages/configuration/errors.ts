export class Failure extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(code);
  }
}
export const conflict = (code: string) => new Failure(409, code);
export const missing = (code: string) => new Failure(404, code);
export const invalid = (code: string, details?: unknown) => new Failure(400, code, details);
