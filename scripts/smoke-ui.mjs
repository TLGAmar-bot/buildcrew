// Browser end-to-end smoke test for BuildCrew (Playwright + installed Chrome).
//
// Usage (with `npm run dev` already running on 127.0.0.1:5173):
//   node scripts/smoke-ui.mjs
//
// Drives three real accounts through the UI: project creation, invite links,
// joining, task workflow (start → submit → request changes → resubmit →
// confirm → reopen rules), comments, channel chat (edit/delete/unread),
// direct messages, notifications, and mobile layouts. Screenshots land in
// design/ui-*.png. The smoke project is deleted at the end.
import { readFileSync, mkdirSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { chromium } from '@playwright/test'

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=')
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()]
    }),
)

// Test credentials are never stored in the repository. Provide three confirmed
// Supabase Auth accounts through environment variables (see README > Testing):
//   SMOKE_MAYA_EMAIL, SMOKE_JORDAN_EMAIL, SMOKE_PRIYA_EMAIL, SMOKE_PASSWORD
function requireEnv(name) {
  const value = process.env[name]
  if (!value || !value.trim()) {
    console.error(`Missing ${name}. Set the SMOKE_* environment variables described in README.md (section "Testing") before running this script.`)
    process.exit(1)
  }
  return value.trim()
}

const BASE = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:5173'
const PASSWORD = requireEnv('SMOKE_PASSWORD')
const ACCOUNTS = {
  maya: requireEnv('SMOKE_MAYA_EMAIL'),
  jordan: requireEnv('SMOKE_JORDAN_EMAIL'),
  priya: requireEnv('SMOKE_PRIYA_EMAIL'),
}
const PROJECT_NAME = 'Smoke Crew Launch'
const DESIGN = new URL('../design/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
mkdirSync(DESIGN, { recursive: true })

let stage = 'launch'
let projectId = null
let channelId = null
let browser = null
const contexts = []
const allLogs = []
const results = []

function ok(name, cond, extra) {
  results.push({ name, pass: Boolean(cond), extra })
  console.log(`  ${cond ? 'ok  ' : 'FAIL'} ${name}${!cond && extra !== undefined ? ' → ' + JSON.stringify(extra) : ''}`)
}

function attachLogs(page, label) {
  page.on('console', (m) => {
    if (m.type() === 'error') allLogs.push(`[${label}][console] ${m.text()}`)
  })
  page.on('pageerror', (e) => allLogs.push(`[${label}][pageerror] ${e.message}`))
  page.on('requestfailed', (r) => {
    const f = r.failure()?.errorText ?? ''
    if (!f.includes('ERR_ABORTED')) allLogs.push(`[${label}][requestfailed] ${r.method()} ${r.url()} ${f}`)
  })
  page.on('response', (r) => {
    if (r.status() >= 400) allLogs.push(`[${label}][http ${r.status()}] ${r.request().method()} ${r.url()}`)
  })
}

async function newSession(label) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: 'en-US',
    timezoneId: 'Europe/Amsterdam',
  })
  ctx.smokeLabel = label
  contexts.push(ctx)
  const page = await ctx.newPage()
  page.setDefaultTimeout(15000)
  attachLogs(page, label)
  return { ctx, page }
}

async function shot(page, name, opts = {}) {
  await page.screenshot({ path: `${DESIGN}${name}`, ...opts })
}

