import crypto from 'node:crypto';
import { LRUCache } from 'lru-cache';
import { Redis } from 'ioredis';
import type { ChatCompletionRequest, OpenAiChatCompletionResponse } from '@gatesave/shared';

export interface ExactCache {
  get(key: string): Promise<OpenAiChatCompletionResponse | null>;
  set(key: string, value: OpenAiChatCompletionResponse, ttlSeconds?: number): Promise<void>;
  purgeOrg(orgId: string): Promise<number>;
  clear?(): Promise<void>;
  close(): Promise<void>;
}

export function shouldUseExactCache(req: ChatCompletionRequest): boolean {
  if (req.gatesave?.cache === false) return false;
  if (req.gatesave?.cache === true) return true;
  return req.temperature === 0;
}

export function buildExactCacheKey(
  orgId: string,
  model: string,
  req: ChatCompletionRequest,
): string {
  const canonical = JSON.stringify({
    orgId,
    model,
    messages: req.messages,
    temperature: req.temperature ?? null,
    max_tokens: req.max_tokens ?? null,
    top_p: req.top_p ?? null,
    tools: req.tools ?? null,
    tool_choice: req.tool_choice ?? null,
    stop: req.stop ?? null,
  });
  const digest = crypto.createHash('sha256').update(canonical).digest('hex');
  return `gatesave:exact:${orgId}:${digest}`;
}

export class MemoryExactCache implements ExactCache {
  private readonly lru: LRUCache<string, OpenAiChatCompletionResponse>;

  constructor(maxEntries = 1000, ttlMs = 3_600_000) {
    this.lru = new LRUCache<string, OpenAiChatCompletionResponse>({
      max: maxEntries,
      ttl: ttlMs,
    });
  }

  async get(key: string): Promise<OpenAiChatCompletionResponse | null> {
    return this.lru.get(key) ?? null;
  }

  async set(key: string, value: OpenAiChatCompletionResponse, ttlSeconds?: number): Promise<void> {
    this.lru.set(key, value, ttlSeconds ? { ttl: ttlSeconds * 1000 } : undefined);
  }

  async purgeOrg(orgId: string): Promise<number> {
    const prefix = `gatesave:exact:${orgId}:`;
    let removed = 0;
    for (const key of this.lru.keys()) {
      if (key.startsWith(prefix)) {
        this.lru.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  async clear(): Promise<void> {
    this.lru.clear();
  }

  async close(): Promise<void> {
    this.lru.clear();
  }
}

export class RedisExactCache implements ExactCache {
  private readonly redis: Redis;
  private readonly fallback = new MemoryExactCache();

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
    });
    this.redis.on('error', () => {
      // Never crash request path on Redis hiccups; fallback handles it
    });
  }

  async get(key: string): Promise<OpenAiChatCompletionResponse | null> {
    try {
      const raw = await this.redis.get(key);
      if (raw) {
        return JSON.parse(raw) as OpenAiChatCompletionResponse;
      }
      return null;
    } catch {
      return this.fallback.get(key);
    }
  }

  async set(
    key: string,
    value: OpenAiChatCompletionResponse,
    ttlSeconds = 3600,
  ): Promise<void> {
    try {
      await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch {
      await this.fallback.set(key, value, ttlSeconds);
    }
  }

  async purgeOrg(orgId: string): Promise<number> {
    let removed = await this.fallback.purgeOrg(orgId);
    const pattern = `gatesave:exact:${orgId}:*`;
    try {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await this.redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
        cursor = nextCursor;
        if (keys.length > 0) {
          await this.redis.del(...keys);
          removed += keys.length;
        }
      } while (cursor !== '0');
    } catch {
      // Fallback already purged
    }
    return removed;
  }

  async close(): Promise<void> {
    await this.fallback.close();
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
    }
  }
}

export function createExactCache(redisUrl?: string): ExactCache {
  if (redisUrl && redisUrl.trim().length > 0) {
    return new RedisExactCache(redisUrl.trim());
  }
  return new MemoryExactCache();
}
