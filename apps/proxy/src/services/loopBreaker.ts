import crypto from 'node:crypto';
import { LRUCache } from 'lru-cache';
import type { ChatCompletionRequest } from '@gatesave/shared';
import { extractTextContent } from '../adapters/types.js';

export interface LoopCheckInput {
  orgId: string;
  sessionId: string;
  request: ChatCompletionRequest;
  maxRepeats: number;
  windowSeconds: number;
  sessionCapMicroUsd: number;
  estimatedSpendMicroUsd?: number;
  nowMs?: number;
}

export type LoopCheckResult =
  | {
      halted: false;
      requestHash: string;
      repeatCount: number;
      sessionSpendMicroUsd: number;
      reservedSpendMicroUsd: number;
    }
  | {
      halted: true;
      reason: 'repeat_threshold' | 'session_spend_cap';
      requestHash: string;
      repeatCount: number;
      sessionSpendMicroUsd: number;
      message: string;
    };

interface SessionState {
  timestampsByHash: Map<string, number[]>;
  spendMicroUsd: number;
  lastUpdatedMs: number;
}

function canonicalizeArgs(rawArgs: string): string {
  try {
    const parsed = JSON.parse(rawArgs) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const sorted = Object.keys(parsed as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((acc, k) => {
          acc[k] = (parsed as Record<string, unknown>)[k];
          return acc;
        }, {});
      return JSON.stringify(sorted);
    }
    return JSON.stringify(parsed);
  } catch {
    return rawArgs.trim().replace(/\s+/g, ' ');
  }
}

/**
 * Computes a normalized SHA-256 hash of trailing messages (up to 3) and tool calls.
 * Excludes unique per-turn tool_call_id values so rotating call IDs cannot bypass repeat checks.
 */
export function computeLoopSignatureHash(request: ChatCompletionRequest): string {
  const tail = request.messages.slice(-3).map((msg) => ({
    role: msg.role,
    content: extractTextContent(msg.content).trim().replace(/\s+/g, ' ').toLowerCase(),
    tool_calls: msg.tool_calls?.map((tc) => ({
      name: tc.function.name,
      arguments: canonicalizeArgs(tc.function.arguments),
    })),
  }));

  const tools = request.tools?.map((t) => t.function.name) ?? [];
  const payload = JSON.stringify({ model: request.model, tail, tools });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

/**
 * Bounded-memory (LRU) agent loop circuit breaker scoped by (orgId, sessionId).
 * MVP single-instance limitation: state is stored in process memory and does not
 * synchronize across multiple horizontally scaled proxy workers.
 */
export class LoopBreaker {
  private readonly sessions: LRUCache<string, SessionState>;

  constructor(maxSessions = 5000) {
    this.sessions = new LRUCache<string, SessionState>({
      max: maxSessions,
      ttl: 1000 * 60 * 30,
    });
  }

  private sessionKey(orgId: string, sessionId: string): string {
    return `${orgId}:${sessionId}`;
  }

  checkAndTrack(input: LoopCheckInput): LoopCheckResult {
    const nowMs = input.nowMs ?? Date.now();
    const key = this.sessionKey(input.orgId, input.sessionId);
    const requestHash = computeLoopSignatureHash(input.request);

    let state = this.sessions.get(key);
    if (!state) {
      state = {
        timestampsByHash: new Map<string, number[]>(),
        spendMicroUsd: 0,
        lastUpdatedMs: nowMs,
      };
      this.sessions.set(key, state);
    }

    state.lastUpdatedMs = nowMs;

    if (state.spendMicroUsd > input.sessionCapMicroUsd) {
      return {
        halted: true,
        reason: 'session_spend_cap',
        requestHash,
        repeatCount: 0,
        sessionSpendMicroUsd: state.spendMicroUsd,
        message: `Agent loop halted: session spend (${state.spendMicroUsd} micro-USD) exceeded session cap (${input.sessionCapMicroUsd} micro-USD).`,
      };
    }

    const windowStart = nowMs - input.windowSeconds * 1000;
    const prevTimestamps = (state.timestampsByHash.get(requestHash) ?? []).filter(
      (ts) => ts >= windowStart,
    );

    const nextCount = prevTimestamps.length + 1;
    if (nextCount > input.maxRepeats) {
      state.timestampsByHash.set(requestHash, prevTimestamps);
      return {
        halted: true,
        reason: 'repeat_threshold',
        requestHash,
        repeatCount: nextCount,
        sessionSpendMicroUsd: state.spendMicroUsd,
        message: `Agent loop halted: ${nextCount} identical/near-identical requests in ${input.windowSeconds}s (limit: ${input.maxRepeats}).`,
      };
    }

    prevTimestamps.push(nowMs);
    state.timestampsByHash.set(requestHash, prevTimestamps);

    const reserved = Math.max(0, Math.trunc(input.estimatedSpendMicroUsd ?? 0));
    state.spendMicroUsd += reserved;
    this.sessions.set(key, state);

    return {
      halted: false,
      requestHash,
      repeatCount: nextCount,
      sessionSpendMicroUsd: state.spendMicroUsd,
      reservedSpendMicroUsd: reserved,
    };
  }

  reconcileSpend(
    orgId: string,
    sessionId: string,
    reservedMicroUsd: number,
    actualMicroUsd: number,
    nowMs = Date.now(),
  ): void {
    const key = this.sessionKey(orgId, sessionId);
    let state = this.sessions.get(key);
    if (!state) {
      state = {
        timestampsByHash: new Map<string, number[]>(),
        spendMicroUsd: 0,
        lastUpdatedMs: nowMs,
      };
    }
    const delta = Math.trunc(actualMicroUsd) - Math.trunc(reservedMicroUsd);
    state.spendMicroUsd = Math.max(0, state.spendMicroUsd + delta);
    state.lastUpdatedMs = nowMs;
    this.sessions.set(key, state);
  }

  recordSpend(orgId: string, sessionId: string, costMicroUsd: number, nowMs = Date.now()): void {
    this.reconcileSpend(orgId, sessionId, 0, costMicroUsd, nowMs);
  }

  getSessionSpend(orgId: string, sessionId: string): number {
    return this.sessions.get(this.sessionKey(orgId, sessionId))?.spendMicroUsd ?? 0;
  }

  purgeOrg(orgId: string): void {
    const prefix = `${orgId}:`;
    for (const key of this.sessions.keys()) {
      if (key.startsWith(prefix)) {
        this.sessions.delete(key);
      }
    }
  }

  clear(): void {
    this.sessions.clear();
  }
}
