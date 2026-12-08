import crypto from 'node:crypto';
import {
  shadowEvals,
  type GateSaveDb,
  type KeyRing,
  type Organization,
  type RoutingRule,
} from '@gatesave/db';
import {
  calculateCostMicroUsd,
  inferProviderFromModel,
  type ChatCompletionRequest,
  type ProviderId,
} from '@gatesave/shared';
import type { AdapterRegistry } from '../adapters/index.js';
import { resolveProviderApiKey } from './auth.js';

export const SHADOW_JUDGE_RUBRIC_PROMPT = [
  'GATESAVE_SHADOW_JUDGE_V1',
  'You are an automated LLM evaluation judge scoring response parity on a 0-100 scale.',
  'Rubric (100 points total):',
  '1. Semantic correctness & factual alignment with Primary Response (40 pts)',
  '2. Instruction & constraint adherence (25 pts)',
  '3. Completeness & absence of hallucinations/omissions (20 pts)',
  '4. Formatting & tool-call compatibility (15 pts)',
  'Respond ONLY with strict JSON: {"score": <integer 0-100>, "reason": "<one sentence>"}',
].join('\n');

export function shouldSampleShadow(
  sampleRatePct: number,
  randomFn: () => number = Math.random,
): boolean {
  if (sampleRatePct <= 0) return false;
  if (sampleRatePct >= 100) return true;
  return randomFn() * 100 < sampleRatePct;
}

/**
 * Selects a judge model that is guaranteed to differ from candidateModel.
 */
export function selectJudgeModel(
  primaryModel: string,
  candidateModel: string,
  configuredJudge?: string | null,
): string {
  if (configuredJudge && configuredJudge.trim() && configuredJudge !== candidateModel) {
    return configuredJudge.trim();
  }

  const candidateProvider = inferProviderFromModel(candidateModel);
  if (candidateProvider === 'mock') {
    return candidateModel === 'mock-judge' ? 'mock-standard' : 'mock-judge';
  }

  const fallbacks = [
    'gpt-4o-mini',
    'claude-haiku-4-5',
    'gemini-2.5-flash',
    primaryModel,
    'mock-judge',
  ];
  for (const choice of fallbacks) {
    if (choice !== candidateModel) {
      return choice;
    }
  }
  return 'mock-judge';
}

export function parseJudgeResult(rawText: string): { score: number; reason: string } {
  const cleaned = rawText.trim();
  try {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      const parsed = JSON.parse(cleaned.slice(start, end + 1)) as {
        score?: unknown;
        reason?: unknown;
      };
      const rawScore = typeof parsed.score === 'number' ? parsed.score : Number(parsed.score);
      if (Number.isFinite(rawScore)) {
        const clamped = Math.max(0, Math.min(100, Math.round(rawScore)));
        const reason =
          typeof parsed.reason === 'string' && parsed.reason.trim()
            ? parsed.reason.trim().slice(0, 300)
            : 'Scored via automated parity rubric.';
        return { score: clamped, reason };
      }
    }
  } catch {
    // Fallback below
  }

  const match = /\b(100|[1-9]?\d)\b/.exec(cleaned);
  const fallbackScore = match ? Math.max(0, Math.min(100, Number.parseInt(match[1]!, 10))) : 75;
  return {
    score: fallbackScore,
    reason: 'Parsed numeric parity score from judge output.',
  };
}

export interface ShadowEvalJob {
  db: GateSaveDb;
  org: Organization;
  rule: RoutingRule;
  requestLogId: string;
  primaryModel: string;
  primaryResponseText: string;
  primaryCostMicroUsd: number;
  primaryLatencyMs: number;
  request: ChatCompletionRequest;
  keyRing: KeyRing;
}

/**
 * Bounded-concurrency fire-and-forget shadow replay & judge queue.
 * Never blocks or throws into the live proxy response path.
 */
export class ShadowEvaluator {
  private readonly concurrency: number;
  private readonly maxQueueSize: number;
  private readonly queue: Array<() => Promise<void>> = [];
  private activeCount = 0;
  private readonly inflight = new Set<Promise<void>>();
  private readonly adapters: AdapterRegistry;
  private readonly randomFn: () => number;

  constructor(options: {
    adapters: AdapterRegistry;
    concurrency?: number;
    maxQueueSize?: number;
    randomFn?: () => number;
  }) {
    this.adapters = options.adapters;
    this.concurrency = Math.max(1, options.concurrency ?? 4);
    this.maxQueueSize = Math.max(10, options.maxQueueSize ?? 200);
    this.randomFn = options.randomFn ?? Math.random;
  }

  maybeSchedule(job: ShadowEvalJob): boolean {
    if (!job.rule.shadowEnabled || !job.rule.shadowCandidateModel) {
      return false;
    }
    if (!shouldSampleShadow(job.rule.shadowSampleRatePct, this.randomFn)) {
      return false;
    }
    if (this.queue.length >= this.maxQueueSize) {
      return false;
    }

    this.queue.push(() => this.executeEval(job));
    this.drain();
    return true;
  }

