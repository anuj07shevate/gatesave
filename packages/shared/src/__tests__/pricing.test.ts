import { describe, expect, it } from 'vitest';
import {
  calculateCostMicroUsd,
  chatCompletionRequestSchema,
  estimateTokensFromText,
  formatMicroUsd,
  parseEnv,
  proxyEnvSchema,
  resolveDowngradeModel,
  upsertCustomerBudgetSchema,
} from '../index.js';

describe('pricing & micro-dollar math', () => {
  it('calculates exact integer micro-dollars without float drift', () => {
    // gpt-4o: $2.50 / 1M input (2,500,000), $10.00 / 1M output (10,000,000)
    // 1000 input tokens = 2,500 micro-dollars; 500 output tokens = 5,000 micro-dollars => 7,500
    expect(calculateCostMicroUsd('gpt-4o', 1000, 500)).toBe(7500);
    expect(Number.isInteger(calculateCostMicroUsd('gpt-4o', 123, 456))).toBe(true);
  });

  it('formats micro-dollars cleanly', () => {
    expect(formatMicroUsd(0)).toBe('$0.00');
    expect(formatMicroUsd(1_250_000)).toBe('$1.25');
    expect(formatMicroUsd(7_500, 4)).toBe('$0.0075');
  });

  it('estimates tokens ~4 chars per token', () => {
    expect(estimateTokensFromText('')).toBe(0);
    expect(estimateTokensFromText('hello world!')).toBe(3);
  });

  it('resolves default and overridden downgrade models', () => {
    expect(resolveDowngradeModel('gpt-4o')).toBe('gpt-4o-mini');
    expect(resolveDowngradeModel('gpt-4o', { 'gpt-4o': 'gpt-4.1-nano' })).toBe('gpt-4.1-nano');
    expect(resolveDowngradeModel('gpt-4o', { 'gpt-4o': 'gpt-4.1-nano' }, 'mock-mini')).toBe(
      'mock-mini',
    );
  });
});

describe('schemas & env validation', () => {
  it('validates OpenAI chat completion payloads', () => {
    const parsed = chatCompletionRequestSchema.parse({
      model: 'mock-pro',
      messages: [{ role: 'user', content: 'Hello' }],
    });
    expect(parsed.stream).toBe(false);
    expect(parsed.model).toBe('mock-pro');
  });

  it('fails clearly when required env vars are missing or too short', () => {
    expect(() =>
      parseEnv(proxyEnvSchema, { ENCRYPTION_KEY: 'short' }, 'proxy'),
    ).toThrow(/Invalid environment configuration/);
  });

  it('rejects budgets where soft monthly limit exceeds hard limit and rejects unsafe model chars', () => {
    expect(
      upsertCustomerBudgetSchema.safeParse({
        customerId: 'cust_1',
        monthlyLimitMicroUsd: 20_000_000,
        hardLimitMicroUsd: 10_000_000,
      }).success,
    ).toBe(false);

    expect(
      chatCompletionRequestSchema.safeParse({
        model: "gpt-4o\r\nX-Injected: 1",
        messages: [{ role: 'user', content: 'hi' }],
      }).success,
    ).toBe(false);
  });
});
