import { describe, expect, it } from 'vitest'
import type { Project, ProjectMember, ProjectRole, Task, TaskStatus } from '../types'
import {
  canConfirmTask,
  canDeleteTask,
  canEditTask,
  canManageAssignees,
  canReopenTask,
  canStartTask,
  isProjectAdmin,
  membershipFor,
  possibleConfirmers,
} from './workflow'

const PROJECT_ID = 'project-1'
const OWNER = 'user-owner'
const ADMIN = 'user-admin'
const MEMBER = 'user-member'
const REVIEWER = 'user-reviewer'
const OUTSIDER = 'user-outsider'

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: PROJECT_ID,
    name: 'Website Redesign',
    description: '',
    color: '#4F3FF0',
    confirm_mode: 'reviewer',
    owner_id: OWNER,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function member(userId: string, role: ProjectRole, projectId = PROJECT_ID): ProjectMember {
  return {
    project_id: projectId,
    user_id: userId,
    role,
    joined_at: '2026-01-01T00:00:00.000Z',
    profile: null,
  }
}

const members: ProjectMember[] = [
  member(OWNER, 'owner'),
  member(ADMIN, 'admin'),
  member(MEMBER, 'member'),
  member(REVIEWER, 'member'),
  member('user-other', 'member'),
  member(OUTSIDER, 'owner', 'project-2'),
]

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    project_id: PROJECT_ID,
    title: 'Finalize checkout flow wireframes',
    description: '',
    status: 'todo',
    priority: 'medium',
    assignee_id: MEMBER,
    reviewer_id: REVIEWER,
    created_by: ADMIN,
    due_date: null,
    submitted_at: null,
    completed_at: null,
    confirmed_by: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('membership helpers', () => {
  it('finds a membership only inside the given project', () => {
    expect(membershipFor(members, PROJECT_ID, ADMIN)?.role).toBe('admin')
    expect(membershipFor(members, PROJECT_ID, OUTSIDER)).toBeUndefined()
    expect(membershipFor(members, PROJECT_ID, null)).toBeUndefined()
  })

  it('treats only owner and admin as project admins', () => {
    expect(isProjectAdmin(members, PROJECT_ID, OWNER)).toBe(true)
    expect(isProjectAdmin(members, PROJECT_ID, ADMIN)).toBe(true)
    expect(isProjectAdmin(members, PROJECT_ID, MEMBER)).toBe(false)
    expect(isProjectAdmin(members, PROJECT_ID, OUTSIDER)).toBe(false)
    expect(isProjectAdmin(members, PROJECT_ID, undefined)).toBe(false)
  })
})

describe('task permissions', () => {
  it('lets owner, admin and creator manage assignees', () => {
    const t = task()
    expect(canManageAssignees(t, members, OWNER)).toBe(true)
    expect(canManageAssignees(t, members, ADMIN)).toBe(true)
    expect(canManageAssignees(t, members, 'user-other')).toBe(false)
    expect(canManageAssignees(t, members, OUTSIDER)).toBe(false)

    const createdByMember = task({ created_by: REVIEWER })
    expect(canManageAssignees(createdByMember, members, REVIEWER)).toBe(true)
  })

  it('lets owner, admin, creator and assignee edit a task', () => {
    const t = task()
    expect(canEditTask(t, members, OWNER)).toBe(true)
    expect(canEditTask(t, members, ADMIN)).toBe(true)
    expect(canEditTask(t, members, MEMBER)).toBe(true)
    expect(canEditTask(t, members, REVIEWER)).toBe(false)
    expect(canEditTask(t, members, OUTSIDER)).toBe(false)
  })

  it('lets owner, admin and creator delete a task, but never other members', () => {
    const t = task()
    expect(canDeleteTask(t, members, OWNER)).toBe(true)
    expect(canDeleteTask(t, members, ADMIN)).toBe(true)
    expect(canDeleteTask(t, members, MEMBER)).toBe(false)
    expect(canDeleteTask(t, members, REVIEWER)).toBe(false)

    const createdByMember = task({ created_by: MEMBER })
    expect(canDeleteTask(createdByMember, members, MEMBER)).toBe(true)
  })

  it('allows starting a task for the assignee, creator or a project admin', () => {
    const t = task()
    expect(canStartTask(t, members, MEMBER)).toBe(true)
    expect(canStartTask(t, members, ADMIN)).toBe(true)
    expect(canStartTask(t, members, OWNER)).toBe(true)
    expect(canStartTask(t, members, REVIEWER)).toBe(false)

    // An unassigned task must be assigned before anyone can start it.
    const unassigned = task({ assignee_id: null })
    expect(canStartTask(unassigned, members, MEMBER)).toBe(false)
    expect(canStartTask(unassigned, members, ADMIN)).toBe(false)
  })
})

