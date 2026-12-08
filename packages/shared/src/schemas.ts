import { z } from 'zod';

export const providerSchema = z.enum(['openai', 'anthropic', 'gemini', 'mock']);

export const openAiToolCallSchema = z.object({
  id: z.string(),
  type: z.literal('function'),
  function: z.object({
    name: z.string(),
    arguments: z.string(),
  }),
});

export const openAiMessageSchema = z.object({
  role: z.enum(['system', 'developer', 'user', 'assistant', 'tool']),
  content: z
    .union([
      z.string(),
      z.array(
        z.object({
          type: z.string(),
          text: z.string().optional(),
        }),
      ),
      z.null(),
    ])
    .optional(),
  name: z.string().optional(),
  tool_calls: z.array(openAiToolCallSchema).optional(),
  tool_call_id: z.string().optional(),
});

export const openAiToolSchema = z.object({
  type: z.literal('function'),
  function: z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    parameters: z.record(z.string(), z.unknown()).optional(),
  }),
});

export const chatCompletionRequestSchema = z.object({
  model: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9._:/-]+$/, 'Model contains unsupported characters'),
  messages: z.array(openAiMessageSchema).min(1),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().positive().max(1_000_000).optional(),
  top_p: z.number().min(0).max(1).optional(),
  stream: z.boolean().optional().default(false),
  tools: z.array(openAiToolSchema).optional(),
  tool_choice: z
    .union([
      z.enum(['none', 'auto', 'required']),
      z.object({
        type: z.literal('function'),
        function: z.object({ name: z.string() }),
      }),
    ])
    .optional(),
  stop: z.union([z.string(), z.array(z.string())]).optional(),
  user: z.string().optional(),
  // Optional GateSave extensions (never required)
  gatesave: z
    .object({
      cache: z.boolean().optional(),
      route_key: z.string().optional(),
      mock_latency_ms: z.number().int().min(0).max(30_000).optional(),
      mock_error_status: z.union([z.literal(429), z.literal(500), z.literal(503)]).optional(),
      mock_failover_test: z.boolean().optional(),
    })
    .optional(),
});

export type ChatCompletionRequest = z.infer<typeof chatCompletionRequestSchema>;
export type OpenAiMessage = z.infer<typeof openAiMessageSchema>;
export type OpenAiTool = z.infer<typeof openAiToolSchema>;
export type OpenAiToolCall = z.infer<typeof openAiToolCallSchema>;

// Dashboard / Web API Schemas
export const loginSchema = z.object({
  email: z.email(),
  password: z.string().min(8).max(128),
});

export const signupSchema = z.object({
  name: z.string().min(2).max(80),
  orgName: z.string().min(2).max(80),
  email: z.email(),
  password: z.string().min(8).max(128),
});

export const createVirtualKeySchema = z.object({
  name: z.string().min(1).max(64),
  rateLimitRpm: z.number().int().min(1).max(10_000).default(60),
});

export const upsertProviderKeySchema = z.object({
  provider: providerSchema,
  label: z.string().min(1).max(64),
  apiKey: z.string().min(4).max(512),
});

export const upsertCustomerBudgetSchema = z
  .object({
    customerId: z.string().min(1).max(128),
    monthlyLimitMicroUsd: z.number().int().nonnegative(),
    hardLimitMicroUsd: z.number().int().nonnegative(),
    downgradeModel: z.string().min(1).max(64).nullable().optional(),
  })
  .refine((d) => d.hardLimitMicroUsd >= d.monthlyLimitMicroUsd, {
    message: 'Hard limit must be greater than or equal to the soft monthly limit',
    path: ['hardLimitMicroUsd'],
  });

export const createRoutingRuleSchema = z.object({
  name: z.string().min(1).max(80),
  routeKey: z.string().min(1).max(80),
  sourceModel: z.string().min(1).max(80),
  targetProvider: providerSchema,
  targetModel: z.string().min(1).max(80),
  shadowEnabled: z.boolean().default(false),
  shadowSampleRatePct: z.number().int().min(0).max(100).default(10),
  shadowCandidateProvider: providerSchema.nullable().optional(),
  shadowCandidateModel: z.string().min(1).max(80).nullable().optional(),
  judgeModel: z.string().min(1).max(80).nullable().optional(),
});

export const applyRouteSwitchSchema = z.object({
  routeKey: z.string().min(1).max(80),
  primaryModel: z.string().min(1).max(80),
  candidateModel: z.string().min(1).max(80),
});

export const updateOrgSettingsSchema = z.object({
  storeBodies: z.boolean().optional(),
  loopMaxRepeats: z.number().int().min(2).max(100).optional(),
  loopWindowSeconds: z.number().int().min(5).max(3600).optional(),
  loopSessionCapMicroUsd: z.number().int().min(10_000).max(100_000_000).optional(),
  downgradeMap: z.record(z.string(), z.string()).optional(),
});
