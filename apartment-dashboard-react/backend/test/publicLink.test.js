import { describe, it, expect, beforeEach } from 'vitest'
import request from 'supertest'
import { buildApp } from '../app.js'
import { outbox, clearOutbox } from '../utils/mailer.js'

const PASSWORD = 'maple-street-kettle'
const PUBLIC = 'https://chores.example.com'
const TAILNET = 'https://chores.lab.example.com'
const env = { ...process.env, FRONTEND_URL: TAILNET, PUBLIC_URL: PUBLIC, TRUST_PROXY: '1' }
const app = buildApp(env)

let n = 0
const register = (host, extra = {}) => {
  const username = `publink${++n}`
  return request(app).post('/api/auth/register').set('Host', host)
    .send({ username, password: PASSWORD, apartmentCode: 'AL420', email: `${username}@example.com`, ...extra })
    .then((res) => ({ res, username, email: `${username}@example.com` }))
}
const mailTo = (email) => outbox.filter((m) => m.to === email).at(-1)

describe('links in emails follow the hostname the request came in on', () => {
  beforeEach(() => clearOutbox())

  it('uses the public URL for a request on the public hostname', async () => {
    const { email } = await register('chores.example.com')
    expect(mailTo(email).text).toContain(`${PUBLIC}/verify-email?token=`)
  })

  it('keeps the tailnet URL for a request on the tailnet hostname', async () => {
    const { email } = await register('chores.lab.example.com')
    expect(mailTo(email).text).toContain(`${TAILNET}/verify-email?token=`)
  })

  it('ignores a Host header that is neither configured hostname', async () => {
    const { email } = await register('evil.example.net')
    expect(mailTo(email).text).toContain(`${TAILNET}/verify-email?token=`)
    expect(mailTo(email).text).not.toContain('evil.example.net')
  })

  it('ignores a forged X-Forwarded-Host from outside the proxy chain', async () => {
    const username = `publink${++n}`
    await request(app).post('/api/auth/register').set('Host', 'chores.lab.example.com').set('X-Forwarded-Host', 'evil.example.net')
      .send({ username, password: PASSWORD, apartmentCode: 'AL420', email: `${username}@example.com` })
    expect(mailTo(`${username}@example.com`).text).not.toContain('evil.example.net')
  })

  it('does not let a forged X-Forwarded-Host switch a tailnet request to the public URL', async () => {
    const username = `publink${++n}`
    await request(app).post('/api/auth/register').set('Host', 'chores.lab.example.com').set('X-Forwarded-Host', 'chores.example.com')
      .send({ username, password: PASSWORD, apartmentCode: 'AL420', email: `${username}@example.com` })
    expect(mailTo(`${username}@example.com`).text).toContain(`${TAILNET}/verify-email?token=`)
  })

  it('puts the public URL in a password reset link too', async () => {
    const { email, username } = await register('chores.example.com')
    const token = mailTo(email).text.match(/verify-email\?token=([A-Za-z0-9_-]+)/)[1]
    await request(app).post('/api/auth/verify-email').send({ token })
    clearOutbox()
    await request(app).post('/api/auth/request-password-reset').set('Host', 'chores.example.com').send({ identifier: username })
    await new Promise((r) => setTimeout(r, 300))
    expect(mailTo(email).text).toContain(`${PUBLIC}/reset-password?token=`)
  })

  it('lets the public origin through CORS', async () => {
    const res = await request(app).get('/api/health').set('Origin', PUBLIC)
    expect(res.headers['access-control-allow-origin']).toBe(PUBLIC)
    const other = await request(app).get('/api/health').set('Origin', 'https://evil.example.net')
    expect(other.status).toBe(500)
  })
})

describe('sign-in brute-force protection', { timeout: 30000 }, () => {
  it('locks an account after 10 wrong passwords, even for the right one', async () => {
    const { username } = await register('chores.example.com')
    const login = (password) => request(app).post('/api/auth/login').send({ username, password })
    for (let i = 0; i < 10; i++) expect((await login('wrong-password-' + i)).status).toBe(401)
    expect((await login('wrong-again')).status).toBe(429)
    expect((await login(PASSWORD)).status).toBe(429)
  })

  it('does not count successful sign-ins', async () => {
    const { username } = await register('chores.example.com')
    for (let i = 0; i < 15; i++) {
      expect((await request(app).post('/api/auth/login').send({ username, password: PASSWORD })).status).toBe(200)
    }
  })

  it('does not lock other accounts', async () => {
    const { username } = await register('chores.example.com')
    for (let i = 0; i < 11; i++) await request(app).post('/api/auth/login').send({ username, password: 'nope' + i })
    const other = await register('chores.example.com')
    expect((await request(app).post('/api/auth/login').send({ username: other.username, password: PASSWORD })).status).toBe(200)
  })
})