describe('confirm rule', () => {
  it('never lets the assignee confirm their own task', () => {
    // Even when the assignee is the owner, an admin, or the chosen reviewer.
    const ownedByOwner = task({ assignee_id: OWNER, reviewer_id: OWNER })
    expect(canConfirmTask(ownedByOwner, project(), members, OWNER)).toBe(false)
    expect(canConfirmTask(task({ reviewer_id: MEMBER }), project(), members, MEMBER)).toBe(false)
    expect(canConfirmTask(task({ assignee_id: ADMIN }), project(), members, ADMIN)).toBe(false)
    // In any_member mode the assignee still cannot confirm their own task.
    expect(canConfirmTask(task(), project({ confirm_mode: 'any_member' }), members, MEMBER)).toBe(false)
  })

  it('lets the assigned reviewer, owner or admin confirm in reviewer mode', () => {
    const p = project({ confirm_mode: 'reviewer' })
    const t = task()
    expect(canConfirmTask(t, p, members, REVIEWER)).toBe(true)
    expect(canConfirmTask(t, p, members, OWNER)).toBe(true)
    expect(canConfirmTask(t, p, members, ADMIN)).toBe(true)
    expect(canConfirmTask(t, p, members, 'user-other')).toBe(false)
    expect(canConfirmTask(t, p, members, OUTSIDER)).toBe(false)
  })

  it('lets any other project member confirm in any_member mode', () => {
    const p = project({ confirm_mode: 'any_member' })
    const t = task()
    expect(canConfirmTask(t, p, members, 'user-other')).toBe(true)
    expect(canConfirmTask(t, p, members, REVIEWER)).toBe(true)
    expect(canConfirmTask(t, p, members, OUTSIDER)).toBe(false)
    expect(canConfirmTask(t, p, members, null)).toBe(false)
  })

  it('requires an assignee and a signed-in user', () => {
    expect(canConfirmTask(task({ assignee_id: null }), project(), members, ADMIN)).toBe(false)
    expect(canConfirmTask(task(), project(), members, undefined)).toBe(false)
  })

  it('lists every eligible confirmer, excluding the assignee', () => {
    expect(possibleConfirmers(task(), project(), members).sort()).toEqual([ADMIN, OWNER, REVIEWER].sort())
    expect(
      possibleConfirmers(task(), project({ confirm_mode: 'any_member' }), members).sort(),
    ).toEqual([ADMIN, 'user-other', OWNER, REVIEWER].sort())
    // The acting user is never offered to themselves as a confirmer.
    expect(possibleConfirmers(task(), project(), members, REVIEWER).sort()).toEqual([ADMIN, OWNER].sort())
    expect(possibleConfirmers(task({ assignee_id: null }), project(), members)).toEqual([])
  })
})

describe('reopen rule', () => {
  it('only reopens done tasks', () => {
    const statuses: TaskStatus[] = ['todo', 'in_progress', 'submitted']
    for (const status of statuses) {
      expect(canReopenTask(task({ status, confirmed_by: ADMIN }), members, ADMIN)).toBe(false)
    }
    expect(canReopenTask(task({ status: 'done', confirmed_by: ADMIN }), members, ADMIN)).toBe(true)
  })

  it('lets project admins or the original confirmer reopen a done task', () => {
    const done = task({ status: 'done', confirmed_by: REVIEWER })
    expect(canReopenTask(done, members, OWNER)).toBe(true)
    expect(canReopenTask(done, members, ADMIN)).toBe(true)
    expect(canReopenTask(done, members, REVIEWER)).toBe(true)
    expect(canReopenTask(done, members, MEMBER)).toBe(false)
    expect(canReopenTask(done, members, OUTSIDER)).toBe(false)
    expect(canReopenTask(done, members, null)).toBe(false)
  })
})
