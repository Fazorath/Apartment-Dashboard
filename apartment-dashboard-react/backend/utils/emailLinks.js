const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch])

// A link to a frontend page, for emails
// `base` is the origin the request came in on (see siteUrlFor); without it, FRONTEND_URL
export const frontendLink = (path, base) => `${(base || process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '')}${path}`

/**
 * The site origin to put in links for a request. With PUBLIC_URL set, a request that
 * arrived on the public hostname gets PUBLIC_URL; everything else (the tailnet name,
 * tests, curl) gets FRONTEND_URL. Only those two configured values can come out, so a
 * forged Host header can't point a reset link at another site.
 */
export const siteUrlFor = (req, env = process.env) => {
  if (env.PUBLIC_URL) {
    try {
      // The Host header as sent to this app, not req.hostname, which would believe a forged X-Forwarded-Host
      const host = String(req.headers?.host ?? '').toLowerCase().replace(/:\d+$/, '')
      if (host === new URL(env.PUBLIC_URL).hostname) return env.PUBLIC_URL
    } catch { /* a malformed PUBLIC_URL never matches */ }
  }
  return env.FRONTEND_URL || undefined
}
