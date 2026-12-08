import { z } from 'zod'

const httpOrigin = z.url({ protocol: /^https?$/ }).refine((value) => {
  const url = new URL(value)
  return value === url.origin
})

const databaseUrl = z.string().trim().pipe(z.url({ protocol: /^postgres(?:ql)?$/ })).transform((value, ctx) => {
  const url = new URL(value)
  const params = url.searchParams
  const sslMode = params.get('sslmode')
  const channelBinding = params.get('channel_binding')
  const neon = url.hostname.toLowerCase().replace(/\.$/u, '').endsWith('.neon.tech')
  if (!url.hostname || url.pathname.length < 2 || params.has('host')
    || params.getAll('sslmode').length > 1 || params.getAll('channel_binding').length > 1
    || (channelBinding !== null && !['disable', 'prefer', 'require'].includes(channelBinding))
    || (neon && sslMode !== 'require' && sslMode !== 'verify-full')) {
    ctx.addIssue({ code: 'custom', message: 'Invalid PostgreSQL connection settings.' })
    return z.NEVER
  }
  // Accept the standard Neon URL without inheriting libpq's weaker TLS semantics for "require".
  if (neon && sslMode === 'require') {
    params.set('sslmode', 'verify-full')
    return url.toString()
  }
  return value
})

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: databaseUrl,
  BETTER_AUTH_URL: httpOrigin,
  BETTER_AUTH_SECRET: z.string().min(32).refine((value) => new Set(value).size >= 12),
  DEPLOY_PROXY_SECRET: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/u).optional(),
  TRUSTED_ORIGINS: z.string().default('').transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean)).pipe(z.array(httpOrigin)),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
}).superRefine((config, ctx) => {
  if (config.NODE_ENV !== 'production') return
  if (!config.BETTER_AUTH_URL.startsWith('https://')) {
    ctx.addIssue({ code: 'custom', path: ['BETTER_AUTH_URL'], message: 'HTTPS required in production.' })
  }
  if (config.TRUSTED_ORIGINS.length) {
    ctx.addIssue({ code: 'custom', path: ['TRUSTED_ORIGINS'], message: 'Production uses the canonical app origin and authenticated proxy.' })
  }
  if (config.TRUST_PROXY_HOPS) {
    ctx.addIssue({ code: 'custom', path: ['TRUST_PROXY_HOPS'], message: 'Production accepts proxy headers only after authentication.' })
  }
  if (!config.DEPLOY_PROXY_SECRET || config.DEPLOY_PROXY_SECRET === config.BETTER_AUTH_SECRET) {
    ctx.addIssue({ code: 'custom', path: ['DEPLOY_PROXY_SECRET'], message: 'A separate proxy secret is required in production.' })
  }
})

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = schema.safeParse(env)
  if (!parsed.success) {
    const invalid = [...new Set(parsed.error.issues.map(({ path }) => path.join('.')))]
    throw new Error(`Invalid or missing environment settings: ${invalid.join(', ')}. See .env.example and README.md.`)
  }
  return parsed.data
}

export type Config = ReturnType<typeof loadConfig>

export function loadMigrationConfig(env: NodeJS.ProcessEnv = process.env) {
  const key = env.MIGRATION_DATABASE_URL?.trim() ? 'MIGRATION_DATABASE_URL' : 'DATABASE_URL'
  const parsed = databaseUrl.safeParse(env[key])
  if (!parsed.success) {
    throw new Error(`Invalid or missing environment settings: ${key}. Use a PostgreSQL URL; Neon requires sslmode=require or sslmode=verify-full.`)
  }
  return { DATABASE_URL: parsed.data }
}
