import type {
  ChatCompletionRequest,
  OpenAiChatCompletionResponse,
  OpenAiStreamChunk,
} from '@gatesave/shared';
import { iterateSseEvents, pullFirstChunk } from './sse.js';
import {
  createTimeoutSignal,
  ProviderHttpError,
  type AdapterExecuteOptions,
  type AdapterStreamResult,
  type ProviderAdapter,
} from './types.js';

const OPENAI_ENDPOINT = 'https://api.openai.com/v1/chat/completions';

function buildOpenAiBody(
  request: ChatCompletionRequest,
  model: string,
  stream: boolean,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model,
    messages: request.messages,
    stream,
  };
  if (request.temperature !== undefined) body.temperature = request.temperature;
  if (request.max_tokens !== undefined) body.max_tokens = request.max_tokens;
  if (request.top_p !== undefined) body.top_p = request.top_p;
  if (request.tools !== undefined) body.tools = request.tools;
  if (request.tool_choice !== undefined) body.tool_choice = request.tool_choice;
  if (request.stop !== undefined) body.stop = request.stop;
  if (request.user !== undefined) body.user = request.user;
  if (stream) {
    body.stream_options = { include_usage: true };
  }
  return body;
}

export class OpenAiAdapter implements ProviderAdapter {
  readonly provider = 'openai' as const;

  async complete(options: AdapterExecuteOptions): Promise<OpenAiChatCompletionResponse> {
    const signal = createTimeoutSignal(options.timeoutMs ?? 45_000, options.signal);
    const res = await fetch(OPENAI_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildOpenAiBody(options.request, options.model, false)),
      signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new ProviderHttpError('openai', res.status, `OpenAI error ${res.status}: ${errText}`);
    }

    return (await res.json()) as OpenAiChatCompletionResponse;
  }

  async stream(options: AdapterExecuteOptions): Promise<AdapterStreamResult> {
    const signal = createTimeoutSignal(options.timeoutMs ?? 60_000, options.signal);
    const res = await fetch(OPENAI_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildOpenAiBody(options.request, options.model, true)),
      signal,
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => res.statusText);
      throw new ProviderHttpError('openai', res.status, `OpenAI stream error ${res.status}: ${errText}`);
    }

    const rawBody = res.body;
    async function* generateChunks(): AsyncGenerator<OpenAiStreamChunk, void, unknown> {
      for await (const evt of iterateSseEvents(rawBody)) {
        if (evt.data === '[DONE]') return;
        const parsed = JSON.parse(evt.data) as OpenAiStreamChunk;
        yield parsed;
      }
    }

    const pulled = await pullFirstChunk(generateChunks());
    if (!pulled) {
      throw new ProviderHttpError('openai', 502, 'OpenAI stream ended before emitting any chunks');
    }

    return { firstChunk: pulled.first, stream: pulled.rest };
  }
}
