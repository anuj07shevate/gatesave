import crypto from 'node:crypto';
import type { ChatCompletionRequest } from '@gatesave/shared';
import { extractTextContent } from '../adapters/types.js';

export interface LoopCheckInput {
  orgId: string;
  sessionId: string;
  request: ChatCompletionRequest;
  maxRepeats: number;
  windowSeconds: number;
  sessionCapMicroUsd: number;
  nowMs?: number;
}

export type LoopCheckResult =
  | {
      halted: false;
      requestHash: string;
      repeatCount: number;
      sessionSpendMicroUsd: number;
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

/**
 * Computes a normalized SHA-256 hash of the trailing messages (up to 3) and tool definitions/calls
 * so near-identical agent loop iterations (whitespace variations) share the same signature.
 */
export function computeLoopSignatureHash(request: ChatCompletionRequest): string {
  const tail = request.messages.slice(-3).map((msg) => ({
    role: msg.role,
    content: extractTextContent(msg.content).trim().replace(/\s+/g, ' ').toLowerCase(),
    tool_calls: msg.tool_calls?.map((tc) => ({
      name: tc.function.name,
      arguments: tc.function.arguments.trim().replace(/\s+/g, ' '),
    })),
    tool_call_id: msg.tool_call_id ?? null,
  }));

  const tools = request.tools?.map((t) => t.function.name) ?? [];
  const payload = JSON.stringify({ model: request.model, tail, tools });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

/**
 * In-memory agent loop circuit breaker scoped by (orgId, sessionId).
 * MVP single-instance limitation: state is stored in process memory and does not
 * synchronize across multiple horizontally scaled proxy workers.
 */
export class LoopBreaker {
  private readonly sessions = new Map<string, SessionState>();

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

    return {
      halted: false,
      requestHash,
      repeatCount: nextCount,
      sessionSpendMicroUsd: state.spendMicroUsd,
    };
  }

  recordSpend(orgId: string, sessionId: string, costMicroUsd: number, nowMs = Date.now()): void {
    const key = this.sessionKey(orgId, sessionId);
    let state = this.sessions.get(key);
    if (!state) {
      state = {
        timestampsByHash: new Map<string, number[]>(),
        spendMicroUsd: 0,
        lastUpdatedMs: nowMs,
      };
      this.sessions.set(key, state);
    }
    state.spendMicroUsd += Math.max(0, Math.trunc(costMicroUsd));
    state.lastUpdatedMs = nowMs;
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
