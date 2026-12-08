import crypto from 'node:crypto';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { sql } from 'drizzle-orm';
import { buildKeyRing, getDb, type GateSaveDb, type KeyRing } from '@gatesave/db';
import {
  calculateCostMicroUsd,
  chatCompletionRequestSchema,
  estimateTokensFromText,
  inferProviderFromModel,
  type ChatCompletionRequest,
  type OpenAiChatCompletionResponse,
  type OpenAiStreamChunk,
  type ProviderId,
  type ProxyEnv,
  type RequestStatus,
} from '@gatesave/shared';
import {
  createDefaultAdapters,
  extractTextContent,
  ProviderHttpError,
  type AdapterRegistry,
  type AdapterStreamResult,
} from './adapters/index.js';
import { authenticateVirtualKey, resolveProviderApiKey } from './services/auth.js';
import {
  estimateRequestTokens,
  evaluateCustomerBudget,
  reconcileCustomerSpend,
} from './services/budgets.js';
import {
  buildExactCacheKey,
  createExactCache,
  shouldUseExactCache,
  type ExactCache,
} from './services/cache.js';
import { LoopBreaker } from './services/loopBreaker.js';
import { InMemoryRateLimiter } from './services/rateLimit.js';
import { resolveFailoverTarget, resolveRoute } from './services/routing.js';
import { ShadowEvaluator } from './services/shadow.js';
import { AsyncTelemetry } from './services/telemetry.js';

const MAX_BODY_BYTES = 1_048_576; // 1 MB

export interface ProxyCompletionEvent {
  orgId: string;
  requestLogId?: string;
  routeKey: string;
  requestedModel: string;
  actualModel: string;
  provider: ProviderId;
  request: ChatCompletionRequest;
  response: OpenAiChatCompletionResponse;
  latencyMs: number;
  costMicroUsd: number;
  keyRing: KeyRing;
}

export interface ProxyDeps {
  db?: GateSaveDb;
  adapters?: AdapterRegistry;
  cache?: ExactCache;
  loopBreaker?: LoopBreaker;
  rateLimiter?: InMemoryRateLimiter;
  telemetry?: AsyncTelemetry;
  shadowEvaluator?: ShadowEvaluator;
  onCompleted?: (event: ProxyCompletionEvent) => void;
}

function sanitizeHeaderValue(raw: string | undefined, maxLen = 128): string | undefined {
  if (!raw) return undefined;
  const cleaned = Array.from(raw)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, maxLen);
}

function isRetryableError(err: unknown): boolean {
  if (err instanceof ProviderHttpError) {
    return err.retryable;
  }
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    return true;
  }
  return false;
}

function buildSseHeaders(extra: Record<string, string>): Headers {
  const headers = new Headers({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });
  for (const [k, v] of Object.entries(extra)) {
    const safe = sanitizeHeaderValue(v, 256);
    if (safe !== undefined) headers.set(k, safe);
  }
  return headers;
}

function createCachedSseStream(cached: OpenAiChatCompletionResponse): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const choiceMsg = cached.choices[0]?.message;
  const content = choiceMsg?.content ?? '';
  const created = Math.floor(Date.now() / 1000);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const first: OpenAiStreamChunk = {
        id: cached.id,
        object: 'chat.completion.chunk',
        created,
        model: cached.model,
        choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }],
      };
      const finalChunk: OpenAiStreamChunk = {
        id: cached.id,
        object: 'chat.completion.chunk',
        created,
        model: cached.model,
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: cached.usage,
      };
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(first)}\n\n`));
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(finalChunk)}\n\n`));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
}

function getClientIp(reqHeaders: Headers): string {
  const fwd = reqHeaders.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return reqHeaders.get('x-real-ip')?.trim().slice(0, 64) || 'local';
}