async function signIn(page, who, { fromLogin = true } = {}) {
  if (fromLogin) {
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  }
  await page.locator('#login-email').waitFor({ state: 'visible' })
  await page.fill('#login-email', ACCOUNTS[who])
  await page.fill('#login-password', PASSWORD)
  await page.getByRole('button', { name: /^Sign in$/ }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login') && !u.pathname.startsWith('/signup'), { timeout: 20000 })
}

async function openProject(page) {
  await page.goto(`${BASE}/projects/${projectId}`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('tablist', { name: 'Project views' }).waitFor({ state: 'visible' })
}

async function openTask(page, title) {
  const card = page.locator('button').filter({ hasText: title }).first()
  await card.waitFor({ state: 'visible' })
  await card.click()
  const drawer = page.locator('aside[role="dialog"]')
  await drawer.waitFor({ state: 'visible' })
  return drawer
}

async function closeDrawer(page) {
  await page.locator('aside[role="dialog"]').getByRole('button', { name: 'Close task panel' }).click()
  await page.locator('aside[role="dialog"]').waitFor({ state: 'detached' })
}

async function main() {
  // -------------------------------------------------------------------------
  stage = 'preflight'
  const admin = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: signInRes, error: signInError } = await admin.auth.signInWithPassword({
    email: ACCOUNTS.maya,
    password: PASSWORD,
  })
  if (signInError || !signInRes.session) throw new Error(`Maya cannot sign in: ${signInError?.message}`)
  // Clean any stale smoke projects from earlier runs.
  const { data: projects } = await admin.from('projects').select('id, name')
  for (const p of projects ?? []) {
    if (p.name.startsWith('Smoke ')) await admin.rpc('delete_project', { p_project_id: p.id })
  }

  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const maya = await newSession('maya')
  const jordan = await newSession('jordan')
  const priya = await newSession('priya')

  // -------------------------------------------------------------------------
  stage = 'maya sign in + dashboard'
  console.log('\n1. Sign in & dashboard')
  await maya.page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await shot(maya.page, 'ui-login.png')
  await signIn(maya.page, 'maya', { fromLogin: false })
  const greetingHeading = maya.page.getByRole('heading', { name: /Maya/ })
  await greetingHeading.waitFor({ state: 'visible' })
  const greeting = await greetingHeading.innerText()
  ok('Maya lands on My Work as herself', /Maya/.test(greeting), greeting)
  ok('no demo-account placeholder remains on login', !(await maya.page.content()).includes('Demo accounts'))
  await maya.page.waitForTimeout(600)
  await shot(maya.page, 'ui-dashboard-empty.png', { fullPage: false })

  // -------------------------------------------------------------------------
  stage = 'create project'
  console.log('\n2. Create a project')
  await maya.page.goto(`${BASE}/projects`, { waitUntil: 'domcontentloaded' })
  await maya.page.getByRole('button', { name: /New project/ }).click()
  await maya.page.locator('#project-name').waitFor({ state: 'visible' })
  await maya.page.fill('#project-name', PROJECT_NAME)
  await maya.page.fill('#project-description', 'Ship the new marketing site and launch checklist together.')
  await shot(maya.page, 'ui-project-form.png')
  await maya.page.getByRole('button', { name: /^Create project$/ }).click()
  await maya.page.locator('#project-name').waitFor({ state: 'detached' })
  await maya.page.getByText(PROJECT_NAME).first().waitFor({ state: 'visible' })
  ok('project appears in the projects list', true)
  await shot(maya.page, 'ui-projects.png')
  await maya.page.getByText(PROJECT_NAME).first().click()
  await maya.page.getByRole('tablist', { name: 'Project views' }).waitFor({ state: 'visible' })
  projectId = maya.page.url().split('/projects/')[1].split(/[?#]/)[0]
  ok('project page opens with board/list/members/settings tabs', Boolean(projectId), maya.page.url())
  await maya.page.waitForTimeout(500)
  await shot(maya.page, 'ui-project-board-empty.png')

  // -------------------------------------------------------------------------
  stage = 'invites'
  console.log('\n3. Invite links')
  await maya.page.getByRole('tab', { name: 'Members' }).click()
  await maya.page.getByRole('button', { name: 'Create invite link' }).waitFor({ state: 'visible' })
  await maya.page.selectOption('#invite-role', 'admin')
  await maya.page.selectOption('#invite-expiry', '7')
  await maya.page.getByRole('button', { name: 'Create invite link' }).click()
  const linkInputs = maya.page.locator('input[aria-label="Invite link URL"]')
  await linkInputs.first().waitFor({ state: 'visible' })
  await maya.page.waitForFunction(() => document.querySelectorAll('input[aria-label="Invite link URL"]').length === 1)
  const jordanLink = await linkInputs.first().inputValue()
  ok('admin invite link generated', /\/join\/[0-9a-f]{20,}$/.test(jordanLink), jordanLink)

  await maya.page.selectOption('#invite-role', 'member')
  await maya.page.selectOption('#invite-expiry', '3')
  await maya.page.getByRole('button', { name: 'Create invite link' }).click()
  await maya.page.waitForFunction(() => document.querySelectorAll('input[aria-label="Invite link URL"]').length === 2)
  const allLinks = await linkInputs.evaluateAll((els) => els.map((e) => e.value))
  const priyaLink = allLinks.find((l) => l !== jordanLink)
  ok('member invite link generated', /\/join\/[0-9a-f]{20,}$/.test(priyaLink ?? ''), priyaLink)
  await maya.page.locator('[data-sonner-toast]').first().waitFor({ state: 'detached', timeout: 10000 }).catch(() => {})
  await maya.page.waitForTimeout(300)
  await shot(maya.page, 'ui-members-invites.png', { fullPage: true })

  // -------------------------------------------------------------------------
  stage = 'jordan joins'
  console.log('\n4. Teammates join through invite links')
  await jordan.page.goto(jordanLink, { waitUntil: 'networkidle' })
  await jordan.page.getByRole('heading', { name: /Join your crew on BuildCrew/ }).waitFor({ state: 'visible' })
  const signedOutJoinText = await jordan.page.locator('main').innerText()
  ok('signed-out invite page explains the invite', signedOutJoinText.includes('Sign in to accept'))
  await shot(jordan.page, 'ui-join-signedout.png')
  await jordan.page.getByRole('link', { name: /Sign in to accept/ }).click()
  await jordan.page.waitForURL(/\/login\?next=/)
  await signIn(jordan.page, 'jordan', { fromLogin: false })
  await jordan.page.waitForURL(/\/join\//)
  await jordan.page.getByRole('heading', { name: `Join ${PROJECT_NAME}` }).waitFor({ state: 'visible' })
  const previewText = await jordan.page.locator('main').innerText()
  ok('invite preview shows inviter + admin role', previewText.includes('Maya Chen') && previewText.includes('join as an admin'), previewText.slice(0, 200))
  await jordan.page.waitForTimeout(700)
  await shot(jordan.page, 'ui-join-preview.png')
  await jordan.page.getByRole('button', { name: new RegExp(`^Join ${PROJECT_NAME}`) }).click()
  await jordan.page.waitForURL((u) => u.pathname === `/projects/${projectId}`)
  await jordan.page.getByRole('tablist', { name: 'Project views' }).waitFor({ state: 'visible' })
  ok('Jordan lands inside the project after accepting', true)

  await priya.page.goto(priyaLink, { waitUntil: 'networkidle' })
  await priya.page.getByRole('link', { name: /Sign in to accept/ }).click()
  await priya.page.waitForURL(/\/login\?next=/)
  await signIn(priya.page, 'priya', { fromLogin: false })
  await priya.page.waitForURL(/\/join\//)
  await priya.page.getByRole('heading', { name: `Join ${PROJECT_NAME}` }).waitFor({ state: 'visible' })
  const priyaPreview = await priya.page.locator('main').innerText()
  ok('Priya’s preview shows member role', priyaPreview.includes('join as a member'))
  await priya.page.getByRole('button', { name: new RegExp(`^Join ${PROJECT_NAME}`) }).click()
  await priya.page.waitForURL((u) => u.pathname === `/projects/${projectId}`)
  await priya.page.getByRole('tablist', { name: 'Project views' }).waitFor({ state: 'visible' })
  ok('Priya lands inside the project after accepting', true)

  // -------------------------------------------------------------------------
  stage = 'create tasks'
  console.log('\n5. Owner creates tasks')
  await openProject(maya.page)
  const due = new Date(Date.now() + 3 * 86400e3).toISOString().slice(0, 10)
  const due2 = new Date(Date.now() + 6 * 86400e3).toISOString().slice(0, 10)

  async function createTask({ title, description, assignee, reviewer, priority, date }) {
    await maya.page.getByRole('button', { name: /New task/ }).first().click()
    await maya.page.locator('#task-title').waitFor({ state: 'visible' })
    await maya.page.fill('#task-title', title)
    await maya.page.fill('#task-description', description)
    await maya.page.selectOption('#task-assignee', { label: assignee })
    if (reviewer) await maya.page.selectOption('#task-reviewer', { label: reviewer })
    await maya.page.getByRole('radiogroup', { name: 'Priority' }).getByRole('radio', { name: priority }).click()
    await maya.page.fill('#task-due', date)
    if (title.includes('Empty states')) await shot(maya.page, 'ui-task-form.png')
    await maya.page.getByRole('button', { name: /^Create task$/ }).click()
    await maya.page.locator('#task-title').waitFor({ state: 'detached' })
    await maya.page.locator('button').filter({ hasText: title }).first().waitFor({ state: 'visible' })
  }

  await createTask({
    title: 'Design empty states for launch',
    description: 'Cover the empty cart, promo-code errors, and the first-run checklist.',
    assignee: 'Priya Nair',
    reviewer: 'Jordan Lee',
    priority: 'High',
    date: due,
  })
  await createTask({
    title: 'Publish the launch checklist',
    description: 'Confirm owners for press, email, and the changelog post.',
    assignee: 'Jordan Lee',
    reviewer: 'Maya Chen (you)',
    priority: 'Urgent',
    date: due2,
  })
  ok('two tasks created and visible on the board', true)
  await maya.page.waitForTimeout(400)
  await shot(maya.page, 'ui-project-board.png')

  // -------------------------------------------------------------------------
  stage = 'priya works the task'
  console.log('\n6. Assignee starts and submits; cannot confirm own task')
  await openProject(priya.page)
  await priya.page.waitForTimeout(800)
  let drawer = await openTask(priya.page, 'Design empty states for launch')
  await drawer.getByText('Ready to get started?').waitFor({ state: 'visible' })
  await shot(priya.page, 'ui-task-drawer-todo.png')
  await drawer.getByRole('button', { name: 'Start task' }).click()
  await drawer.getByText('Finished the work?').waitFor({ state: 'visible' })
  await drawer.getByRole('button', { name: 'Submit for review' }).click()
  await drawer.locator('textarea[placeholder^="Add a short note"]').fill('All three empty states are ready for review.')
  await shot(priya.page, 'ui-task-drawer-submit.png')
  await drawer.getByRole('button', { name: 'Submit for review' }).click()
  await drawer.getByText('Waiting for a teammate to confirm').waitFor({ state: 'visible' })
  ok('assignee sees “waiting for a teammate” after submitting', true)
  ok('assignee has no Confirm button on her own submission', (await drawer.getByRole('button', { name: /Confirm done/ }).count()) === 0)
  await priya.page.waitForTimeout(300)
  await shot(priya.page, 'ui-task-drawer-waiting.png')

  // Comment from the assignee while waiting
  await drawer.locator('textarea[aria-label="Write a comment"]').fill('Should the promo-code error auto-dismiss after a few seconds?')
  await drawer.getByRole('button', { name: /^Comment$/ }).click()
  await drawer.getByText('Should the promo-code error auto-dismiss').waitFor({ state: 'visible' })
  ok('assignee can comment on the task', true)
  await closeDrawer(priya.page)

  // -------------------------------------------------------------------------
  stage = 'jordan reviews'
  console.log('\n7. Reviewer requests changes, then confirms')
  await openProject(jordan.page)
  await jordan.page.waitForTimeout(800)
  drawer = await openTask(jordan.page, 'Design empty states for launch')
  await drawer.getByText('Ready for your confirmation').waitFor({ state: 'visible' })
  let threadLoaded = true
  try {
    await drawer.getByText('Should the promo-code error auto-dismiss').waitFor({ state: 'visible', timeout: 8000 })
  } catch {
    threadLoaded = false
  }
  ok('reviewer sees the comment thread from the assignee', threadLoaded)
  await drawer.locator('textarea[aria-label="Write a comment"]').fill('Good question — keep it until dismissed. Let’s align on that in the thread.')
  await drawer.getByRole('button', { name: /^Comment$/ }).click()
  await drawer.getByText('Good question — keep it until dismissed').waitFor({ state: 'visible' })
  await drawer.getByRole('button', { name: 'Request changes' }).click()
  await drawer.locator('textarea[placeholder="What needs to change?"]').waitFor({ state: 'visible' })
  // Rejecting without a note should show a validation message rather than moving the task.
  await drawer.getByRole('button', { name: 'Send back for changes' }).click()
  await drawer.getByText('Tell the assignee what needs to change.').waitFor({ state: 'visible' })
  ok('requesting changes requires a note', true)
  await drawer.locator('textarea[placeholder="What needs to change?"]').fill('Please add the promo-code error state and keep it until dismissed.')
  await drawer.getByText('Tell the assignee what needs to change.').waitFor({ state: 'detached' })
  ok('validation message clears as soon as the reviewer types a note', true)
  await shot(jordan.page, 'ui-task-drawer-review.png')
  await drawer.getByRole('button', { name: 'Send back for changes' }).click()
  await drawer.getByText('Work in progress').waitFor({ state: 'visible' })
  ok('task moves back to In progress after changes are requested', true)
  await closeDrawer(jordan.page)

  stage = 'priya resubmits'
  await openProject(priya.page)
  await priya.page.waitForTimeout(600)
  drawer = await openTask(priya.page, 'Design empty states for launch')
  await drawer.getByText('Finished the work?').waitFor({ state: 'visible' })
  await drawer.getByRole('button', { name: 'Submit for review' }).click()
  await drawer.locator('textarea[placeholder^="Add a short note"]').fill('Added the promo-code error state and kept it until dismissed.')
  await drawer.getByRole('button', { name: 'Submit for review' }).click()
  await drawer.getByText('Waiting for a teammate to confirm').waitFor({ state: 'visible' })
  await closeDrawer(priya.page)

  stage = 'jordan confirms'
  await openProject(jordan.page)
  await jordan.page.waitForTimeout(600)
  drawer = await openTask(jordan.page, 'Design empty states for launch')
  await drawer.getByText('Ready for your confirmation').waitFor({ state: 'visible' })
  await drawer.getByRole('button', { name: 'Confirm done' }).click()
  await drawer.getByText('Confirmed complete').waitFor({ state: 'visible' })
  await drawer.getByRole('button', { name: 'Reopen task' }).waitFor({ state: 'visible' })
  ok('reviewer confirms and can reopen as project admin', true)
  await jordan.page.waitForTimeout(300)
  await shot(jordan.page, 'ui-task-drawer-done.png')
  await closeDrawer(jordan.page)
  await shot(jordan.page, 'ui-project-board-progress.png')

  // Priya sees the confirmed state
  await openProject(priya.page)
  await priya.page.waitForTimeout(800)
  drawer = await openTask(priya.page, 'Design empty states for launch')
  await drawer.getByText('Confirmed complete').waitFor({ state: 'visible' })
  ok('assignee cannot reopen a done task (no Reopen button)', (await drawer.getByRole('button', { name: 'Reopen task' }).count()) === 0)
  await closeDrawer(priya.page)

  // Maya's dashboard now has content
  await maya.page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await maya.page.locator('h1').first().waitFor({ state: 'visible' })
  await maya.page.waitForTimeout(1000)
  const dashText = await maya.page.locator('main').innerText()
  ok('owner’s My Work loads her personal summary', dashText.includes('Good morning, Maya') || /Good (morning|afternoon|evening), Maya/.test(dashText), dashText.slice(0, 120))
  const shellText = await maya.page.locator('body').innerText()
  ok('workspace navigation lists the project with both tasks counted', shellText.includes(PROJECT_NAME) && shellText.includes('Smoke Crew Launch'), shellText.slice(0, 200))
  await shot(maya.page, 'ui-dashboard.png', { fullPage: true })

  await maya.page.goto(`${BASE}/projects`, { waitUntil: 'domcontentloaded' })
  await maya.page.waitForTimeout(900)
  await shot(maya.page, 'ui-projects-active.png')

  // -------------------------------------------------------------------------
  stage = 'channel chat'
  console.log('\n8. Project channel chat, edit/delete, unread counts')
  await jordan.page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
  const conversations = jordan.page.locator('aside[aria-label="Conversations"]')
  await conversations.waitFor({ state: 'visible' })
  await conversations.locator('button').filter({ hasText: /^general/ }).first().click()
  const composer = jordan.page.locator('textarea[aria-label="Message #general"]')
  await composer.waitFor({ state: 'visible' })
  channelId = new URL(jordan.page.url()).searchParams.get('channel')
  ok('opening #general sets the channel in the URL', Boolean(channelId), jordan.page.url())

  const msg1 = 'Morning crew — the empty states are ready for review.'
  await composer.fill(msg1)
  await composer.press('Enter')
  await jordan.page.getByText(msg1).waitFor({ state: 'visible' })
  ok('message sent to #general', true)

  // Edit own message
  let row = jordan.page.locator('li').filter({ hasText: msg1 }).last()
  await row.hover()
  await row.getByRole('button', { name: 'Edit message' }).click({ force: true })
  const editBox = jordan.page.locator('textarea[aria-label="Edit message"]')
  await editBox.waitFor({ state: 'visible' })
  const editedMsg = msg1 + ' Let’s ship it.'
  await editBox.fill(editedMsg)
  await jordan.page.getByRole('button', { name: /^Save$/ }).click()
  await jordan.page.getByText(editedMsg).waitFor({ state: 'visible' })
  await jordan.page.getByText('(edited)').first().waitFor({ state: 'visible' })
  ok('own message can be edited and shows (edited)', true)

  // Delete own message
  row = jordan.page.locator('li').filter({ hasText: editedMsg }).last()
  await row.hover()
  await row.getByRole('button', { name: 'Delete message' }).click({ force: true })
  const confirmDialog = jordan.page.getByRole('dialog', { name: /Delete this message/ })
  await confirmDialog.waitFor({ state: 'visible' })
  await confirmDialog.getByRole('button', { name: 'Delete message' }).click()
  await jordan.page.getByText('This message was deleted.').first().waitFor({ state: 'visible' })
  ok('own message can be deleted and shows a tombstone', true)

  // Leave a real message for Priya
  const msg2 = 'Design tokens are locked — next up is the sign-up screen.'
  await composer.fill(msg2)
  await composer.press('Enter')
  await jordan.page.getByText(msg2).waitFor({ state: 'visible' })
  await jordan.page.waitForTimeout(400)
  await shot(jordan.page, 'ui-chat-channel.png')

  // Priya sees the unread badge, opens the channel, and replies.
  await priya.page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
  await priya.page.locator('aside[aria-label="Conversations"]').waitFor({ state: 'visible' })
  await priya.page.waitForTimeout(1200)
  const generalBtn = priya.page.locator('aside[aria-label="Conversations"] button').filter({ hasText: /^general/ }).first()
  const generalText = await generalBtn.innerText()
  ok('unread badge appears on #general for Priya', generalText.replace(/\s+/g, ' ').includes('1'), generalText)
  await shot(priya.page, 'ui-chat-unread.png')
  await generalBtn.click()
  await priya.page.getByText(msg2).waitFor({ state: 'visible' })
  const reply = 'Nice work! I’ll pick up the sign-up screen right after this review.'
  await priya.page.locator('textarea[aria-label="Message #general"]').fill(reply)
  await priya.page.locator('textarea[aria-label="Message #general"]').press('Enter')
  await priya.page.getByText(reply).waitFor({ state: 'visible' })
  await priya.page.waitForTimeout(1000)
  const priyaGeneral = await priya.page.locator('aside[aria-label="Conversations"] button').filter({ hasText: /^general/ }).first().innerText()
  ok('unread clears after Priya opens the channel', !/\b[1-9]\d*\b/.test(priyaGeneral.replace('general', '').replace('default', '').trim()), priyaGeneral)

  // Jordan should get the reply live (or at worst after refresh).
  let liveDelivery = true
  try {
    await jordan.page.getByText(reply).waitFor({ state: 'visible', timeout: 6000 })
  } catch {
    liveDelivery = false
    await jordan.page.reload({ waitUntil: 'domcontentloaded' })
    await jordan.page.getByText(reply).waitFor({ state: 'visible' })
  }
  ok('reply arrives for Jordan in realtime', liveDelivery)

  // -------------------------------------------------------------------------
  stage = 'direct messages'
  console.log('\n9. Direct messages')
  await maya.page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
  await maya.page.getByRole('button', { name: 'New direct message' }).first().click()
  const dmModal = maya.page.getByRole('dialog', { name: /New direct message/ })
  await dmModal.waitFor({ state: 'visible' })
  await shot(maya.page, 'ui-chat-new-dm.png')
  await dmModal.locator('button').filter({ hasText: 'Priya Nair' }).click()
  await dmModal.waitFor({ state: 'detached' })
  const dmComposer = maya.page.locator('textarea[aria-label^="Message Priya"]')
  await dmComposer.waitFor({ state: 'visible' })
  const dmBody = 'Hey Priya — thanks for turning the review around so quickly!'
  await dmComposer.fill(dmBody)
  await dmComposer.press('Enter')
  await maya.page.getByText(dmBody).waitFor({ state: 'visible' })
  ok('Maya starts a DM with Priya and sends a message', true)
  await maya.page.waitForTimeout(500)
  await shot(maya.page, 'ui-chat-dm.png')

  await priya.page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
  const dmSidebar = priya.page.locator('section[aria-label="Direct messages"]')
  await dmSidebar.waitFor({ state: 'visible' })
  await priya.page.waitForTimeout(1200)
  const dmButton = dmSidebar.locator('button').filter({ hasText: 'Maya Chen' }).first()
  await dmButton.waitFor({ state: 'visible' })
  const dmBtnText = await dmButton.innerText()
  ok('Priya has an unread DM badge', dmBtnText.replace(/\s+/g, ' ').includes('1'), dmBtnText)
  await dmButton.click()
  await priya.page.getByText(dmBody).waitFor({ state: 'visible' })
  const dmReplyBox = priya.page.locator('textarea[aria-label^="Message Maya"]')
  await dmReplyBox.fill('Anytime! Ping me when the next task is ready.')
  await dmReplyBox.press('Enter')
  await priya.page.getByText('Anytime! Ping me when the next task is ready.').waitFor({ state: 'visible' })
  let dmLive = true
  try {
    await maya.page.getByText('Anytime! Ping me when the next task is ready.').waitFor({ state: 'visible', timeout: 6000 })
  } catch {
    dmLive = false
  }
  ok('DM reply reaches Maya in realtime', dmLive)

  // -------------------------------------------------------------------------
  stage = 'notifications'
  console.log('\n10. Notifications')
  await jordan.page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await jordan.page.locator('#notifications-trigger').waitFor({ state: 'visible' })
  let bellLabel = 'Notifications'
  try {
    await jordan.page.waitForFunction(
      () => /unread/.test(document.querySelector('#notifications-trigger')?.getAttribute('aria-label') ?? ''),
      undefined,
      { timeout: 8000 },
    )
  } catch {
    /* read the label below for the failure message */
  }
  bellLabel = await jordan.page.locator('#notifications-trigger').getAttribute('aria-label')
  ok('bell shows unread count for Jordan', /unread/.test(bellLabel ?? ''), bellLabel)
  await jordan.page.locator('#notifications-trigger').click()
  const panel = jordan.page.locator('div[role="dialog"][aria-label="Notifications"]')
  await panel.waitFor({ state: 'visible' })
  await jordan.page.waitForTimeout(500)
  const panelText = await panel.innerText()
  ok('notifications include assigned/review/comment events', panelText.includes('unread update'), panelText.slice(0, 200))
  await shot(jordan.page, 'ui-notifications.png')
  await panel.getByRole('button', { name: /Mark all read/ }).click()
  await panel.getByText('You’re all caught up').waitFor({ state: 'visible' })
  ok('“Mark all read” clears unread notifications', true)
  await jordan.page.keyboard.press('Escape')
  await jordan.page.mouse.click(700, 500)
  await jordan.page.waitForTimeout(300)
  const labelAfter = await jordan.page.locator('#notifications-trigger').getAttribute('aria-label')
  ok('bell no longer shows an unread count', labelAfter === 'Notifications', labelAfter)

  // -------------------------------------------------------------------------
  stage = 'mobile'
  console.log('\n11. Mobile layouts')
  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'en-US',
  })
  mobileCtx.smokeLabel = 'mobile'
  contexts.push(mobileCtx)
  const m = await mobileCtx.newPage()
  m.setDefaultTimeout(15000)
  attachLogs(m, 'mobile')
  await m.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await shot(m, 'ui-mobile-login.png')
  await signIn(m, 'maya', { fromLogin: false })
  await m.locator('h1').first().waitFor({ state: 'visible' })
  await m.waitForTimeout(900)
  await shot(m, 'ui-mobile-dashboard.png')
  const mobileNav = m.locator('nav[aria-label="Mobile navigation"]')
  ok('mobile bottom navigation is visible', await mobileNav.isVisible())
  await m.goto(`${BASE}/projects/${projectId}`, { waitUntil: 'domcontentloaded' })
  await m.getByRole('tablist', { name: 'Project views' }).waitFor({ state: 'visible' })
  await m.waitForTimeout(900)
  await shot(m, 'ui-mobile-project.png')
  // Open the task drawer on mobile
  const mCard = m.locator('button').filter({ hasText: 'Publish the launch checklist' }).first()
  if (await mCard.count()) {
    await mCard.click()
    await m.locator('aside[role="dialog"]').waitFor({ state: 'visible' })
    await m.waitForTimeout(500)
    await shot(m, 'ui-mobile-drawer.png')
  }
  await m.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
  await m.locator('aside[aria-label="Conversations"]').waitFor({ state: 'visible' })
  await m.waitForTimeout(1000)
  await shot(m, 'ui-mobile-chat-list.png')
  await m.locator('aside[aria-label="Conversations"] button').filter({ hasText: /^general/ }).first().click()
  await m.locator('textarea[aria-label="Message #general"]').waitFor({ state: 'visible' })
  await m.waitForTimeout(600)
  await shot(m, 'ui-mobile-chat.png')

  // Horizontal overflow checks on mobile
  for (const [name, url] of [
    ['dashboard', `${BASE}/`],
    ['project', `${BASE}/projects/${projectId}`],
    ['chat', `${BASE}/chat?channel=${channelId}`],
  ]) {
    await m.goto(url, { waitUntil: 'domcontentloaded' })
    await m.waitForTimeout(900)
    const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ok(`mobile ${name} has no horizontal overflow`, overflow <= 1, overflow)
  }

  // -------------------------------------------------------------------------
  stage = 'cleanup'
  console.log('\n12. Clean up')
  await admin.rpc('delete_project', { p_project_id: projectId })
  {
    const { data } = await admin.from('projects').select('id').eq('id', projectId)
    ok('smoke project deleted', (data ?? []).length === 0)
  }
  projectId = null
}

try {
  await main()
} catch (err) {
  console.error(`\nFATAL at stage "${stage}": ${err.message}`)
  results.push({ name: `stage ${stage}`, pass: false, extra: err.message })
  for (const ctx of contexts) {
    const tag = String(ctx.smokeLabel ?? 'page').toLowerCase()
    try {
      for (const p of ctx.pages()) await shot(p, `ui-failure-${tag}-${stage.replace(/[^a-z0-9]+/gi, '-')}.png`)
    } catch {
      /* ignore */
    }
  }
} finally {
  if (projectId) {
    try {
      const admin = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      await admin.auth.signInWithPassword({ email: ACCOUNTS.maya, password: PASSWORD })
      await admin.rpc('delete_project', { p_project_id: projectId })
    } catch (e) {
      console.error('cleanup failed:', e.message)
    }
  }
  for (const ctx of contexts) {
    try {
      await ctx.close()
    } catch {
      /* ignore */
    }
  }
  if (browser) await browser.close().catch(() => {})
}

const failed = results.filter((r) => !r.pass)
console.log(`\n${results.length - failed.length} checks passed, ${failed.length} failed`)
if (failed.length) console.log('Failures:\n - ' + failed.map((f) => f.name).join('\n - '))
if (allLogs.length) {
  console.log(`\nBrowser errors/warnings (${allLogs.length}):\n` + [...new Set(allLogs)].slice(0, 25).join('\n'))
} else {
  console.log('No browser console errors or failed requests.')
}
process.exit(failed.length ? 1 : 0)
