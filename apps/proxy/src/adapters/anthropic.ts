import crypto from 'node:crypto';
import type {
  ChatCompletionRequest,
  OpenAiChatCompletionResponse,
  OpenAiStreamChunk,
  OpenAiToolCall,
} from '@gatesave/shared';
import { iterateSseEvents, pullFirstChunk } from './sse.js';
import {
  createTimeoutSignal,
  extractTextContent,
  ProviderHttpError,
  type AdapterExecuteOptions,
  type AdapterStreamResult,
  type ProviderAdapter,
} from './types.js';

const ANTHROPIC_ENDPOINT = 'https://api.anthropic.com/v1/messages';

interface AnthropicContentBlock {
  type: 'text' | 'tool_use' | 'tool_result';
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string;
}

interface AnthropicResponse {
  id: string;
  model: string;
  content: AnthropicContentBlock[];
  stop_reason: 'end_turn' | 'max_tokens' | 'stop_sequence' | 'tool_use' | null;
  usage: {
    input_tokens: number;
    output_tokens: number;
  };
}

function mapStopReason(
  reason: string | null | undefined,
): 'stop' | 'length' | 'tool_calls' | null {
  if (!reason) return null;
  if (reason === 'max_tokens') return 'length';
  if (reason === 'tool_use') return 'tool_calls';
  return 'stop';
}

function toAnthropicPayload(
  request: ChatCompletionRequest,
  model: string,
  stream: boolean,
): Record<string, unknown> {
  const systemParts: string[] = [];
  const messages: Array<{ role: 'user' | 'assistant'; content: string | AnthropicContentBlock[] }> = [];

  for (const msg of request.messages) {
    if (msg.role === 'system' || msg.role === 'developer') {
      const txt = extractTextContent(msg.content);
      if (txt) systemParts.push(txt);
      continue;
    }

    if (msg.role === 'tool') {
      messages.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: msg.tool_call_id ?? 'tool_call',
            content: extractTextContent(msg.content),
          },
        ],
      });
      continue;
    }

    if (msg.role === 'assistant' && msg.tool_calls && msg.tool_calls.length > 0) {
      const blocks: AnthropicContentBlock[] = [];
      const text = extractTextContent(msg.content);
      if (text) blocks.push({ type: 'text', text });
      for (const tc of msg.tool_calls) {
        let parsedArgs: Record<string, unknown>;
        try {
          parsedArgs = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
        } catch {
          parsedArgs = { raw: tc.function.arguments };
        }
        blocks.push({
          type: 'tool_use',
          id: tc.id,
          name: tc.function.name,
          input: parsedArgs,
        });
      }
      messages.push({ role: 'assistant', content: blocks });
      continue;
    }

    messages.push({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: extractTextContent(msg.content),
    });
  }

  const payload: Record<string, unknown> = {
    model,
    max_tokens: request.max_tokens ?? 1024,
    messages,
    stream,
  };

  if (systemParts.length > 0) payload.system = systemParts.join('\n\n');
  if (request.temperature !== undefined) payload.temperature = request.temperature;
  if (request.top_p !== undefined) payload.top_p = request.top_p;
  if (request.stop !== undefined) {
    payload.stop_sequences = Array.isArray(request.stop) ? request.stop : [request.stop];
  }
  if (request.tools && request.tools.length > 0) {
    payload.tools = request.tools.map((t) => ({
      name: t.function.name,
      description: t.function.description ?? '',
      input_schema: t.function.parameters ?? { type: 'object', properties: {} },
    }));
  }
  if (request.tool_choice !== undefined) {
    if (request.tool_choice === 'auto') payload.tool_choice = { type: 'auto' };
    else if (request.tool_choice === 'required') payload.tool_choice = { type: 'any' };
    else if (typeof request.tool_choice === 'object') {
      payload.tool_choice = { type: 'tool', name: request.tool_choice.function.name };
    }
  }

  return payload;
}

export class AnthropicAdapter implements ProviderAdapter {
  readonly provider = 'anthropic' as const;

