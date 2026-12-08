import { createAuthClient } from 'better-auth/vue'

export const apiOrigin = import.meta.env.PROD
  ? window.location.origin
  : import.meta.env.VITE_API_URL || `${window.location.protocol}//${window.location.hostname}:3000`

export const authClient = createAuthClient({
  baseURL: apiOrigin,
  fetchOptions: { credentials: 'include', cache: 'no-store', retry: 0, timeout: 8000 },
})
