import "server-only";
import { report } from "./report";

/** One error contract for the whole API: `{ code, message, field?, errors?, data? }`. */
export class ApiError extends Error {
  field?: string;
  errors?: Record<string, string>;
  data?: unknown;
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
  withField(f: string) {
    this.field = f;
    return this;
  }
  withData(d: unknown) {
    this.data = d;
    return this;
  }
  body() {
    return {
      code: this.code,
      message: this.message,
      ...(this.field !== undefined ? { field: this.field } : {}),
      ...(this.errors !== undefined ? { errors: this.errors } : {}),
      ...(this.data !== undefined ? { data: this.data } : {}),
    };
  }

  static validation(errors: Record<string, string>) {
    const e = new ApiError(422, "VALIDATION_FAILED", "Please check the highlighted fields.");
    e.errors = errors;
    return e;
  }
  static notFound(what: string) {
    return new ApiError(404, "NOT_FOUND", `${what} not found`);
  }
  static unauthorized() {
    return new ApiError(401, "UNAUTHENTICATED", "Please sign in");
  }
  static forbidden(msg: string) {
    return new ApiError(403, "FORBIDDEN", msg);
  }
  static badRequest(msg: string) {
    return new ApiError(400, "BAD_REQUEST", msg);
  }
  static tooMany(msg: string) {
    return new ApiError(429, "RATE_LIMITED", msg);
  }
}

/** Map a thrown value to the API error response; database details never reach the client. */
export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  const code = (e as { code?: unknown })?.code;
  if (code === "23P01") return new ApiError(409, "DATES_UNAVAILABLE", "Those dates overlap a confirmed booking");
  if (code === "23505") return new ApiError(409, "DUPLICATE", "A record with that value already exists");
  if (code === "23503") return new ApiError(409, "IN_USE", "This record is referenced by other data");
  if (databaseDown(e)) {
    report("database", e);
    console.error("database unavailable:", typeof code === "string" ? code : "", e instanceof Error ? e.message : String(e));
    return new ApiError(503, "UNAVAILABLE", "Our booking system can't be reached right now. Please try again in a few minutes, or message us on WhatsApp.");
  }
  report("api", e);
  // Log the message only (no parameters or connection strings).
  console.error("internal error:", typeof code === "string" ? `sqlstate ${code}` : "", e instanceof Error ? e.message : String(e));
  return new ApiError(500, "INTERNAL", "Something went wrong. Please try again.");
}

/** The database refused or dropped the connection (quota used up, too many connections, restarting, network). */
export function databaseDown(e: unknown): boolean {
  const code = String((e as { code?: unknown })?.code ?? "");
  if (/^(08|53|57P)/.test(code) || ["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "ETIMEDOUT", "EPIPE"].includes(code)) return true;
  return e instanceof Error && /timeout exceeded when trying to connect|connection terminated/i.test(e.message);
}

/** Collects per-field validation messages; the first message for a field wins. */
export class Errors {
  private map: Record<string, string> = {};
  add(field: string, msg: string) {
    if (!(field in this.map)) this.map[field] = msg;
  }
  isEmpty() {
    return Object.keys(this.map).length === 0;
  }
  finish() {
    if (!this.isEmpty()) throw ApiError.validation(this.map);
  }
}