  async complete(options: AdapterExecuteOptions): Promise<OpenAiChatCompletionResponse> {
    const signal = createTimeoutSignal(options.timeoutMs ?? 45_000, options.signal);
    const res = await fetch(ANTHROPIC_ENDPOINT, {
      method: 'POST',
      headers: {
        'x-api-key': options.apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify(toAnthropicPayload(options.request, options.model, false)),
      signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new ProviderHttpError('anthropic', res.status, `Anthropic error ${res.status}: ${errText}`);
    }

    const data = (await res.json()) as AnthropicResponse;
    const textParts: string[] = [];
    const toolCalls: OpenAiToolCall[] = [];

    for (const block of data.content) {
      if (block.type === 'text' && block.text) {
        textParts.push(block.text);
      } else if (block.type === 'tool_use' && block.name) {
        toolCalls.push({
          id: block.id ?? `call_${crypto.randomUUID().slice(0, 8)}`,
          type: 'function',
          function: {
            name: block.name,
            arguments: JSON.stringify(block.input ?? {}),
          },
        });
      }
    }

    const promptTokens = data.usage?.input_tokens ?? 0;
    const completionTokens = data.usage?.output_tokens ?? 0;

    return {
      id: data.id || `chatcmpl_${crypto.randomUUID()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: options.model,
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: textParts.length > 0 ? textParts.join('') : null,
            ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
          },
          finish_reason: mapStopReason(data.stop_reason) ?? 'stop',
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
    const signal = createTimeoutSignal(options.timeoutMs ?? 60_000, options.signal);
    const res = await fetch(ANTHROPIC_ENDPOINT, {
      method: 'POST',
      headers: {
        'x-api-key': options.apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify(toAnthropicPayload(options.request, options.model, true)),
      signal,
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => res.statusText);
      throw new ProviderHttpError(
        'anthropic',
        res.status,
        `Anthropic stream error ${res.status}: ${errText}`,
      );
    }

    const rawBody = res.body;
    const chunkId = `chatcmpl_${crypto.randomUUID()}`;
    const created = Math.floor(Date.now() / 1000);
    const model = options.model;

    async function* generateChunks(): AsyncGenerator<OpenAiStreamChunk, void, unknown> {
      let inputTokens = 0;
      let outputTokens = 0;
      let toolIndex = -1;

      for await (const evt of iterateSseEvents(rawBody)) {
        if (!evt.data || evt.data === '[DONE]') continue;
        const payload = JSON.parse(evt.data) as {
          type?: string;
          error?: { message?: string };
          message?: { usage?: { input_tokens?: number } };
          content_block?: { type?: string; id?: string; name?: string };
          delta?: { type?: string; text?: string; partial_json?: string; stop_reason?: string };
          usage?: { output_tokens?: number };
        };

        const eventType = payload.type ?? evt.event;

        if (eventType === 'error') {
          throw new ProviderHttpError(
            'anthropic',
            502,
            payload.error?.message ?? 'Anthropic stream error event',
          );
        }

        if (eventType === 'message_start') {
          inputTokens = payload.message?.usage?.input_tokens ?? 0;
          yield {
            id: chunkId,
            object: 'chat.completion.chunk',
            created,
            model,
            choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }],
          };
        } else if (eventType === 'content_block_start' && payload.content_block?.type === 'tool_use') {
          toolIndex += 1;
          yield {
            id: chunkId,
            object: 'chat.completion.chunk',
            created,
            model,
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: toolIndex,
                      id: payload.content_block.id ?? `call_${toolIndex}`,
                      type: 'function',
                      function: {
                        name: payload.content_block.name ?? '',
                        arguments: '',
                      },
                    },
                  ],
                },
                finish_reason: null,
              },
            ],
          };
        } else if (eventType === 'content_block_delta') {
          if (payload.delta?.type === 'text_delta' && payload.delta.text !== undefined) {
            yield {
              id: chunkId,
              object: 'chat.completion.chunk',
              created,
              model,
              choices: [
                {
                  index: 0,
                  delta: { content: payload.delta.text },
                  finish_reason: null,
                },
              ],
            };
          } else if (
            payload.delta?.type === 'input_json_delta' &&
            payload.delta.partial_json !== undefined
          ) {
            yield {
              id: chunkId,
              object: 'chat.completion.chunk',
              created,
              model,
              choices: [
                {
                  index: 0,
                  delta: {
                    tool_calls: [
                      {
                        index: Math.max(0, toolIndex),
                        function: { arguments: payload.delta.partial_json },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            };
          }
        } else if (eventType === 'message_delta') {
          outputTokens = payload.usage?.output_tokens ?? outputTokens;
          yield {
            id: chunkId,
            object: 'chat.completion.chunk',
            created,
            model,
            choices: [
              {
                index: 0,
                delta: {},
                finish_reason: mapStopReason(payload.delta?.stop_reason) ?? 'stop',
              },
            ],
            usage: {
              prompt_tokens: inputTokens,
              completion_tokens: outputTokens,
              total_tokens: inputTokens + outputTokens,
            },
          };
        }
      }
    }

    const pulled = await pullFirstChunk(generateChunks());
    if (!pulled) {
      throw new ProviderHttpError('anthropic', 502, 'Anthropic stream ended before first chunk');
    }
    return { firstChunk: pulled.first, stream: pulled.rest };
  }
}
