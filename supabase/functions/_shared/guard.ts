// Shared Edge Function request guards. No CORS headers: the only caller
// is the native app, which is not subject to CORS.

export const JSON_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
} as const;

export function bearerToken(req: Request): string | null {
  const match = /^Bearer\s+(.+)$/i.exec(req.headers.get('Authorization') ?? '');
  const token = match?.[1]?.trim();
  return token ? token : null;
}

export type JsonBodyResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; status: number; error: string };

/**
 * Read a JSON object body with a hard size cap. Rejects oversized,
 * malformed, non-object and array payloads before any business logic.
 */
export async function readJsonBody(
  req: Request,
  maxBytes: number,
): Promise<JsonBodyResult> {
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, status: 413, error: 'PAYLOAD_TOO_LARGE' };
  }
  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false, status: 400, error: 'INVALID_REQUEST' };
  }
  if (new TextEncoder().encode(text).length > maxBytes) {
    return { ok: false, status: 413, error: 'PAYLOAD_TOO_LARGE' };
  }
  if (!text.trim()) return { ok: true, body: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, status: 400, error: 'INVALID_REQUEST' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, status: 400, error: 'INVALID_REQUEST' };
  }
  return { ok: true, body: parsed as Record<string, unknown> };
}

export interface RateLimiter {
  /** Returns true when the call is allowed, false when over the limit. */
  allow(key: string, nowMs?: number): boolean;
}

/**
 * Fixed-window, per-key limiter. State lives in the function isolate, so
 * this is an abuse brake, not a global quota — durable limits belong in
 * the database/RLS layer. Windows are pruned so memory stays bounded.
 */
export function createRateLimiter(limit: number, windowMs: number): RateLimiter {
  const buckets = new Map<string, { windowStart: number; count: number }>();
  return {
    allow(key: string, nowMs: number = Date.now()): boolean {
      const bucket = buckets.get(key);
      if (!bucket || nowMs - bucket.windowStart >= windowMs) {
        if (buckets.size > 10000) {
          for (const [k, v] of buckets) {
            if (nowMs - v.windowStart >= windowMs) buckets.delete(k);
          }
        }
        buckets.set(key, { windowStart: nowMs, count: 1 });
        return true;
      }
      if (bucket.count >= limit) return false;
      bucket.count += 1;
      return true;
    },
  };
}

/**
 * One-shot dedupe set with expiry (e.g. one push per message id).
 * Returns true the first time a key is seen within the TTL.
 */
export function createDedupe(ttlMs: number): (key: string, nowMs?: number) => boolean {
  const seen = new Map<string, number>();
  return (key: string, nowMs: number = Date.now()): boolean => {
    const first = seen.get(key);
    if (first !== undefined && nowMs - first < ttlMs) return false;
    if (seen.size > 10000) {
      for (const [k, v] of seen) {
        if (nowMs - v >= ttlMs) seen.delete(k);
      }
    }
    seen.set(key, nowMs);
    return true;
  };
}
