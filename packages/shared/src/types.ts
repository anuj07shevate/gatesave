import type { ProviderId } from './pricing.js';

export type RequestStatus =
  | 'ok'
  | 'cache_hit'
  | 'downgraded'
  | 'failover'
  | 'loop_halted'
  | 'budget_blocked'
  | 'error';

export interface OpenAiUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface OpenAiChatChoice {
  index: number;
  message: {
    role: 'assistant';
    content: string | null;
    tool_calls?: Array<{
      id: string;
      type: 'function';
      function: {
        name: string;
        arguments: string;
      };
    }>;
  };
  finish_reason: 'stop' | 'length' | 'tool_calls' | 'content_filter' | null;
}

export interface OpenAiChatCompletionResponse {
  id: string;
  object: 'chat.completion';
  created: number;
  model: string;
  choices: OpenAiChatChoice[];
  usage: OpenAiUsage;
}

export interface OpenAiStreamChunk {
  id: string;
  object: 'chat.completion.chunk';
  created: number;
  model: string;
  choices: Array<{
    index: number;
    delta: {
      role?: 'assistant';
      content?: string;
      tool_calls?: Array<{
        index: number;
        id?: string;
        type?: 'function';
        function?: {
          name?: string;
          arguments?: string;
        };
      }>;
    };
    finish_reason: 'stop' | 'length' | 'tool_calls' | null;
  }>;
  usage?: OpenAiUsage | null;
}

export interface SavingsRecommendation {
  routeKey: string;
  primaryModel: string;
  candidateModel: string;
  candidateProvider: ProviderId;
  sampleCount: number;
  avgParityScore: number;
  confidencePct: number;
  projectedMonthlySavingsMicroUsd: number;
  primaryMonthlySpendMicroUsd: number;
  candidateMonthlySpendMicroUsd: number;
  avgPrimaryLatencyMs: number;
  avgCandidateLatencyMs: number;
  alreadyApplied: boolean;
}
