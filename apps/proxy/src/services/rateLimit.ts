export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
}

interface Bucket {
  count: number;
  resetAtMs: number;
}

/**
 * In-memory per-virtual-key fixed-window (60s) rate limiter.
 * Single-instance MVP limitation: counters are local to this Node process.
 */
export class InMemoryRateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  check(keyId: string, limitRpm: number, nowMs = Date.now()): RateLimitResult {
    const safeLimit = Math.max(1, limitRpm);
    const existing = this.buckets.get(keyId);

    if (!existing || nowMs >= existing.resetAtMs) {
      const resetAtMs = nowMs + 60_000;
      this.buckets.set(keyId, { count: 1, resetAtMs });
      return {
        allowed: true,
        limit: safeLimit,
        remaining: Math.max(0, safeLimit - 1),
        resetAtMs,
      };
    }

    if (existing.count >= safeLimit) {
      return {
        allowed: false,
        limit: safeLimit,
        remaining: 0,
        resetAtMs: existing.resetAtMs,
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      limit: safeLimit,
      remaining: Math.max(0, safeLimit - existing.count),
      resetAtMs: existing.resetAtMs,
    };
  }

  clear(): void {
    this.buckets.clear();
  }
}
