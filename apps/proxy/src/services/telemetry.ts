import crypto from 'node:crypto';
import {
  loopEvents,
  requestLogs,
  virtualKeys,
  type GateSaveDb,
  type NewOrganization,
} from '@gatesave/db';
import type { ProviderId, RequestStatus } from '@gatesave/shared';
import { eq } from 'drizzle-orm';

export interface RequestLogPayload {
  orgId: string;
  virtualKeyId: string | null;
  customerId: string | null;
  sessionId: string | null;
  routeKey: string | null;
  requestedModel: string;
  actualModel: string;
  provider: ProviderId;
  statusCode: number;
  status: RequestStatus;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  costMicroUsd: number;
  originalCostMicroUsd: number;
  savedMicroUsd: number;
  costEstimated: boolean;
  cacheHit: boolean;
  downgraded: boolean;
  failoverUsed: boolean;
  streamed: boolean;
  errorMessage: string | null;
  requestHash: string | null;
  promptBody: string | null;
  responseBody: string | null;
  createdAt?: Date;
}

export interface LoopEventPayload {
  orgId: string;
  virtualKeyId: string | null;
  customerId: string | null;
  sessionId: string;
  reason: 'repeat_threshold' | 'session_spend_cap';
  repeatCount: number;
  sessionSpendMicroUsd: number;
  requestHash: string;
  model: string;
  estimatedSavedMicroUsd: number;
  createdAt?: Date;
}

export class AsyncTelemetry {
  private readonly pending = new Set<Promise<void>>();

  private enqueue(task: () => Promise<void>): void {
    const p = task()
      .catch(() => {
        // Telemetry must never crash or throw into the request path.
        // Intentionally silent on DB errors (never logs keys or prompt bodies).
      })
      .finally(() => {
        this.pending.delete(p);
      });
    this.pending.add(p);
  }

  logRequest(db: GateSaveDb, payload: RequestLogPayload): string {
    const id = `req_${crypto.randomBytes(10).toString('hex')}`;
    this.enqueue(async () => {
      await db.insert(requestLogs).values({
        id,
        orgId: payload.orgId,
        virtualKeyId: payload.virtualKeyId,
        customerId: payload.customerId,
        sessionId: payload.sessionId,
        routeKey: payload.routeKey,
        requestedModel: payload.requestedModel,
        actualModel: payload.actualModel,
        provider: payload.provider,
        statusCode: payload.statusCode,
        status: payload.status,
        latencyMs: Math.max(0, Math.trunc(payload.latencyMs)),
        promptTokens: Math.max(0, Math.trunc(payload.promptTokens)),
        completionTokens: Math.max(0, Math.trunc(payload.completionTokens)),
        costMicroUsd: Math.max(0, Math.trunc(payload.costMicroUsd)),
        originalCostMicroUsd: Math.max(0, Math.trunc(payload.originalCostMicroUsd)),
        savedMicroUsd: Math.max(0, Math.trunc(payload.savedMicroUsd)),
        costEstimated: payload.costEstimated,
        cacheHit: payload.cacheHit,
        downgraded: payload.downgraded,
        failoverUsed: payload.failoverUsed,
        streamed: payload.streamed,
        errorMessage: payload.errorMessage,
        requestHash: payload.requestHash,
        promptBody: payload.promptBody,
        responseBody: payload.responseBody,
        createdAt: payload.createdAt ?? new Date(),
      });
    });
    return id;
  }

  logLoopEvent(db: GateSaveDb, payload: LoopEventPayload): void {
    this.enqueue(async () => {
      await db.insert(loopEvents).values({
        id: `loop_${crypto.randomBytes(10).toString('hex')}`,
        orgId: payload.orgId,
        virtualKeyId: payload.virtualKeyId,
        customerId: payload.customerId,
        sessionId: payload.sessionId,
        reason: payload.reason,
        repeatCount: payload.repeatCount,
        sessionSpendMicroUsd: payload.sessionSpendMicroUsd,
        requestHash: payload.requestHash,
        model: payload.model,
        estimatedSavedMicroUsd: payload.estimatedSavedMicroUsd,
        createdAt: payload.createdAt ?? new Date(),
      });
    });
  }

  touchVirtualKey(db: GateSaveDb, virtualKeyId: string): void {
    this.enqueue(async () => {
      await db
        .update(virtualKeys)
        .set({ lastUsedAt: new Date() })
        .where(eq(virtualKeys.id, virtualKeyId));
    });
  }

  track(promise: Promise<void>): void {
    this.enqueue(() => promise);
  }

  async flush(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.all(Array.from(this.pending));
    }
  }
}

export type { NewOrganization };
