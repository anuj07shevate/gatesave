import type { ProviderId } from './pricing.js';
import type { SavingsRecommendation } from './types.js';

export const MIN_SHADOW_SAMPLES = 30;

/**
 * Computes statistical confidence (0-99%) from sample count and parity scores.
 * Uses sample size saturation around 30+ samples penalized by sample standard deviation.
 */
export function computeShadowConfidencePct(scores: number[]): number {
  const n = scores.length;
  if (n === 0) return 0;

  const mean = scores.reduce((acc, s) => acc + s, 0) / n;
  const variance =
    scores.reduce((acc, s) => {
      const diff = s - mean;
      return acc + diff * diff;
    }, 0) / n;
  const stdDev = Math.sqrt(variance);

  // Sample coverage ramps toward 1.0 as n approaches 30+
  const sampleFactor = Math.min(1, n / MIN_SHADOW_SAMPLES);
  // Tight agreement (low stdDev) yields high confidence
  const consistencyFactor = Math.max(0.4, 1 - stdDev / 50);
  const raw = Math.round(sampleFactor * consistencyFactor * 99);
  return Math.max(1, Math.min(99, raw));
}

/**
 * Projects monthly spend in integer micro-dollars from observed traffic volume.
 */
export function projectMonthlySpendMicroUsd(params: {
  observedRequests: number;
  windowDays: number;
  avgCostMicroUsd: number;
}): number {
  const safeDays = Math.max(1, Math.trunc(params.windowDays));
  const safeReqs = Math.max(0, Math.trunc(params.observedRequests));
  const safeAvgCost = Math.max(0, Math.trunc(params.avgCostMicroUsd));

  const projectedMonthlyReqs = (BigInt(safeReqs) * 30n) / BigInt(safeDays);
  return Number(projectedMonthlyReqs * BigInt(safeAvgCost));
}

export interface ShadowGroupInput {
  routeKey: string;
  primaryModel: string;
  candidateModel: string;
  candidateProvider: ProviderId;
  scores: number[];
  primaryCostsMicroUsd: number[];
  candidateCostsMicroUsd: number[];
  primaryLatenciesMs: number[];
  candidateLatenciesMs: number[];
  observedMonthlySourceRequests: number;
  alreadyApplied: boolean;
}

/**
 * Aggregates shadow evaluation samples into a 1-Click Savings recommendation.
 * Returns null if sample count < MIN_SHADOW_SAMPLES (30) or if projected savings <= 0.
 */
export function buildSavingsRecommendation(
  input: ShadowGroupInput,
): SavingsRecommendation | null {
  const sampleCount = input.scores.length;
  if (sampleCount < MIN_SHADOW_SAMPLES) {
    return null;
  }

  const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0);
  const avgParityScore = Math.round(sum(input.scores) / sampleCount);
  const avgPrimaryCost = Math.round(sum(input.primaryCostsMicroUsd) / sampleCount);
  const avgCandidateCost = Math.round(sum(input.candidateCostsMicroUsd) / sampleCount);
  const avgPrimaryLatencyMs = Math.round(sum(input.primaryLatenciesMs) / sampleCount);
  const avgCandidateLatencyMs = Math.round(sum(input.candidateLatenciesMs) / sampleCount);

  const effectiveMonthlyReqs = Math.max(sampleCount, Math.trunc(input.observedMonthlySourceRequests));
  const primaryMonthlySpendMicroUsd = Number(BigInt(effectiveMonthlyReqs) * BigInt(avgPrimaryCost));
  const candidateMonthlySpendMicroUsd = Number(
    BigInt(effectiveMonthlyReqs) * BigInt(avgCandidateCost),
  );
  const projectedMonthlySavingsMicroUsd = Math.max(
    0,
    primaryMonthlySpendMicroUsd - candidateMonthlySpendMicroUsd,
  );

  if (projectedMonthlySavingsMicroUsd <= 0) {
    return null;
  }

  return {
    routeKey: input.routeKey,
    primaryModel: input.primaryModel,
    candidateModel: input.candidateModel,
    candidateProvider: input.candidateProvider,
    sampleCount,
    avgParityScore,
    confidencePct: computeShadowConfidencePct(input.scores),
    projectedMonthlySavingsMicroUsd,
    primaryMonthlySpendMicroUsd,
    candidateMonthlySpendMicroUsd,
    avgPrimaryLatencyMs,
    avgCandidateLatencyMs,
    alreadyApplied: input.alreadyApplied,
  };
}
