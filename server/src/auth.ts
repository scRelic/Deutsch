import { betterAuth } from 'better-auth'
import type { Pool } from 'pg'
import type { Config } from './config.ts'

export function createAuth(config: Config, pool: Pool) {
  return betterAuth({
    appName: 'Deutsch',
    baseURL: config.BETTER_AUTH_URL,
    secret: config.BETTER_AUTH_SECRET,
    database: pool,
    trustedOrigins: config.TRUSTED_ORIGINS,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    session: { cookieCache: { enabled: false } },
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 30,
      customRules: {
        '/sign-in/email': { window: 60, max: 8 },
        '/sign-up/email': { window: 600, max: 5 },
      },
    },
    advanced: {
      useSecureCookies: config.BETTER_AUTH_URL.startsWith('https://'),
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', path: '/' },
      ipAddress: { ipAddressHeaders: ['x-deutsch-client-ip'] },
    },
    logger: { disabled: true },
  })
}
