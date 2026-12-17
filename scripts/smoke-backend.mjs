// End-to-end backend smoke test for BuildCrew.
// Exercises every RPC, RLS visibility rule, and the task workflow against the
// live Supabase project using four throwaway teammate accounts.
//
// Usage: node scripts/smoke-backend.mjs
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=')
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()]
    }),
)

const URL_ = env.VITE_SUPABASE_URL
const KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY
// Test credentials are never stored in the repository. Provide four confirmed
// Supabase Auth accounts through environment variables (see README > Testing):
//   SMOKE_MAYA_EMAIL, SMOKE_JORDAN_EMAIL, SMOKE_PRIYA_EMAIL, SMOKE_ALEX_EMAIL, SMOKE_PASSWORD
function requireEnv(name) {
  const value = process.env[name]
  if (!value || !value.trim()) {
    console.error(`Missing ${name}. Set the SMOKE_* environment variables described in README.md (section "Testing") before running this script.`)
    process.exit(1)
  }
  return value.trim()
}

const PASSWORD = requireEnv('SMOKE_PASSWORD')
const ACCOUNTS = {
  maya: requireEnv('SMOKE_MAYA_EMAIL'),
  jordan: requireEnv('SMOKE_JORDAN_EMAIL'),
  priya: requireEnv('SMOKE_PRIYA_EMAIL'),
  alex: requireEnv('SMOKE_ALEX_EMAIL'),
}

function makeClient() {
  return createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } })
}

const sb = {}
const ids = {}
let passed = 0
const failures = []

function check(name, cond, extra) {
  if (cond) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else {
    failures.push(name)
    console.log(`  FAIL ${name}${extra !== undefined ? ' → ' + JSON.stringify(extra) : ''}`)
  }
}

async function rpc(who, fn, args) {
  const { data, error } = await sb[who].rpc(fn, args)
  return { data, error }
}

async function expectRpcOk(who, fn, args, label) {
  const { data, error } = await rpc(who, fn, args)
  if (error) {
    check(label || `${who} ${fn}`, false, error.message)
    throw new Error(`${who} ${fn} failed: ${error.message}`)
  }
  if (label) check(label, true)
  return data
}

async function expectRpcError(who, fn, args, label, needle) {
  const { data, error } = await rpc(who, fn, args)
  const hit = Boolean(error) && (!needle || error.message.toLowerCase().includes(needle.toLowerCase()))
  check(label || `${who} ${fn} should fail`, hit, error ? error.message : `unexpected success: ${JSON.stringify(data)}`)
  return error
}

const one = (x) => (Array.isArray(x) ? x[0] : x)

