import { z } from 'zod'

const httpOrigin = z.url({ protocol: /^https?$/ }).refine((value) => {
  const url = new URL(value)
  return value === url.origin
})

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.url({ protocol: /^postgres(?:ql)?$/ }).refine((value) => {
    const url = new URL(value)
    if (!url.hostname || url.pathname.length < 2) return false
    if (url.hostname.endsWith('.neon.tech')) return url.searchParams.get('sslmode') === 'verify-full'
    return true
  }),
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
