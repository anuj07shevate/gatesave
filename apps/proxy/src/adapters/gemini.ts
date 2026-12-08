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

interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
}

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

function mapGeminiFinishReason(reason?: string): 'stop' | 'length' | 'tool_calls' | null {
  if (!reason) return null;
  if (reason === 'MAX_TOKENS') return 'length';
  if (reason === 'SAFETY' || reason === 'RECITATION') return 'stop';
  return 'stop';
}

function toGeminiPayload(request: ChatCompletionRequest): Record<string, unknown> {
  const systemTexts: string[] = [];
  const contents: Array<{ role: 'user' | 'model'; parts: GeminiPart[] }> = [];

  for (const msg of request.messages) {
    if (msg.role === 'system' || msg.role === 'developer') {
      const txt = extractTextContent(msg.content);
      if (txt) systemTexts.push(txt);
      continue;
    }

    if (msg.role === 'tool') {
      let parsed: Record<string, unknown> = { result: extractTextContent(msg.content) };
      try {
        const json = JSON.parse(extractTextContent(msg.content)) as unknown;
        if (json && typeof json === 'object' && !Array.isArray(json)) {
          parsed = json as Record<string, unknown>;
        }
      } catch {
        // Keep string fallback
      }
      contents.push({
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: msg.name ?? msg.tool_call_id ?? 'tool_result',
              response: parsed,
            },
          },
        ],
      });
      continue;
    }

    if (msg.role === 'assistant' && msg.tool_calls && msg.tool_calls.length > 0) {
      const parts: GeminiPart[] = [];
      const text = extractTextContent(msg.content);
      if (text) parts.push({ text });
      for (const tc of msg.tool_calls) {
        let args: Record<string, unknown>;
        try {
          args = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
        } catch {
          args = {};
        }
        parts.push({ functionCall: { name: tc.function.name, args } });
      }
      contents.push({ role: 'model', parts });
      continue;
    }

    contents.push({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: extractTextContent(msg.content) }],
    });
  }

  const generationConfig: Record<string, unknown> = {};
  if (request.temperature !== undefined) generationConfig.temperature = request.temperature;
  if (request.max_tokens !== undefined) generationConfig.maxOutputTokens = request.max_tokens;
  if (request.top_p !== undefined) generationConfig.topP = request.top_p;
  if (request.stop !== undefined) {
    generationConfig.stopSequences = Array.isArray(request.stop) ? request.stop : [request.stop];
  }

  const payload: Record<string, unknown> = { contents };
  if (systemTexts.length > 0) {
    payload.systemInstruction = { parts: [{ text: systemTexts.join('\n\n') }] };
  }
  if (Object.keys(generationConfig).length > 0) {
    payload.generationConfig = generationConfig;
  }
  if (request.tools && request.tools.length > 0) {
    payload.tools = [
      {
        functionDeclarations: request.tools.map((t) => ({
          name: t.function.name,
          description: t.function.description ?? '',
          parameters: t.function.parameters ?? { type: 'object', properties: {} },
        })),
      },
    ];
  }

  return payload;
}

export class GeminiAdapter implements ProviderAdapter {
  readonly provider = 'gemini' as const;

