import "server-only";
import { ApiError, toApiError } from "./errors";
import { csrfCheck } from "./security";

type Ctx<P> = { params: Promise<P> };

/**
 * Wrap a route handler: CSRF origin check for state-changing methods, JSON for plain return
 * values, and the API error contract for anything thrown.
 */
export function route<P = Record<string, never>>(fn: (req: Request, params: P) => Promise<unknown>) {
  return async (req: Request, ctx: Ctx<P>): Promise<Response> => {
    try {
      csrfCheck(req);
      const out = await fn(req, await ctx.params);
      if (out instanceof Response) return out;
      return Response.json(out ?? null);
    } catch (e) {
      const err = toApiError(e);
      return Response.json(err.body(), { status: err.status });
    }
  };
}

/** Parse a JSON body with the same error messages as the Rust API. */
export async function body<T>(req: Request, maxBytes = 256 * 1024): Promise<T> {
  const ct = req.headers.get("content-type") ?? "";
  if (!ct.toLowerCase().includes("application/json")) throw ApiError.badRequest("Expected a JSON body");
  const raw = await req.text();
  if (raw.length > maxBytes) throw new ApiError(413, "TOO_LARGE", "That upload is too large. Please choose a smaller photo (max 5 MB).");
  try {
    return JSON.parse(raw) as T;
  } catch (e) {
    throw ApiError.badRequest(`Invalid request body: ${(e instanceof Error ? e.message : "parse error").slice(0, 200)}`);
  }
}

/** JSON response with extra headers (e.g. Set-Cookie). */
export function json(data: unknown, init: { status?: number; headers?: Record<string, string | string[]> } = {}): Response {
  const h = new Headers({ "content-type": "application/json" });
  for (const [k, v] of Object.entries(init.headers ?? {})) for (const x of Array.isArray(v) ? v : [v]) h.append(k, x);
  return new Response(JSON.stringify(data), { status: init.status ?? 200, headers: h });
}

/** A required string field of a parsed body (400, like a serde decode error, when missing). */
export function str(b: unknown, key: string): string {
  const v = (b as Record<string, unknown> | null)?.[key];
  if (typeof v !== "string") throw ApiError.badRequest(`Invalid request body: missing or invalid field \`${key}\``);
  return v;
}

/** An optional string field (null when absent). */
export function optStr(b: unknown, key: string): string | null {
  const v = (b as Record<string, unknown> | null)?.[key];
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") throw ApiError.badRequest(`Invalid request body: invalid field \`${key}\``);
  return v;
}

export const bytes = (s: string) => Buffer.byteLength(s, "utf8");
export const chars = (s: string) => [...s].length;
