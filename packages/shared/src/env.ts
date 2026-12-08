import { z } from 'zod';

export const dbEnvSchema = z.object({
  DATABASE_URL: z.string().min(1).default('file:./dev.db'),
  DATABASE_AUTH_TOKEN: z.string().optional(),
});

export const proxyEnvSchema = dbEnvSchema.extend({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PROXY_PORT: z.coerce.number().int().positive().default(4000),
  ALLOWED_ORIGIN: z.string().default('http://localhost:3000'),
  ENCRYPTION_KEY: z
    .string()
    .min(32, 'ENCRYPTION_KEY must be at least 32 characters (64 hex chars recommended)'),
  ENCRYPTION_KEY_VERSION: z.coerce.number().int().positive().default(1),
  ENCRYPTION_PREVIOUS_KEYS: z.string().optional(),
  REDIS_URL: z.string().optional(),
  ENABLE_SEMANTIC_CACHE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  SHADOW_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
});

export const webEnvSchema = dbEnvSchema.extend({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  SESSION_SECRET: z
    .string()
    .min(32, 'SESSION_SECRET must be at least 32 characters for signed cookies'),
  ENCRYPTION_KEY: z
    .string()
    .min(32, 'ENCRYPTION_KEY must be at least 32 characters'),
  ENCRYPTION_KEY_VERSION: z.coerce.number().int().positive().default(1),
  ENCRYPTION_PREVIOUS_KEYS: z.string().optional(),
  PROXY_URL: z.url().default('http://localhost:4000'),
  DEMO_VIRTUAL_KEY: z.string().optional(),
});

export type DbEnv = z.infer<typeof dbEnvSchema>;
export type ProxyEnv = z.infer<typeof proxyEnvSchema>;
export type WebEnv = z.infer<typeof webEnvSchema>;

export function parseEnv<T extends z.ZodType>(
  schema: T,
  rawEnv: Record<string, string | undefined>,
  appName: string,
): z.infer<T> {
  const result = schema.safeParse(rawEnv);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new Error(`[${appName}] Invalid environment configuration:\n${details}`);
  }
  return result.data;
}
