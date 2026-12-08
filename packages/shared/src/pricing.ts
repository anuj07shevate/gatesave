// Single source of truth for all model names, provider mappings, and per-1M-token pricing.
// All prices are stored as integer micro-dollars (1 USD = 1,000,000 micro-dollars).
// Last verified: 2026-12-08

export type ProviderId = 'openai' | 'anthropic' | 'gemini' | 'mock';

export interface ModelPricing {
  model: string;
  provider: ProviderId;
  /** Integer micro-dollars per 1,000,000 prompt tokens */
  inputMicroUsdPer1M: number;
  /** Integer micro-dollars per 1,000,000 completion tokens */
  outputMicroUsdPer1M: number;
  contextWindow: number;
  tier: 'flagship' | 'standard' | 'mini';
}

export const MODEL_PRICING: Record<string, ModelPricing> = {
  // OpenAI
  'gpt-4o': {
    model: 'gpt-4o',
    provider: 'openai',
    inputMicroUsdPer1M: 2_500_000,
    outputMicroUsdPer1M: 10_000_000,
    contextWindow: 128_000,
    tier: 'flagship',
  },
  'gpt-4o-mini': {
    model: 'gpt-4o-mini',
    provider: 'openai',
    inputMicroUsdPer1M: 150_000,
    outputMicroUsdPer1M: 600_000,
    contextWindow: 128_000,
    tier: 'mini',
  },
  'gpt-4.1': {
    model: 'gpt-4.1',
    provider: 'openai',
    inputMicroUsdPer1M: 2_000_000,
    outputMicroUsdPer1M: 8_000_000,
    contextWindow: 1_000_000,
    tier: 'flagship',
  },
  'gpt-4.1-mini': {
    model: 'gpt-4.1-mini',
    provider: 'openai',
    inputMicroUsdPer1M: 400_000,
    outputMicroUsdPer1M: 1_600_000,
    contextWindow: 1_000_000,
    tier: 'standard',
  },
  'gpt-4.1-nano': {
    model: 'gpt-4.1-nano',
    provider: 'openai',
    inputMicroUsdPer1M: 100_000,
    outputMicroUsdPer1M: 400_000,
    contextWindow: 1_000_000,
    tier: 'mini',
  },
  'o3-mini': {
    model: 'o3-mini',
    provider: 'openai',
    inputMicroUsdPer1M: 1_100_000,
    outputMicroUsdPer1M: 4_400_000,
    contextWindow: 200_000,
    tier: 'standard',
  },

  // Anthropic
  'claude-opus-4-1': {
    model: 'claude-opus-4-1',
    provider: 'anthropic',
    inputMicroUsdPer1M: 15_000_000,
    outputMicroUsdPer1M: 75_000_000,
    contextWindow: 200_000,
    tier: 'flagship',
  },
  'claude-sonnet-4-5': {
    model: 'claude-sonnet-4-5',
    provider: 'anthropic',
    inputMicroUsdPer1M: 3_000_000,
    outputMicroUsdPer1M: 15_000_000,
    contextWindow: 200_000,
    tier: 'flagship',
  },
  'claude-haiku-4-5': {
    model: 'claude-haiku-4-5',
    provider: 'anthropic',
    inputMicroUsdPer1M: 800_000,
    outputMicroUsdPer1M: 4_000_000,
    contextWindow: 200_000,
    tier: 'mini',
  },

  // Google Gemini
  'gemini-2.5-pro': {
    model: 'gemini-2.5-pro',
    provider: 'gemini',
    inputMicroUsdPer1M: 1_250_000,
    outputMicroUsdPer1M: 10_000_000,
    contextWindow: 1_000_000,
    tier: 'flagship',
  },
  'gemini-2.5-flash': {
    model: 'gemini-2.5-flash',
    provider: 'gemini',
    inputMicroUsdPer1M: 150_000,
    outputMicroUsdPer1M: 600_000,
    contextWindow: 1_000_000,
    tier: 'mini',
  },
  'gemini-2.5-flash-lite': {
    model: 'gemini-2.5-flash-lite',
    provider: 'gemini',
    inputMicroUsdPer1M: 75_000,
    outputMicroUsdPer1M: 300_000,
    contextWindow: 1_000_000,
    tier: 'mini',
  },

  // Built-in Mock Provider (simulated billing tiers for zero-cost local dev and demos)
  'mock-pro': {
    model: 'mock-pro',
    provider: 'mock',
    inputMicroUsdPer1M: 5_000_000,
    outputMicroUsdPer1M: 15_000_000,
    contextWindow: 128_000,
    tier: 'flagship',
  },
  'mock-standard': {
    model: 'mock-standard',
    provider: 'mock',
    inputMicroUsdPer1M: 2_500_000,
    outputMicroUsdPer1M: 10_000_000,
    contextWindow: 128_000,
    tier: 'standard',
  },
  'mock-mini': {
    model: 'mock-mini',
    provider: 'mock',
    inputMicroUsdPer1M: 150_000,
    outputMicroUsdPer1M: 600_000,
    contextWindow: 128_000,
    tier: 'mini',
  },
  'mock-judge': {
    model: 'mock-judge',
    provider: 'mock',
    inputMicroUsdPer1M: 100_000,
    outputMicroUsdPer1M: 400_000,
    contextWindow: 128_000,
    tier: 'mini',
  },
};