export function createProxyApp(env: ProxyEnv, deps: ProxyDeps = {}): {
  app: Hono;
  telemetry: AsyncTelemetry;
  cache: ExactCache;
  loopBreaker: LoopBreaker;
  rateLimiter: InMemoryRateLimiter;
  shadowEvaluator: ShadowEvaluator;
} {
  const app = new Hono();
  const adapters = deps.adapters ?? createDefaultAdapters();
  const cache = deps.cache ?? createExactCache(env.REDIS_URL);
  const loopBreaker = deps.loopBreaker ?? new LoopBreaker();
  const rateLimiter = deps.rateLimiter ?? new InMemoryRateLimiter();
  const telemetry = deps.telemetry ?? new AsyncTelemetry();
  const shadowEvaluator =
    deps.shadowEvaluator ??
    new ShadowEvaluator({
      adapters,
      concurrency: env.SHADOW_CONCURRENCY,
    });
  const keyRing = buildKeyRing(
    env.ENCRYPTION_KEY,
    env.ENCRYPTION_KEY_VERSION,
    env.ENCRYPTION_PREVIOUS_KEYS,
  );

  const getActiveDb = (): GateSaveDb => deps.db ?? getDb().db;

  const allowedOrigins = env.ALLOWED_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    '/v1/*',
    cors({
      origin: (origin) => {
        if (!origin) return allowedOrigins[0] ?? '';
        if (allowedOrigins.includes('*')) return origin;
        return allowedOrigins.includes(origin) ? origin : '';
      },
      allowMethods: ['POST', 'OPTIONS'],
      allowHeaders: [
        'Authorization',
        'Content-Type',
        'x-customer-id',
        'x-session-id',
        'x-gatesave-route',
      ],
      exposeHeaders: [
        'x-gatesave-downgraded',
        'x-gatesave-original-model',
        'x-gatesave-cache',
        'x-gatesave-failover',
        'x-gatesave-request-id',
      ],
    }),
  );

  app.get('/health', async (c) => {
    try {
      const db = getActiveDb();
      await db.run(sql`SELECT 1`);
      return c.json({ status: 'ok', service: 'gatesave-proxy', db: 'connected' });
    } catch (error) {
      return c.json(
        {
          status: 'degraded',
          service: 'gatesave-proxy',
          db: 'error',
          error: error instanceof Error ? error.message : 'Database check failed',
        },
        503,
      );
    }
  });

  app.post('/v1/chat/completions', async (c) => {
    const startedAt = Date.now();
    const requestId = `gsreq_${crypto.randomBytes(8).toString('hex')}`;
    const db = getActiveDb();

    // 0. Pre-auth IP rate limit so unauthenticated floods don't hammer Turso
    const clientIp = getClientIp(c.req.raw.headers);
    const ipRl = rateLimiter.check(`ip:${clientIp}`, 300);
    if (!ipRl.allowed) {
      return c.json(
        {
          error: {
            message: 'Too many requests from this IP address.',
            type: 'rate_limit_error',
          },
        },
        429,
      );
    }

    // 1. Virtual Key Authentication
    const authCtx = await authenticateVirtualKey(db, c.req.header('authorization'));
    if (!authCtx) {
      return c.json(
        {
          error: {
            message: 'Invalid or missing virtual key. Expected Authorization: Bearer gs_live_...',
            type: 'authentication_error',
          },
        },
        401,
      );
    }

    const { org, virtualKey } = authCtx;
    telemetry.touchVirtualKey(db, virtualKey.id);

    // 2. Per-Key Rate Limiting
    const rl = rateLimiter.check(virtualKey.id, virtualKey.rateLimitRpm);
    if (!rl.allowed) {
      return c.json(
        {
          error: {
            message: `Rate limit exceeded (${rl.limit} RPM for key ${virtualKey.keyPrefix}).`,
            type: 'rate_limit_error',
          },
        },
        429,
        {
          'Retry-After': String(Math.max(1, Math.ceil((rl.resetAtMs - Date.now()) / 1000))),
        },
      );
    }

    // 3. Enforce max body size (1 MB) & parse + validate OpenAI-compatible payload
    const contentLengthHeader = c.req.header('content-length');
    if (contentLengthHeader && Number(contentLengthHeader) > MAX_BODY_BYTES) {
      return c.json(
        { error: { message: 'Request body exceeds 1 MB limit.', type: 'invalid_request_error' } },
        413,
      );
    }

    let rawText: string;
    try {
      rawText = await c.req.text();
    } catch {
      return c.json(
        { error: { message: 'Unable to read request body.', type: 'invalid_request_error' } },
        400,
      );
    }
    if (Buffer.byteLength(rawText, 'utf8') > MAX_BODY_BYTES) {
      return c.json(
        { error: { message: 'Request body exceeds 1 MB limit.', type: 'invalid_request_error' } },
        413,
      );
    }

    let rawBody: unknown;
    try {
      rawBody = JSON.parse(rawText);
    } catch {
      return c.json(
        { error: { message: 'Request body must be valid JSON.', type: 'invalid_request_error' } },
        400,
      );
    }

    const parsedResult = chatCompletionRequestSchema.safeParse(rawBody);
    if (!parsedResult.success) {
      return c.json(
        {
          error: {
            message: parsedResult.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
            type: 'invalid_request_error',
          },
        },
        400,
      );
    }

    const request = parsedResult.data;
    if (org.isDemo && request.gatesave?.mock_latency_ms !== undefined) {
      request.gatesave.mock_latency_ms = Math.min(request.gatesave.mock_latency_ms, 2000);
    }

    const customerId = sanitizeHeaderValue(c.req.header('x-customer-id'));
    const sessionId = sanitizeHeaderValue(c.req.header('x-session-id'));
    const headerRoute = sanitizeHeaderValue(c.req.header('x-gatesave-route'));
    const routeKeyInput = sanitizeHeaderValue(headerRoute ?? request.gatesave?.route_key, 80);
    const storeBodies = !org.isDemo && org.storeBodies;
    const serializedPrompt = storeBodies ? JSON.stringify(request.messages) : null;

    // 4. Loop Circuit Breaker (if x-session-id provided)
    let requestHash: string | null = null;
    let reservedLoopMicroUsd = 0;
    const tokenEst = estimateRequestTokens(request);
    const estRequestedCost = calculateCostMicroUsd(
      request.model,
      tokenEst.promptTokens,
      tokenEst.completionTokens,
    );

    if (sessionId) {
      const loopCheck = loopBreaker.checkAndTrack({
        orgId: org.id,
        sessionId,
        request,
        maxRepeats: org.loopMaxRepeats,
        windowSeconds: org.loopWindowSeconds,
        sessionCapMicroUsd: org.loopSessionCapMicroUsd,
        estimatedSpendMicroUsd: estRequestedCost,
      });
      requestHash = loopCheck.requestHash;

      if (loopCheck.halted) {
        const cappedCompletionEst = Math.min(request.max_tokens ?? 256, 1024);
        const estSaved = calculateCostMicroUsd(
          request.model,
          tokenEst.promptTokens,
          cappedCompletionEst,
        );

        telemetry.logLoopEvent(db, {
          orgId: org.id,
          virtualKeyId: virtualKey.id,
          customerId: customerId ?? null,
          sessionId,
          reason: loopCheck.reason,
          repeatCount: loopCheck.repeatCount,
          sessionSpendMicroUsd: loopCheck.sessionSpendMicroUsd,
          requestHash: loopCheck.requestHash,
          model: request.model,
          estimatedSavedMicroUsd: estSaved,
        });

        telemetry.logRequest(db, {
          orgId: org.id,
          virtualKeyId: virtualKey.id,
          customerId: customerId ?? null,
          sessionId,
          routeKey: routeKeyInput ?? 'default',
          requestedModel: request.model,
          actualModel: request.model,
          provider: inferProviderFromModel(request.model),
          statusCode: 429,
          status: 'loop_halted',
          latencyMs: Date.now() - startedAt,
          promptTokens: 0,
          completionTokens: 0,
          costMicroUsd: 0,
          originalCostMicroUsd: estSaved,
          savedMicroUsd: estSaved,
          costEstimated: true,
          cacheHit: false,
          downgraded: false,
          failoverUsed: false,
          streamed: request.stream,
          errorMessage: loopCheck.message,
          requestHash: loopCheck.requestHash,
          promptBody: serializedPrompt,
          responseBody: null,
        });

        return c.json(
          {
            error: {
              message: loopCheck.message,
              type: 'loop_circuit_breaker',
              code: loopCheck.reason,
            },
          },
          429,
        );
      }
      reservedLoopMicroUsd = loopCheck.reservedSpendMicroUsd;
    }

    const refundReservations = async () => {
      if (sessionId && reservedLoopMicroUsd > 0) {
        loopBreaker.reconcileSpend(org.id, sessionId, reservedLoopMicroUsd, 0);
      }
    };

    // 5. Route Resolution
    const resolvedRoute = await resolveRoute({
      db,
      org,
      requestedModel: request.model,
      routeKey: routeKeyInput,
    });

    let actualModel = resolvedRoute.model;
    let actualProvider = resolvedRoute.provider;
    let downgraded = false;

    // 6. Per-Customer Budget Evaluation & Atomic Reservation
    const budgetEval = await evaluateCustomerBudget({
      db,
      org,
      customerId,
      targetModel: actualModel,
      request,
    });

    if (budgetEval.action === 'block') {
      await refundReservations();
      telemetry.logRequest(db, {
        orgId: org.id,
        virtualKeyId: virtualKey.id,
        customerId: customerId ?? null,
        sessionId: sessionId ?? null,
        routeKey: resolvedRoute.routeKey,
        requestedModel: request.model,
        actualModel,
        provider: actualProvider,
        statusCode: budgetEval.statusCode,
        status: 'budget_blocked',
        latencyMs: Date.now() - startedAt,
        promptTokens: 0,
        completionTokens: 0,
        costMicroUsd: 0,
        originalCostMicroUsd: budgetEval.estimatedCostMicroUsd,
        savedMicroUsd: 0,
        costEstimated: true,
        cacheHit: false,
        downgraded: false,
        failoverUsed: false,
        streamed: request.stream,
        errorMessage: budgetEval.reason,
        requestHash,
        promptBody: serializedPrompt,
        responseBody: null,
      });

      return c.json(
        {
          error: {
            message: budgetEval.reason,
            type: 'budget_exceeded',
            code: 'hard_cap_exceeded',
          },
        },
        budgetEval.statusCode,
      );
    }

    if (budgetEval.action === 'downgrade') {
      actualModel = budgetEval.model;
      actualProvider = inferProviderFromModel(actualModel);
      downgraded = true;
    }

    const activeBudget = budgetEval.budget;
    const activeBudgetId = activeBudget?.id ?? null;
    const reservedBudgetMicroUsd = budgetEval.reservedMicroUsd;

    const refundAll = () => {
      if (sessionId && reservedLoopMicroUsd > 0) {
        loopBreaker.reconcileSpend(org.id, sessionId, reservedLoopMicroUsd, 0);
      }
      if (activeBudgetId && reservedBudgetMicroUsd > 0) {
        telemetry.track(reconcileCustomerSpend(db, activeBudgetId, reservedBudgetMicroUsd, 0));
      }
    };

    // 7. Exact Cache Lookup
    const cacheAllowed = shouldUseExactCache(request);
    const cacheKey = cacheAllowed ? buildExactCacheKey(org.id, actualModel, request) : null;

    if (cacheKey) {
      const cached = await cache.get(cacheKey);
      if (cached) {
        // Cache hits cost $0 — refund pre-flight reservations
        refundAll();

        const latencyMs = Date.now() - startedAt;
        const origCost = calculateCostMicroUsd(
          request.model,
          cached.usage.prompt_tokens,
          cached.usage.completion_tokens,
        );

        telemetry.logRequest(db, {
          orgId: org.id,
          virtualKeyId: virtualKey.id,
          customerId: customerId ?? null,
          sessionId: sessionId ?? null,
          routeKey: resolvedRoute.routeKey,
          requestedModel: request.model,
          actualModel,
          provider: actualProvider,
          statusCode: 200,
          status: 'cache_hit',
          latencyMs,
          promptTokens: cached.usage.prompt_tokens,
          completionTokens: cached.usage.completion_tokens,
          costMicroUsd: 0,
          originalCostMicroUsd: origCost,
          savedMicroUsd: origCost,
          costEstimated: false,
          cacheHit: true,
          downgraded,
          failoverUsed: false,
          streamed: request.stream,
          errorMessage: null,
          requestHash,
          promptBody: serializedPrompt,
          responseBody: storeBodies ? JSON.stringify(cached) : null,
        });

        const resHeaders: Record<string, string> = {
          'x-gatesave-cache': 'HIT',
          'x-gatesave-request-id': requestId,
        };
        if (downgraded) {
          resHeaders['x-gatesave-downgraded'] = 'true';
          resHeaders['x-gatesave-original-model'] = sanitizeHeaderValue(request.model) ?? '';
        }

        if (request.stream) {
          return new Response(createCachedSseStream(cached), {
            status: 200,
            headers: buildSseHeaders(resHeaders),
          });
        }
        return c.json(cached, 200, resHeaders);
      }
    }

    // 8. Resolve Primary Provider API Key
    const primaryKeyResult = await resolveProviderApiKey({
      db,
      org,
      provider: actualProvider,
      keyRing,
    });
    if (!primaryKeyResult.ok) {
      refundAll();
      telemetry.logRequest(db, {
        orgId: org.id,
        virtualKeyId: virtualKey.id,
        customerId: customerId ?? null,
        sessionId: sessionId ?? null,
        routeKey: resolvedRoute.routeKey,
        requestedModel: request.model,
        actualModel,
        provider: actualProvider,
        statusCode: primaryKeyResult.status,
        status: 'error',
        latencyMs: Date.now() - startedAt,
        promptTokens: 0,
        completionTokens: 0,
        costMicroUsd: 0,
        originalCostMicroUsd: 0,
        savedMicroUsd: 0,
        costEstimated: false,
        cacheHit: false,
        downgraded,
        failoverUsed: false,
        streamed: request.stream,
        errorMessage: primaryKeyResult.message,
        requestHash,
        promptBody: serializedPrompt,
        responseBody: null,
      });
      return c.json(
        { error: { message: primaryKeyResult.message, type: 'configuration_error' } },
        primaryKeyResult.status as 400 | 403 | 500,
      );
    }

    // Helper to attempt failover target if primary throws a retryable error
    const tryResolveFailover = async (): Promise<{
      provider: ProviderId;
      model: string;
      apiKey: string;
    } | null> => {
      const target = resolveFailoverTarget(org, actualModel);
      if (!target) return null;

      // Ensure failover model cannot blow past hard budget cap if one exists
      if (activeBudget) {
        const failoverEst = calculateCostMicroUsd(
          target.model,
          tokenEst.promptTokens,
          tokenEst.completionTokens,
        );
        const currentProjected =
          activeBudget.currentMonthSpendMicroUsd +
          Math.max(0, failoverEst - reservedBudgetMicroUsd);
        if (currentProjected > activeBudget.hardLimitMicroUsd) {
          return null;
        }
      }

      const keyRes = await resolveProviderApiKey({
        db,
        org,
        provider: target.provider,
        keyRing,
      });
      if (!keyRes.ok) return null;
      return { provider: target.provider, model: target.model, apiKey: keyRes.apiKey };
    };

    // 9a. Streaming Execution Path (Failover ONLY before first byte)
    if (request.stream) {
      let streamResult: AdapterStreamResult;
      let finalProvider = actualProvider;
      let finalModel = actualModel;
      let failoverUsed = false;
      const upstreamAbort = new AbortController();

      const onClientAbort = () => upstreamAbort.abort();
      c.req.raw.signal?.addEventListener('abort', onClientAbort, { once: true });

      try {
        streamResult = await adapters[actualProvider].stream({
          request,
          model: actualModel,
          apiKey: primaryKeyResult.apiKey,
          attemptIndex: 0,
          signal: upstreamAbort.signal,
        });
      } catch (primaryErr) {
        if (isRetryableError(primaryErr)) {
          const backup = await tryResolveFailover();
          if (backup) {
            try {
              streamResult = await adapters[backup.provider].stream({
                request,
                model: backup.model,
                apiKey: backup.apiKey,
                attemptIndex: 1,
                signal: upstreamAbort.signal,
              });
              finalProvider = backup.provider;
              finalModel = backup.model;
              failoverUsed = true;
            } catch (backupErr) {
              refundAll();
              const status = backupErr instanceof ProviderHttpError ? backupErr.status : 502;
              const msg = backupErr instanceof Error ? backupErr.message : 'Failover upstream failed';
              telemetry.logRequest(db, {
                orgId: org.id,
                virtualKeyId: virtualKey.id,
                customerId: customerId ?? null,
                sessionId: sessionId ?? null,
                routeKey: resolvedRoute.routeKey,
                requestedModel: request.model,
                actualModel: backup.model,
                provider: backup.provider,
                statusCode: status,
                status: 'error',
                latencyMs: Date.now() - startedAt,
                promptTokens: 0,
                completionTokens: 0,
                costMicroUsd: 0,
                originalCostMicroUsd: 0,
                savedMicroUsd: 0,
                costEstimated: false,
                cacheHit: false,
                downgraded,
                failoverUsed: true,
                streamed: true,
                errorMessage: msg,
                requestHash,
                promptBody: serializedPrompt,
                responseBody: null,
              });
              return c.json(
                { error: { message: msg, type: 'upstream_error' } },
                (status >= 400 && status < 600 ? status : 502) as 429 | 500 | 502 | 503,
              );
            }
          } else {
            refundAll();
            const status = primaryErr instanceof ProviderHttpError ? primaryErr.status : 502;
            const msg = primaryErr instanceof Error ? primaryErr.message : 'Upstream stream error';
            telemetry.logRequest(db, {
              orgId: org.id,
              virtualKeyId: virtualKey.id,
              customerId: customerId ?? null,
              sessionId: sessionId ?? null,
              routeKey: resolvedRoute.routeKey,
              requestedModel: request.model,
              actualModel,
              provider: actualProvider,
              statusCode: status,
              status: 'error',
              latencyMs: Date.now() - startedAt,
              promptTokens: 0,
              completionTokens: 0,
              costMicroUsd: 0,
              originalCostMicroUsd: 0,
              savedMicroUsd: 0,
              costEstimated: false,
              cacheHit: false,
              downgraded,
              failoverUsed: false,
              streamed: true,
              errorMessage: msg,
              requestHash,
              promptBody: serializedPrompt,
              responseBody: null,
            });
            return c.json(
              { error: { message: msg, type: 'upstream_error' } },
              (status >= 400 && status < 600 ? status : 502) as 429 | 500 | 502 | 503,
            );
          }
        } else {
          refundAll();
          const status = primaryErr instanceof ProviderHttpError ? primaryErr.status : 500;
          const msg = primaryErr instanceof Error ? primaryErr.message : 'Upstream stream error';
          telemetry.logRequest(db, {
            orgId: org.id,
            virtualKeyId: virtualKey.id,
            customerId: customerId ?? null,
            sessionId: sessionId ?? null,
            routeKey: resolvedRoute.routeKey,
            requestedModel: request.model,
            actualModel,
            provider: actualProvider,
            statusCode: status,
            status: 'error',
            latencyMs: Date.now() - startedAt,
            promptTokens: 0,
            completionTokens: 0,
            costMicroUsd: 0,
            originalCostMicroUsd: 0,
            savedMicroUsd: 0,
            costEstimated: false,
            cacheHit: false,
            downgraded,
            failoverUsed: false,
            streamed: true,
            errorMessage: msg,
            requestHash,
            promptBody: serializedPrompt,
            responseBody: null,
          });
          return c.json(
            { error: { message: msg, type: 'upstream_error' } },
            (status >= 400 && status < 600 ? status : 500) as 400 | 401 | 403 | 500 | 502,
          );
        }
      }

      // First chunk already received — commit to SSE response (NO failover allowed from here on)
      const resHeaders: Record<string, string> = {
        'x-gatesave-cache': 'MISS',
        'x-gatesave-request-id': requestId,
      };
      if (downgraded) {
        resHeaders['x-gatesave-downgraded'] = 'true';
        resHeaders['x-gatesave-original-model'] = sanitizeHeaderValue(request.model) ?? '';
      }
      if (failoverUsed) {
        resHeaders['x-gatesave-failover'] = 'true';
      }

      const encoder = new TextEncoder();
      const promptText = request.messages.map((m) => extractTextContent(m.content)).join('\n');
      let streamClosed = false;

      const bodyStream = new ReadableStream<Uint8Array>({
        cancel() {
          streamClosed = true;
          upstreamAbort.abort();
        },
        async start(controller) {
          let accumulatedText = '';
          let sawToolCalls = false;
          let reportedPromptTokens: number | null = null;
          let reportedCompletionTokens: number | null = null;
          let streamFailed = false;
          let streamErrorMsg: string | null = null;

          const safeEnqueue = (data: string) => {
            if (streamClosed) return;
            try {
              controller.enqueue(encoder.encode(data));
            } catch {
              streamClosed = true;
            }
          };

          const processChunk = (chunk: OpenAiStreamChunk) => {
            const delta = chunk.choices[0]?.delta;
            if (typeof delta?.content === 'string') {
              accumulatedText += delta.content;
            }
            if (delta?.tool_calls && delta.tool_calls.length > 0) {
              sawToolCalls = true;
            }
            if (chunk.usage) {
              reportedPromptTokens = chunk.usage.prompt_tokens;
              reportedCompletionTokens = chunk.usage.completion_tokens;
            }
            safeEnqueue(`data: ${JSON.stringify(chunk)}\n\n`);
          };

          try {
            processChunk(streamResult.firstChunk);
            for await (const chunk of streamResult.stream) {
              if (streamClosed) break;
              processChunk(chunk);
            }
            safeEnqueue('data: [DONE]\n\n');
          } catch (midStreamErr) {
            streamFailed = true;
            streamErrorMsg =
              midStreamErr instanceof Error
                ? midStreamErr.message
                : 'Upstream stream failed mid-response';
            const errorEvent = {
              error: {
                message: streamErrorMsg,
                type: 'upstream_stream_error',
              },
            };
            safeEnqueue(`data: ${JSON.stringify(errorEvent)}\n\n`);
            safeEnqueue('data: [DONE]\n\n');
          } finally {
            c.req.raw.signal?.removeEventListener('abort', onClientAbort);
            if (!streamClosed) {
              streamClosed = true;
              try {
                controller.close();
              } catch {
                // Controller already closed
              }
            }
          }

          const latencyMs = Date.now() - startedAt;
          const costEstimated =
            reportedPromptTokens === null || reportedCompletionTokens === null;
          const promptTokens =
            reportedPromptTokens ?? estimateTokensFromText(promptText);
          const completionTokens =
            reportedCompletionTokens ?? estimateTokensFromText(accumulatedText);

          const costMicroUsd = calculateCostMicroUsd(finalModel, promptTokens, completionTokens);
          const originalCostMicroUsd = calculateCostMicroUsd(
            request.model,
            promptTokens,
            completionTokens,
          );
          const savedMicroUsd = Math.max(0, originalCostMicroUsd - costMicroUsd);

          if (!streamFailed && !failoverUsed && !sawToolCalls && cacheKey) {
            const syntheticCached: OpenAiChatCompletionResponse = {
              id: streamResult.firstChunk.id,
              object: 'chat.completion',
              created: streamResult.firstChunk.created,
              model: finalModel,
              choices: [
                {
                  index: 0,
                  message: { role: 'assistant', content: accumulatedText },
                  finish_reason: 'stop',
                },
              ],
              usage: {
                prompt_tokens: promptTokens,
                completion_tokens: completionTokens,
                total_tokens: promptTokens + completionTokens,
              },
            };
            telemetry.track(cache.set(cacheKey, syntheticCached));
          }

          if (activeBudgetId) {
            telemetry.track(
              reconcileCustomerSpend(db, activeBudgetId, reservedBudgetMicroUsd, costMicroUsd),
            );
          }
          if (sessionId) {
            loopBreaker.reconcileSpend(org.id, sessionId, reservedLoopMicroUsd, costMicroUsd);
          }

          const status: RequestStatus = streamFailed
            ? 'error'
            : downgraded
              ? 'downgraded'
              : failoverUsed
                ? 'failover'
                : 'ok';

          const requestLogId = telemetry.logRequest(db, {
            orgId: org.id,
            virtualKeyId: virtualKey.id,
            customerId: customerId ?? null,
            sessionId: sessionId ?? null,
            routeKey: resolvedRoute.routeKey,
            requestedModel: request.model,
            actualModel: finalModel,
            provider: finalProvider,
            statusCode: streamFailed ? 502 : 200,
            status,
            latencyMs,
            promptTokens,
            completionTokens,
            costMicroUsd,
            originalCostMicroUsd,
            savedMicroUsd,
            costEstimated,
            cacheHit: false,
            downgraded,
            failoverUsed,
            streamed: true,
            errorMessage: streamErrorMsg,
            requestHash,
            promptBody: serializedPrompt,
            responseBody: storeBodies ? accumulatedText : null,
          });

          if (!streamFailed && !downgraded && resolvedRoute.rule?.shadowEnabled) {
            shadowEvaluator.maybeSchedule({
              db,
              org,
              rule: resolvedRoute.rule,
              requestLogId,
              primaryModel: finalModel,
              primaryResponseText: accumulatedText,
              primaryCostMicroUsd: costMicroUsd,
              primaryLatencyMs: latencyMs,
              request,
              keyRing,
            });
          }
        },
      });

      return new Response(bodyStream, {
        status: 200,
        headers: buildSseHeaders(resHeaders),
      });
    }

    // 9b. Non-Streaming JSON Execution Path (with Failover)
    let completion: OpenAiChatCompletionResponse;
    let finalProvider = actualProvider;
    let finalModel = actualModel;
    let failoverUsed = false;

    try {
      completion = await adapters[actualProvider].complete({
        request,
        model: actualModel,
        apiKey: primaryKeyResult.apiKey,
        attemptIndex: 0,
      });
    } catch (primaryErr) {
      if (isRetryableError(primaryErr)) {
        const backup = await tryResolveFailover();
        if (backup) {
          try {
            completion = await adapters[backup.provider].complete({
              request,
              model: backup.model,
              apiKey: backup.apiKey,
              attemptIndex: 1,
            });
            finalProvider = backup.provider;
            finalModel = backup.model;
            failoverUsed = true;
          } catch (backupErr) {
            refundAll();
            const status = backupErr instanceof ProviderHttpError ? backupErr.status : 502;
            const msg = backupErr instanceof Error ? backupErr.message : 'Failover upstream failed';
            telemetry.logRequest(db, {
              orgId: org.id,
              virtualKeyId: virtualKey.id,
              customerId: customerId ?? null,
              sessionId: sessionId ?? null,
              routeKey: resolvedRoute.routeKey,
              requestedModel: request.model,
              actualModel: backup.model,
              provider: backup.provider,
              statusCode: status,
              status: 'error',
              latencyMs: Date.now() - startedAt,
              promptTokens: 0,
              completionTokens: 0,
              costMicroUsd: 0,
              originalCostMicroUsd: 0,
              savedMicroUsd: 0,
              costEstimated: false,
              cacheHit: false,
              downgraded,
              failoverUsed: true,
              streamed: false,
              errorMessage: msg,
              requestHash,
              promptBody: serializedPrompt,
              responseBody: null,
            });
            return c.json(
              { error: { message: msg, type: 'upstream_error' } },
              (status >= 400 && status < 600 ? status : 502) as 429 | 500 | 502 | 503,
            );
          }
        } else {
          refundAll();
          const status = primaryErr instanceof ProviderHttpError ? primaryErr.status : 502;
          const msg = primaryErr instanceof Error ? primaryErr.message : 'Upstream error';
          telemetry.logRequest(db, {
            orgId: org.id,
            virtualKeyId: virtualKey.id,
            customerId: customerId ?? null,
            sessionId: sessionId ?? null,
            routeKey: resolvedRoute.routeKey,
            requestedModel: request.model,
            actualModel,
            provider: actualProvider,
            statusCode: status,
            status: 'error',
            latencyMs: Date.now() - startedAt,
            promptTokens: 0,
            completionTokens: 0,
            costMicroUsd: 0,
            originalCostMicroUsd: 0,
            savedMicroUsd: 0,
            costEstimated: false,
            cacheHit: false,
            downgraded,
            failoverUsed: false,
            streamed: false,
            errorMessage: msg,
            requestHash,
            promptBody: serializedPrompt,
            responseBody: null,
          });
          return c.json(
            { error: { message: msg, type: 'upstream_error' } },
            (status >= 400 && status < 600 ? status : 502) as 429 | 500 | 502 | 503,
          );
        }
      } else {
        refundAll();
        const status = primaryErr instanceof ProviderHttpError ? primaryErr.status : 500;
        const msg = primaryErr instanceof Error ? primaryErr.message : 'Upstream error';
        telemetry.logRequest(db, {
          orgId: org.id,
          virtualKeyId: virtualKey.id,
          customerId: customerId ?? null,
          sessionId: sessionId ?? null,
          routeKey: resolvedRoute.routeKey,
          requestedModel: request.model,
          actualModel,
          provider: actualProvider,
          statusCode: status,
          status: 'error',
          latencyMs: Date.now() - startedAt,
          promptTokens: 0,
          completionTokens: 0,
          costMicroUsd: 0,
          originalCostMicroUsd: 0,
          savedMicroUsd: 0,
          costEstimated: false,
          cacheHit: false,
          downgraded,
          failoverUsed: false,
          streamed: false,
          errorMessage: msg,
          requestHash,
          promptBody: serializedPrompt,
          responseBody: null,
        });
        return c.json(
          { error: { message: msg, type: 'upstream_error' } },
          (status >= 400 && status < 600 ? status : 500) as 400 | 401 | 403 | 500 | 502,
        );
      }
    }

    const latencyMs = Date.now() - startedAt;
    const hasUsage =
      typeof completion.usage?.prompt_tokens === 'number' &&
      typeof completion.usage?.completion_tokens === 'number';
    const promptTokens = hasUsage ? completion.usage.prompt_tokens : tokenEst.promptTokens;
    const completionTokens = hasUsage
      ? completion.usage.completion_tokens
      : estimateTokensFromText(completion.choices[0]?.message.content ?? '');
    const costMicroUsd = calculateCostMicroUsd(finalModel, promptTokens, completionTokens);
    const originalCostMicroUsd = calculateCostMicroUsd(
      request.model,
      promptTokens,
      completionTokens,
    );
    const savedMicroUsd = Math.max(0, originalCostMicroUsd - costMicroUsd);

    const hasToolCalls = Boolean(completion.choices[0]?.message.tool_calls?.length);
    if (cacheKey && !failoverUsed && !hasToolCalls) {
      telemetry.track(cache.set(cacheKey, completion));
    }
    if (activeBudgetId) {
      telemetry.track(
        reconcileCustomerSpend(db, activeBudgetId, reservedBudgetMicroUsd, costMicroUsd),
      );
    }
    if (sessionId) {
      loopBreaker.reconcileSpend(org.id, sessionId, reservedLoopMicroUsd, costMicroUsd);
    }

    const status: RequestStatus = downgraded ? 'downgraded' : failoverUsed ? 'failover' : 'ok';

    const requestLogId = telemetry.logRequest(db, {
      orgId: org.id,
      virtualKeyId: virtualKey.id,
      customerId: customerId ?? null,
      sessionId: sessionId ?? null,
      routeKey: resolvedRoute.routeKey,
      requestedModel: request.model,
      actualModel: finalModel,
      provider: finalProvider,
      statusCode: 200,
      status,
      latencyMs,
      promptTokens,
      completionTokens,
      costMicroUsd,
      originalCostMicroUsd,
      savedMicroUsd,
      costEstimated: !hasUsage,
      cacheHit: false,
      downgraded,
      failoverUsed,
      streamed: false,
      errorMessage: null,
      requestHash,
      promptBody: serializedPrompt,
      responseBody: storeBodies ? JSON.stringify(completion) : null,
    });

    if (!downgraded && resolvedRoute.rule?.shadowEnabled) {
      shadowEvaluator.maybeSchedule({
        db,
        org,
        rule: resolvedRoute.rule,
        requestLogId,
        primaryModel: finalModel,
        primaryResponseText: completion.choices[0]?.message.content ?? '',
        primaryCostMicroUsd: costMicroUsd,
        primaryLatencyMs: latencyMs,
        request,
        keyRing,
      });
    }

    if (deps.onCompleted) {
      deps.onCompleted({
        orgId: org.id,
        requestLogId,
        routeKey: resolvedRoute.routeKey,
        requestedModel: request.model,
        actualModel: finalModel,
        provider: finalProvider,
        request,
        response: completion,
        latencyMs,
        costMicroUsd,
        keyRing,
      });
    }

    const resHeaders: Record<string, string> = {
      'x-gatesave-cache': 'MISS',
      'x-gatesave-request-id': requestId,
    };
    if (downgraded) {
      resHeaders['x-gatesave-downgraded'] = 'true';
      resHeaders['x-gatesave-original-model'] = sanitizeHeaderValue(request.model) ?? '';
    }
    if (failoverUsed) {
      resHeaders['x-gatesave-failover'] = 'true';
    }

    return c.json(completion, 200, resHeaders);
  });

  app.post('/v1/internal/org-cache-purge', async (c) => {
    let body: { orgId?: unknown; timestamp?: unknown };
    try {
      body = (await c.req.json()) as { orgId?: unknown; timestamp?: unknown };
    } catch {
      return c.json({ error: 'Invalid JSON' }, 400);
    }

    const orgId = typeof body.orgId === 'string' ? body.orgId.trim() : '';
    const ts = typeof body.timestamp === 'number' ? body.timestamp : Number(body.timestamp);
    const sig = c.req.header('x-gatesave-internal-auth')?.trim() ?? '';
    if (!orgId || !sig || !Number.isFinite(ts)) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - ts) > 60) {
      return c.json({ error: 'Expired internal auth token' }, 401);
    }

    const expected = crypto
      .createHmac('sha256', env.ENCRYPTION_KEY)
      .update(`purge:${orgId}:${ts}`)
      .digest('hex');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    const purgedCacheEntries = await cache.purgeOrg(orgId);
    loopBreaker.purgeOrg(orgId);
    return c.json({ ok: true, purgedCacheEntries });
  });

  app.notFound((c) => {
    return c.json(
      {
        error: {
          message: 'Not found. Proxy only serves /v1/* and /health.',
          type: 'not_found',
        },
      },
      404,
    );
  });

  return { app, telemetry, cache, loopBreaker, rateLimiter, shadowEvaluator };
}
