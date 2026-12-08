import cors from 'cors'
import { timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import express, { type ErrorRequestHandler, type Request, type RequestHandler } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import { ZodError, z } from 'zod'
import type { Pool } from 'pg'
import { createAuth } from './auth.ts'
import type { Config } from './config.ts'
import { signInInput, signUpInput } from './schema.ts'
import { dictionaryRoutes, userWordRoutes } from './words.ts'
import { syncRoutes } from './sync.ts'

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS'])
const authHeaders = ['cookie', 'origin', 'referer', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'user-agent'] as const

function headersFor(req: Request, ip: string | undefined) {
  const headers = new Headers()
  for (const name of authHeaders) {
    const value = req.get(name)
    if (value) headers.set(name, value)
  }
  if (ip) headers.set('x-deutsch-client-ip', ip)
  return headers
}

function publicUser(user: { id: string; name: string; email: string; emailVerified: boolean }) {
  return { id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified }
}

const errors: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error)
  if (error instanceof ZodError) {
    res.status(400).json({ error: 'VALIDATION_ERROR', fields: error.issues.map(({ path, code }) => ({ path: path.join('.'), code })) })
    return
  }
  if (error?.type === 'entity.too.large') {
    res.status(413).json({ error: 'BODY_TOO_LARGE' })
    return
  }
  if (error?.status === 415) {
    res.status(415).json({ error: 'UNSUPPORTED_MEDIA_TYPE' })
    return
  }
  if (error?.status === 400) {
    res.status(400).json({ error: 'INVALID_REQUEST' })
    return
  }
  if (error?.code === '23505' && error.constraint === 'user_words_user_id_lexical_key_key') {
    res.status(409).json({ error: 'DUPLICATE_WORD' })
    return
  }
  const code = typeof error?.code === 'string' && /^[A-Z0-9_]{2,30}$/u.test(error.code) ? error.code : undefined
  console.error('Unhandled API error.', code ?? '')
  res.status(500).json({ error: 'INTERNAL_ERROR' })
}

export function createApp(config: Config, pool: Pool) {
  const app = express()
  const auth = createAuth(config, pool)
  const origins = new Set([config.BETTER_AUTH_URL, ...config.TRUSTED_ORIGINS])
  const production = config.NODE_ENV === 'production'
  const proxyKey = Buffer.from(config.DEPLOY_PROXY_SECRET ?? '')
  app.disable('x-powered-by')
  app.set('trust proxy', config.TRUST_PROXY_HOPS || false)
  app.use(helmet({ strictTransportSecurity: production ? undefined : false }))
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    next()
  })
  app.get('/api/health', (_req, res) => { res.json({ status: 'ok' }) })

  app.use('/api', (req, res, next) => {
    if (production) {
      const provided = Buffer.from(req.get('x-deutsch-proxy-key') ?? '')
      if (!proxyKey.length || provided.length !== proxyKey.length || !timingSafeEqual(provided, proxyKey)) {
        return res.status(403).json({ error: 'PROXY_REQUIRED' })
      }
      const forwarded = req.get('x-deutsch-proxy-ip')
      if (forwarded && isIP(forwarded)) res.locals.clientIp = forwarded
    }
    res.locals.clientIp ??= req.ip ?? req.socket.remoteAddress
    const origin = req.get('origin')
    const fetchSite = req.get('sec-fetch-site')
    const invalidSite = production && (fetchSite === 'same-site' || fetchSite === 'cross-site')
    if (invalidSite || (origin && !origins.has(origin)) || (!safeMethods.has(req.method) && !origin)) {
      return res.status(403).json({ error: 'ORIGIN_NOT_ALLOWED' })
    }
    next()
  })
  app.use('/api', cors({
    origin: (origin, done) => done(null, origin !== undefined && origins.has(origin)),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type'],
    maxAge: 600,
  }))
  app.use('/api', rateLimit({
    windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator: (_req, res) => ipKeyGenerator(res.locals.clientIp ?? 'unknown'),
    message: { error: 'RATE_LIMITED' },
  }))
  const readSync = express.json({ limit: '2mb', inflate: false })
  const readRequest = express.json({ limit: '16kb', inflate: false })
  app.use('/api', (req, res, next) => req.path.toLowerCase().startsWith('/sync/') ? next() : readRequest(req, res, next))

  const authPost = (endpoint: string, schema: z.ZodType, needsJson = true): RequestHandler => async (req, res) => {
    if ((needsJson || req.get('content-type')) && !req.is('application/json')) {
      return res.status(415).json({ error: 'UNSUPPORTED_MEDIA_TYPE' })
    }
    const body = schema.parse(req.body ?? {})
    const headers = headersFor(req, res.locals.clientIp)
    headers.set('Content-Type', 'application/json')
    const response = await auth.handler(new Request(new URL(`/api/auth/${endpoint}`, config.BETTER_AUTH_URL), {
      method: 'POST', headers, body: JSON.stringify(body),
    }))
    for (const cookie of response.headers.getSetCookie()) res.append('Set-Cookie', cookie)
    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After')
      if (retryAfter) res.set('Retry-After', retryAfter)
      return res.status(429).json({ error: 'RATE_LIMITED' })
    }
    if (response.status >= 500) {
      console.error('Better Auth request failed.')
      return res.status(500).json({ error: 'INTERNAL_ERROR' })
    }
    if (!response.ok) {
      return res.status(response.status).json({ error: endpoint === 'sign-in/email' ? 'INVALID_CREDENTIALS' : 'AUTH_REQUEST_FAILED' })
    }
    const result = await response.json() as { user?: Parameters<typeof publicUser>[0] }
    res.status(endpoint === 'sign-up/email' ? 201 : 200).json(result.user ? { user: publicUser(result.user) } : { success: true })
  }

  const requireUser: RequestHandler = async (req, res, next) => {
    const session = await auth.api.getSession({ headers: headersFor(req, res.locals.clientIp), query: { disableRefresh: true } })
    if (!session) return res.status(401).json({ error: 'UNAUTHORIZED' })
    res.locals.user = session.user
    next()
  }

  app.post('/api/auth/sign-up/email', authPost('sign-up/email', signUpInput))
  app.post('/api/auth/sign-in/email', authPost('sign-in/email', signInInput))
  app.post('/api/auth/sign-out', authPost('sign-out', z.strictObject({}), false))
  app.get(['/api/me', '/api/auth/get-session'], requireUser, (_req, res) => { res.json({ user: publicUser(res.locals.user) }) })
  app.use('/api/dictionary', dictionaryRoutes(pool))
  app.use('/api/sync', requireUser, readSync, syncRoutes(pool))
  app.use('/api/words', requireUser, (req, res, next) => {
    if (['POST', 'PUT'].includes(req.method) && !req.is('application/json')) {
      return res.status(415).json({ error: 'UNSUPPORTED_MEDIA_TYPE' })
    }
    next()
  }, userWordRoutes(pool))
  app.use((_req, res) => { res.status(404).json({ error: 'NOT_FOUND' }) })
  app.use(errors)
  return app
}