export const DEFAULT_DOWNGRADE_MAP: Record<string, string> = {
  'gpt-4o': 'gpt-4o-mini',
  'gpt-4.1': 'gpt-4.1-mini',
  'gpt-4.1-mini': 'gpt-4.1-nano',
  'o3-mini': 'gpt-4o-mini',
  'claude-opus-4-1': 'claude-sonnet-4-5',
  'claude-sonnet-4-5': 'claude-haiku-4-5',
  'gemini-2.5-pro': 'gemini-2.5-flash',
  'gemini-2.5-flash': 'gemini-2.5-flash-lite',
  'mock-pro': 'mock-mini',
  'mock-standard': 'mock-mini',
};

export interface FailoverTarget {
  provider: ProviderId;
  model: string;
}

export const DEFAULT_FAILOVER_MAP: Record<string, FailoverTarget> = {
  'gpt-4o': { provider: 'anthropic', model: 'claude-sonnet-4-5' },
  'gpt-4o-mini': { provider: 'gemini', model: 'gemini-2.5-flash' },
  'gpt-4.1': { provider: 'anthropic', model: 'claude-sonnet-4-5' },
  'claude-sonnet-4-5': { provider: 'openai', model: 'gpt-4o' },
  'claude-haiku-4-5': { provider: 'openai', model: 'gpt-4o-mini' },
  'gemini-2.5-pro': { provider: 'openai', model: 'gpt-4o' },
  'gemini-2.5-flash': { provider: 'openai', model: 'gpt-4o-mini' },
  'mock-pro': { provider: 'mock', model: 'mock-standard' },
  'mock-standard': { provider: 'mock', model: 'mock-mini' },
  'mock-mini': { provider: 'mock', model: 'mock-standard' },
};

/**
 * Fallback pricing used only if an unknown custom model ID is passed.
 */
const FALLBACK_PRICING: ModelPricing = {
  model: 'unknown',
  provider: 'openai',
  inputMicroUsdPer1M: 2_500_000,
  outputMicroUsdPer1M: 10_000_000,
  contextWindow: 128_000,
  tier: 'standard',
};

export function getModelPricing(model: string): ModelPricing {
  const direct = MODEL_PRICING[model];
  if (direct) return direct;
  return { ...FALLBACK_PRICING, model };
}

export function inferProviderFromModel(model: string): ProviderId {
  const known = MODEL_PRICING[model];
  if (known) return known.provider;
  if (model.startsWith('claude-')) return 'anthropic';
  if (model.startsWith('gemini-')) return 'gemini';
  if (model.startsWith('mock-')) return 'mock';
  return 'openai';
}

export function resolveDowngradeModel(
  model: string,
  orgOverrides?: Record<string, string> | null,
  customerOverride?: string | null,
): string | null {
  let candidate: string | null;
  if (customerOverride && customerOverride !== model) {
    candidate = customerOverride;
  } else if (orgOverrides && orgOverrides[model] && orgOverrides[model] !== model) {
    candidate = orgOverrides[model] ?? null;
  } else {
    const fallback = DEFAULT_DOWNGRADE_MAP[model];
    candidate = fallback && fallback !== model ? fallback : null;
  }

  if (!candidate) return null;
  // Never "downgrade" to a model that is equal or more expensive
  const origCost = calculateCostMicroUsd(model, 1000, 1000);
  const candCost = calculateCostMicroUsd(candidate, 1000, 1000);
  return candCost < origCost ? candidate : null;
}

/**
 * Pure integer micro-dollar cost calculation (no float money arithmetic).
 * Uses BigInt for intermediate multiplication to guarantee exact integer rounding.
 */
export function calculateCostMicroUsd(
  model: string,
  promptTokens: number,
  completionTokens: number,
): number {
  const pricing = getModelPricing(model);
  const safePrompt = BigInt(Math.max(0, Math.trunc(promptTokens)));
  const safeCompletion = BigInt(Math.max(0, Math.trunc(completionTokens)));

  const inputMicro =
    (safePrompt * BigInt(pricing.inputMicroUsdPer1M) + 500_000n) / 1_000_000n;
  const outputMicro =
    (safeCompletion * BigInt(pricing.outputMicroUsdPer1M) + 500_000n) / 1_000_000n;

  return Number(inputMicro + outputMicro);
}

/**
 * Lightweight token estimator (~4 characters per token) for pre-flight budget checks
 * and stream fallback when upstream omits usage.
 */
export function estimateTokensFromText(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Formats integer micro-dollars into a USD string without floating-point money math.
 * 1,000,000 micro-dollars = $1.00.
 */
export function formatMicroUsd(microUsd: number, decimals: 2 | 4 = 2): string {
  const negative = microUsd < 0;
  const abs = Math.abs(Math.trunc(microUsd));
  const dollars = Math.floor(abs / 1_000_000);
  const remainder = abs % 1_000_000;

  let fractionStr: string;
  if (decimals === 4) {
    const tenThousandths = Math.floor((remainder + 50) / 100);
    if (tenThousandths >= 10_000) {
      return `${negative ? '-' : ''}$${dollars + 1}.0000`;
    }
    fractionStr = String(tenThousandths).padStart(4, '0');
  } else {
    const cents = Math.floor((remainder + 5_000) / 10_000);
    if (cents >= 100) {
      return `${negative ? '-' : ''}$${dollars + 1}.00`;
    }
    fractionStr = String(cents).padStart(2, '0');
  }

  return `${negative ? '-' : ''}$${dollars.toLocaleString('en-US')}.${fractionStr}`;
}
