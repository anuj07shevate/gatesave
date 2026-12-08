import type { ProviderId } from '@gatesave/shared';
import { AnthropicAdapter } from './anthropic.js';
import { GeminiAdapter } from './gemini.js';
import { MockAdapter } from './mock.js';
import { OpenAiAdapter } from './openai.js';
import type { ProviderAdapter } from './types.js';

export * from './types.js';
export * from './sse.js';
export { OpenAiAdapter } from './openai.js';
export { AnthropicAdapter } from './anthropic.js';
export { GeminiAdapter } from './gemini.js';
export { MockAdapter } from './mock.js';

export type AdapterRegistry = Record<ProviderId, ProviderAdapter>;

export function createDefaultAdapters(): AdapterRegistry {
  return {
    openai: new OpenAiAdapter(),
    anthropic: new AnthropicAdapter(),
    gemini: new GeminiAdapter(),
    mock: new MockAdapter(),
  };
}
