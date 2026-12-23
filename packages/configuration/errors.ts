type ValidationIssue = { path: string; message: string };

export class Failure extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly details?: ValidationIssue[],
    public readonly retryAfterMs = 0,
  ) {
    super(code);
  }
}
export const conflict = (code: string) => new Failure(409, code);
export const missing = (code: string) => new Failure(404, code);
export const invalid = (code: string, details?: ValidationIssue[]) => new Failure(400, code, details);
