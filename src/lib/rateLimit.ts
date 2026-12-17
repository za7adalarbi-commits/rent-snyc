/**
 * Server-Side Sliding-Window Rate Limiter (Phase 12 Security & Reliability).
 * Protects sensitive API endpoints (discovery, explorer, stock updates, auth mutations)
 * against bursts and accidental infinite loops.
 */

interface RateBucket {
  timestamps: number[];
}

const globalLimiter = globalThis as unknown as {
  __maqamRgRateBuckets?: Map<string, RateBucket>;
};

function getBuckets(): Map<string, RateBucket> {
  if (!globalLimiter.__maqamRgRateBuckets) {
    globalLimiter.__maqamRgRateBuckets = new Map();
  }
  return globalLimiter.__maqamRgRateBuckets;
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  limit: number;
}

export function checkRateLimit(
  key: string,
  limit = 30,
  windowMs = 60_000
): RateLimitDecision {
  const now = Date.now();
  const buckets = getBuckets();
  const existing = buckets.get(key) || { timestamps: [] };
  const cutoff = now - windowMs;
  const fresh = existing.timestamps.filter((t) => t > cutoff);

  if (fresh.length >= limit) {
    const oldest = fresh[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, { timestamps: fresh });
    return { allowed: false, remaining: 0, retryAfterSeconds, limit };
  }

  fresh.push(now);
  buckets.set(key, { timestamps: fresh });

  // Prevent unbounded memory growth
  if (buckets.size > 2000) {
    for (const [k, b] of buckets.entries()) {
      if (b.timestamps.every((t) => t <= cutoff)) {
        buckets.delete(k);
      }
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, limit - fresh.length),
    retryAfterSeconds: 0,
    limit,
  };
}
