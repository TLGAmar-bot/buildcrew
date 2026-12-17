// Live-deployment check for the hosted BuildCrew PWA (safe: signs in, reads only).
//
// Usage:
//   SMOKE_EMAIL=you@example.com SMOKE_PASSWORD=... node scripts/check-live.mjs [baseUrl]
// Defaults to the GitHub Pages deployment. Set SMOKE_LIVE_URL to override.
// Credentials are read from the environment only.
import { chromium } from '@playwright/test'

const BASE = (process.argv[2] || process.env.SMOKE_LIVE_URL || 'https://tlgamar-bot.github.io/buildcrew').replace(/\/+$/, '')
// Credentials come from the environment only; nothing is stored in this file.
const PASSWORD = process.env.SMOKE_PASSWORD
const EMAIL = process.env.SMOKE_EMAIL
if (!PASSWORD || !EMAIL) {
  console.error('Missing SMOKE_EMAIL / SMOKE_PASSWORD. Usage: SMOKE_EMAIL=you@example.com SMOKE_PASSWORD=... node scripts/check-live.mjs [baseUrl]')
  process.exit(1)
}

const problems = []
const results = []
const ok = (name, cond, extra) => {
  results.push({ name, pass: Boolean(cond) })
  console.log(`  ${cond ? 'ok  ' : 'FAIL'} ${name}${!cond && extra !== undefined ? ' -> ' + extra : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'en-US' })
const page = await ctx.newPage()
page.on('console', (m) => {
  if (m.type() === 'error') problems.push(`[console] ${m.text()}`)
})
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`))
page.on('requestfailed', (r) => {
  const f = r.failure()?.errorText ?? ''
  if (!f.includes('ERR_ABORTED')) problems.push(`[requestfailed] ${r.method()} ${r.url()} ${f}`)
})
page.on('response', (r) => {
  // GitHub Pages answers deep links with 404 + the app shell (404.html); the
  // app then renders the route. Only that document response is expected.
  const isDeepLinkShell = r.status() === 404 && r.request().resourceType() === 'document'
  if (r.status() >= 400 && !isDeepLinkShell) problems.push(`[http ${r.status()}] ${r.request().method()} ${r.url()}`)
})

try {
  console.log(`\nLive check: ${BASE}`)
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await page.locator('#login-email').waitFor({ state: 'visible', timeout: 25000 })
  ok('root serves the app and bounces signed-out visitors to /login', page.url().includes('/login'), page.url())

  await page.fill('#login-email', EMAIL)
  await page.fill('#login-password', PASSWORD)
  await page.getByRole('button', { name: /^Sign in$/ }).click()
  await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 25000 })
  await page.getByRole('heading', { level: 1 }).first().waitFor({ state: 'visible', timeout: 25000 })
  ok('sign in works against the hosted Supabase backend', true)

  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href')
  ok('manifest is linked under the deployed base path', manifestHref === `${new URL(BASE).pathname.replace(/\/+$/, '')}/manifest.webmanifest`, manifestHref)

  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return null
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((r) => setTimeout(() => r(null), 15000)),
    ])
    return reg ? { scope: reg.scope, active: Boolean(reg.active) } : null
  })
  ok('service worker registers and activates', Boolean(sw?.active), JSON.stringify(sw))

  const manifest = await ctx.request.get(`${BASE}/manifest.webmanifest`)
  const m = await manifest.json().catch(() => null)
  ok('manifest is valid JSON served over the live URL', manifest.ok() && m?.short_name === 'BuildCrew', manifest.status())
  const icon = await ctx.request.get(`${BASE}/pwa-512x512.png`)
  ok('PWA icons are reachable', icon.ok(), icon.status())

  // Client-side navigation (no reload) to a nested route.
  await page.getByRole('link', { name: 'Projects' }).first().click()
  await page.waitForURL((u) => u.pathname.endsWith('/projects'), { timeout: 15000 })
  await page.getByRole('heading', { name: 'Everything your crew is building' }).waitFor({ state: 'visible', timeout: 15000 })
  ok('client-side navigation to /projects works under the base path', true)

  // Full reload on the nested route: GitHub Pages returns 404.html (app shell) and the router renders it.
  const resp = await page.reload({ waitUntil: 'domcontentloaded' })
  ok('deep-link reload is served the app shell (404.html)', resp?.status() === 404 || resp?.status() === 200, resp?.status())
  await page.waitForTimeout(3500)
  ok('app boots on a deep link and stays signed in on /projects', page.url().endsWith('/projects'), page.url())
  const bodyText = await page.locator('body').innerText()
  ok('deep-linked Projects page renders app content (not a GitHub 404 page)', !/There isn't a GitHub Pages site here/i.test(bodyText) && bodyText.trim().length > 40)

  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: 'Chat' }).first().waitFor({ state: 'visible', timeout: 20000 })
  ok('deep link straight to /chat boots the app', true)

  const stamp = new Date().toISOString()
  await page.screenshot({ path: new URL('../design/live-check-chat.png', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1') })
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { level: 1 }).first().waitFor({ state: 'visible', timeout: 20000 })
  await page.screenshot({ path: new URL('../design/live-check-home.png', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1') })
  ok('home renders after reload', true, stamp)
} catch (err) {
  ok('live check ran without throwing', false, err?.message || String(err))
} finally {
  await browser.close()
}

const failed = results.filter((r) => !r.pass)
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed, ${problems.length} console/network problems`)
if (problems.length) console.log(problems.join('\n'))
process.exit(failed.length || problems.length ? 1 : 0)