async function main() {
  console.log('Signing in test teammates…')
  for (const [who, email] of Object.entries(ACCOUNTS)) {
    sb[who] = makeClient()
    const { data, error } = await sb[who].auth.signInWithPassword({ email, password: PASSWORD })
    if (error || !data.session) throw new Error(`Could not sign in ${who} (${email}): ${error?.message}`)
    ids[who] = data.user.id
  }
  check('four test accounts signed in', Object.keys(ids).length === 4)

  // Safety cleanup of stale smoke projects owned by Maya.
  const { data: staleProjects } = await sb.maya.from('projects').select('id, name')
  for (const p of staleProjects ?? []) {
    if (p.name.startsWith('Smoke ')) await rpc('maya', 'delete_project', { p_project_id: p.id })
  }

  // -------------------------------------------------------------------------
  console.log('\n1. Profile & project creation')
  const profile = await expectRpcOk('maya', 'update_profile', {
    p_display_name: 'Maya Chen',
    p_avatar_color: '#8b5cf6',
  })
  check('update_profile returns Maya', profile?.display_name === 'Maya Chen')

  const project = await expectRpcOk('maya', 'create_project', {
    p_name: 'Smoke Website Redesign',
    p_description: 'Smoke test project',
    p_color: '#4F3FF0',
    p_confirm_mode: 'reviewer',
  })
  ids.project = project.id
  check('new project starts in reviewer mode owned by Maya', project.confirm_mode === 'reviewer' && project.owner_id === ids.maya)

  const { data: generalRows } = await sb.maya.from('channels').select('*').eq('project_id', ids.project)
  const general = generalRows?.find((c) => c.is_default)
  ids.general = general?.id
  check('project gets a default #general channel', general?.name === 'general')

  // Alex is not a member of anything yet.
  const { data: alexProjects } = await sb.alex.from('projects').select('id')
  const { data: alexProfiles } = await sb.alex.from('profiles').select('id')
  const { data: alexTasks } = await sb.alex.from('tasks').select('id')
  check('outsider sees no projects', (alexProjects ?? []).length === 0)
  check('outsider sees only their own profile', (alexProfiles ?? []).length === 1 && alexProfiles[0].id === ids.alex, alexProfiles)
  check('outsider sees no tasks', (alexTasks ?? []).length === 0)
  const { data: alexMessagePeek } = await sb.alex.from('channel_messages').select('id').eq('channel_id', ids.general)
  check('outsider sees no channel messages', (alexMessagePeek ?? []).length === 0)

  // Direct table writes must be rejected (read-only surface).
  {
    const { error } = await sb.maya.from('projects').insert({ name: 'Hacked', owner_id: ids.maya })
    check('direct insert into projects is denied', Boolean(error), error?.message)
  }
  {
    const { error } = await sb.maya.from('tasks').select('id').eq('project_id', ids.project)
    check('member can read tasks', !error)
  }
  {
    const { error } = await sb.alex.from('projects').insert({ name: 'Hacked', owner_id: ids.alex })
    check('direct insert into projects is denied for outsider too', Boolean(error))
  }

  // -------------------------------------------------------------------------
  console.log('\n2. Invites & joining')
  await expectRpcError('maya', 'create_invite', { p_project_id: ids.project, p_role: 'owner', p_expires_in_days: 7 }, 'cannot create owner invite', 'member or admin')
  await expectRpcError('maya', 'create_invite', { p_project_id: ids.project, p_role: 'member', p_expires_in_days: 0 }, 'invite expiry must be >= 1 day', 'between 1 and 30')
  await expectRpcError('maya', 'create_invite', { p_project_id: ids.project, p_role: 'member', p_expires_in_days: 31 }, 'invite expiry must be <= 30 days', 'between 1 and 30')

  const invJordan = await expectRpcOk('maya', 'create_invite', { p_project_id: ids.project, p_role: 'admin', p_expires_in_days: 7 })
  check('default invite lasts about 7 days', Math.abs(new Date(invJordan.expires_at) - Date.now() - 7 * 86400e3) < 60e3)
  const previewJordan = one(await expectRpcOk('jordan', 'get_invite_preview', { p_token: invJordan.token }))
  check('invite preview shows project, inviter, role', previewJordan?.project_name === 'Smoke Website Redesign' && previewJordan?.inviter_name === 'Maya Chen' && previewJordan?.role === 'admin' && previewJordan?.already_member === false)
  const acceptedJordan = await expectRpcOk('jordan', 'accept_invite', { p_token: invJordan.token })
  check('accept_invite returns project id', acceptedJordan === ids.project)
  const previewJordan2 = one(await expectRpcOk('jordan', 'get_invite_preview', { p_token: invJordan.token }))
  check('preview flags existing member', previewJordan2?.already_member === true)

  const invPriya = await expectRpcOk('maya', 'create_invite', { p_project_id: ids.project, p_role: 'member', p_expires_in_days: 3 })
  await expectRpcOk('priya', 'accept_invite', { p_token: invPriya.token })

  const invRevoked = await expectRpcOk('maya', 'create_invite', { p_project_id: ids.project, p_role: 'member', p_expires_in_days: 7 })
  await expectRpcOk('maya', 'revoke_invite', { p_invite_id: invRevoked.id })
  await expectRpcError('alex', 'get_invite_preview', { p_token: invRevoked.token }, 'revoked invite cannot be previewed', 'invalid')
  await expectRpcError('alex', 'accept_invite', { p_token: invRevoked.token }, 'revoked invite cannot be accepted', 'invalid')

  const invAlex = await expectRpcOk('jordan', 'create_invite', { p_project_id: ids.project, p_role: 'member', p_expires_in_days: 7 }, 'admin can create invites')

  // Owner notification for accepted invites
  {
    const { data } = await sb.maya.from('notifications').select('*').eq('type', 'invite_accepted')
    check('owner is notified when teammates join', (data ?? []).filter((n) => n.data?.user_id === ids.jordan || n.data?.user_id === ids.priya).length >= 2)
  }
  // Invites are visible only to admins.
  {
    const { data } = await sb.priya.from('project_invites').select('id')
    check('plain members cannot read invites', (data ?? []).every((i) => i.id === invAlex.id) && (data ?? []).length === 0)
  }

  // -------------------------------------------------------------------------
  console.log('\n3. Roles')
  await expectRpcError('jordan', 'set_member_role', { p_project_id: ids.project, p_user_id: ids.priya, p_role: 'admin' }, 'admin cannot change roles', 'owner')
  await expectRpcError('maya', 'set_member_role', { p_project_id: ids.project, p_user_id: ids.maya, p_role: 'admin' }, 'owner role cannot change', 'owner')
  await expectRpcOk('maya', 'set_member_role', { p_project_id: ids.project, p_user_id: ids.priya, p_role: 'admin' }, 'owner can promote a member to admin')
  {
    const { data } = await sb.priya.from('projects').select('confirm_mode').eq('id', ids.project)
    check('promoted admin still sees project', data?.length === 1)
  }
  await expectRpcError('maya', 'set_member_role', { p_project_id: ids.project, p_user_id: ids.priya, p_role: 'owner' }, 'cannot assign owner role')
  await expectRpcOk('maya', 'set_member_role', { p_project_id: ids.project, p_user_id: ids.priya, p_role: 'member' }, 'owner can demote admin back to member')

  // -------------------------------------------------------------------------
  console.log('\n4. Channels & messages')
  await expectRpcError('priya', 'create_channel', { p_project_id: ids.project, p_name: 'design-review' }, 'members cannot create channels', 'admin')
  const design = await expectRpcOk('maya', 'create_channel', { p_project_id: ids.project, p_name: 'Design Review!', p_topic: 'Critique and feedback' }, 'admin/owner can create channels')
  ids.design = design.id
  check('channel names are normalized', design.name === 'design-review')
  await expectRpcError('maya', 'create_channel', { p_project_id: ids.project, p_name: 'design-review' }, 'duplicate channel name rejected', 'already exists')
  const renamed = await expectRpcOk('maya', 'update_channel', { p_channel_id: ids.design, p_name: 'design-crit', p_topic: 'Updated topic' })
  check('channel rename + topic update', renamed.name === 'design-crit' && renamed.topic === 'Updated topic')
  // The default channel keeps its name but still accepts topic edits.
  await expectRpcError('jordan', 'update_channel', { p_channel_id: ids.general, p_name: 'random', p_topic: '' }, 'default channel cannot be renamed', 'default')
  const generalAfter = await expectRpcOk('maya', 'update_channel', { p_channel_id: ids.general, p_name: 'general', p_topic: 'Project-wide conversation' })
  check('default channel keeps name and accepts topic', generalAfter.name === 'general')

  // Messages in #general
  const m1 = await expectRpcOk('jordan', 'send_channel_message', { p_channel_id: ids.general, p_body: 'Morning crew — checkout has one open question.' })
  const m2 = await expectRpcOk('jordan', 'send_channel_message', { p_channel_id: ids.general, p_body: 'Dropping the updated flow in #design-review.' })
  // Priya was already a member but hasn't sent or read since these arrived.
  const unreadPriya = await expectRpcOk('priya', 'get_unread_summary')
  const genUnread = unreadPriya.find((r) => r.kind === 'channel' && r.ref_id === ids.general)
  check('unread summary counts messages from others', Number(genUnread?.unread_count) === 2, unreadPriya)
  await expectRpcOk('priya', 'mark_channel_read', { p_channel_id: ids.general })
  const unreadPriya2 = await expectRpcOk('priya', 'get_unread_summary')
  check('mark_channel_read clears unread count', !unreadPriya2.some((r) => r.ref_id === ids.general && Number(r.unread_count) > 0), unreadPriya2)
  // Own messages don't count as unread for the sender.
  const unreadJordan = await expectRpcOk('jordan', 'get_unread_summary')
  check('own channel messages are not unread for sender', !unreadJordan.some((r) => r.ref_id === ids.general && Number(r.unread_count) > 0), unreadJordan)

  await expectRpcError('priya', 'send_channel_message', { p_channel_id: ids.general, p_body: '   ' }, 'empty channel message rejected', 'empty')
  await expectRpcError('priya', 'send_channel_message', { p_channel_id: ids.general, p_body: 'x'.repeat(4001) }, 'overlong channel message rejected', 'too long')
  const m3 = await expectRpcOk('priya', 'send_channel_message', { p_channel_id: ids.design, p_body: 'First pass is ready for critique.' })
  const m3edit = await expectRpcOk('priya', 'edit_channel_message', { p_message_id: m3.id, p_body: 'First pass is ready for critique — see frames 1–4.' })
  check('edit_channel_message marks edited_at', Boolean(m3edit.edited_at) && m3edit.body.includes('frames'))
  await expectRpcError('jordan', 'edit_channel_message', { p_message_id: m3.id, p_body: 'Nope' }, 'cannot edit another member’s message', 'own')
  await expectRpcError('priya', 'delete_channel_message', { p_message_id: m1.id }, 'member cannot delete someone else’s message', 'own')
  await expectRpcOk('jordan', 'delete_channel_message', { p_message_id: m2.id })
  {
    const { data } = await sb.priya.from('channel_messages').select('*').eq('id', m2.id)
    check('soft-deleted channel message keeps row with empty body', data?.[0]?.deleted_at && data[0].body === '')
  }
  await expectRpcOk('maya', 'delete_channel_message', { p_message_id: m3.id }, 'admin can soft-delete another member’s channel message')
  await expectRpcError('priya', 'edit_channel_message', { p_message_id: m3.id, p_body: 'Try again' }, 'deleted message cannot be edited', 'Deleted')

  const archived = await rpc('priya', 'archive_channel', { p_channel_id: ids.design })
  check('members cannot archive channels', Boolean(archived.error))
  await expectRpcOk('maya', 'archive_channel', { p_channel_id: ids.design })
  await expectRpcError('maya', 'send_channel_message', { p_channel_id: ids.design, p_body: 'Still there?' }, 'archived channel is read-only', 'archived')
  await expectRpcError('maya', 'archive_channel', { p_channel_id: ids.general }, 'default channel cannot be archived', 'default')
  {
    const { data } = await sb.maya.from('channels').select('id').eq('id', ids.design).is('archived_at', null)
    check('archived channels are filtered out of active lists', (data ?? []).length === 0)
  }

  // -------------------------------------------------------------------------
  console.log('\n5. Tasks & the confirm rule')
  const due = new Date(Date.now() + 3 * 86400e3).toISOString().slice(0, 10)
  const taskA = await expectRpcOk('maya', 'create_task', {
    p_project_id: ids.project,
    p_title: 'Finalize checkout flow wireframes',
    p_description: 'Cover empty cart, promo codes, and payment errors.',
    p_assignee_id: ids.priya,
    p_reviewer_id: ids.jordan,
    p_priority: 'high',
    p_due_date: due,
  })
  ids.taskA = taskA.id
  check('new task starts as todo', taskA.status === 'todo' && taskA.priority === 'high' && taskA.reviewer_id === ids.jordan)
  {
    const { data } = await sb.priya.from('notifications').select('*').eq('data->>task_id', taskA.id).eq('type', 'task_assigned')
    check('assignee is notified when assigned', (data ?? []).length === 1)
  }
  await expectRpcError('maya', 'create_task', { p_project_id: ids.project, p_title: 'Bad reviewer', p_assignee_id: ids.priya, p_reviewer_id: ids.priya }, 'reviewer cannot equal assignee', 'other than the assignee')
  await expectRpcError('maya', 'create_task', { p_project_id: ids.project, p_title: 'Bad assignee', p_assignee_id: ids.alex }, 'assignee must be a project member', 'member')
  await expectRpcError('maya', 'create_task', { p_project_id: ids.project, p_title: '   ' }, 'task title required', 'title')

  await expectRpcError('alex', 'start_task', { p_task_id: taskA.id }, 'outsider cannot start task', 'not found')
  await expectRpcOk('priya', 'start_task', { p_task_id: taskA.id }, 'assignee can start task')
  await expectRpcError('priya', 'start_task', { p_task_id: taskA.id }, 'task can only be started from todo', 'To do')
  await expectRpcError('maya', 'submit_task', { p_task_id: taskA.id, p_note: 'Maya tries' }, 'non-assignee cannot submit', 'assignee')
  const subA = await expectRpcOk('priya', 'submit_task', { p_task_id: taskA.id, p_note: 'Ready for review — flow and states done.' })
  check('submit moves task to submitted', subA.status === 'submitted' && Boolean(subA.submitted_at))
  {
    const j = await sb.jordan.from('notifications').select('id').eq('data->>task_id', taskA.id).eq('type', 'task_submitted')
    const m = await sb.maya.from('notifications').select('id').eq('data->>task_id', taskA.id).eq('type', 'task_submitted')
    const p = await sb.priya.from('notifications').select('id').eq('data->>task_id', taskA.id).eq('type', 'task_submitted')
    check('reviewer and owner are notified of submission, assignee is not', j.data?.length === 1 && m.data?.length === 1 && p.data?.length === 0)
  }
  await expectRpcError('priya', 'confirm_task', { p_task_id: taskA.id }, 'assignee can never confirm their own task', 'cannot confirm')
  await expectRpcError('priya', 'reject_task', { p_task_id: taskA.id, p_note: 'Trying to reject my own' }, 'assignee cannot reject their own submission', 'cannot review')
  const rejA = await expectRpcOk('jordan', 'reject_task', { p_task_id: taskA.id, p_note: 'Please add the empty-cart state.' })
  check('reject returns task to in_progress', rejA.status === 'in_progress' && rejA.submitted_at === null)
  await expectRpcError('jordan', 'reject_task', { p_task_id: taskA.id, p_note: '' }, 'reject requires a note', 'needs to change')
  await expectRpcError('jordan', 'reject_task', { p_task_id: taskA.id, p_note: 'Not submitted now' }, 'only submitted tasks can be rejected', 'waiting for review')
  await expectRpcOk('priya', 'submit_task', { p_task_id: taskA.id, p_note: 'Added empty-cart state.' })
  const doneA = await expectRpcOk('jordan', 'confirm_task', { p_task_id: taskA.id }, 'assigned reviewer can confirm')
  check('confirm marks task done with confirmer + completed_at', doneA.status === 'done' && doneA.confirmed_by === ids.jordan && Boolean(doneA.completed_at))
  {
    const p = await sb.priya.from('notifications').select('id').eq('data->>task_id', taskA.id).eq('type', 'task_confirmed')
    const m = await sb.maya.from('notifications').select('id').eq('data->>task_id', taskA.id).eq('type', 'task_confirmed')
    check('assignee and creator are notified of confirmation', p.data?.length === 1 && m.data?.length === 1)
  }
  await expectRpcError('jordan', 'confirm_task', { p_task_id: taskA.id }, 'done task cannot be confirmed again', 'waiting for review')
  await expectRpcError('priya', 'reopen_task', { p_task_id: taskA.id }, 'assignee cannot reopen a done task', 'admin')
  await expectRpcError('priya', 'reopen_task', { p_task_id: taskA.id }, 'assignee cannot reopen a done task', 'admin')
  const reopenedA = await expectRpcOk('jordan', 'reopen_task', { p_task_id: taskA.id }, 'project admin can reopen a done task')
  check('reopen moves task back to in_progress', reopenedA.status === 'in_progress' && reopenedA.completed_at === null && reopenedA.confirmed_by === null)
  {
    const p = await sb.priya.from('notifications').select('id').eq('data->>task_id', taskA.id).eq('type', 'task_reopened')
    check('assignee is notified when task is reopened', p.data?.length === 1)
  }

  // Events timeline order
  {
    const { data } = await sb.priya.from('task_events').select('event_type').eq('task_id', taskA.id).order('created_at', { ascending: true })
    const types = (data ?? []).map((e) => e.event_type)
    check('task timeline records the full workflow', JSON.stringify(types) === JSON.stringify(['created', 'started', 'submitted', 'rejected', 'submitted', 'confirmed', 'reopened']), types)
  }

  // Reviewer-mode: another plain member cannot confirm.
  const taskD = await expectRpcOk('maya', 'create_task', { p_project_id: ids.project, p_title: 'Reviewer-only review', p_assignee_id: ids.priya, p_reviewer_id: ids.jordan })
  await expectRpcOk('priya', 'submit_task', { p_task_id: taskD.id }) // submits from todo
  await expectRpcError('maya', 'start_task', { p_task_id: taskD.id }, 'submitted task cannot be started')
  await expectRpcOk('maya', 'confirm_task', { p_task_id: taskD.id }, 'project owner can confirm in reviewer mode')
  await expectRpcOk('maya', 'reopen_task', { p_task_id: taskD.id }, 'owner can reopen')
  // A plain-member reviewer (not creator/assignee/admin) cannot start someone else's task.
  const taskF = await expectRpcOk('maya', 'create_task', { p_project_id: ids.project, p_title: 'Reviewer cannot start this', p_assignee_id: ids.jordan, p_reviewer_id: ids.priya })
  await expectRpcError('priya', 'start_task', { p_task_id: taskF.id }, 'non-admin reviewer cannot start a task', 'Only the assignee, task creator, or a project admin')
  await expectRpcOk('maya', 'delete_task', { p_task_id: taskF.id }, 'creator can delete a task')

  // -------------------------------------------------------------------------
  console.log('\n6. Reassignment cancels pending submission')
  const taskC = await expectRpcOk('maya', 'create_task', { p_project_id: ids.project, p_title: 'Migrate pricing page copy', p_description: 'Old desc', p_assignee_id: ids.priya, p_reviewer_id: ids.maya, p_priority: 'medium' })
  ids.taskC = taskC.id
  await expectRpcOk('priya', 'start_task', { p_task_id: taskC.id })
  await expectRpcOk('priya', 'submit_task', { p_task_id: taskC.id, p_note: 'Copy migrated.' })
  // Assignee can edit title but not reassign.
  await expectRpcError('priya', 'update_task', { p_task_id: taskC.id, p_title: 'Hijack', p_description: '', p_assignee_id: ids.priya, p_reviewer_id: ids.jordan, p_priority: 'medium', p_due_date: null }, 'assignee cannot change reviewer', 'reassign')
  const moved = await expectRpcOk('maya', 'update_task', { p_task_id: taskC.id, p_title: taskC.title, p_description: 'New desc', p_assignee_id: ids.jordan, p_reviewer_id: ids.maya, p_priority: 'high', p_due_date: null }, 'creator/admin can reassign')
  check('reassignment cancels pending submission and resets to todo', moved.status === 'todo' && moved.submitted_at === null && moved.assignee_id === ids.jordan && moved.priority === 'high')
  {
    const j = await sb.jordan.from('notifications').select('id').eq('data->>task_id', taskC.id).eq('type', 'task_assigned')
    check('new assignee is notified on reassignment', j.data?.length === 1)
  }
  await expectRpcError('priya', 'update_task', { p_task_id: taskC.id, p_title: 'Still mine?', p_description: '', p_assignee_id: ids.jordan, p_reviewer_id: ids.maya, p_priority: 'medium', p_due_date: null }, 'previous assignee loses edit rights', 'permission')
  await expectRpcOk('jordan', 'update_task', { p_task_id: taskC.id, p_title: 'Migrate pricing page copy (v2)', p_description: 'New desc', p_assignee_id: ids.jordan, p_reviewer_id: ids.maya, p_priority: 'high', p_due_date: null }, 'assignee can edit task details')
  // Once done, assignee/reviewer cannot be changed.
  await expectRpcOk('jordan', 'submit_task', { p_task_id: taskC.id })
  await expectRpcOk('maya', 'confirm_task', { p_task_id: taskC.id })
  await expectRpcError('maya', 'update_task', { p_task_id: taskC.id, p_title: taskC.title, p_description: '', p_assignee_id: ids.priya, p_reviewer_id: ids.maya, p_priority: 'medium', p_due_date: null }, 'done task must be reopened before reassigning', 'Reopen')

  // -------------------------------------------------------------------------
  console.log('\n7. any_member confirm mode + Alex joins')
  const updatedProject = await expectRpcOk('maya', 'update_project', { p_project_id: ids.project, p_name: 'Smoke Website Redesign', p_description: 'Smoke test project', p_color: '#4F3FF0', p_confirm_mode: 'any_member' }, 'owner can switch confirm mode')
  check('project switched to any_member', updatedProject.confirm_mode === 'any_member')
  await expectRpcError('priya', 'update_project', { p_project_id: ids.project, p_name: 'Nope', p_description: '', p_color: '#4F3FF0', p_confirm_mode: 'reviewer' }, 'plain member cannot edit project', 'admin')

  // Alex joins now.
  await expectRpcOk('alex', 'accept_invite', { p_token: invAlex.token })
  {
    const { data } = await sb.alex.from('projects').select('id').eq('id', ids.project)
    check('new member can read the joined project', (data ?? []).length === 1)
    const { data: profs } = await sb.alex.from('profiles').select('id')
    check('teammates sharing a project can read each other’s profiles', (profs ?? []).length >= 4)
  }
  const taskB = await expectRpcOk('maya', 'create_task', { p_project_id: ids.project, p_title: 'Set up analytics events', p_assignee_id: ids.priya, p_priority: 'urgent', p_due_date: '2026-12-25' })
  ids.taskB = taskB.id
  await expectRpcOk('priya', 'start_task', { p_task_id: taskB.id })
  await expectRpcOk('priya', 'submit_task', { p_task_id: taskB.id, p_note: 'Events wired.' })
  {
    const a = await sb.alex.from('notifications').select('id').eq('data->>task_id', taskB.id).eq('type', 'task_submitted')
    check('all other members are notified in any_member mode', a.data?.length === 1)
  }
  await expectRpcError('priya', 'confirm_task', { p_task_id: taskB.id }, 'assignee still cannot confirm in any_member mode', 'cannot confirm')
  const doneB = await expectRpcOk('alex', 'confirm_task', { p_task_id: taskB.id }, 'any other project member can confirm in any_member mode')
  check('Alex is recorded as confirmer', doneB.confirmed_by === ids.alex)
  await expectRpcOk('alex', 'reopen_task', { p_task_id: taskB.id }, 'original confirmer can reopen without being admin')
  await expectRpcOk('priya', 'submit_task', { p_task_id: taskB.id })

  // -------------------------------------------------------------------------
  console.log('\n8. Task comments')
  await expectRpcError('priya', 'add_task_comment', { p_task_id: taskB.id, p_body: '  ' }, 'empty comment rejected', 'empty')
  const c1 = await expectRpcOk('priya', 'add_task_comment', { p_task_id: taskB.id, p_body: 'Should checkout_start fire before payment?' })
  {
    const m = await sb.maya.from('notifications').select('id').eq('data->>comment_id', c1.id).eq('type', 'task_comment')
    const p = await sb.priya.from('notifications').select('id').eq('data->>comment_id', c1.id).eq('type', 'task_comment')
    check('comment notifies creator/reviewer but not its author', m.data?.length === 1 && p.data?.length === 0)
  }
  const c1e = await expectRpcOk('priya', 'edit_task_comment', { p_comment_id: c1.id, p_body: 'Should checkout_start fire before payment_start?' })
  check('edit_task_comment marks edited_at', Boolean(c1e.edited_at))
  await expectRpcError('maya', 'edit_task_comment', { p_comment_id: c1.id, p_body: 'Override' }, 'others cannot edit a comment', 'own')
  const c2 = await expectRpcOk('maya', 'add_task_comment', { p_task_id: taskB.id, p_body: 'Yes — fire payment_start right after.' })
  await expectRpcError('priya', 'delete_task_comment', { p_comment_id: c2.id }, 'members cannot delete someone else’s comment', 'own')
  await expectRpcOk('maya', 'delete_task_comment', { p_comment_id: c2.id }, 'admin can soft-delete any comment')
  await expectRpcOk('priya', 'delete_task_comment', { p_comment_id: c1.id }, 'author can delete own comment')
  {
    const { data } = await sb.jordan.from('task_comments').select('*').eq('id', c1.id)
    check('deleted comment is soft-deleted', data?.[0]?.deleted_at && data[0].body === '')
  }
  await expectRpcError('priya', 'edit_task_comment', { p_comment_id: c1.id, p_body: 'Edit deleted' }, 'deleted comment cannot be edited', 'Deleted')

  // -------------------------------------------------------------------------
  console.log('\n9. Direct messages')
  const dmMayaPriya = await expectRpcOk('maya', 'start_dm', { p_other_user_id: ids.priya })
  ids.dm = dmMayaPriya.id
  const dmAgain = await expectRpcOk('priya', 'start_dm', { p_other_user_id: ids.maya })
  check('start_dm reuses the canonical thread', dmAgain.id === dmMayaPriya.id && dmMayaPriya.user_a < dmMayaPriya.user_b)
  await expectRpcError('maya', 'start_dm', { p_other_user_id: ids.maya }, 'cannot DM yourself')
  const dmMessage = await expectRpcOk('maya', 'send_direct_message', { p_thread_id: ids.dm, p_body: 'Hey Priya — can you take the checkout review?' })
  await expectRpcError('jordan', 'send_direct_message', { p_thread_id: ids.dm, p_body: 'Sneaking in' }, 'non-participant cannot send to a DM', 'access')
  await expectRpcError('priya', 'send_direct_message', { p_thread_id: ids.dm, p_body: '  ' }, 'empty DM rejected', 'empty')
  {
    const { data } = await sb.jordan.from('direct_messages').select('id').eq('thread_id', ids.dm)
    check('non-participant cannot read DM messages', (data ?? []).length === 0)
    const { data: threads } = await sb.jordan.from('dm_threads').select('id').eq('id', ids.dm)
    check('non-participant cannot read DM thread', (threads ?? []).length === 0)
  }
  {
    const { data } = await sb.priya.from('notifications').select('id').eq('data->>message_id', dmMessage.id).eq('type', 'dm_message')
    check('DM recipient is notified', data?.length === 1)
    const summary = await expectRpcOk('priya', 'get_unread_summary')
    const dmUnread = summary.find((r) => r.kind === 'dm' && r.ref_id === ids.dm)
    check('unread summary counts unread DMs', Number(dmUnread?.unread_count) === 1, summary)
    await expectRpcOk('priya', 'mark_dm_read', { p_thread_id: ids.dm })
    const summary2 = await expectRpcOk('priya', 'get_unread_summary')
    check('mark_dm_read clears DM unread', !summary2.some((r) => r.ref_id === ids.dm && Number(r.unread_count) > 0), summary2)
  }
  const dmEdited = await expectRpcOk('maya', 'edit_direct_message', { p_message_id: dmMessage.id, p_body: 'Hey Priya — can you take the checkout review today?' })
  check('edit_direct_message updates body', dmEdited.body.includes('today') && Boolean(dmEdited.edited_at))
  await expectRpcError('priya', 'edit_direct_message', { p_message_id: dmMessage.id, p_body: 'Not mine' }, 'recipient cannot edit sender’s DM', 'own')
  await expectRpcOk('maya', 'delete_direct_message', { p_message_id: dmMessage.id })
  {
    const { data } = await sb.priya.from('direct_messages').select('*').eq('id', dmMessage.id)
    check('deleted DM is soft-deleted', data?.[0]?.deleted_at && data[0].body === '')
  }
  {
    const { data } = await sb.priya.from('dm_threads').select('last_message_at').eq('id', ids.dm).single()
    check('dm thread updates last_message_at', new Date(data.last_message_at).getTime() >= new Date(dmMayaPriya.last_message_at).getTime())
  }

  // -------------------------------------------------------------------------
  console.log('\n10. Notifications')
  {
    const before = await sb.maya.from('notifications').select('id, read_at').order('created_at', { ascending: false })
    const unread = (before.data ?? []).filter((n) => !n.read_at)
    check('Maya has unread notifications', unread.length > 0)
    const one_ = unread[0]
    await expectRpcOk('maya', 'mark_notification_read', { p_notification_id: one_.id })
    const { data: afterOne } = await sb.maya.from('notifications').select('read_at').eq('id', one_.id).single()
    check('mark_notification_read sets read_at', Boolean(afterOne.read_at))
    // Marking someone else's notification must not change it.
    const priyaNote = (await sb.priya.from('notifications').select('id').limit(1)).data?.[0]
    if (priyaNote) {
      await rpc('maya', 'mark_notification_read', { p_notification_id: priyaNote.id })
      const { data: still } = await sb.priya.from('notifications').select('read_at').eq('id', priyaNote.id).single()
      check('cannot mark another user’s notification read', still.read_at === null)
    }
    await expectRpcOk('maya', 'mark_all_notifications_read', {}, 'mark_all_notifications_read works')
    const { data: afterAll } = await sb.maya.from('notifications').select('id, read_at')
    check('all of Maya’s notifications are read', (afterAll ?? []).every((n) => Boolean(n.read_at)))
  }

  // -------------------------------------------------------------------------
  console.log('\n11. Membership guardrails')
  await expectRpcError('maya', 'leave_project', { p_project_id: ids.project }, 'owner cannot leave project', 'owner')
  await expectRpcError('maya', 'remove_project_member', { p_project_id: ids.project, p_user_id: ids.maya }, 'owner cannot remove themselves', 'Leave project')
  await expectRpcError('jordan', 'remove_project_member', { p_project_id: ids.project, p_user_id: ids.maya }, 'admin cannot remove owner', 'owner')
  await expectRpcOk('maya', 'set_member_role', { p_project_id: ids.project, p_user_id: ids.priya, p_role: 'admin' }, 'temporarily promote Priya to admin')
  await expectRpcError('jordan', 'remove_project_member', { p_project_id: ids.project, p_user_id: ids.priya }, 'admin cannot remove another admin', 'admin')
  await expectRpcOk('maya', 'set_member_role', { p_project_id: ids.project, p_user_id: ids.priya, p_role: 'member' }, 'demote Priya back to member')
  await expectRpcError('priya', 'remove_project_member', { p_project_id: ids.project, p_user_id: ids.jordan }, 'plain member cannot remove anyone', 'admin')
  // Admin leaving takes their reviewer role off pending tasks.
  await expectRpcOk('jordan', 'leave_project', { p_project_id: ids.project }, 'admin can leave project')
  {
    const { data: tA } = await sb.maya.from('tasks').select('reviewer_id, status').eq('id', ids.taskA).single()
    check('leaving member is detached from tasks (reviewer cleared)', tA.reviewer_id === null && tA.status === 'in_progress', tA)
    const { data: p } = await sb.jordan.from('projects').select('id').eq('id', ids.project)
    check('former member loses read access', (p ?? []).length === 0)
  }
  // Alex's in-progress task should be unassigned and reset to todo when he leaves.
  const taskE = await expectRpcOk('maya', 'create_task', { p_project_id: ids.project, p_title: 'Polish onboarding illustrations', p_assignee_id: ids.alex, p_reviewer_id: ids.priya, p_priority: 'low' })
  await expectRpcOk('alex', 'start_task', { p_task_id: taskE.id })
  await expectRpcOk('alex', 'leave_project', { p_project_id: ids.project }, 'member can leave project')
  {
    const { data: tC } = await sb.maya.from('tasks').select('assignee_id, reviewer_id, status').eq('id', ids.taskC).single()
    check('done tasks keep their status when the assignee leaves', tC.assignee_id === null && tC.status === 'done', tC)
    const { data: tE } = await sb.maya.from('tasks').select('assignee_id, reviewer_id, status').eq('id', taskE.id).single()
    check('leaver is detached and in-progress task resets to todo', tE.assignee_id === null && tE.reviewer_id === ids.priya && tE.status === 'todo', tE)
  }

  // -------------------------------------------------------------------------
  console.log('\n12. Project deletion & cleanup')
  await expectRpcError('priya', 'update_project', { p_project_id: ids.project, p_name: 'Renamed by member', p_description: '', p_color: '#4F3FF0', p_confirm_mode: 'any_member' }, 'member cannot rename project', 'admin')
  await expectRpcError('priya', 'delete_project', { p_project_id: ids.project }, 'only owner can delete project', 'owner')
  await expectRpcOk('maya', 'delete_project', { p_project_id: ids.project }, 'owner can delete project')
  {
    const { data } = await sb.maya.from('projects').select('id').eq('id', ids.project)
    check('project is gone after deletion', (data ?? []).length === 0)
    const { data: ch } = await sb.maya.from('channels').select('id').eq('id', ids.general)
    check('project channels cascade on delete', (ch ?? []).length === 0)
    const { data: tk } = await sb.maya.from('tasks').select('id').eq('id', ids.taskA)
    check('project tasks cascade on delete', (tk ?? []).length === 0)
  }
}

let exitCode = 0
try {
  await main()
} catch (err) {
  failures.push(`FATAL: ${err.message}`)
  console.error('\nFATAL:', err.message)
} finally {
  // Best-effort cleanup so no half-finished smoke project is left behind.
  if (ids.project && sb.maya) {
    try {
      await sb.maya.rpc('delete_project', { p_project_id: ids.project })
    } catch {
      /* ignore */
    }
  }
  for (const c of Object.values(sb)) {
    try {
      await c?.auth.signOut()
    } catch {
      /* ignore */
    }
  }
  console.log(`\n${passed} checks passed, ${failures.length} failed`)
  if (failures.length) {
    console.log('Failures:\n - ' + failures.join('\n - '))
    exitCode = 1
  }
  process.exit(exitCode)
}