  private drain(): void {
    while (this.activeCount < this.concurrency && this.queue.length > 0) {
      const task = this.queue.shift();
      if (!task) break;
      this.activeCount += 1;
      const run = task()
        .catch(() => {
          // Shadow eval failures are isolated and never affect live traffic
        })
        .finally(() => {
          this.activeCount -= 1;
          this.inflight.delete(run);
          this.drain();
        });
      this.inflight.add(run);
    }
  }

  private async executeEval(job: ShadowEvalJob): Promise<void> {
    const candidateModel = job.rule.shadowCandidateModel;
    if (!candidateModel) return;

    const candidateProvider: ProviderId =
      job.rule.shadowCandidateProvider ?? inferProviderFromModel(candidateModel);

    const candidateKeyRes = await resolveProviderApiKey({
      db: job.db,
      org: job.org,
      provider: candidateProvider,
      keyRing: job.keyRing,
    });
    if (!candidateKeyRes.ok) return;

    const sanitizedRequest: ChatCompletionRequest = {
      ...job.request,
      stream: false,
      gatesave: undefined,
    };

    const candidateStart = Date.now();
    const candidateResponse = await this.adapters[candidateProvider].complete({
      request: sanitizedRequest,
      model: candidateModel,
      apiKey: candidateKeyRes.apiKey,
      timeoutMs: 30_000,
    });
    const candidateLatencyMs = Date.now() - candidateStart;

    const candidateText = candidateResponse.choices[0]?.message.content ?? '';
    const candidateCostMicroUsd = calculateCostMicroUsd(
      candidateModel,
      candidateResponse.usage?.prompt_tokens ?? 0,
      candidateResponse.usage?.completion_tokens ?? 0,
    );

    // Choose judge model distinct from candidateModel (never silently leak prompts to an unconfigured external provider)
    let judgeModel = selectJudgeModel(job.primaryModel, candidateModel, job.rule.judgeModel);
    let judgeProvider = inferProviderFromModel(judgeModel);
    let judgeKeyRes =
      judgeProvider === 'mock' || judgeModel === job.rule.judgeModel
        ? await resolveProviderApiKey({
            db: job.db,
            org: job.org,
            provider: judgeProvider,
            keyRing: job.keyRing,
          })
        : ({ ok: false, status: 400, message: 'Skipped external judge' } as const);

    if (!judgeKeyRes.ok) {
      if (job.org.isDemo || candidateProvider === 'mock') {
        judgeModel = candidateModel === 'mock-judge' ? 'mock-standard' : 'mock-judge';
        judgeProvider = 'mock';
        judgeKeyRes = { ok: true, apiKey: 'mock-internal-key' };
      } else {
        return;
      }
    }

    if (judgeModel === candidateModel) {
      throw new Error('Judge model invariant violated: judgeModel must differ from candidateModel');
    }

    const userPromptPreview = JSON.stringify(job.request.messages).slice(0, 1200);
    const judgeRequest: ChatCompletionRequest = {
      model: judgeModel,
      temperature: 0,
      max_tokens: 180,
      stream: false,
      messages: [
        { role: 'system', content: SHADOW_JUDGE_RUBRIC_PROMPT },
        {
          role: 'user',
          content: [
            `Original Input: ${userPromptPreview}`,
            `Primary (${job.primaryModel}) Response: ${job.primaryResponseText.slice(0, 1500)}`,
            `Candidate (${candidateModel}) Response: ${candidateText.slice(0, 1500)}`,
          ].join('\n\n'),
        },
      ],
    };

    const judgeResponse = await this.adapters[judgeProvider].complete({
      request: judgeRequest,
      model: judgeModel,
      apiKey: judgeKeyRes.apiKey,
      timeoutMs: 25_000,
    });

    const judgeRaw = judgeResponse.choices[0]?.message.content ?? '';
    const { score, reason } = parseJudgeResult(judgeRaw);

    await job.db.insert(shadowEvals).values({
      id: `eval_${crypto.randomBytes(10).toString('hex')}`,
      orgId: job.org.id,
      routingRuleId: job.rule.id,
      requestLogId: job.requestLogId,
      routeKey: job.rule.routeKey,
      primaryModel: job.primaryModel,
      candidateModel,
      judgeModel,
      parityScore: score,
      primaryCostMicroUsd: job.primaryCostMicroUsd,
      candidateCostMicroUsd,
      primaryLatencyMs: job.primaryLatencyMs,
      candidateLatencyMs,
      judgeReason: reason,
      createdAt: new Date(),
    });
  }

  async flush(): Promise<void> {
    while (this.queue.length > 0 || this.inflight.size > 0) {
      this.drain();
      if (this.inflight.size > 0) {
        await Promise.all(Array.from(this.inflight));
      }
    }
  }
}
