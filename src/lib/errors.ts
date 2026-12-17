type MaybeError = {
  message?: string
  code?: string
  details?: string
  hint?: string
  status?: number
}

export function errorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!error) return fallback
  if (typeof error === 'string') return error
  const e = error as MaybeError
  const raw = (e.message ?? '').trim()
  if (!raw) return fallback

  const lower = raw.toLowerCase()
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
    return 'We couldn’t reach the server. Check your connection and try again.'
  }
  if (lower.includes('invalid login credentials')) {
    return 'That email and password combination doesn’t match. Check them and try again.'
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address first. Check your inbox for the confirmation link.'
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'An account with this email already exists. Try signing in instead.'
  }
  if (lower.includes('password should be at least')) {
    return 'Your password needs to be at least 8 characters long.'
  }
  if (lower.includes('rate limit') || lower.includes('too many requests') || e.status === 429) {
    return 'Too many attempts. Wait a moment and try again.'
  }
  if (lower.includes('for security purposes')) {
    return 'Please wait a few seconds before trying again.'
  }
  if (lower.includes('jwt') && (lower.includes('expired') || lower.includes('invalid'))) {
    return 'Your session has expired. Please sign in again.'
  }
  return raw
}
