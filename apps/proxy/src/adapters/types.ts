import type {
  ChatCompletionRequest,
  OpenAiChatCompletionResponse,
  OpenAiStreamChunk,
  ProviderId,
} from '@gatesave/shared';

export class ProviderHttpError extends Error {
  readonly status: number;
  readonly provider: ProviderId;
  readonly retryable: boolean;

  constructor(provider: ProviderId, status: number, message: string) {
    super(message);
    this.name = 'ProviderHttpError';
    this.provider = provider;
    this.status = status;
    this.retryable = status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
  }
}

export interface AdapterExecuteOptions {
  request: ChatCompletionRequest;
  model: string;
  apiKey: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  attemptIndex?: number;
}

export interface AdapterStreamResult {
  firstChunk: OpenAiStreamChunk;
  stream: AsyncIterable<OpenAiStreamChunk>;
}

export interface ProviderAdapter {
  readonly provider: ProviderId;
  complete(options: AdapterExecuteOptions): Promise<OpenAiChatCompletionResponse>;
  stream(options: AdapterExecuteOptions): Promise<AdapterStreamResult>;
}

export function extractTextContent(
  content: ChatCompletionRequest['messages'][number]['content'],
): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => part.text ?? '')
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

export function createTimeoutSignal(timeoutMs: number, externalSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!externalSignal) return timeoutSignal;
  return AbortSignal.any([externalSignal, timeoutSignal]);
}
