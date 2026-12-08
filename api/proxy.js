import { isIP } from 'node:net'

const requestHeaders = [
  'accept', 'content-type', 'content-encoding', 'cookie', 'origin', 'referer',
  'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'user-agent',
]
const responseHeaders = [
  'content-type', 'retry-after', 'ratelimit', 'ratelimit-policy', 'vary',
  'access-control-allow-origin', 'access-control-allow-credentials', 'access-control-allow-methods',
  'access-control-allow-headers', 'access-control-max-age',
]
const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'])
const proxyPath = '/api/proxy'
const noCache = {
  'Cache-Control': 'private, no-store',
  'CDN-Cache-Control': 'no-store',
  'Vercel-CDN-Cache-Control': 'no-store',
}

function failure(status, error) {
  return Response.json({ error }, { status, headers: noCache })
}

function httpsOrigin(value) {
  try {
    const url = new URL(value ?? '')
    return url.protocol === 'https:' && url.origin === value ? url.origin : undefined
  } catch {
    return undefined
  }
}

export async function forwardApi(request, env = process.env, fetchUpstream = fetch) {
  const app = httpsOrigin(env.PRODUCTION_APP_ORIGIN)
  const upstream = httpsOrigin(env.RENDER_API_ORIGIN)
  const secret = env.DEPLOY_PROXY_SECRET ?? ''
  if (!app || !upstream || app === upstream || !/^[A-Za-z0-9_-]{43,128}$/u.test(secret)) {
    return failure(503, 'PROXY_UNAVAILABLE')
  }
  const incoming = new URL(request.url)
  if (incoming.origin !== app) return failure(403, 'ORIGIN_NOT_ALLOWED')
  if (!methods.has(request.method)) return failure(405, 'METHOD_NOT_ALLOWED')

  const rewritten = incoming.searchParams.getAll('__deutsch_path')
  const isProxy = incoming.pathname === proxyPath || incoming.pathname === `${proxyPath}/`
  const path = isProxy && rewritten.length === 1
    ? rewritten[0]
    : isProxy ? '' : incoming.pathname.slice('/api/'.length)
  // Only literal API path segments may cross the proxy boundary. Query values remain query values.
  if (!incoming.pathname.startsWith('/api/') || !/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?$/u.test(path)
    || path === 'proxy' || path === 'proxy/') {
    return failure(404, 'NOT_FOUND')
  }
  incoming.searchParams.delete('__deutsch_path')
  const target = new URL(upstream)
  target.pathname = `/api/${path}`
  target.search = incoming.searchParams.toString()

  const headers = new Headers()
  for (const name of requestHeaders) {
    const value = request.headers.get(name)
    if (value) headers.set(name, value)
  }
  headers.set('x-deutsch-proxy-key', secret)
  const ip = request.headers.get('x-vercel-forwarded-for')?.trim()
  if (ip && isIP(ip)) headers.set('x-deutsch-proxy-ip', ip)

  try {
    const response = await fetchUpstream(target, {
      method: request.method, headers, redirect: 'manual',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]),
      ...(request.body ? { body: request.body, duplex: 'half' } : {}),
    })
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel()
      return failure(502, 'UNEXPECTED_UPSTREAM_REDIRECT')
    }
    const outgoing = new Headers(noCache)
    for (const name of responseHeaders) {
      const value = response.headers.get(name)
      if (value) outgoing.set(name, value)
    }
    const location = response.headers.get('location')
    if (location && /^\/api\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/u.test(location)) outgoing.set('Location', location)
    for (const cookie of response.headers.getSetCookie()) outgoing.append('Set-Cookie', cookie)
    return new Response(response.body, { status: response.status, headers: outgoing })
  } catch (error) {
    return error?.name === 'TimeoutError' ? failure(504, 'UPSTREAM_TIMEOUT') : failure(502, 'UPSTREAM_UNAVAILABLE')
  }
}

export default { fetch: (request) => forwardApi(request) }
