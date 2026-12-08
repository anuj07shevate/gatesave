import crypto from 'node:crypto';
import {
  estimateTokensFromText,
  type ChatCompletionRequest,
  type OpenAiChatCompletionResponse,
  type OpenAiStreamChunk,
} from '@gatesave/shared';
import { pullFirstChunk } from './sse.js';
import {
  extractTextContent,
  ProviderHttpError,
  type AdapterExecuteOptions,
  type AdapterStreamResult,
  type ProviderAdapter,
} from './types.js';

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (signal) {
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function defaultMockLatency(model: string): number {
  if (model === 'mock-mini' || model === 'mock-judge') return 12;
  if (model === 'mock-standard') return 25;
  return 40;
}

function buildDeterministicReply(request: ChatCompletionRequest, model: string): string {
  const firstSystem = request.messages.find((m) => m.role === 'system');
  const systemText = firstSystem ? extractTextContent(firstSystem.content) : '';
  if (systemText.includes('GATESAVE_SHADOW_JUDGE_V1')) {
    const userMsg = request.messages.find((m) => m.role === 'user');
    const userText = userMsg ? extractTextContent(userMsg.content) : '';
    const digest = crypto.createHash('sha256').update(userText).digest();
    // Deterministic high-parity score 86..96 for mock shadow evals
    const score = 86 + ((digest[0] ?? 6) % 11);
    return JSON.stringify({
      score,
      reason: `Mock rubric parity evaluation (${model}): semantic intent, structure, and tool compatibility aligned.`,
    });
  }

  const promptText = request.messages.map((m) => extractTextContent(m.content)).join(' ').trim();
  const digest = crypto
    .createHash('sha256')
    .update(`${model}:${promptText}`)
    .digest('hex')
    .slice(0, 8);
  const preview = promptText.slice(0, 80).replace(/\s+/g, ' ');

  if (request.tools && request.tools.length > 0) {
    return `[${model}:${digest}] Analyzed tool definitions (${request.tools.length}) for prompt "${preview}". Ready to execute next action.`;
  }

  return `[${model}:${digest}] Deterministic mock completion for "${preview}". Latency and cost metrics tracked via GateSave.`;
}

export class MockAdapter implements ProviderAdapter {
  readonly provider = 'mock' as const;

  private maybeInjectError(options: AdapterExecuteOptions): void {
    const gs = options.request.gatesave;
    const attempt = options.attemptIndex ?? 0;

    if (gs?.mock_failover_test && attempt === 0) {
      throw new ProviderHttpError('mock', 503, 'Simulated primary upstream 503 for failover test');
    }

    if (gs?.mock_error_status && attempt === 0) {
      throw new ProviderHttpError(
        'mock',
        gs.mock_error_status,
        `Simulated upstream HTTP ${gs.mock_error_status} from mock provider`,
      );
    }
  }

  async complete(options: AdapterExecuteOptions): Promise<OpenAiChatCompletionResponse> {
    const latencyMs =
      options.request.gatesave?.mock_latency_ms ?? defaultMockLatency(options.model);
    await sleep(latencyMs, options.signal);
    this.maybeInjectError(options);

    const promptText = options.request.messages
      .map((m) => extractTextContent(m.content))
      .join('\n');
    const content = buildDeterministicReply(options.request, options.model);
    const promptTokens = estimateTokensFromText(promptText);
    const maxTokens = options.request.max_tokens ?? 256;
    const completionTokens = Math.min(maxTokens, estimateTokensFromText(content));

    return {
      id: `chatcmpl_mock_${crypto.randomBytes(6).toString('hex')}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: options.model,
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content,
          },
          finish_reason: 'stop',
        },
      ],
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: promptTokens + completionTokens,
      },
    };
  }

  async stream(options: AdapterExecuteOptions): Promise<AdapterStreamResult> {
    const latencyMs =
      options.request.gatesave?.mock_latency_ms ?? defaultMockLatency(options.model);
    await sleep(latencyMs, options.signal);
    this.maybeInjectError(options);

    const promptText = options.request.messages
      .map((m) => extractTextContent(m.content))
      .join('\n');
    const fullText = buildDeterministicReply(options.request, options.model);
    const promptTokens = estimateTokensFromText(promptText);
    const completionTokens = estimateTokensFromText(fullText);
    const chunkId = `chatcmpl_mock_${crypto.randomBytes(6).toString('hex')}`;
    const created = Math.floor(Date.now() / 1000);
    const model = options.model;
    const words = fullText.split(' ');

    async function* generateChunks(): AsyncGenerator<OpenAiStreamChunk, void, unknown> {
      yield {
        id: chunkId,
        object: 'chat.completion.chunk',
        created,
        model,
        choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }],
      };

      for (let i = 0; i < words.length; i += 1) {
        await sleep(5, options.signal);
        const piece = i === words.length - 1 ? words[i]! : `${words[i]!} `;
        yield {
          id: chunkId,
          object: 'chat.completion.chunk',
          created,
          model,
          choices: [{ index: 0, delta: { content: piece }, finish_reason: null }],
        };
      }

      yield {
        id: chunkId,
        object: 'chat.completion.chunk',
        created,
        model,
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: {
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          total_tokens: promptTokens + completionTokens,
        },
      };
    }

    const pulled = await pullFirstChunk(generateChunks());
    if (!pulled) {
      throw new ProviderHttpError('mock', 500, 'Mock stream failed to produce first chunk');
    }
    return { firstChunk: pulled.first, stream: pulled.rest };
  }
}