  async complete(options: AdapterExecuteOptions): Promise<OpenAiChatCompletionResponse> {
    const signal = createTimeoutSignal(options.timeoutMs ?? 45_000, options.signal);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model)}:generateContent`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'x-goog-api-key': options.apiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify(toGeminiPayload(options.request)),
      signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new ProviderHttpError('gemini', res.status, `Gemini error ${res.status}: ${errText}`);
    }

    const data = (await res.json()) as GeminiResponse;
    const candidate = data.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const texts: string[] = [];
    const toolCalls: OpenAiToolCall[] = [];

    for (const part of parts) {
      if (part.text) texts.push(part.text);
      if (part.functionCall) {
        toolCalls.push({
          id: `call_${crypto.randomUUID().slice(0, 8)}`,
          type: 'function',
          function: {
            name: part.functionCall.name,
            arguments: JSON.stringify(part.functionCall.args ?? {}),
          },
        });
      }
    }

    const promptTokens = data.usageMetadata?.promptTokenCount ?? 0;
    const completionTokens = data.usageMetadata?.candidatesTokenCount ?? 0;

    return {
      id: `chatcmpl_${crypto.randomUUID()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: options.model,
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: texts.length > 0 ? texts.join('') : null,
            ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
          },
          finish_reason: toolCalls.length > 0 ? 'tool_calls' : mapGeminiFinishReason(candidate?.finishReason) ?? 'stop',
        },
      ],
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: data.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens,
      },
    };
  }

  async stream(options: AdapterExecuteOptions): Promise<AdapterStreamResult> {
    const signal = createTimeoutSignal(options.timeoutMs ?? 60_000, options.signal);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model)}:streamGenerateContent?alt=sse`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'x-goog-api-key': options.apiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify(toGeminiPayload(options.request)),
      signal,
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => res.statusText);
      throw new ProviderHttpError('gemini', res.status, `Gemini stream error ${res.status}: ${errText}`);
    }

    const rawBody = res.body;
    const chunkId = `chatcmpl_${crypto.randomUUID()}`;
    const created = Math.floor(Date.now() / 1000);
    const model = options.model;

    async function* generateChunks(): AsyncGenerator<OpenAiStreamChunk, void, unknown> {
      let emittedRole = false;
      for await (const evt of iterateSseEvents(rawBody)) {
        if (!evt.data || evt.data === '[DONE]') continue;
        const data = JSON.parse(evt.data) as GeminiResponse;
        const candidate = data.candidates?.[0];
        const parts = candidate?.content?.parts ?? [];
        const text = parts.map((p) => p.text ?? '').join('');
        const toolCalls = parts
          .filter((p) => Boolean(p.functionCall))
          .map((p, idx) => ({
            index: idx,
            id: `call_${crypto.randomUUID().slice(0, 8)}`,
            type: 'function' as const,
            function: {
              name: p.functionCall!.name,
              arguments: JSON.stringify(p.functionCall!.args ?? {}),
            },
          }));
        const finishReason =
          toolCalls.length > 0 ? 'tool_calls' : mapGeminiFinishReason(candidate?.finishReason);
        const usageMeta = data.usageMetadata;

        if (!emittedRole) {
          emittedRole = true;
          yield {
            id: chunkId,
            object: 'chat.completion.chunk',
            created,
            model,
            choices: [
              {
                index: 0,
                delta: {
                  role: 'assistant',
                  ...(text ? { content: text } : {}),
                  ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
                },
                finish_reason: finishReason,
              },
            ],
            ...(usageMeta
              ? {
                  usage: {
                    prompt_tokens: usageMeta.promptTokenCount ?? 0,
                    completion_tokens: usageMeta.candidatesTokenCount ?? 0,
                    total_tokens: usageMeta.totalTokenCount ?? 0,
                  },
                }
              : {}),
          };
          continue;
        }

        yield {
          id: chunkId,
          object: 'chat.completion.chunk',
          created,
          model,
          choices: [
            {
              index: 0,
              delta: {
                ...(text ? { content: text } : {}),
                ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
              },
              finish_reason: finishReason,
            },
          ],
          ...(usageMeta
            ? {
                usage: {
                  prompt_tokens: usageMeta.promptTokenCount ?? 0,
                  completion_tokens: usageMeta.candidatesTokenCount ?? 0,
                  total_tokens: usageMeta.totalTokenCount ?? 0,
                },
              }
            : {}),
        };
      }
    }

    const pulled = await pullFirstChunk(generateChunks());
    if (!pulled) {
      throw new ProviderHttpError('gemini', 502, 'Gemini stream ended before first chunk');
    }
    return { firstChunk: pulled.first, stream: pulled.rest };
  }
}
